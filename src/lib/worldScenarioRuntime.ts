import { ceasefire, setFactionDiplomacy } from './worldCeasefire'
import type { BuildPlan } from '../types/bricks'
import type { WorldEvent, WorldScenarioAction, WorldScenarioDialogueLine, WorldScenarioRuntime, WorldScenarioTrigger, WorldState } from '../types/world'
import { issueWorldEntityCommand, joinWorldParty, leaveWorldParty } from './worldEntity'
import { grantWorldClue } from './worldClues'
import { getWorldScenarioPlaybackLane, orderWorldScenariosForEvaluation } from './worldScenarioScheduler'
import {
  applyScenarioEffects,
  applyScenarioExtensionAction,
  evaluateScenarioExtensionCondition,
  isScenarioExtensionAction,
  isScenarioExtensionCondition,
  isWorldScenarioHalted,
  type ScenarioConditionContext,
  type ScenarioEffect,
} from './worldScenarioExtensions'
import { advanceScenarioGraph, graphHasDialogueToken, graphPendingAi, resolveScenarioGraphAiToken, type ScenarioGraphContext } from './worldScenarioGraph'

type ScenarioPlan = Pick<BuildPlan, 'bricks' | 'structures'>

export const evaluateWorldScenarioConditions = (
  world: WorldState,
  group: NonNullable<WorldScenarioTrigger['conditions']>,
  context: ScenarioConditionContext = {},
) => {
  const hiddenTargetKeys = new Set(world.hiddenTargets.map((target) => `${target.kind}:${target.id}`))
  const matches = group.conditions.map((condition) => {
    if (condition.type === 'affinity') {
      const affinity = world.narrative.relationshipsByEntityId[condition.actorId]?.[condition.targetId]?.affinity ?? 0
      return condition.comparison === 'gte' ? affinity >= condition.value : affinity <= condition.value
    }
    if (condition.type === 'health-ratio') {
      const entity = world.entities.find((candidate) => candidate.id === condition.entityId)
      if (!entity) return false
      const ratio = entity.health / Math.max(1, entity.maxHealth)
      return condition.comparison === 'gte' ? ratio >= condition.value : ratio <= condition.value
    }
    if (condition.type === 'faction') {
      return world.entities.some((entity) => entity.id === condition.entityId && entity.factionId === condition.factionId)
    }
    if (condition.type === 'party-member') {
      const entity = world.entities.find((candidate) => candidate.id === condition.entityId)
      const party = entity?.partyId ? world.parties.find((candidate) => candidate.id === entity.partyId) : undefined
      const membership = party?.members.find((member) => member.entityId === condition.entityId)
      return Boolean(
        party
        && membership
        && (!condition.leaderId || party.leaderId === condition.leaderId)
        && (!condition.status || membership.status === condition.status),
      )
    }
    if (condition.type === 'clue') {
      return world.narrative.cluesByEntityId[condition.entityId]?.some((clue) => (
        clue.id === condition.clueId
        && clue.confidence >= (condition.minimumConfidence ?? 0)
      )) ?? false
    }
    if (condition.type === 'scenario-outcome') {
      const scenario = world.scenarios.find((candidate) => candidate.id === condition.scenarioId)
      return Boolean(scenario?.outcomeId && (!condition.outcomeId || scenario.outcomeId === condition.outcomeId))
    }
    if (condition.type === 'visibility') {
      return hiddenTargetKeys.has(`${condition.target.kind}:${condition.target.id}`) !== condition.visible
    }
    if (isScenarioExtensionCondition(condition)) return evaluateScenarioExtensionCondition(world, condition, context)
    const entity = world.entities.find((candidate) => candidate.id === condition.entityId)
    return Boolean(entity && (entity.health > 0) === condition.alive)
  })
  const result = group.mode === 'any' ? matches.some(Boolean) : matches.every(Boolean)
  return group.negate ? !result : result
}

type ScenarioMatchContext = {
  scenarioId?: string
  /** Node graph tokens: activation time for `stage-elapsed`. */
  activatedAtSeconds?: number
  /** Node graph wait node id (stage timers are scoped to it). */
  stageId?: string
}

const singleEventMatchesTrigger = (
  world: WorldState,
  event: WorldEvent,
  trigger: WorldScenarioTrigger,
  context: ScenarioMatchContext,
) => {
  if (
    event.type !== trigger.eventType
    || (trigger.actorId && event.actorId !== trigger.actorId)
    || (trigger.targetId && event.targetId !== trigger.targetId)
    || (trigger.commandType && event.commandType !== trigger.commandType)
  ) return false
  if (trigger.eventType === 'stage-timer' && (
    event.actorId !== context.scenarioId
    || event.targetId !== context.stageId
    || event.amount !== (trigger.delaySeconds ?? 0)
  )) return false
  if (trigger.eventType === 'health-threshold' && trigger.threshold !== undefined
    && Math.abs((event.threshold ?? Number.NaN) - trigger.threshold) > 1e-6) return false
  if (trigger.minimumAffinity !== undefined) {
    const actorId = trigger.actorId ?? event.actorId
    const targetId = trigger.targetId ?? event.targetId
    if (!targetId) return false
    if ((world.narrative.relationshipsByEntityId[actorId]?.[targetId]?.affinity ?? 0) < trigger.minimumAffinity) return false
  }
  return !trigger.conditions || evaluateWorldScenarioConditions(world, trigger.conditions, { activatedAtSeconds: context.activatedAtSeconds })
}

/** T4: the main trigger or any of its alternatives (each with its own conditions). */
const eventMatchesTrigger = (
  world: WorldState,
  event: WorldEvent,
  trigger: WorldScenarioTrigger,
  context: ScenarioMatchContext = {},
) => (
  singleEventMatchesTrigger(world, event, trigger, context)
  || (trigger.alternatives ?? []).some((alternative) => singleEventMatchesTrigger(world, event, alternative, context))
)


/** T3: synthesise one `stage-timer` event per (wait token, delay) once the delay has elapsed. */
const withStageTimerEvents = (world: WorldState): WorldState => {
  const existingIds = new Set(world.events.map((event) => event.id))
  const timerEvents: WorldEvent[] = []
  for (const scenario of world.scenarios) {
    if (scenario.enabled === false || isWorldScenarioHalted(scenario) || !scenario.graph) continue
    const nodeById = new Map(scenario.graph.nodes.map((node) => [node.id, node]))
    const consumed = new Set(scenario.graphState?.consumedEventIds ?? [])
    for (const token of scenario.graphState?.tokens ?? []) {
      const node = nodeById.get(token.nodeId)
      if (node?.kind !== 'wait' || token.status !== 'waiting') continue
      const delays = new Set(node.cases.flatMap((item) => [item.trigger, ...(item.trigger.alternatives ?? [])])
        .filter((trigger) => trigger.eventType === 'stage-timer')
        .map((trigger) => Math.max(0, trigger.delaySeconds ?? 0)))
      for (const delaySeconds of delays) {
        if (world.elapsedSeconds < token.activatedAtSeconds + delaySeconds) continue
        const id = `stage-timer-${scenario.id}-${node.id}-${token.id}-${delaySeconds}`
        if (existingIds.has(id) || consumed.has(id)) continue
        existingIds.add(id)
        timerEvents.push({ id, timeSeconds: world.elapsedSeconds, type: 'stage-timer', actorId: scenario.id, targetId: node.id, amount: delaySeconds })
      }
    }
  }
  return timerEvents.length ? { ...world, events: [...world.events, ...timerEvents].slice(-500) } : world
}


export const applyScenarioAction = (
  world: WorldState,
  scenario: WorldScenarioRuntime,
  action: WorldScenarioAction,
  event: WorldEvent,
  plan: ScenarioPlan | undefined,
  effects: ScenarioEffect[],
): WorldState => {
  if (isScenarioExtensionAction(action)) return applyScenarioExtensionAction(world, scenario, action, event, plan, effects)
  if (action.type === 'set-faction-relation') return setFactionDiplomacy(world, action.a, action.b, action.relation)
  if (action.type === 'set-faction') {
    // A scripted truce ends retaliation in both directions. Merely becoming
    // neutral must not erase recent attacks (e.g. an ordinary disguise).
    if (action.ceasefire && action.factionId === 'neutral') return ceasefire(world, action.entityId)
    return {
      ...world,
      entities: world.entities.map(entity => entity.id === action.entityId
        ? { ...entity, factionId: action.factionId } : entity),
    }
  }
  if (action.type === 'join-party') {
    return joinWorldParty(world, action.entityId, action.leaderId, {
      partyName: action.partyName,
      status: action.status,
    })
  }
  if (action.type === 'leave-party') {
    return leaveWorldParty(world, action.entityId)
  }
  if (action.type === 'grant-clue') {
    if (!world.entities.some((entity) => entity.id === action.entityId)) return world
    return {
      ...world,
      narrative: grantWorldClue(world.narrative, {
        ...action.clue,
        holderId: action.entityId,
        learnedAtSeconds: world.elapsedSeconds,
        sourceEventId: event.id,
      }),
    }
  }
  if (action.type === 'issue-command') {
    if (world.hiddenTargets.some((target) => target.kind === 'entity' && target.id === action.entityId)) return world
    const result = issueWorldEntityCommand(
      world,
      action.entityId,
      action.command,
      (target) => {
        if (world.hiddenTargets.some((hidden) => hidden.kind === target.kind && hidden.id === target.id)) return false
        if (target.kind === 'entity') return world.entities.some((entity) => entity.id === target.id)
        if (target.kind === 'brick') return Boolean(plan?.bricks.some((brick) => brick.id === target.id))
        if (target.kind === 'structure') return Boolean(plan?.structures?.some((structure) => structure.id === target.id))
        if (target.kind === 'waypoint' && target.id.startsWith('point:')) {
          const coords = target.id.slice('point:'.length).split(',').map(Number)
          return coords.length === 3 && coords.every(Number.isFinite)
        }
        return false
      },
      'replace',
    )
    if (result.ok) return result.world
    return { ...world, narrative: { ...world.narrative, stories: [...world.narrative.stories, {
      id: `scenario-command-rejected-${scenario.id}-${event.id}-${world.narrative.stories.length}`,
      title: 'Scenario command rejected', body: `${action.entityId}: ${'issue' in result ? result.issue : 'COMMAND_REJECTED'}`,
      createdAtSeconds: world.elapsedSeconds, eventIds: [event.id], source: 'local' as const,
    }].slice(-40) } }
  }
  if (action.type === 'set-visibility') {
    const key = `${action.target.kind}:${action.target.id}`
    const hiddenTargets = action.visible
      ? world.hiddenTargets.filter((target) => `${target.kind}:${target.id}` !== key)
      : world.hiddenTargets.some((target) => `${target.kind}:${target.id}` === key)
        ? world.hiddenTargets
        : [...world.hiddenTargets, action.target]
    if (hiddenTargets === world.hiddenTargets) return world
    return {
      ...world,
      hiddenTargets,
      ...(!action.visible && action.target.kind === 'structure' && action.hideEffect === 'collapse'
        ? { structureCollapseCues: [...(world.structureCollapseCues ?? []).slice(-31), { sequence: (world.structureCollapseCues?.at(-1)?.sequence ?? 0) + 1, structureId: action.target.id }] }
        : {}),
      entities: !action.visible && action.target.kind === 'entity'
        ? world.entities.map((entity) => entity.id === action.target.id ? {
            ...entity,
            activeCommand: undefined,
            commandQueue: [],
            speech: undefined,
            behaviorState: 'idle' as const,
            navigation: { status: 'idle' as const, path: [], pathIndex: 0 },
          } : entity)
        : world.entities,
    }
  }
  if (action.type === 'world-object') {
    if (world.hiddenTargets.some((target) => target.kind === 'brick' && target.id === action.brickId)) return world
    const objectEvent: WorldEvent = {
      id: `scenario-object-${scenario.id}-${action.brickId}-${Math.round(world.elapsedSeconds * 1_000)}-${world.events.length}`,
      timeSeconds: world.elapsedSeconds,
      type: 'object-interaction',
      actorId: action.actorId ?? event.actorId,
      targetId: action.brickId,
      objectAction: action.action,
    }
    return { ...world, events: [...world.events, objectEvent].slice(-500) }
  }
  const storyId = `story-scenario-${scenario.id}-${world.narrative.stories.length + 1}`
  return {
    ...world,
    narrative: {
      ...world.narrative,
      stories: [...world.narrative.stories, {
        id: storyId,
        title: action.title,
        body: action.body,
        createdAtSeconds: world.elapsedSeconds,
        eventIds: [event.id],
        characterIds: action.characterIds,
        source: 'local',
      }],
    },
  }
}

const stopDialogueParticipants = (world: WorldState, scenario: WorldScenarioRuntime, dialogue: WorldScenarioDialogueLine[], lineIndex: number, lineEndsAtSeconds: number) => {
  const currentLine = dialogue[lineIndex]
  const dialogueSpeakerIds = new Set(dialogue.map((line) => line.speakerId))
  const entityById = new Map(world.entities.map((entity) => [entity.id, entity]))
  const hiddenIds = new Set(world.hiddenTargets.filter((target) => target.kind === 'entity').map((target) => target.id))
  const visibleLiving = (id: string) => {
    const entity = entityById.get(id)
    return entity && entity.health > 0 && !hiddenIds.has(id) ? entity : undefined
  }
  const currentSpeaker = currentLine ? visibleLiving(currentLine.speakerId) : undefined
  const explicitListener = currentLine?.listenerId && currentLine.listenerId !== currentLine.speakerId
    ? visibleLiving(currentLine.listenerId)
    : undefined
  const fallbackPartner = !explicitListener && currentLine
    ? [...dialogue.slice(lineIndex + 1), ...dialogue.slice(0, lineIndex).reverse()]
      .find((line) => line.speakerId !== currentLine.speakerId && visibleLiving(line.speakerId))
    : undefined
  const partnerEntity = explicitListener ?? (fallbackPartner ? entityById.get(fallbackPartner.speakerId) : undefined)
  const participantIds = new Set([...(scenario.castEntityIds ?? []), ...dialogueSpeakerIds])
  if (explicitListener) participantIds.add(explicitListener.id)
  let changed = false
  const entities = world.entities.map((entity) => {
    if (!participantIds.has(entity.id) || entity.health <= 0) return entity
    const speech = entity.id === currentLine?.speakerId ? {
      message: 'scenario-dialogue' as const,
      text: currentLine.text,
      expiresAtSeconds: lineEndsAtSeconds,
    } : entity.speech?.message === 'scenario-dialogue' ? undefined : entity.speech

    let nextRotation = entity.transform.rotationRadians
    if (dialogueSpeakerIds.has(entity.id) || entity.id === explicitListener?.id) {
      const lookTarget = entity.id === currentLine?.speakerId
        ? partnerEntity
        : currentSpeaker
      if (lookTarget) {
        const dx = lookTarget.transform.x - entity.transform.x
        const dz = lookTarget.transform.z - entity.transform.z
        if (dx * dx + dz * dz > 1e-4) {
          nextRotation = Math.atan2(dx, dz)
        }
      }
    }
    const rotationDiff = Math.abs(Math.atan2(
      Math.sin(nextRotation - entity.transform.rotationRadians),
      Math.cos(nextRotation - entity.transform.rotationRadians),
    ))
    const rotationChanged = rotationDiff > 0.02

    const alreadyStopped = !entity.activeCommand && entity.commandQueue.length === 0 &&
      entity.navigation.status === 'idle' && entity.navigation.path.length === 0 &&
      entity.behaviorState === 'idle'
    const sameSpeech = entity.speech?.message === speech?.message && entity.speech?.text === speech?.text &&
      entity.speech?.expiresAtSeconds === speech?.expiresAtSeconds
    if (alreadyStopped && sameSpeech && !rotationChanged) return entity
    changed = true
    return {
      ...entity,
      transform: rotationChanged
        ? { ...entity.transform, rotationRadians: nextRotation }
        : entity.transform,
      activeCommand: undefined,
      commandQueue: [],
      navigation: { status: 'idle' as const, path: [], pathIndex: 0 },
      behaviorState: 'idle' as const,
      speech,
    }
  })
  return changed ? { ...world, entities } : world
}


export type WorldScenarioAiResolution = {
  branchId?: string
  dialogue?: Array<{
    speakerId: string
    text: string
    durationSeconds?: number
  }>
}

type GraphContextBase = Omit<ScenarioGraphContext, 'matchesTrigger' | 'evaluateConditions' | 'applyAction' | 'showDialogueLine'>

const makeGraphContext = (scenario: WorldScenarioRuntime, base: GraphContextBase, plan?: ScenarioPlan): ScenarioGraphContext => ({
  ...base,
  matchesTrigger: (state, event, trigger, token, node) => eventMatchesTrigger(state, event, trigger, {
    scenarioId: scenario.id,
    stageId: node.id,
    activatedAtSeconds: token.activatedAtSeconds,
  }),
  evaluateConditions: (state, group, activatedAtSeconds) => evaluateWorldScenarioConditions(state, group, { activatedAtSeconds }),
  applyAction: (state, target, action, event) => applyScenarioAction(state, target, action, event, plan, base.effects),
  showDialogueLine: stopDialogueParticipants,
})

export const resolveWorldScenarioAi = (
  world: WorldState,
  scenarioId: string,
  resolution: WorldScenarioAiResolution,
  plan?: ScenarioPlan,
  sharedEffects?: ScenarioEffect[],
): WorldState => {
  const effects = sharedEffects ?? []
  const finish = (state: WorldState): WorldState => (
    sharedEffects || effects.length === 0
      ? state
      : { ...state, scenarios: applyScenarioEffects(state.scenarios, effects, state.elapsedSeconds) }
  )
  const scenarioIndex = world.scenarios.findIndex((scenario) => scenario.id === scenarioId)
  const scenario = world.scenarios[scenarioIndex]
  if (!scenario || !graphPendingAi(scenario)) return world
  const resolved = resolveScenarioGraphAiToken(world, scenario, resolution)
  const advanced = advanceScenarioGraph(world, resolved, makeGraphContext(resolved, {
    allowTransitions: false,
    aiRequests: false,
    aiDisabled: false,
    claimedEventIds: new Set(),
    laneOccupied: () => false,
    occupyLane: () => undefined,
    effects,
  }, plan))
  return finish({
    ...advanced.world,
    scenarios: advanced.world.scenarios.map((candidate, index) => index === scenarioIndex ? advanced.scenario : candidate),
  })
}

export const advanceWorldScenarios = (
  inputWorld: WorldState,
  options: { allowNewStages?: boolean; enableAi?: boolean; suspendActivePlayback?: boolean; plan?: ScenarioPlan } = {},
): WorldState => {
  if (options.suspendActivePlayback) return inputWorld
  const world = withStageTimerEvents(inputWorld)
  const effects: ScenarioEffect[] = []
  let haltedIdsForEffectCount = 0
  let haltedIds = new Set<string>()
  const haltedInThisStep = () => {
    if (effects.length !== haltedIdsForEffectCount) {
      haltedIdsForEffectCount = effects.length
      haltedIds = new Set(applyScenarioEffects(world.scenarios, effects, world.elapsedSeconds)
        .filter((scenario) => isWorldScenarioHalted(scenario))
        .map((scenario) => scenario.id))
    }
    return haltedIds
  }
  let nextWorld = world
  let scenariosChanged = false
  let dialogueLaneOccupied = getWorldScenarioPlaybackLane(world).owners.length > 0
  const claimedEventIdsByMutexGroup = new Map<string, Set<string>>()
  for (const scenario of world.scenarios) {
    if (!scenario.mutexGroup) continue
    const claimed = claimedEventIdsByMutexGroup.get(scenario.mutexGroup) ?? new Set<string>()
    for (const eventId of scenario.claimedEventIds ?? []) claimed.add(eventId)
    claimedEventIdsByMutexGroup.set(scenario.mutexGroup, claimed)
  }
  const orderedScenarios = orderWorldScenariosForEvaluation(world.scenarios)
  const evaluatedScenarios = orderedScenarios.map(({ scenario }) => {
    if (scenario.enabled === false || isWorldScenarioHalted(scenario) || haltedInThisStep().has(scenario.id)) return scenario
    const claimed = scenario.mutexGroup
      ? claimedEventIdsByMutexGroup.get(scenario.mutexGroup) ?? new Set<string>()
      : new Set<string>()
    if (scenario.mutexGroup) claimedEventIdsByMutexGroup.set(scenario.mutexGroup, claimed)
    const advanced = advanceScenarioGraph(nextWorld, scenario, makeGraphContext(scenario, {
      allowTransitions: options.allowNewStages !== false,
      aiRequests: Boolean(options.enableAi),
      aiDisabled: options.enableAi === false,
      stepCutoffEventId: world.events[world.events.length - 1]?.id,
      stepEventIds: world.events.map((event) => event.id),
      claimedEventIds: claimed,
      laneOccupied: () => dialogueLaneOccupied,
      occupyLane: () => { dialogueLaneOccupied = true },
      effects,
    }, options.plan))
    if (advanced.world !== nextWorld || advanced.scenario !== scenario) scenariosChanged = true
    nextWorld = advanced.world
    return advanced.scenario
  })

  const evaluatedById = new Map(evaluatedScenarios.map((scenario) => [scenario.id, scenario]))
  const nextScenarios = applyScenarioEffects(
    world.scenarios.map((scenario) => evaluatedById.get(scenario.id) ?? scenario),
    effects,
    world.elapsedSeconds,
  )
  if (effects.length) scenariosChanged = true
  if (!scenariosChanged && nextWorld === world && world === inputWorld) return inputWorld
  const worldChanged = nextWorld !== inputWorld
  return scenariosChanged || worldChanged ? { ...nextWorld, scenarios: nextScenarios } : nextWorld
}

/** A read-ahead click advances one line through the same completion/action path as playback. */
export const advanceWorldScenarioDialogue = (
  world: WorldState,
  scenarioId: string,
  options: { enableAi?: boolean; plan?: ScenarioPlan } = {},
): WorldState => {
  const scenario = world.scenarios.find(candidate => candidate.id === scenarioId)
  if (!scenario || scenario.enabled === false || isWorldScenarioHalted(scenario)) return world
  if (!scenario.graphState || !graphHasDialogueToken(scenario)) return world
  const graphState = scenario.graphState
  return advanceWorldScenarios({
    ...world,
    scenarios: world.scenarios.map(candidate => candidate.id === scenarioId
      ? {
          ...scenario,
          graphState: {
            ...graphState,
            tokens: graphState.tokens.map((token) => token.status === 'dialogue' && token.dialogue
              ? { ...token, dialogue: { ...token.dialogue, lineEndsAtSeconds: world.elapsedSeconds } }
              : token),
          },
        }
      : candidate),
  }, { ...options, allowNewStages: false })
}

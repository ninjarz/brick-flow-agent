import { getJourneyWestTrailGuideAction } from '../data/journeyWestTrailGuide'
import type { BrickStructure } from '../types/bricks'
import type { WorldEntity, WorldEntityCommand, WorldScenarioArea, WorldScenarioCondition, WorldScenarioRuntime, WorldScenarioTrigger, WorldState, WorldTargetRef } from '../types/world'
import { campaignHaltReason } from './worldScenarioExtensions'
import { isDownedAt } from './worldCommandPolicy'
import { canPlayerIssueOrderToWorldEntity, resolveWorldSettings } from './worldSettings'
import { getFactionRelation } from './worldFactions'
import { evaluateWorldScenarioConditions } from './worldScenarioRuntime'
import { getWorldScenarioPerformanceKind, orderWorldScenariosForEvaluation } from './worldScenarioScheduler'
import { getScenarioObjectives, isScenarioFinished } from './worldScenarioObjectives'

export type WorldStoryAction = {
  id: string
  scenarioId: string
  nodeId: string
  label: string
  actorId: string
  actorName: string
  /** An escort may still be en route after the controlled actor has arrived. */
  runningActorName?: string
  blockedActorId?: string
  targetName: string
  command: WorldEntityCommand
  companionCommands?: Array<{ entityId: string; command: WorldEntityCommand }>
  running: boolean
}

export type WorldStoryPendingTimer = {
  scenarioId: string
  nodeId: string
  label: string
  remainingSeconds: number
}

/** A sibling can end the campaign without ever firing the main storyline's outcome node. */
export const getWorldStoryEnding = (world: Pick<WorldState, 'scenarios'>): WorldScenarioRuntime | undefined => {
  const primary = orderWorldScenariosForEvaluation(world.scenarios).find(({ scenario }) => scenario.enabled !== false)?.scenario
  if (!primary) return undefined
  if (primary.haltedAtSeconds !== undefined && primary.campaignId) {
    return world.scenarios.find(scenario => scenario.campaignId === primary.campaignId
      && scenario.outcomeId && isScenarioFinished(scenario)
      && primary.haltReason === campaignHaltReason(scenario.id, scenario.outcomeId))
  }
  return isScenarioFinished(primary) ? primary : undefined
}

/** A scripted delay occupies the playback lane. Use simulation time so pausing freezes the clock. */
export const getWorldStoryDelay = (scenario: WorldScenarioRuntime, elapsedSeconds: number) => {
  let next: { label?: string; remainingSeconds: number } | undefined
  for (const token of scenario.graphState?.tokens ?? []) {
    if (token.status !== 'delay' || token.readyAtSeconds === undefined) continue
    const remainingSeconds = Math.max(0, Math.ceil(token.readyAtSeconds - elapsedSeconds))
    if (!next || remainingSeconds < next.remainingSeconds) {
      next = { label: scenario.graph.nodes.find(node => node.id === token.nodeId)?.title, remainingSeconds }
    }
  }
  return next
}

const isCommandRunningOn = (
  entity: WorldEntity | undefined,
  command: WorldEntityCommand,
) => {
  if (!entity || !('target' in command)) return false
  const current = entity.activeCommand ?? entity.commandQueue[0]
  return Boolean(
    current
    && current.type === command.type
    && 'target' in current
    && current.target.kind === command.target.kind
    && current.target.id === command.target.id,
  )
}

const resolveAreaMoveTarget = (
  area: WorldScenarioArea,
  structures: readonly BrickStructure[],
  hiddenStructureIds: Set<string>,
): { target: WorldTargetRef; targetName: string } | undefined => {
  if (area.shape.kind === 'structure') {
    const { structureId } = area.shape
    if (hiddenStructureIds.has(structureId)) return undefined
    const structure = structures.find((candidate) => candidate.id === structureId)
    if (!structure) return undefined
    return {
      target: { kind: 'structure', id: structure.id },
      targetName: area.name || structure.name,
    }
  }
  const { shape, waypointOffset: offset, waypointY: y = 0 } = area
  const cx = shape.kind === 'box' ? (shape.minX + shape.maxX) / 2 : shape.x
  const cz = shape.kind === 'box' ? (shape.minZ + shape.maxZ) / 2 : shape.z
  // Ignore stale offsets after resizing a trigger rather than sending the actor outside it.
  const inside = offset && (shape.kind === 'box'
    ? Math.abs(offset.x) <= (shape.maxX - shape.minX) / 2 && Math.abs(offset.z) <= (shape.maxZ - shape.minZ) / 2
    : Math.hypot(offset.x, offset.z) <= shape.radius)
  const x = Number((cx + (inside ? offset.x : 0)).toFixed(2))
  const z = Number((cz + (inside ? offset.z : 0)).toFixed(2))
  return {
    target: { kind: 'waypoint', id: `point:${x},${y},${z}` },
    targetName: area.name,
  }
}

/** Suggest all currently available authored story actions (including area-enter, health-threshold, alternatives & escorted party members). */
export const getWorldStoryActions = (world: WorldState, structures: readonly BrickStructure[] = [], { rehearsal = false }: { rehearsal?: boolean } = {}): WorldStoryAction[] => {
  if (world.scenarios.some(scenario => scenario.enabled !== false && Boolean(getWorldScenarioPerformanceKind(scenario)))) return []
  const hiddenEntityIds = new Set(world.hiddenTargets.filter(target => target.kind === 'entity').map(target => target.id))
  const hiddenStructureIds = new Set(world.hiddenTargets.filter(target => target.kind === 'structure').map(target => target.id))
  const availableActor = (entity: WorldEntity) => entity.health > 0 && !hiddenEntityIds.has(entity.id) && !isDownedAt(entity, world.elapsedSeconds)
  const settings = rehearsal ? resolveWorldSettings(world) : undefined
  const allowedActors = settings ? world.entities.filter(e => availableActor(e) && canPlayerIssueOrderToWorldEntity(e, settings)) : []
  const lead = settings
    ? allowedActors.find(e => e.controller === 'player') ?? allowedActors[0]
    : world.entities.find(e => e.controller === 'player' && e.health > 0 && !hiddenEntityIds.has(e.id))
  if (!lead || !availableActor(lead)) return []
  const entityById = new Map(world.entities.map(e => [e.id, e]))
  const partySets = new Map<string, Set<string>>()
  const partyMembersOf = (actor: WorldEntity) => {
    const key = actor.partyId ?? ''
    const cached = partySets.get(key)
    if (cached) return cached
    const party = key ? world.parties.find(p => p.id === key) : undefined
    const members = new Set((party?.members ?? []).filter(member => {
      const entity = entityById.get(member.entityId)
      return member.status === 'active' && entity && availableActor(entity)
    }).map(member => member.entityId))
    partySets.set(key, members)
    return members
  }
  const areaById = new Map<string, WorldScenarioArea>()
  const passiveTeleportStructureIds = new Set<string>()
  for (const scenario of world.scenarios) {
    for (const area of scenario.areas ?? []) areaById.set(area.id, area)
    for (const node of scenario.graph.nodes) {
      if (
        node.kind === 'action'
        && node.action.type === 'teleport'
        && node.action.target.kind === 'structure'
        && !node.action.suppressAreaEvents
      ) {
        passiveTeleportStructureIds.add(node.action.target.id)
      }
    }
  }

  const actions: WorldStoryAction[] = []
  const seenSignatures = new Set<string>()

  const resolveCandidate = (
    scenario: WorldState['scenarios'][number],
    cand: WorldScenarioTrigger,
    activatedAtSeconds: number | undefined,
  ): Omit<WorldStoryAction, 'id' | 'label' | 'scenarioId' | 'nodeId'> | undefined => {
    // In rehearsal the authored actor may be a second playable character or
    // an explicitly whitelisted NPC. Never grant control of an arbitrary NPC.
    const playerActor = (rehearsal && cand.actorId ? allowedActors.find(e => e.id === cand.actorId) : undefined) ?? lead
    const activePartyMemberIds = partyMembersOf(playerActor)
    const type = cand.eventType === 'interaction' ? 'interact'
      : cand.eventType === 'defeated'
        || cand.eventType === 'health-threshold'
        || (cand.eventType === 'command-issued' && cand.commandType === 'attack') ? 'attack'
        : cand.eventType === 'area-enter'
          || (cand.eventType === 'command-complete' && cand.commandType === 'move') ? 'move'
          : undefined
    if (!type) return undefined

    let approachArea: WorldScenarioArea | undefined
    let aliveCountTarget: WorldEntity | undefined

    if (cand.eventType === 'defeated' && !cand.targetId) {
      if (!cand.conditions || cand.conditions.mode !== 'all' || cand.conditions.negate) return undefined
      const aliveCountConds = cand.conditions.conditions.filter(
        (c): c is Extract<WorldScenarioCondition, { type: 'alive-count' }> => c.type === 'alive-count' && c.comparison === 'lte',
      )
      if (aliveCountConds.length !== 1) return undefined
      const aliveCountCond = aliveCountConds[0]
      const otherConditions = cand.conditions.conditions.filter(c => c !== aliveCountCond)
      if (otherConditions.length > 0 && !evaluateWorldScenarioConditions(world, { mode: 'all', conditions: otherConditions }, { activatedAtSeconds })) {
        return undefined
      }
      const livingTargets = aliveCountCond.entityIds
        .map(id => entityById.get(id))
        .filter((candidate): candidate is WorldEntity => Boolean(
          candidate
          && candidate.id !== playerActor.id
          && candidate.health > 0
          && !hiddenEntityIds.has(candidate.id)
          && candidate.factionId !== playerActor.factionId
          && getFactionRelation(world, playerActor.factionId, candidate.factionId) !== 'allied',
        ))
      if (livingTargets.length <= aliveCountCond.value || livingTargets.length === 0) return undefined
      aliveCountTarget = livingTargets.reduce((nearest, candidate) => {
        const bestDist = Math.hypot(nearest.transform.x - playerActor.transform.x, nearest.transform.z - playerActor.transform.z)
        const candDist = Math.hypot(candidate.transform.x - playerActor.transform.x, candidate.transform.z - playerActor.transform.z)
        return candDist < bestDist ? candidate : nearest
      })
    } else if (cand.conditions && !evaluateWorldScenarioConditions(world, cand.conditions, { activatedAtSeconds })) {
      if (cand.conditions.mode !== 'all' || cand.conditions.negate) return undefined
      const inAreaConds = cand.conditions.conditions.filter(
        (c): c is Extract<WorldScenarioCondition, { type: 'in-area' }> => c.type === 'in-area',
      )
      if (inAreaConds.length !== 1) return undefined
      const requiredAreaCond = inAreaConds[0]
      const expectedActorId = cand.actorId ?? playerActor.id
      if (requiredAreaCond.entityId !== expectedActorId) return undefined
      const otherConditions = cand.conditions.conditions.filter(c => c !== requiredAreaCond)
      if (otherConditions.length > 0 && !evaluateWorldScenarioConditions(world, { mode: 'all', conditions: otherConditions }, { activatedAtSeconds })) {
        return undefined
      }
      approachArea = areaById.get(requiredAreaCond.areaId)
      if (!approachArea) return undefined
    }

    let companionId: string | undefined
    if (!cand.actorId) {
      if (scenario.castEntityIds?.length && !scenario.castEntityIds.includes(playerActor.id)) return undefined
    } else if (cand.actorId !== playerActor.id) {
      if (!activePartyMemberIds.has(cand.actorId)) return undefined
      companionId = cand.actorId
    }

    let target: WorldTargetRef | undefined
    let targetName = ''

    if (cand.eventType === 'area-enter') {
      const area = cand.targetId ? areaById.get(cand.targetId) : undefined
      if (!area) return undefined
      // Passive teleport-only enclaves (e.g. Little Mount Meru) fire automatically on teleport and are never walked to.
      if (area.shape.kind === 'structure' && passiveTeleportStructureIds.has(area.shape.structureId)) return undefined
      const resolved = resolveAreaMoveTarget(area, structures, hiddenStructureIds)
      if (!resolved) return undefined
      target = resolved.target
      targetName = resolved.targetName
    } else if (type === 'move') {
      const structure = structures.find(candidate => candidate.id === cand.targetId)
      if (structure) {
        if (hiddenStructureIds.has(structure.id)) return undefined
        target = { kind: 'structure', id: structure.id }
        targetName = structure.name
      } else {
        const entity = entityById.get(cand.targetId ?? '')
        if (!entity || playerActor.id === entity.id || entity.health <= 0 || hiddenEntityIds.has(entity.id)) return undefined
        target = { kind: 'entity', id: entity.id }
        targetName = entity.name
      }
    } else {
      const entity = aliveCountTarget ?? entityById.get(cand.targetId ?? '')
      if (!entity || playerActor.id === entity.id || entity.health <= 0 || hiddenEntityIds.has(entity.id)) return undefined
      if (companionId && companionId === entity.id) return undefined
      // Never suggest attacking an ally (a "defeated" or "health-threshold" case on an ally is a losing/retreat condition).
      if (type === 'attack' && (entity.factionId === playerActor.factionId || getFactionRelation(world, playerActor.factionId, entity.factionId) === 'allied')) return undefined
      const affinityActorId = cand.actorId ?? playerActor.id
      const affinity = world.narrative.relationshipsByEntityId[affinityActorId]?.[entity.id]?.affinity ?? 0
      if (cand.minimumAffinity !== undefined && affinity < cand.minimumAffinity) return undefined
      target = { kind: 'entity', id: entity.id }
      targetName = entity.name
    }

    let command: WorldEntityCommand = type === 'interact'
      ? { type: 'interact', target: target as Extract<WorldTargetRef, { kind: 'entity' }> }
      : type === 'attack'
        ? { type: 'attack', target: target as Extract<WorldTargetRef, { kind: 'entity' | 'brick' | 'structure' }> }
        : { type: 'move', target }

    if (approachArea) {
      const approachResolved = resolveAreaMoveTarget(approachArea, structures, hiddenStructureIds)
      if (!approachResolved) return undefined
      command = { type: 'move', target: approachResolved.target }
      targetName = approachResolved.targetName
    }

    const escortIds = new Set<string>()
    if (companionId) escortIds.add(companionId)
    if (approachArea && target.kind === 'entity' && target.id !== playerActor.id && activePartyMemberIds.has(target.id)) {
      escortIds.add(target.id)
    }
    const companionCommands = escortIds.size > 0
      ? [...escortIds].map(entityId => ({ entityId, command }))
      : undefined
    const runningActor = isCommandRunningOn(playerActor, command)
      ? playerActor
      : escortIds.size > 0
        ? world.entities.find(entity => escortIds.has(entity.id) && isCommandRunningOn(entity, command))
        : undefined

    return {
      actorId: playerActor.id,
      actorName: playerActor.name,
      targetName,
      command,
      ...(companionCommands ? { companionCommands } : {}),
      running: Boolean(runningActor),
      ...(runningActor?.navigation.status === 'blocked' && runningActor.navigation.blockedSinceSeconds !== undefined &&
        world.elapsedSeconds - runningActor.navigation.blockedSinceSeconds >= 8 ? { blockedActorId: runningActor.id } : {}),
      ...(runningActor && runningActor !== playerActor ? { runningActorName: runningActor.name } : {}),
    }
  }

  for (const { scenario } of orderWorldScenariosForEvaluation(world.scenarios)) {
    if (
      scenario.enabled === false
      || scenario.haltedAtSeconds !== undefined
      || scenario.graphState?.tokens.some((token) => token.status === 'queued')
    ) continue
    for (const objective of getScenarioObjectives(scenario, rehearsal)) {
      const token = scenario.graphState?.tokens.find(candidate => candidate.nodeId === objective.id && (candidate.status === 'waiting' || candidate.status === 'running'))
      if (rehearsal && token?.queuedCaseId) continue // Already triggered: wait for the real eligibility guard.
      const activatedAtSeconds = token?.activatedAtSeconds
      for (const choice of objective.choices) {
        if (!choice.primary && choice.trigger.eventType !== 'command-complete') continue
        const candidates = [choice.trigger, ...(choice.trigger.alternatives ?? [])]
        for (const cand of candidates) {
          const resolved = resolveCandidate(scenario, cand, activatedAtSeconds)
          if (!resolved) continue
          const cmdTarget = 'target' in resolved.command ? `${resolved.command.target.kind}:${resolved.command.target.id}` : ''
          const signature = `${resolved.actorId}:${resolved.command.type}:${cmdTarget}`
          if (seenSignatures.has(signature)) break
          seenSignatures.add(signature)
          actions.push({ id: `${scenario.id}:${choice.id}`, scenarioId: scenario.id, nodeId: objective.id, label: choice.label, ...resolved })
          break
        }
      }
    }
  }
  // A local trail hint never displaces an authored story choice.
  if (!rehearsal && actions.length < 6) {
    const guide = getJourneyWestTrailGuideAction(world, lead, actions)
    if (guide) actions.push(guide)
  }
  return rehearsal ? actions : actions.slice(0, 6)
}

/** Show a deadline beside its choices, but not an unrelated background timer from a parallel branch. */
export const getWorldStoryPendingTimer = (
  world: WorldState,
  visibleActions: readonly WorldStoryAction[] = [],
): WorldStoryPendingTimer | undefined => {
  let soonest: WorldStoryPendingTimer | undefined
  for (const { scenario } of orderWorldScenariosForEvaluation(world.scenarios)) {
    if (scenario.enabled === false || scenario.haltedAtSeconds !== undefined) continue
    for (const token of scenario.graphState?.tokens ?? []) {
      if (token.status !== 'waiting') continue
      if (visibleActions.length && !visibleActions.some(action => action.scenarioId === scenario.id && action.nodeId === token.nodeId)) continue
      const node = scenario.graph.nodes.find(candidate => candidate.id === token.nodeId)
      if (node?.kind !== 'wait') continue
      for (const item of node.cases) {
        for (const cand of [item.trigger, ...(item.trigger.alternatives ?? [])]) {
          if (cand.eventType !== 'stage-timer' || (!cand.delaySeconds && cand.readyWhen)) continue
          if (cand.conditions && !evaluateWorldScenarioConditions(world, cand.conditions, { activatedAtSeconds: token.activatedAtSeconds })) continue
          const remainingSeconds = Math.max(0, Math.ceil((token.activatedAtSeconds + (cand.delaySeconds ?? 0)) - world.elapsedSeconds))
          const candidateTimer: WorldStoryPendingTimer = {
            scenarioId: scenario.id,
            nodeId: node.id,
            label: item.label ?? node.title ?? scenario.title,
            remainingSeconds,
          }
          if (!soonest || candidateTimer.remainingSeconds < soonest.remainingSeconds) {
            soonest = candidateTimer
          }
        }
      }
    }
  }
  return soonest
}

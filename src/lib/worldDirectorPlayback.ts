import type { BrickStructure, BuildPlan, PlacedBrick } from '../types/bricks'
import type { WorldDirectorEvent, WorldEntityCommand, WorldState } from '../types/world'
import { advanceWorldScenarios } from './worldScenarioRuntime'
import { applyTavernDirectorEvent } from './worldTavernDirector'

const isFiniteDirectorCommand = (command: WorldEntityCommand) => (
  command.type === 'move'
  || command.type === 'interact'
  || command.type === 'attack'
  || command.type === 'revive'
)

export type WorldDirectorPlaybackSession = {
  restorePaused: boolean
  suspendedAtSeconds: number
  suspendedScenarioIds: string[]
}

export const beginWorldDirectorPlayback = (world: WorldState): {
  world: WorldState
  session: WorldDirectorPlaybackSession
} => {
  const suspendedScenarioIds = world.scenarios
    .filter((scenario) => Boolean(
      scenario.graphState?.tokens.some((token) => token.status === 'dialogue' || token.status === 'delay' || token.status === 'ai'),
    ))
    .map((scenario) => scenario.id)
  const shouldClearScenarioSpeech = suspendedScenarioIds.length > 0
  const entities = shouldClearScenarioSpeech
    ? world.entities.map((entity) => entity.speech?.message === 'scenario-dialogue'
        ? { ...entity, speech: undefined }
        : entity)
    : world.entities
  const nextWorld = world.paused && entities === world.entities
    ? world
    : { ...world, paused: true, entities }
  return {
    world: nextWorld,
    session: {
      restorePaused: world.paused,
      suspendedAtSeconds: world.elapsedSeconds,
      suspendedScenarioIds,
    },
  }
}

export const finishWorldDirectorPlayback = (
  world: WorldState,
  session: WorldDirectorPlaybackSession,
  options: { enableAi?: boolean; plan?: Pick<BuildPlan, 'bricks' | 'structures'> } = {},
): WorldState => {
  const suspendedScenarioIds = new Set(session.suspendedScenarioIds)
  const suspendedDurationSeconds = Math.max(0, world.elapsedSeconds - session.suspendedAtSeconds)
  const scenarios = suspendedDurationSeconds > 0 && suspendedScenarioIds.size > 0
    ? world.scenarios.map((scenario) => {
        if (!suspendedScenarioIds.has(scenario.id)) return scenario
        return {
          ...scenario,
          // Node graph tokens: the playing line and timed nodes resume where they were.
          ...(scenario.graphState ? {
            graphState: {
              ...scenario.graphState,
              tokens: scenario.graphState.tokens.map((token) => ({
                ...token,
                ...(token.dialogue ? { dialogue: { ...token.dialogue, lineEndsAtSeconds: token.dialogue.lineEndsAtSeconds + suspendedDurationSeconds } } : {}),
                ...(token.readyAtSeconds !== undefined ? { readyAtSeconds: token.readyAtSeconds + suspendedDurationSeconds } : {}),
                ...(token.queuedAtSeconds !== undefined ? { queuedAtSeconds: token.queuedAtSeconds + suspendedDurationSeconds } : {}),
              })),
            },
          } : {}),
        }
      })
    : world.scenarios
  const restored = world.paused === session.restorePaused && scenarios === world.scenarios
    ? world
    : { ...world, paused: session.restorePaused, scenarios }
  if (suspendedScenarioIds.size === 0) return restored
  return advanceWorldScenarios(restored, {
    plan: options.plan,
    allowNewStages: false,
    enableAi: options.enableAi,
  })
}

export const getWorldDirectorPlaybackEntityIds = (event: WorldDirectorEvent) => {
  if (event.type === 'command') {
    return event.command.type === 'stop' ? [] : [event.entityId]
  }
  if (event.type === 'dialogue') {
    return [event.speakerId, ...(event.listenerId ? [event.listenerId] : [])]
  }
  return []
}

export const shouldStartWorldDirectorPlayback = (event: WorldDirectorEvent) => (
  event.type === 'dialogue' || (event.type === 'command' && event.command.type !== 'stop')
)

export const isWorldDirectorCommandConfirmed = (
  world: WorldState,
  event: Extract<WorldDirectorEvent, { type: 'command' }>,
  startedAtSeconds: number,
) => {
  const command = event.command
  const targetId = 'target' in command ? command.target.id : undefined
  const matchingEvent = (type: WorldState['events'][number]['type']) => world.events.some((candidate) => (
    candidate.timeSeconds >= startedAtSeconds
    && candidate.type === type
    && candidate.actorId === event.entityId
    && (!targetId || candidate.targetId === targetId)
  ))
  if (command.type === 'stop' || command.type === 'wander') return true
  if (command.type === 'move') return matchingEvent('command-complete')
  if (command.type === 'interact') return matchingEvent('interaction')
  if (command.type === 'revive') return matchingEvent('revive')
  if (command.type === 'attack') {
    if (command.target.kind === 'entity') {
      const attackedEntityId = command.target.id
      return (world.entities.find((entity) => entity.id === attackedEntityId)?.health ?? 1) <= 0
    }
    return matchingEvent(command.target.kind === 'brick' ? 'brick-hit' : 'structure-hit')
  }
  return true
}

export const applyWorldDirectorPlaybackEvent = ({
  world,
  event,
  simulationStarted,
  bricks,
  structures,
}: {
  world: WorldState
  event: WorldDirectorEvent
  simulationStarted: boolean
  bricks: PlacedBrick[]
  structures: BrickStructure[]
}) => {
  const mayStartSimulation = shouldStartWorldDirectorPlayback(event) && !simulationStarted
  const eventWorld = mayStartSimulation ? prepareWorldForDirectorPlayback(world) : world
  const applied = applyTavernDirectorEvent(eventWorld, event, { bricks, structures })
  const accepted = applied.status !== 'rejected'
  const startsSimulation = accepted && mayStartSimulation
  const acceptedWorld = accepted ? applied.world : world
  const nextWorld = startsSimulation && acceptedWorld.paused
    ? { ...acceptedWorld, paused: false }
    : acceptedWorld
  return {
    world: nextWorld,
    simulationStarted: simulationStarted || startsSimulation,
    entityIds: accepted ? getWorldDirectorPlaybackEntityIds(event) : [],
    status: applied.status,
    detail: applied.detail,
    before: applied.before,
    after: applied.after,
  }
}

export const prepareWorldForDirectorPlayback = (world: WorldState): WorldState => {
  let changed = false
  const entities = world.entities.map((entity) => {
    if (
      entity.controller === 'player'
      || (
        !entity.activeCommand
        && entity.commandQueue.length === 0
        && entity.navigation.status === 'idle'
        && entity.navigation.path.length === 0
        && entity.behaviorState === (entity.health > 0 ? 'idle' : 'dead')
        && !entity.combat.attackTargetId
      )
    ) return entity
    changed = true
    return {
      ...entity,
      activeCommand: undefined,
      commandQueue: [],
      behaviorState: entity.health > 0 ? 'idle' as const : 'dead' as const,
      navigation: { status: 'idle' as const, path: [], pathIndex: 0 },
      combat: { ...entity.combat, attackTargetId: undefined },
    }
  })
  return changed ? { ...world, entities } : world
}

export const isWorldDirectorPlaybackSettled = (world: WorldState, entityIds: ReadonlySet<string>) => {
  if (entityIds.size === 0) return true
  return world.entities
    .filter((entity) => entityIds.has(entity.id))
    .every((entity) => {
      const hasPendingCommand = (
        (entity.activeCommand && isFiniteDirectorCommand(entity.activeCommand))
        || entity.commandQueue.some(isFiniteDirectorCommand)
      )
      const isSpeaking = Boolean(entity.speech && entity.speech.expiresAtSeconds > world.elapsedSeconds)
      return !hasPendingCommand && !isSpeaking
    })
}

export const isWorldDirectorDialogueVisible = (
  world: WorldState,
  speakerId: string,
  text: string,
) => {
  const speaker = world.entities.find((entity) => entity.id === speakerId)
  return Boolean(
    speaker?.speech?.message === 'scenario-dialogue'
    && speaker.speech.text === text
    && speaker.speech.expiresAtSeconds > world.elapsedSeconds,
  )
}

export type WorldDirectorDialoguePlaybackPhase = 'approaching' | 'speaking' | 'completed' | 'missed'
export type WorldDirectorDialoguePlaybackOutcome = 'played' | 'missed' | 'timed-out' | 'paused' | 'aborted'
export type WorldDirectorEventPlaybackPhase = WorldDirectorDialoguePlaybackPhase | 'acting'

export const getWorldDirectorPlaybackOutcomeDetail = (
  outcome: WorldDirectorDialoguePlaybackOutcome,
) => outcome === 'played'
  ? 'PLAYED'
  : outcome === 'missed'
    ? 'PLAYBACK_MISSED'
    : outcome === 'timed-out'
      ? 'PLAYBACK_TIMEOUT'
      : outcome === 'paused'
        ? 'PLAYBACK_PAUSED'
        : 'PLAYBACK_STOPPED'

export const getWorldDirectorDialoguePlaybackPhase = ({
  world,
  event,
  entityIds,
  dialogueWasVisible,
}: {
  world: WorldState
  event: Extract<WorldDirectorEvent, { type: 'dialogue' }>
  entityIds: ReadonlySet<string>
  dialogueWasVisible: boolean
}): WorldDirectorDialoguePlaybackPhase => {
  if (isWorldDirectorDialogueVisible(world, event.speakerId, event.text)) return 'speaking'
  if (!isWorldDirectorPlaybackSettled(world, entityIds)) return 'approaching'
  return dialogueWasVisible ? 'completed' : 'missed'
}

export const waitForWorldDirectorDialoguePlayback = async ({
  getWorld,
  event,
  entityIds,
  signal,
  timeoutMs,
  finishWhenVisible = () => false,
  onPhaseChange,
  pollIntervalMs = 100,
  now = () => performance.now(),
  sleep = (delayMs: number) => new Promise<void>((resolve) => setTimeout(resolve, delayMs)),
}: {
  getWorld: () => WorldState
  event: Extract<WorldDirectorEvent, { type: 'dialogue' }>
  entityIds: ReadonlySet<string>
  signal: AbortSignal
  timeoutMs: number
  finishWhenVisible?: () => boolean
  onPhaseChange?: (phase: WorldDirectorDialoguePlaybackPhase) => void
  pollIntervalMs?: number
  now?: () => number
  sleep?: (delayMs: number) => Promise<void>
}): Promise<WorldDirectorDialoguePlaybackOutcome> => {
  const deadline = now() + timeoutMs
  let dialogueWasVisible = false
  let previousPhase: WorldDirectorDialoguePlaybackPhase | undefined

  while (true) {
    if (signal.aborted) return 'aborted'
    const world = getWorld()
    const phase = getWorldDirectorDialoguePlaybackPhase({
      world,
      event,
      entityIds,
      dialogueWasVisible,
    })
    if (phase !== previousPhase) {
      previousPhase = phase
      onPhaseChange?.(phase)
    }
    if (phase === 'speaking') {
      dialogueWasVisible = true
      if (finishWhenVisible()) return 'played'
    } else if (phase === 'completed') {
      return 'played'
    } else if (phase === 'missed') {
      return 'missed'
    }
    if (world.paused) return 'paused'
    if (now() >= deadline) return 'timed-out'
    await sleep(pollIntervalMs)
  }
}

export const waitForWorldDirectorEventPlayback = async ({
  getWorld,
  event,
  entityIds,
  signal,
  timeoutMs,
  commandStartedAtSeconds = getWorld().elapsedSeconds,
  finishDialogueWhenVisible,
  onPhaseChange,
  pollIntervalMs = 100,
  now = () => performance.now(),
  sleep = (delayMs: number) => new Promise<void>((resolve) => setTimeout(resolve, delayMs)),
}: {
  getWorld: () => WorldState
  event: WorldDirectorEvent
  entityIds: ReadonlySet<string>
  signal: AbortSignal
  timeoutMs: number
  commandStartedAtSeconds?: number
  finishDialogueWhenVisible?: () => boolean
  onPhaseChange?: (phase: WorldDirectorEventPlaybackPhase) => void
  pollIntervalMs?: number
  now?: () => number
  sleep?: (delayMs: number) => Promise<void>
}): Promise<WorldDirectorDialoguePlaybackOutcome> => {
  if (event.type === 'dialogue') {
    return waitForWorldDirectorDialoguePlayback({
      getWorld,
      event,
      entityIds,
      signal,
      timeoutMs,
      finishWhenVisible: finishDialogueWhenVisible,
      onPhaseChange,
      pollIntervalMs,
      now,
      sleep,
    })
  }
  if (event.type !== 'command' || !isFiniteDirectorCommand(event.command)) return 'played'

  const deadline = now() + timeoutMs
  let phaseReported = false
  while (true) {
    if (signal.aborted) return 'aborted'
    const world = getWorld()
    if (isWorldDirectorPlaybackSettled(world, entityIds)) {
      onPhaseChange?.('completed')
      return event.type === 'command' && !isWorldDirectorCommandConfirmed(world, event, commandStartedAtSeconds)
        ? 'missed'
        : 'played'
    }
    if (!phaseReported) {
      phaseReported = true
      onPhaseChange?.('acting')
    }
    if (world.paused) return 'paused'
    if (now() >= deadline) return 'timed-out'
    await sleep(pollIntervalMs)
  }
}

export type WorldDirectorEventPlaybackResult = ReturnType<typeof applyWorldDirectorPlaybackEvent> & {
  outcome?: WorldDirectorDialoguePlaybackOutcome
}

export const executeWorldDirectorPlaybackEvent = async ({
  getWorld,
  setWorld,
  event,
  simulationStarted,
  bricks,
  structures,
  signal,
  timeoutMs,
  finishDialogueWhenVisible,
  onPhaseChange,
  pollIntervalMs,
  now,
  sleep,
}: {
  getWorld: () => WorldState
  setWorld: (world: WorldState) => void
  event: WorldDirectorEvent
  simulationStarted: boolean
  bricks: PlacedBrick[]
  structures: BrickStructure[]
  signal: AbortSignal
  timeoutMs: number
  finishDialogueWhenVisible?: () => boolean
  onPhaseChange?: (phase: WorldDirectorEventPlaybackPhase) => void
  pollIntervalMs?: number
  now?: () => number
  sleep?: (delayMs: number) => Promise<void>
}): Promise<WorldDirectorEventPlaybackResult> => {
  const currentWorld = getWorld()
  const applied = applyWorldDirectorPlaybackEvent({
    world: currentWorld,
    event,
    simulationStarted,
    bricks,
    structures,
  })
  if (applied.world !== currentWorld) setWorld(applied.world)
  if (applied.status === 'rejected' || applied.entityIds.length === 0) return applied
  const outcome = await waitForWorldDirectorEventPlayback({
    getWorld,
    event,
    entityIds: new Set(applied.entityIds),
    signal,
    timeoutMs,
    commandStartedAtSeconds: currentWorld.elapsedSeconds,
    finishDialogueWhenVisible,
    onPhaseChange,
    pollIntervalMs,
    now,
    sleep,
  })
  return { ...applied, outcome }
}

export const isBlockingWorldDirectorPlaybackOutcome = (
  outcome: WorldDirectorDialoguePlaybackOutcome | undefined,
) => outcome !== undefined && outcome !== 'played'

export const isWorldDirectorPlaybackSettledIgnoringSpeech = (
  world: WorldState,
  entityIds: ReadonlySet<string>,
  ignoredSpeechEntityIds: ReadonlySet<string>,
) => {
  if (entityIds.size === 0) return true
  return world.entities
    .filter((entity) => entityIds.has(entity.id))
    .every((entity) => {
      const hasPendingCommand = (
        (entity.activeCommand && isFiniteDirectorCommand(entity.activeCommand))
        || entity.commandQueue.some(isFiniteDirectorCommand)
      )
      const isSpeaking = (
        !ignoredSpeechEntityIds.has(entity.id)
        && Boolean(entity.speech && entity.speech.expiresAtSeconds > world.elapsedSeconds)
      )
      return !hasPendingCommand && !isSpeaking
    })
}

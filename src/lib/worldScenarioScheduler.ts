import type { WorldScenarioRuntime, WorldState } from '../types/world'

export type WorldScenarioPerformanceKind = 'dialogue' | 'timeline' | 'ai'

export type WorldScenarioRuntimeStatus =
  | 'authoring'
  | 'paused'
  | 'queued'
  | 'dialogue'
  | 'timeline'
  | 'ai'
  | 'exploring'
  | 'completed'

export const getWorldScenarioPerformanceKind = (
  scenario: WorldScenarioRuntime,
): WorldScenarioPerformanceKind | undefined => {
  const tokens = scenario.graphState?.tokens
  if (!tokens?.length) return undefined
  if (tokens.some((token) => token.status === 'dialogue')) return 'dialogue'
  if (tokens.some((token) => token.status === 'delay')) return 'timeline'
  if (tokens.some((token) => token.status === 'ai')) return 'ai'
  return undefined
}

const earliestQueuedToken = (scenario: WorldScenarioRuntime) => {
  const queued = scenario.graphState?.tokens.filter((token) => token.status === 'queued') ?? []
  if (queued.length === 0) return undefined
  return queued.reduce((best, token) => (
    (token.queuedAtSeconds ?? token.activatedAtSeconds) < (best.queuedAtSeconds ?? best.activatedAtSeconds) ? token : best
  ))
}

export const getWorldScenarioRuntimeStatus = (
  scenario: WorldScenarioRuntime,
  authoring = false,
): WorldScenarioRuntimeStatus => {
  if (authoring) return 'authoring'
  if (scenario.enabled === false) return 'paused'
  if (scenario.haltedAtSeconds !== undefined) return 'completed'
  const performance = getWorldScenarioPerformanceKind(scenario)
  if (performance) return performance
  if (earliestQueuedToken(scenario)) return 'queued'
  return scenario.graphState?.ended ? 'completed' : 'exploring'
}

export const getWorldScenarioPlaybackLane = (world: Pick<WorldState, 'scenarios'>) => {
  const enabled = world.scenarios.filter((scenario) => scenario.enabled !== false && scenario.haltedAtSeconds === undefined)
  const owners = enabled
    .flatMap((scenario, index) => {
      const kind = getWorldScenarioPerformanceKind(scenario)
      return kind ? [{ scenarioId: scenario.id, title: scenario.title, kind, priority: scenario.priority ?? 0, index }] : []
    })
    .sort((left, right) => right.priority - left.priority || left.index - right.index)
  const queued = enabled
    .flatMap((scenario, index) => {
      const token = earliestQueuedToken(scenario)
      return token ? [{
        scenarioId: scenario.id,
        title: scenario.title,
        eventId: token.triggerEventId ?? token.id,
        queuedAtSeconds: token.queuedAtSeconds ?? token.activatedAtSeconds,
        priority: scenario.priority ?? 0,
        index,
      }] : []
    })
    .sort((left, right) => (
      left.queuedAtSeconds - right.queuedAtSeconds
      || right.priority - left.priority
      || left.index - right.index
    ))
  return {
    owner: owners[0],
    owners,
    queued,
  }
}

export const orderWorldScenariosForEvaluation = (
  scenarios: WorldScenarioRuntime[],
) => scenarios
  .map((scenario, index) => ({ scenario, index }))
  .sort((left, right) => {
    const leftOwnsLane = Boolean(getWorldScenarioPerformanceKind(left.scenario))
    const rightOwnsLane = Boolean(getWorldScenarioPerformanceKind(right.scenario))
    if (leftOwnsLane !== rightOwnsLane) return leftOwnsLane ? -1 : 1
    const leftToken = earliestQueuedToken(left.scenario)
    const rightToken = earliestQueuedToken(right.scenario)
    const leftQueuedAt = leftToken ? (leftToken.queuedAtSeconds ?? leftToken.activatedAtSeconds) : undefined
    const rightQueuedAt = rightToken ? (rightToken.queuedAtSeconds ?? rightToken.activatedAtSeconds) : undefined
    if (leftQueuedAt !== undefined || rightQueuedAt !== undefined) {
      if (leftQueuedAt === undefined) return 1
      if (rightQueuedAt === undefined) return -1
      if (leftQueuedAt !== rightQueuedAt) return leftQueuedAt - rightQueuedAt
    }
    return (right.scenario.priority ?? 0) - (left.scenario.priority ?? 0) || left.index - right.index
  })

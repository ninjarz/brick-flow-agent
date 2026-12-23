/**
 * What a storyline is waiting for right now: the wait nodes holding a token in a node graph.
 * Used by the objective badge, suggested story actions, the tavern AI and the director.
 */
import type {
  WorldScenarioAiConfig,
  WorldScenarioGraph,
  WorldScenarioRuntime,
  WorldScenarioTrigger,
  WorldState,
} from '../types/world'

export type WorldScenarioObjectiveChoice = {
  id: string
  label: string
  trigger: WorldScenarioTrigger
  primary: boolean
}

export type WorldScenarioObjective = {
  scenario: WorldScenarioRuntime
  /** Wait node id. */
  id: string
  title: string
  description: string
  ai?: WorldScenarioAiConfig
  choices: WorldScenarioObjectiveChoice[]
}

/** Objectives of one storyline, whether or not it is enabled. */
export const getScenarioObjectives = (scenario: WorldScenarioRuntime, includeDiscoveries = false): WorldScenarioObjective[] => {
  const { graph } = scenario
  const seen = new Set<string>()
  // Not started yet (e.g. the world is still paused): the first wait nodes after the start.
  const nodeIds = scenario.graphState
    ? scenario.graphState.tokens.filter((token) => token.status === 'waiting' || token.status === 'running').map((token) => token.nodeId)
    : firstWaitNodeIds(graph)
  return nodeIds.flatMap((nodeId): WorldScenarioObjective[] => {
    if (seen.has(nodeId)) return []
    const node = graph.nodes.find((candidate) => candidate.id === nodeId)
    if (node?.kind !== 'wait') return []
    seen.add(node.id)
    // The ambush is discovered on foot: neither a suggested action nor a
    // pending objective should reveal it. Match authored IDs rather than text
    // so older saved graphs keep the natural trigger and lose the button too.
    if (!includeDiscoveries && scenario.campaignId?.split('~', 1)[0] === 'xy-journey-west' && node.id === 'xy-s2-1'
      && node.cases.some(item => item.id === 'ambush' && item.trigger.eventType === 'area-enter'
        && item.trigger.targetId === 'xy-area-black-pine')) return []
    const title = node.title || scenario.title
    return [{
      scenario,
      id: node.id,
      title,
      description: node.description ?? '',
      choices: node.cases.map((item) => ({
        id: `${node.id}:${item.id}`,
        label: item.label ?? title,
        trigger: item.trigger,
        primary: true,
      })),
    }]
  })
}

/** Objectives of every enabled, running storyline in the world. */
export const getWorldScenarioObjectives = (world: Pick<WorldState, 'scenarios'>) => world.scenarios.flatMap((scenario) => (
  scenario.enabled === false || scenario.haltedAtSeconds !== undefined ? [] : getScenarioObjectives(scenario)
))

/** Actors named anywhere in a storyline's wait triggers, in order. */
export const scenarioTriggerActorIds = (scenario: WorldScenarioRuntime): string[] => (
  scenario.graph.nodes
    .flatMap((node) => node.kind === 'wait' ? node.cases.map((item) => item.trigger) : [])
    .flatMap((trigger) => trigger.actorId ? [trigger.actorId] : [])
)

/** Whether a storyline has run to its end. */
export const isScenarioFinished = (scenario: WorldScenarioRuntime) => Boolean(scenario.graphState?.ended)

/**
 * The outcome that ended a storyline, with the trigger that led to it:
 * the outcome node and the nearest wait case before it.
 */
export const scenarioOutcomeCause = (scenario: WorldScenarioRuntime): { title?: string; trigger?: WorldScenarioTrigger } | undefined => {
  if (!scenario.outcomeId) return undefined
  const { graph } = scenario
  const outcome = graph.nodes.find((node) => node.kind === 'outcome' && node.outcomeId === scenario.outcomeId)
  if (!outcome) return undefined
  const cause = nearestWaitCase(graph, outcome.id)
  return { title: outcome.title ?? cause?.label, trigger: cause?.trigger }
}

const nearestWaitCase = (graph: WorldScenarioGraph, nodeId: string) => {
  const seen = new Set<string>()
  let at = nodeId
  for (let step = 0; step < 64; step += 1) {
    const edge = graph.edges.find((candidate) => candidate.to === at && !seen.has(candidate.id))
    if (!edge) return undefined
    seen.add(edge.id)
    const source = graph.nodes.find((node) => node.id === edge.from.nodeId)
    if (!source) return undefined
    if (source.kind === 'wait') return source.cases.find((item) => item.id === edge.from.port)
    at = source.id
  }
  return undefined
}

/** Wait nodes a storyline reaches first from its start node(s), before any event. */
const firstWaitNodeIds = (graph: WorldScenarioGraph) => {
  const found: string[] = []
  const seen = new Set<string>()
  const queue = graph.nodes.filter((node) => node.kind === 'start').map((node) => node.id)
  while (queue.length > 0) {
    const id = queue.shift()!
    if (seen.has(id)) continue
    seen.add(id)
    const node = graph.nodes.find((candidate) => candidate.id === id)
    if (!node) continue
    if (node.kind === 'wait') {
      found.push(id)
      continue
    }
    queue.push(...graph.edges.filter((edge) => edge.from.nodeId === id).map((edge) => edge.to))
  }
  return found
}

/**
 * A trigger by wait node id (`idSuffix` matches the end of the id, so imported ids work).
 * Returns the case `caseId`, else the first case.
 */
export const findScenarioTrigger = (scenario: WorldScenarioRuntime, idSuffix: string, caseId?: string): WorldScenarioTrigger | undefined => {
  const node = scenario.graph.nodes.find((candidate) => candidate.kind === 'wait' && candidate.id.endsWith(idSuffix))
  if (node?.kind !== 'wait') return undefined
  return (caseId ? node.cases.find((item) => item.id === caseId) : node.cases[0])?.trigger
}

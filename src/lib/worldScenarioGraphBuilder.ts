/**
 * Builder for writing node graph storylines in code (scenario assets, tests).
 * docs/world_scenario_node_graph_design_zh.md ch. 14.
 *
 *   const g = scenarioGraph()
 *   const meet = g.wait('meet', { talk: talkTo('roland', 'envoy') })
 *   g.chain(g.start(), meet)
 *   g.chain(g.port(meet, 'talk'), g.say('say', [['envoy', '你来了。']]), g.act('hostile', setFaction('envoy', 'red')))
 *   const graph = g.build()
 *
 * Node ids are given explicitly (they are what `stage-status` conditions and saves refer to).
 * `build()` checks every connection and lays the graph out.
 */
import type {
  WorldScenarioAction,
  WorldScenarioAiConfig,
  WorldScenarioCondition,
  WorldScenarioConditionGroup,
  WorldScenarioDialogueLine,
  WorldScenarioGraph,
  WorldScenarioGraphEdge,
  WorldScenarioGraphNode,
  WorldScenarioTrigger,
} from '../types/world'
import { graphNodePorts } from './worldScenarioGraph'
import { layoutScenarioGraph } from './worldScenarioGraphAuthoring'
import { parallelizeScenarioActions } from './worldScenarioParallelActions'

/** A node id (connects from its `out` port) or a specific output port. */
export type GraphFrom = string | { node: string; port: string }

type Base = { title?: string; description?: string }
type CaseInput<T> = T | { label?: string; value: T }
/** Seconds default to a reading time; options can name a silent as well as a speaking listener. */
export type LineInput = [speakerId: string, text: string, timing?: number | { seconds?: number; listenerId?: string }] | WorldScenarioDialogueLine

const readingSeconds = (text: string) => Math.max(2, Math.min(10, Math.round(text.length / 6 * 2) / 2))
const isLabelled = <T,>(value: CaseInput<T>): value is { label?: string; value: T } => (
  typeof value === 'object' && value !== null && 'value' in value && Object.keys(value).every((key) => key === 'label' || key === 'value')
)

export const scenarioGraph = ({ parallelActions = true }: { parallelActions?: boolean } = {}) => {
  const nodes: WorldScenarioGraphNode[] = []
  const edges: WorldScenarioGraphEdge[] = []
  const actionLists: string[][] = []
  const add = (node: WorldScenarioGraphNode) => {
    if (nodes.some((existing) => existing.id === node.id)) throw new Error(`scenarioGraph: duplicate node id "${node.id}"`)
    nodes.push(node)
    return node.id
  }
  const fromRef = (from: GraphFrom) => typeof from === 'string' ? { nodeId: from, port: 'out' } : { nodeId: from.node, port: from.port }
  const lines = (id: string, input: LineInput[]): WorldScenarioDialogueLine[] => input.map((line, index) => {
    if (!Array.isArray(line)) return line
    const [speakerId, text, timing] = line
    const durationSeconds = (typeof timing === 'number' ? timing : timing?.seconds) ?? readingSeconds(text)
    return {
      id: `${id}-l${index + 1}`, speakerId, text, durationSeconds,
      ...(typeof timing === 'object' && timing.listenerId ? { listenerId: timing.listenerId } : {}),
    }
  })

  const builder = {
    start: (id = 'start') => add({ id, kind: 'start' }),
    /** Each case becomes an output port named after its key; the first case that matches wins. */
    wait: (id: string, cases: Record<string, CaseInput<WorldScenarioTrigger>>, options: Base & { timeoutSeconds?: number; cooldownSeconds?: number } = {}) => add({
      id,
      kind: 'wait',
      ...options,
      cases: Object.entries(cases).map(([caseId, input]) => isLabelled(input)
        ? { id: caseId, ...(input.label ? { label: input.label } : {}), trigger: input.value }
        : { id: caseId, trigger: input }),
    }),
    /** Checked top to bottom; plus an `else` port. A list of conditions means "all of them". */
    check: (id: string, cases: Record<string, CaseInput<WorldScenarioConditionGroup | WorldScenarioCondition[]>>, options: Base = {}) => add({
      id,
      kind: 'check',
      ...options,
      cases: Object.entries(cases).map(([caseId, input]) => {
        const labelled = isLabelled(input) ? input : { value: input }
        const value = labelled.value
        return {
          id: caseId,
          ...(labelled.label ? { label: labelled.label } : {}),
          conditions: Array.isArray(value) ? { mode: 'all' as const, conditions: value } : value,
        }
      }),
    }),
    say: (id: string, input: LineInput[], options: Base & {
      ai?: WorldScenarioAiConfig
      choices?: Array<{ id: string; label: string; aiGuidance?: string; lines?: LineInput[] }>
      fallbackChoiceId?: string
    } = {}) => add({
      id,
      kind: 'dialogue',
      ...(options.title ? { title: options.title } : {}),
      ...(options.description ? { description: options.description } : {}),
      lines: lines(id, input),
      ...(options.ai ? { ai: options.ai } : {}),
      ...(options.choices ? {
        choices: options.choices.map((choice) => ({
          id: choice.id,
          label: choice.label,
          ...(choice.aiGuidance ? { aiGuidance: choice.aiGuidance } : {}),
          ...(choice.lines ? { lines: lines(`${id}-${choice.id}`, choice.lines) } : {}),
        })),
      } : {}),
      ...(options.fallbackChoiceId ? { fallbackChoiceId: options.fallbackChoiceId } : {}),
    }),
    act: (id: string, action: WorldScenarioAction, options: Base = {}) => add({ id, kind: 'action', ...options, action }),
    /** Action IDs stay stable. At build time, independent peers branch and rejoin. */
    acts: (prefix: string, actions: WorldScenarioAction[]) => {
      const ids = actions.map((action, index) => add({ id: `${prefix}-${index + 1}`, kind: 'action', action }))
      for (let index = 1; index < ids.length; index += 1) builder.link(ids[index - 1], ids[index])
      actionLists.push(ids)
      return ids
    },
    delay: (id: string, seconds: number, options: Base = {}) => add({ id, kind: 'delay', ...options, seconds }),
    join: (id: string, mode: 'all' | 'any' = 'all', options: Base & { cancelOthers?: boolean } = {}) => add({ id, kind: 'join', mode, ...options }),
    outcome: (id: string, outcomeId: string, options: Base & { lock?: boolean; haltCampaign?: boolean; endStoryline?: boolean } = {}) => add({ id, kind: 'outcome', outcomeId, ...options }),
    port: (node: string, port: string) => ({ node, port }),
    /** Connects one port to one or more nodes (several targets run in parallel). */
    link: (from: GraphFrom, ...targets: string[]) => {
      for (const to of targets) edges.push({ id: `e${edges.length + 1}`, from: fromRef(from), to })
    },
    /**
     * Connects `from` → first → second → … through `out` ports. An `acts` result (an id list)
     * counts as one step. Returns the last node id, to continue the chain.
     */
    chain: (from: GraphFrom, ...steps: Array<string | string[]>) => {
      let at: GraphFrom = from
      for (const step of steps) {
        const [first, last] = Array.isArray(step) ? [step[0], step[step.length - 1]] : [step, step]
        builder.link(at, first)
        at = last
      }
      return typeof at === 'string' ? at : at.node
    },
    build: (): WorldScenarioGraph => {
      const byId = new Map(nodes.map((node) => [node.id, node]))
      for (const edge of edges) {
        const source = byId.get(edge.from.nodeId)
        if (!source) throw new Error(`scenarioGraph: connection from missing node "${edge.from.nodeId}"`)
        if (!graphNodePorts(source).includes(edge.from.port)) throw new Error(`scenarioGraph: node "${source.id}" has no port "${edge.from.port}"`)
        const target = byId.get(edge.to)
        if (!target) throw new Error(`scenarioGraph: connection to missing node "${edge.to}"`)
        if (target.kind === 'start') throw new Error(`scenarioGraph: "${edge.to}" is a start node and has no input`)
      }
      const authored = { nodes: nodes.map((node) => ({ ...node })), edges: edges.map((edge) => ({ ...edge, from: { ...edge.from } })) }
      const graph = parallelActions ? parallelizeScenarioActions(authored, actionLists) : authored
      const positions = layoutScenarioGraph(graph)
      return { ...graph, nodes: graph.nodes.map((node) => ({ ...node, position: positions[node.id] })) }
    },
  }
  return builder
}

// Short helpers for the most common triggers, conditions and actions.
export const talkTo = (actorId: string, targetId: string, extra: Partial<WorldScenarioTrigger> = {}): WorldScenarioTrigger => ({ eventType: 'interaction', actorId, targetId, ...extra })
export const defeated = (targetId: string, extra: Partial<WorldScenarioTrigger> = {}): WorldScenarioTrigger => ({ eventType: 'defeated', targetId, ...extra })
export const downed = (targetId: string, extra: Partial<WorldScenarioTrigger> = {}): WorldScenarioTrigger => ({ eventType: 'downed', targetId, ...extra })
export const enters = (actorId: string, areaId: string, extra: Partial<WorldScenarioTrigger> = {}): WorldScenarioTrigger => ({ eventType: 'area-enter', actorId, targetId: areaId, ...extra })
export const leaves = (actorId: string, areaId: string, extra: Partial<WorldScenarioTrigger> = {}): WorldScenarioTrigger => ({ eventType: 'area-exit', actorId, targetId: areaId, ...extra })
export const healthBelow = (targetId: string, threshold: number, extra: Partial<WorldScenarioTrigger> = {}): WorldScenarioTrigger => ({ eventType: 'health-threshold', targetId, threshold, ...extra })
export const afterSeconds = (delaySeconds: number): WorldScenarioTrigger => ({ eventType: 'stage-timer', delaySeconds })
/** Times a node of this storyline has passed a token (for loops with a limit). */
export const passedAtLeast = (scenarioId: string, nodeId: string, runs: number): WorldScenarioCondition => ({ type: 'stage-status', scenarioId, stageId: nodeId, minRuns: runs })
export const hasClue = (entityId: string, clueId: string): WorldScenarioCondition => ({ type: 'clue', entityId, clueId })
export const setFaction = (entityId: string, factionId: string, delaySeconds?: number): WorldScenarioAction => ({ type: 'set-faction', entityId, factionId, ...(delaySeconds ? { delaySeconds } : {}) })
export const show = (target: Extract<WorldScenarioAction, { type: 'set-visibility' }>['target'], delaySeconds?: number): WorldScenarioAction => ({ type: 'set-visibility', target, visible: true, ...(delaySeconds ? { delaySeconds } : {}) })
export const hide = (target: Extract<WorldScenarioAction, { type: 'set-visibility' }>['target'], delaySeconds?: number): WorldScenarioAction => ({ type: 'set-visibility', target, visible: false, ...(delaySeconds ? { delaySeconds } : {}) })
export const healthRatio = (entityId: string, value: number, delaySeconds?: number): WorldScenarioAction => ({ type: 'set-health', entityId, mode: 'set-ratio', value, ...(delaySeconds ? { delaySeconds } : {}) })
export const story = (title: string, body: string, delaySeconds?: number): WorldScenarioAction => ({ type: 'add-story', title, body, ...(delaySeconds ? { delaySeconds } : {}) })

/**
 * Save-file parsing for node graph storylines (docs/world_scenario_node_graph_design_zh.md, G3).
 *
 * Saved data is untrusted: every node, edge and token is checked, unknown or broken parts are
 * dropped, and numbers are clamped. Graphs generated from stages (`fromStages`) are not kept:
 * they are rebuilt from the stages when the storyline runs again.
 *
 * Trigger / action / condition / dialogue parsing is passed in by `worldStateStorage` so the
 * graph uses exactly the same rules as stages.
 */
import type {
  WorldScenarioAction,
  WorldScenarioAiConfig,
  WorldScenarioConditionGroup,
  WorldScenarioDialogueLine,
  WorldScenarioGraph,
  WorldScenarioGraphEdge,
  WorldScenarioGraphNode,
  WorldScenarioGraphState,
  WorldScenarioGraphToken,
  WorldScenarioTrigger,
} from '../types/world'
import { graphNodePorts } from './worldScenarioGraph'

export const maxStoredGraphNodes = 2_000
export const maxStoredGraphEdges = 4_000
const maxStoredTokens = 200

export type ScenarioGraphParsers = {
  isTrigger: (value: unknown) => value is Record<string, unknown>
  trigger: (value: Record<string, unknown>) => WorldScenarioTrigger
  conditions: (value: unknown) => WorldScenarioConditionGroup | undefined
  /** Returns the parsed action, or nothing when it is unknown or broken. */
  action: (value: unknown) => WorldScenarioAction[]
  lines: (value: unknown) => WorldScenarioDialogueLine[] | undefined
  ai: (value: unknown) => WorldScenarioAiConfig | undefined
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const idOf = (value: unknown, max = 180) => typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
const optionalSeconds = (value: unknown, key: string, max = 3_600) => (
  isFiniteNumber(value) && value >= 0 ? { [key]: Math.min(max, value) } : {}
)

const parseNode = (value: unknown, parsers: ScenarioGraphParsers): WorldScenarioGraphNode | undefined => {
  if (!isRecord(value)) return undefined
  const id = idOf(value.id)
  if (!id) return undefined
  const base = {
    id,
    ...(typeof value.title === 'string' && value.title.trim() ? { title: value.title.trim().slice(0, 200) } : {}),
    ...(typeof value.description === 'string' && value.description.trim() ? { description: value.description.trim().slice(0, 1_000) } : {}),
    ...(isRecord(value.position) && isFiniteNumber(value.position.x) && isFiniteNumber(value.position.y)
      ? { position: { x: Math.round(value.position.x), y: Math.round(value.position.y) } }
      : {}),
  }
  const uniqueCases = <T extends { id: string }>(items: T[]) => {
    const seen = new Set<string>()
    return items.filter((item) => !seen.has(item.id) && Boolean(seen.add(item.id)))
  }
  switch (value.kind) {
    case 'start':
      return { ...base, kind: 'start' }
    case 'wait': {
      const cases = uniqueCases((Array.isArray(value.cases) ? value.cases : []).slice(0, 24).flatMap((item) => {
        const caseId = isRecord(item) ? idOf(item.id, 120) : undefined
        if (!caseId || caseId === 'timeout' || !isRecord(item) || !parsers.isTrigger(item.trigger)) return []
        return [{
          id: caseId,
          ...(typeof item.label === 'string' && item.label.trim() ? { label: item.label.trim().slice(0, 120) } : {}),
          trigger: parsers.trigger(item.trigger),
        }]
      }))
      return {
        ...base,
        kind: 'wait',
        cases,
        ...optionalSeconds(value.timeoutSeconds, 'timeoutSeconds'),
        ...optionalSeconds(value.cooldownSeconds, 'cooldownSeconds'),
      }
    }
    case 'check': {
      const cases = uniqueCases((Array.isArray(value.cases) ? value.cases : []).slice(0, 24).flatMap((item) => {
        const caseId = isRecord(item) ? idOf(item.id, 120) : undefined
        if (!caseId || caseId === 'else' || !isRecord(item) || !isRecord(item.conditions)) return []
        const raw = item.conditions
        if ((raw.mode !== 'all' && raw.mode !== 'any') || !Array.isArray(raw.conditions)) return []
        // An empty group is legal (always true for "all"); the shared parser treats it as "none".
        const conditions = parsers.conditions(raw) ?? { mode: raw.mode, conditions: [], ...(raw.negate === true ? { negate: true } : {}) }
        return [{
          id: caseId,
          ...(typeof item.label === 'string' && item.label.trim() ? { label: item.label.trim().slice(0, 120) } : {}),
          conditions,
        }]
      }))
      return { ...base, kind: 'check', cases }
    }
    case 'dialogue': {
      const lines = (parsers.lines(value.lines) ?? []).slice(0, 40)
      const ai = parsers.ai(value.ai)
      const choices = uniqueCases((Array.isArray(value.choices) ? value.choices : []).slice(0, 12).flatMap((choice) => {
        const choiceId = isRecord(choice) ? idOf(choice.id, 120) : undefined
        if (!choiceId || choiceId === 'out' || !isRecord(choice) || typeof choice.label !== 'string') return []
        const choiceLines = parsers.lines(choice.lines)
        return [{
          id: choiceId,
          label: choice.label.trim().slice(0, 120),
          ...(typeof choice.aiGuidance === 'string' && choice.aiGuidance.trim() ? { aiGuidance: choice.aiGuidance.trim().slice(0, 1_000) } : {}),
          ...(choiceLines?.length ? { lines: choiceLines.slice(0, 40) } : {}),
        }]
      }))
      const fallbackChoiceId = idOf(value.fallbackChoiceId, 120)
      return {
        ...base,
        kind: 'dialogue',
        lines,
        ...(ai ? { ai } : {}),
        ...(choices.length ? { choices } : {}),
        ...(fallbackChoiceId ? { fallbackChoiceId } : {}),
      }
    }
    case 'action': {
      const [action] = parsers.action(value.action)
      if (action) return { ...base, kind: 'action', action }
      // Unknown or broken action: keep the node as a pass-through so the flow stays connected.
      const delay = isRecord(value.action) && isFiniteNumber(value.action.delaySeconds) ? clamp(value.action.delaySeconds, 0, 120) : 0
      return { ...base, kind: 'delay', seconds: delay }
    }
    case 'delay':
      return { ...base, kind: 'delay', seconds: isFiniteNumber(value.seconds) ? clamp(value.seconds, 0, 3_600) : 0 }
    case 'join':
      return {
        ...base,
        kind: 'join',
        mode: value.mode === 'any' ? 'any' : 'all',
        ...(value.cancelOthers === true ? { cancelOthers: true } : {}),
      }
    case 'outcome': {
      const outcomeId = idOf(value.outcomeId, 160)
      if (!outcomeId) return undefined
      return {
        ...base,
        kind: 'outcome',
        outcomeId,
        ...(typeof value.lock === 'boolean' ? { lock: value.lock } : {}),
        ...(value.haltCampaign === true ? { haltCampaign: true } : {}),
        ...(typeof value.endStoryline === 'boolean' ? { endStoryline: value.endStoryline } : {}),
      }
    }
    default:
      return undefined
  }
}

export const parseStoredScenarioGraph = (value: unknown, parsers: ScenarioGraphParsers): WorldScenarioGraph | undefined => {
  if (!isRecord(value) || value.fromStages === true || !Array.isArray(value.nodes)) return undefined
  const nodes: WorldScenarioGraphNode[] = []
  const nodeIds = new Set<string>()
  for (const raw of value.nodes.slice(0, maxStoredGraphNodes)) {
    const node = parseNode(raw, parsers)
    if (!node || nodeIds.has(node.id)) continue
    nodeIds.add(node.id)
    nodes.push(node)
  }
  if (nodes.length === 0) return undefined
  const portsById = new Map(nodes.map((node) => [node.id, new Set(graphNodePorts(node))]))
  const edges: WorldScenarioGraphEdge[] = []
  const edgeIds = new Set<string>()
  for (const raw of (Array.isArray(value.edges) ? value.edges : []).slice(0, maxStoredGraphEdges)) {
    if (!isRecord(raw) || !isRecord(raw.from)) continue
    const id = idOf(raw.id)
    const fromNodeId = idOf(raw.from.nodeId)
    const port = idOf(raw.from.port, 120)
    const to = idOf(raw.to)
    if (!id || !fromNodeId || !port || !to || edgeIds.has(id)) continue
    // Edges must start at an existing port and end at an existing node.
    if (!portsById.get(fromNodeId)?.has(port) || !nodeIds.has(to)) continue
    edgeIds.add(id)
    edges.push({ id, from: { nodeId: fromNodeId, port }, to })
  }
  return { nodes, edges }
}

const tokenStatuses = new Set<WorldScenarioGraphToken['status']>(['running', 'waiting', 'queued', 'dialogue', 'delay', 'ai'])

export const parseStoredScenarioGraphState = (
  value: unknown,
  graph: WorldScenarioGraph,
  parsers: Pick<ScenarioGraphParsers, 'lines'>,
): WorldScenarioGraphState | undefined => {
  if (!isRecord(value)) return undefined
  const nodeIds = new Set(graph.nodes.map((node) => node.id))
  const tokenIds = new Set<string>()
  const tokens = (Array.isArray(value.tokens) ? value.tokens : []).slice(0, maxStoredTokens).flatMap((raw): WorldScenarioGraphToken[] => {
    if (!isRecord(raw)) return []
    const id = idOf(raw.id)
    const nodeId = idOf(raw.nodeId)
    const status = raw.status as WorldScenarioGraphToken['status']
    if (!id || tokenIds.has(id) || !nodeId || !nodeIds.has(nodeId) || !tokenStatuses.has(status) || !isFiniteNumber(raw.activatedAtSeconds)) return []
    tokenIds.add(id)
    const strings = Object.fromEntries((['afterEventId', 'triggerEventId', 'fromNodeId', 'choiceId', 'queuedCaseId'] as const)
      .flatMap((key) => idOf(raw[key]) ? [[key, idOf(raw[key])!]] : []))
    const times = Object.fromEntries((['readyAtSeconds', 'queuedAtSeconds', 'requestedAtSeconds'] as const)
      .flatMap((key) => isFiniteNumber(raw[key]) ? [[key, Math.max(0, raw[key] as number)]] : []))
    const aiLines = parsers.lines(raw.aiLines)?.slice(0, 6)
    return [{
      id,
      nodeId,
      status,
      activatedAtSeconds: Math.max(0, raw.activatedAtSeconds),
      ...strings,
      ...times,
      ...(isRecord(raw.dialogue) && isFiniteNumber(raw.dialogue.lineIndex) && isFiniteNumber(raw.dialogue.lineEndsAtSeconds)
        ? { dialogue: { lineIndex: Math.max(0, Math.floor(raw.dialogue.lineIndex)), lineEndsAtSeconds: Math.max(0, raw.dialogue.lineEndsAtSeconds) } }
        : {}),
      ...(raw.aiResolved === true ? { aiResolved: true } : {}),
      ...(aiLines?.length ? { aiLines } : {}),
      ...(raw.lane === true ? { lane: true } : {}),
    }]
  })
  const perNode = <T,>(record: unknown, parse: (item: unknown) => T | undefined) => Object.fromEntries(
    Object.entries(isRecord(record) ? record : {}).flatMap(([nodeId, item]) => {
      const parsed = nodeIds.has(nodeId) ? parse(item) : undefined
      return parsed === undefined ? [] : [[nodeId, parsed]]
    }),
  ) as Record<string, T>
  const maxSeq = tokens.reduce((max, token) => {
    const match = /(\d+)$/.exec(token.id)
    return match ? Math.max(max, Number(match[1])) : max
  }, 0)
  return {
    tokens,
    nodeRunCounts: perNode(value.nodeRunCounts, (item) => isFiniteNumber(item) && item >= 0 ? Math.floor(item) : undefined),
    nodeLastFiredAt: perNode(value.nodeLastFiredAt, (item) => isFiniteNumber(item) && item >= 0 ? item : undefined),
    joinArrivals: perNode(value.joinArrivals, (item) => Array.isArray(item)
      ? item.filter((id): id is string => typeof id === 'string').slice(0, 64)
      : undefined),
    consumedEventIds: (Array.isArray(value.consumedEventIds) ? value.consumedEventIds : [])
      .filter((id): id is string => typeof id === 'string')
      .slice(-500),
    nextTokenSeq: Math.max(maxSeq, isFiniteNumber(value.nextTokenSeq) ? Math.max(0, Math.floor(value.nextTokenSeq)) : 0),
    ...(value.ended === true ? { ended: true } : {}),
  }
}

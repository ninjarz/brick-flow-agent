/**
 * Pure editing operations for node graph storylines (docs/world_scenario_node_graph_design_zh.md, G4).
 * The editor components only call these; every function returns a new graph / scenario.
 */
import type {
  WorldScenarioGraph,
  WorldScenarioGraphEdge,
  WorldScenarioGraphNode,
  WorldScenarioRuntime,
  WorldState,
} from '../types/world'
import { graphNodePorts } from './worldScenarioGraph'

export type GraphNodeKind = WorldScenarioGraphNode['kind']
export type GraphPortRef = { nodeId: string; port: string }

/** Palette order. */
export const graphNodeKinds: GraphNodeKind[] = ['wait', 'check', 'dialogue', 'action', 'delay', 'join', 'outcome', 'start']

export const graphNodeKindLabel = (kind: GraphNodeKind, zh: boolean) => ({
  start: zh ? '开始' : 'Start',
  wait: zh ? '等待' : 'Wait',
  check: zh ? '判断' : 'Check',
  dialogue: zh ? '对话' : 'Dialogue',
  action: zh ? '动作' : 'Action',
  delay: zh ? '延迟' : 'Delay',
  join: zh ? '汇合' : 'Join',
  outcome: zh ? '结局' : 'Outcome',
}[kind])

export const authoredScenarioGraph = (scenario: Pick<WorldScenarioRuntime, 'graph'> | undefined) => scenario?.graph

const uniqueId = (prefix: string, used: Set<string>) => {
  for (let index = 1; ; index += 1) {
    const id = `${prefix}-${index}`
    if (!used.has(id)) return id
  }
}

/** Next free case / choice id on a node (ids are scoped to the node). */
export const nextGraphCaseId = (node: WorldScenarioGraphNode) => {
  const used = new Set([
    ...(node.kind === 'wait' || node.kind === 'check' ? node.cases.map((item) => item.id) : []),
    ...(node.kind === 'dialogue' ? (node.choices ?? []).map((choice) => choice.id) : []),
  ])
  for (let index = 1; ; index += 1) {
    if (!used.has(`c${index}`)) return `c${index}`
  }
}

export type GraphNodeDefaults = { zh: boolean; entityIds: string[] }

export const createGraphNode = (
  kind: GraphNodeKind,
  graph: WorldScenarioGraph,
  defaults: GraphNodeDefaults,
  position?: { x: number; y: number },
): WorldScenarioGraphNode => {
  const id = uniqueId(kind, new Set(graph.nodes.map((node) => node.id)))
  const [first, second] = defaults.entityIds
  const { zh } = defaults
  const base = { id, ...(position ? { position: { x: Math.round(position.x), y: Math.round(position.y) } } : {}) }
  switch (kind) {
    case 'start': return { ...base, kind }
    case 'wait':
      return { ...base, kind, cases: [{ id: 'c1', trigger: { eventType: 'interaction', ...(first ? { actorId: first } : {}), ...(second ? { targetId: second } : {}) } }] }
    case 'check':
      return { ...base, kind, cases: [{ id: 'c1', conditions: { mode: 'all', conditions: [] } }] }
    case 'dialogue':
      return {
        ...base,
        kind,
        lines: first ? [{ id: `${id}-l1`, speakerId: second ?? first, text: zh ? '输入台词……' : 'Enter a line…', durationSeconds: 3 }] : [],
      }
    case 'action':
      return {
        ...base,
        kind,
        action: first
          ? { type: 'set-faction', entityId: first, factionId: 'red' }
          : { type: 'add-story', title: zh ? '剧情段落' : 'Passage', body: '' },
      }
    case 'delay': return { ...base, kind, seconds: 3 }
    case 'join': return { ...base, kind, mode: 'all' }
    case 'outcome': {
      const used = new Set(graph.nodes.flatMap((node) => node.kind === 'outcome' ? [node.outcomeId] : []))
      return { ...base, kind, outcomeId: uniqueId('ending', used) }
    }
  }
}

const nextEdgeId = (graph: WorldScenarioGraph) => uniqueId('e', new Set(graph.edges.map((edge) => edge.id)))

/** Whether `from` → `to` may be connected (existing port, target has an input, no duplicate). */
export const canConnectGraph = (graph: WorldScenarioGraph, from: GraphPortRef, to: string) => {
  const source = graph.nodes.find((node) => node.id === from.nodeId)
  const target = graph.nodes.find((node) => node.id === to)
  if (!source || !target || target.kind === 'start') return false
  if (!graphNodePorts(source).includes(from.port)) return false
  return !graph.edges.some((edge) => edge.from.nodeId === from.nodeId && edge.from.port === from.port && edge.to === to)
}

/** Adds a connection. A port may connect to several nodes (parallel paths). */
export const connectGraph = (graph: WorldScenarioGraph, from: GraphPortRef, to: string): WorldScenarioGraph => (
  canConnectGraph(graph, from, to)
    ? { ...graph, edges: [...graph.edges, { id: nextEdgeId(graph), from: { ...from }, to }] }
    : graph
)

export const disconnectGraphEdge = (graph: WorldScenarioGraph, edgeId: string): WorldScenarioGraph => ({
  ...graph,
  edges: graph.edges.filter((edge) => edge.id !== edgeId),
})

/** Adds a node, optionally connected from a port. */
export const addGraphNode = (graph: WorldScenarioGraph, node: WorldScenarioGraphNode, from?: GraphPortRef): WorldScenarioGraph => {
  const withNode = { ...graph, nodes: [...graph.nodes, node] }
  return from ? connectGraph(withNode, from, node.id) : withNode
}

export const deleteGraphNodes = (graph: WorldScenarioGraph, nodeIds: string[]): WorldScenarioGraph => {
  const removed = new Set(nodeIds)
  return {
    ...graph,
    nodes: graph.nodes.filter((node) => !removed.has(node.id)),
    edges: graph.edges.filter((edge) => !removed.has(edge.from.nodeId) && !removed.has(edge.to)),
  }
}

/** Replaces a node; connections from ports that no longer exist (a removed case) are dropped. */
export const replaceGraphNode = (graph: WorldScenarioGraph, node: WorldScenarioGraphNode): WorldScenarioGraph => {
  const ports = new Set(graphNodePorts(node))
  return {
    ...graph,
    nodes: graph.nodes.map((candidate) => candidate.id === node.id ? node : candidate),
    edges: graph.edges.filter((edge) => edge.from.nodeId !== node.id || ports.has(edge.from.port)),
  }
}

export const duplicateGraphNode = (graph: WorldScenarioGraph, nodeId: string): { graph: WorldScenarioGraph; nodeId?: string } => {
  const source = graph.nodes.find((node) => node.id === nodeId)
  if (!source) return { graph }
  const id = uniqueId(source.kind, new Set(graph.nodes.map((node) => node.id)))
  const copy = structuredClone(source) as WorldScenarioGraphNode
  copy.id = id
  if (source.position) copy.position = { x: source.position.x + 40, y: source.position.y + 40 }
  if (copy.kind === 'dialogue') copy.lines = copy.lines.map((line, index) => ({ ...line, id: `${id}-l${index + 1}` }))
  return { graph: { ...graph, nodes: [...graph.nodes, copy] }, nodeId: id }
}

export const moveGraphNodes = (graph: WorldScenarioGraph, positions: Record<string, { x: number; y: number }>): WorldScenarioGraph => ({
  ...graph,
  nodes: graph.nodes.map((node) => positions[node.id] ? { ...node, position: { x: Math.round(positions[node.id].x), y: Math.round(positions[node.id].y) } } : node),
})

// ---------------------------------------------------------------------------
// Node geometry (shared by the canvas, the layout and hit testing)

export const graphNodeWidth = 216
export const graphCompactNodeWidth = 188
export const graphNodeHeaderHeight = 28
export const graphNodeRowHeight = 22

export const isCompactGraphNode = (node: WorldScenarioGraphNode) => (
  node.kind === 'start' || node.kind === 'action' || node.kind === 'delay' || node.kind === 'join'
)

/** Ports drawn on the node: an outcome that ends the storyline has none. */
export const visibleGraphPorts = (node: WorldScenarioGraphNode) => (
  node.kind === 'outcome' && node.endStoryline !== false ? [] : graphNodePorts(node)
)

export type GraphNodeGeometry = {
  width: number
  height: number
  inputY: number
  /** Body rows from the top of the node; a row with `port` has an output port on its right. */
  rows: Array<{ y: number; port?: string }>
}

export const graphNodeGeometry = (node: WorldScenarioGraphNode): GraphNodeGeometry => {
  const width = isCompactGraphNode(node) ? graphCompactNodeWidth : graphNodeWidth
  const ports = visibleGraphPorts(node)
  const rows: GraphNodeGeometry['rows'] = []
  const row = (port?: string) => {
    rows.push({ y: graphNodeHeaderHeight + rows.length * graphNodeRowHeight + graphNodeRowHeight / 2, ...(port ? { port } : {}) })
  }
  if (node.kind === 'start') {
    row('out')
  } else if (isCompactGraphNode(node)) {
    row('out')
  } else if (node.kind === 'wait' || node.kind === 'check') {
    for (const port of ports) row(port)
    if (ports.length === 0) row()
  } else {
    // Dialogue / outcome: a summary row, then one row per port.
    row()
    for (const port of ports) row(port)
  }
  return {
    width,
    height: graphNodeHeaderHeight + rows.length * graphNodeRowHeight + 8,
    inputY: graphNodeHeaderHeight / 2,
    rows,
  }
}

// ---------------------------------------------------------------------------
// Auto layout: layers from left to right by longest path from the start; loop-back edges ignored.

/** Only uninterrupted action runs may fold. Forks, joins, loops and cross-line
 * endpoints remain legible. A pure cycle has no head and is never folded. */
export function compactActionChains(graph: WorldScenarioGraph, anchors: ReadonlySet<string>) {
  const nodes = new Map(graph.nodes.map(node => [node.id, node]))
  const incoming = new Map<string, number>()
  const outgoing = new Map<string, WorldScenarioGraphEdge[]>()
  for (const edge of graph.edges) {
    if (!nodes.has(edge.from.nodeId) || !nodes.has(edge.to)) continue
    incoming.set(edge.to, (incoming.get(edge.to) ?? 0) + 1)
    const list = outgoing.get(edge.from.nodeId) ?? []
    list.push(edge)
    outgoing.set(edge.from.nodeId, list)
  }
  const eligible = (id: string) => nodes.get(id)?.kind === 'action' && !anchors.has(id)
    && (incoming.get(id) ?? 0) <= 1 && (outgoing.get(id)?.length ?? 0) <= 1
  const next = new Map<string, string>(), tails = new Set<string>()
  for (const [id, [edge]] of outgoing) {
    if (edge.from.port !== 'out' || edge.to === id || !eligible(id) || !eligible(edge.to)) continue
    next.set(id, edge.to)
    tails.add(edge.to)
  }
  const chains: string[][] = []
  for (const head of next.keys()) {
    if (tails.has(head)) continue
    const chain = [head]
    let id = head
    while (next.has(id)) { id = next.get(id)!; chain.push(id) }
    chains.push(chain)
  }
  return chains
}

export const layoutScenarioGraph = (graph: WorldScenarioGraph, crossAnchors?: ReadonlySet<string>): Record<string, { x: number; y: number }> => {
  const ids = graph.nodes.map((node) => node.id)
  const known = new Set(ids)
  const outgoing = new Map<string, string[]>()
  for (const edge of graph.edges) {
    if (!known.has(edge.from.nodeId) || !known.has(edge.to)) continue
    outgoing.set(edge.from.nodeId, [...(outgoing.get(edge.from.nodeId) ?? []), edge.to])
  }
  // DFS from the start nodes to find loop-back edges.
  const backEdges = new Set<string>()
  const state = new Map<string, 'open' | 'done'>()
  const roots = [
    ...graph.nodes.filter((node) => node.kind === 'start').map((node) => node.id),
    ...ids,
  ]
  for (const root of roots) {
    if (state.has(root)) continue
    const stack: Array<{ id: string; next: number }> = [{ id: root, next: 0 }]
    state.set(root, 'open')
    while (stack.length > 0) {
      const top = stack[stack.length - 1]
      const targets = outgoing.get(top.id) ?? []
      if (top.next >= targets.length) {
        state.set(top.id, 'done')
        stack.pop()
        continue
      }
      const target = targets[top.next++]
      const seen = state.get(target)
      if (seen === 'open') backEdges.add(`${top.id}>${target}`)
      else if (!seen) {
        state.set(target, 'open')
        stack.push({ id: target, next: 0 })
      }
    }
  }
  const chains = crossAnchors ? compactActionChains(graph, crossAnchors) : []
  const membersByHead = new Map(chains.map(chain => [chain[0], chain]))
  const folded = new Set(chains.flatMap(chain => chain.slice(1)))
  // Longest-path layers over the forward edges (Kahn).
  const indegree = new Map(ids.map((id) => [id, 0]))
  for (const [from, targets] of outgoing) {
    for (const to of targets) if (!backEdges.has(`${from}>${to}`)) indegree.set(to, (indegree.get(to) ?? 0) + 1)
  }
  const layer = new Map(ids.map((id) => [id, 0]))
  const queue = ids.filter((id) => indegree.get(id) === 0)
  const order: string[] = []
  while (queue.length > 0) {
    const id = queue.shift()!
    order.push(id)
    for (const to of outgoing.get(id) ?? []) {
      if (backEdges.has(`${id}>${to}`)) continue
      layer.set(to, Math.max(layer.get(to) ?? 0, (layer.get(id) ?? 0) + (folded.has(to) ? 0 : 1)))
      indegree.set(to, (indegree.get(to) ?? 1) - 1)
      if (indegree.get(to) === 0) queue.push(to)
    }
  }
  for (const id of ids) if (!order.includes(id)) order.push(id)
  // Rows: in each layer, sort by the average row of the parents (one barycentre pass).
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]))
  const parents = new Map<string, string[]>()
  for (const [from, targets] of outgoing) {
    for (const to of targets) if (!backEdges.has(`${from}>${to}`)) parents.set(to, [...(parents.get(to) ?? []), from])
  }
  const columns = new Map<number, string[]>()
  for (const id of order) {
    if (folded.has(id)) continue
    const column = layer.get(id) ?? 0
    columns.set(column, [...(columns.get(column) ?? []), id])
  }
  const positions: Record<string, { x: number; y: number }> = {}
  const centre = new Map<string, number>()
  const gapX = 72
  const gapY = 26
  for (const column of [...columns.keys()].sort((left, right) => left - right)) {
    const members = columns.get(column)!
    const score = (id: string) => {
      const list = (parents.get(id) ?? []).filter((parent) => centre.has(parent))
      return list.length ? list.reduce((sum, parent) => sum + centre.get(parent)!, 0) / list.length : Number.POSITIVE_INFINITY
    }
    const sorted = members.map((id, index) => ({ id, index, score: score(id) }))
      .sort((left, right) => left.score - right.score || left.index - right.index)
    let cursor = 40
    for (const { id: head } of sorted) for (const id of membersByHead.get(head) ?? [head]) {
      const geometry = graphNodeGeometry(nodeById.get(id)!)
      positions[id] = { x: 40 + column * (graphNodeWidth + gapX), y: cursor }
      centre.set(id, cursor + geometry.height / 2)
      cursor += geometry.height + gapY
    }
  }
  return positions
}

/** Positions for every node: stored ones, laid out for the rest. */
export const resolveGraphPositions = (graph: WorldScenarioGraph): Record<string, { x: number; y: number }> => {
  const missing = graph.nodes.some((node) => !node.position)
  const layout = missing ? layoutScenarioGraph(graph) : {}
  return Object.fromEntries(graph.nodes.map((node) => [node.id, node.position ?? layout[node.id] ?? { x: 40, y: 40 }]))
}

// ---------------------------------------------------------------------------
// Storylines

export const createWorldScenarioGraphFlow = (
  scenarios: WorldScenarioRuntime[],
  entityIds: string[],
  existingEventIds: string[],
  locale: 'zh-CN' | 'en-US',
): WorldScenarioRuntime => {
  const zh = locale === 'zh-CN'
  const used = new Set(scenarios.map((scenario) => scenario.id))
  let id = 'story-graph'
  for (let index = 2; used.has(id); index += 1) id = `story-graph-${index}`
  const empty: WorldScenarioGraph = { nodes: [], edges: [] }
  const start = createGraphNode('start', empty, { zh, entityIds })
  const wait = { ...createGraphNode('wait', { nodes: [start], edges: [] }, { zh, entityIds }), title: zh ? '第一个事件' : 'First event' }
  let graph: WorldScenarioGraph = addGraphNode({ nodes: [start], edges: [] }, wait, { nodeId: start.id, port: 'out' })
  graph = moveGraphNodes(graph, layoutScenarioGraph(graph))
  return {
    id,
    assetId: 'authored-flow',
    title: zh ? '未命名剧情线' : 'Untitled storyline',
    description: zh ? '用节点图编排的剧情线。' : 'A storyline authored as a node graph.',
    enabled: false,
    castEntityIds: entityIds,
    processedEventIds: existingEventIds.slice(-500),
    claimedEventIds: [],
    authoringVersion: 4,
    graph,
  }
}

/** Clean run state for a graph storyline (restart / duplicate). */
export const resetGraphRunState = (scenario: WorldScenarioRuntime, existingEventIds: string[]): WorldScenarioRuntime => ({
  ...scenario,
  graphState: undefined,
  processedEventIds: existingEventIds.slice(-500),
  claimedEventIds: [],
  outcomeId: undefined,
  outcomeLocked: undefined,
  haltedAtSeconds: undefined,
  haltReason: undefined,
  disarmedThresholds: undefined,
})

/** Playtest: one token on the chosen node; events that already happened do not count. */
export const startGraphAtNode = (scenario: WorldScenarioRuntime, nodeId: string, world: Pick<WorldState, 'events' | 'elapsedSeconds'>): WorldScenarioRuntime | undefined => {
  if (!scenario.graph.nodes.some((node) => node.id === nodeId)) return undefined
  const eventIds = world.events.map((event) => event.id).slice(-500)
  return {
    ...resetGraphRunState(scenario, eventIds),
    enabled: true,
    graphState: {
      tokens: [{ id: 'token-1', nodeId, status: 'running', activatedAtSeconds: world.elapsedSeconds, ...(eventIds.length ? { afterEventId: eventIds[eventIds.length - 1] } : {}) }],
      nodeRunCounts: {},
      nodeLastFiredAt: {},
      joinArrivals: {},
      consumedEventIds: eventIds,
      nextTokenSeq: 1,
    },
  }
}

/** Edges leaving a node, grouped by port. */
export const graphEdgesByPort = (graph: WorldScenarioGraph, nodeId: string) => {
  const map = new Map<string, WorldScenarioGraphEdge[]>()
  for (const edge of graph.edges) {
    if (edge.from.nodeId !== nodeId) continue
    map.set(edge.from.port, [...(map.get(edge.from.port) ?? []), edge])
  }
  return map
}

/** The port a new node should hang from: the first unconnected port of the selected node. */
export const suggestGraphPort = (graph: WorldScenarioGraph, nodeId: string | undefined): GraphPortRef | undefined => {
  const node = nodeId ? graph.nodes.find((candidate) => candidate.id === nodeId) : undefined
  if (!node) return undefined
  const ports = visibleGraphPorts(node)
  if (ports.length === 0) return undefined
  const used = graphEdgesByPort(graph, node.id)
  return { nodeId: node.id, port: ports.find((port) => !used.has(port)) ?? ports[0] }
}

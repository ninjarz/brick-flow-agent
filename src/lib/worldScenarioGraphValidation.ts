/**
 * Structure rules for node graph storylines (docs/world_scenario_node_graph_design_zh.md ch. 6).
 * Reference checks (entities, structures, areas, clues, protected targets) stay in
 * `validateWorldScenario`, which runs them on every node.
 */
import type { WorldScenarioGraph, WorldScenarioGraphNode } from '../types/world'
import { graphNodePorts } from './worldScenarioGraph'

export type GraphStructureIssueCode =
  | 'graph-start-count'
  | 'duplicate-node-id'
  | 'duplicate-case-id'
  | 'graph-missing-node'
  | 'graph-missing-port'
  | 'graph-unreachable-node'
  | 'graph-instant-cycle'
  | 'graph-single-input-join'
  | 'graph-empty-wait'
  | 'graph-check-without-else'
  | 'graph-outcome-continues'

export type GraphStructureIssue = {
  code: GraphStructureIssueCode | 'command-after-hide'
  severity: 'error' | 'warning'
  nodeId?: string
  referenceId?: string
}

/** Nodes that can hold a token across steps; a loop must pass through one of them. */
export const graphNodeHoldsToken = (node: WorldScenarioGraphNode) => (
  node.kind === 'wait'
  || node.kind === 'dialogue'
  || (node.kind === 'delay' && node.seconds > 0)
  || (node.kind === 'action' && (node.action.delaySeconds ?? 0) > 0)
)

export const validateScenarioGraphStructure = (graph: WorldScenarioGraph): GraphStructureIssue[] => {
  const issues: GraphStructureIssue[] = []
  const starts = graph.nodes.filter((node) => node.kind === 'start')
  if (starts.length !== 1) {
    issues.push({ code: 'graph-start-count', severity: 'error', referenceId: String(starts.length) })
  }

  const nodeById = new Map<string, WorldScenarioGraphNode>()
  for (const node of graph.nodes) {
    if (nodeById.has(node.id)) issues.push({ code: 'duplicate-node-id', severity: 'error', nodeId: node.id, referenceId: node.id })
    else nodeById.set(node.id, node)
    const caseIds = node.kind === 'wait' || node.kind === 'check'
      ? node.cases.map((item) => item.id)
      : node.kind === 'dialogue' ? (node.choices ?? []).map((choice) => choice.id) : []
    const seen = new Set<string>()
    for (const caseId of caseIds) {
      if (seen.has(caseId)) issues.push({ code: 'duplicate-case-id', severity: 'error', nodeId: node.id, referenceId: caseId })
      seen.add(caseId)
    }
  }

  const outgoing = new Map<string, string[]>()
  const incomingSources = new Map<string, Set<string>>()
  for (const edge of graph.edges) {
    const from = nodeById.get(edge.from.nodeId)
    if (!from) {
      issues.push({ code: 'graph-missing-node', severity: 'error', nodeId: edge.from.nodeId, referenceId: edge.from.nodeId })
      continue
    }
    if (!nodeById.has(edge.to)) {
      issues.push({ code: 'graph-missing-node', severity: 'error', nodeId: from.id, referenceId: edge.to })
      continue
    }
    if (!graphNodePorts(from).includes(edge.from.port)) {
      issues.push({ code: 'graph-missing-port', severity: 'error', nodeId: from.id, referenceId: edge.from.port })
      continue
    }
    outgoing.set(from.id, [...(outgoing.get(from.id) ?? []), edge.to])
    const sources = incomingSources.get(edge.to) ?? new Set<string>()
    sources.add(from.id)
    incomingSources.set(edge.to, sources)
  }

  // Unreachable from the start node(s).
  const reachable = new Set<string>()
  const queue = starts.map((node) => node.id)
  while (queue.length > 0) {
    const id = queue.shift()!
    if (reachable.has(id)) continue
    reachable.add(id)
    queue.push(...(outgoing.get(id) ?? []))
  }
  if (starts.length > 0) {
    for (const node of nodeById.values()) {
      if (!reachable.has(node.id)) issues.push({ code: 'graph-unreachable-node', severity: 'warning', nodeId: node.id })
    }
  }

  // Loops made only of instant nodes would spin inside one step (Tarjan SCC on the instant subgraph).
  const instant = [...nodeById.values()].filter((node) => !graphNodeHoldsToken(node)).map((node) => node.id)
  const instantSet = new Set(instant)
  const index = new Map<string, number>()
  const low = new Map<string, number>()
  const stack: string[] = []
  const onStack = new Set<string>()
  let counter = 0
  const cyclic = new Set<string>()
  const strongConnect = (id: string) => {
    index.set(id, counter)
    low.set(id, counter)
    counter += 1
    stack.push(id)
    onStack.add(id)
    for (const next of outgoing.get(id) ?? []) {
      if (!instantSet.has(next)) continue
      if (!index.has(next)) {
        strongConnect(next)
        low.set(id, Math.min(low.get(id)!, low.get(next)!))
      } else if (onStack.has(next)) {
        low.set(id, Math.min(low.get(id)!, index.get(next)!))
      }
    }
    if (low.get(id) !== index.get(id)) return
    const component: string[] = []
    let member: string
    do {
      member = stack.pop()!
      onStack.delete(member)
      component.push(member)
    } while (member !== id)
    const selfLoop = component.length === 1 && (outgoing.get(id) ?? []).includes(id)
    if (component.length > 1 || selfLoop) for (const nodeId of component) cyclic.add(nodeId)
  }
  for (const id of instant) if (!index.has(id)) strongConnect(id)
  for (const nodeId of cyclic) issues.push({ code: 'graph-instant-cycle', severity: 'error', nodeId })

  for (const node of nodeById.values()) {
    const ports = new Set(graph.edges.filter((edge) => edge.from.nodeId === node.id).map((edge) => edge.from.port))
    if (node.kind === 'join' && (incomingSources.get(node.id)?.size ?? 0) < 2) {
      issues.push({ code: 'graph-single-input-join', severity: 'warning', nodeId: node.id })
    }
    if (node.kind === 'wait' && node.cases.length === 0) {
      issues.push({ code: 'graph-empty-wait', severity: 'error', nodeId: node.id })
    }
    if (node.kind === 'check' && !ports.has('else')) {
      issues.push({ code: 'graph-check-without-else', severity: 'warning', nodeId: node.id })
    }
    if (node.kind === 'outcome' && node.endStoryline !== false && ports.size > 0) {
      issues.push({ code: 'graph-outcome-continues', severity: 'warning', nodeId: node.id })
    }
  }
  // R6 along action chains: a command to an entity hidden by an earlier action node on the same
  // path (through action and delay nodes only) is always rejected.
  const flagged = new Set<string>()
  for (const node of nodeById.values()) {
    if (node.kind !== 'action' || node.action.type !== 'set-visibility' || node.action.visible || node.action.target.kind !== 'entity') continue
    const hiddenId = node.action.target.id
    const seen = new Set<string>([node.id])
    const queue = [...(outgoing.get(node.id) ?? [])]
    while (queue.length > 0) {
      const id = queue.shift()!
      if (seen.has(id)) continue
      seen.add(id)
      const next = nodeById.get(id)
      if (!next || (next.kind !== 'action' && next.kind !== 'delay')) continue
      if (next.kind === 'action') {
        const action = next.action
        if (action.type === 'set-visibility' && action.target.kind === 'entity' && action.target.id === hiddenId && action.visible) continue
        if (action.type === 'issue-command') {
          const target = 'target' in action.command ? action.command.target : undefined
          if ((action.entityId === hiddenId || (target?.kind === 'entity' && target.id === hiddenId)) && !flagged.has(`${next.id}:${hiddenId}`)) {
            flagged.add(`${next.id}:${hiddenId}`)
            issues.push({ code: 'command-after-hide', severity: 'warning', nodeId: next.id, referenceId: hiddenId })
          }
        }
      }
      queue.push(...(outgoing.get(id) ?? []))
    }
  }
  return issues
}

import type { WorldScenarioGraphToken, WorldScenarioRuntime } from '../types/world'

export type ScenarioTraceStatus = 'active' | 'waiting' | 'completed' | 'skipped' | 'unreachable' | 'pending'

const priority: Record<WorldScenarioGraphToken['status'], number> = {
  dialogue: 0, ai: 1, delay: 2, running: 3, queued: 4, waiting: 5,
}

/** Read-only projection of a single storyline. Never evaluate triggers against the
 * present world: even a false condition can become true later in the same run. */
export const scenarioTrace = (
  { graph, graphState: state, haltedAtSeconds, enabled }: Pick<WorldScenarioRuntime, 'graph' | 'graphState' | 'haltedAtSeconds' | 'enabled'>,
) => {
  const byId = new Map<string, ScenarioTraceStatus>()
  const currentIds: string[] = []
  const nodes = new Map(graph.nodes.map(node => [node.id, node]))
  const ended = haltedAtSeconds !== undefined || state?.ended
  const tokens = ended ? [] : [...(state?.tokens ?? [])].sort((a, b) => priority[a.status] - priority[b.status])
  for (const token of tokens) {
    if (!nodes.has(token.nodeId) || byId.has(token.nodeId)) continue
    byId.set(token.nodeId, enabled === false || token.status === 'waiting' || token.status === 'queued' ? 'waiting' : 'active')
    currentIds.push(token.nodeId)
  }
  const fired = (id: string) => (state?.nodeRunCounts?.[id] ?? 0) > 0 || typeof state?.nodeLastFiredAt?.[id] === 'number'
  for (const id of nodes.keys()) {
    if (!byId.has(id) && fired(id)) byId.set(id, 'completed')
  }
  // No authoritative frontier yet (including uninitialized/legacy saves).
  if (!ended && (!currentIds.length || tokens.some(token => !nodes.has(token.nodeId)))) {
    for (const id of nodes.keys()) if (!byId.has(id)) byId.set(id, 'pending')
    return { byId, currentIds }
  }

  const outgoing = new Map<string, string[]>()
  const incoming = new Map<string, Set<string>>()
  const missing = new Map<string, Set<string>>()
  for (const { from, to } of graph.edges) {
    const node = nodes.get(to)
    if (!node || !nodes.has(from.nodeId)) continue
    if (!incoming.has(to)) incoming.set(to, new Set())
    incoming.get(to)!.add(from.nodeId)
    if (node.kind === 'join' && node.mode === 'all') {
      if (!missing.has(to)) missing.set(to, new Set())
      missing.get(to)!.add(from.nodeId)
    }
    if (!outgoing.has(from.nodeId)) outgoing.set(from.nodeId, [])
    outgoing.get(from.nodeId)!.push(to)
  }
  // ALL consumes arriving tokens. Each distinct predecessor contributes once;
  // a stored arrival plus a future one may still unlock the shared continuation.
  for (const [id, sources] of missing) {
    for (const source of state?.joinArrivals?.[id] ?? []) sources.delete(source)
  }
  for (const token of tokens) if (token.fromNodeId) missing.get(token.nodeId)?.delete(token.fromNodeId)
  const future = new Set(currentIds)
  const queue = [...currentIds]
  for (const id of queue) {
    const node = nodes.get(id)!
    if (node.kind === 'outcome' && node.endStoryline !== false) continue
    for (const to of outgoing.get(id) ?? []) {
      const sources = missing.get(to)
      sources?.delete(id)
      if (sources?.size || future.has(to)) continue
      future.add(to)
      queue.push(to)
    }
  }

  // Trace only the untouched tails of resolved alternatives. A reachable merge,
  // loop back to the decision, or independent token always wins over a skip.
  const skipped = new Set<string>()
  const branches = graph.nodes.filter(node => fired(node.id) && !future.has(node.id) &&
    (node.kind === 'check' || (node.kind === 'wait' && (node.cases.length > 1 || node.timeoutSeconds !== undefined)) ||
      (node.kind === 'dialogue' && node.choices?.length))).map(node => node.id)
  const stoppedAt = new Set(state?.tokens.map(token => token.nodeId))
  for (const id of branches) {
    for (const to of outgoing.get(id) ?? []) {
      if (byId.has(to) || future.has(to) || skipped.has(to)) continue
      if (stoppedAt.has(to) || state?.joinArrivals?.[to]?.length) continue
      // A route shared with a cancelled or dead parallel path is not proof
      // of a skipped choice. Keep it simply unreachable.
      if ([...(incoming.get(to) ?? [])].some(source => source !== id && !skipped.has(source))) continue
      skipped.add(to)
      branches.push(to)
    }
  }
  for (const id of nodes.keys()) {
    if (!byId.has(id)) byId.set(id, future.has(id) ? 'pending' : skipped.has(id) ? 'skipped' : 'unreachable')
  }
  return { byId, currentIds }
}

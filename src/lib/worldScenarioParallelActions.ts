import type { WorldScenarioAction, WorldScenarioGraph, WorldScenarioGraphEdge } from '../types/world'

/** Only same-kind immediate writes with distinct subjects are eligible.
 * Changes to movement, dialogue, timers, controller/identity, truce, and
 * overlapping resources deliberately retain their authored dependencies. */
function parallelWrite(action: WorldScenarioAction) {
  if (action.delaySeconds !== undefined && action.delaySeconds !== 0) return undefined
  switch (action.type) {
    case 'join-party':
      // Formation order is observable. The fork always emits tokens in the
      // authored order; only peers joining the same unchanged leader qualify.
      return action.entityId !== action.leaderId
        ? { family: JSON.stringify([action.type, action.leaderId, action.partyName ?? '', action.status ?? 'active']), subject: action.entityId }
        : undefined
    case 'leave-party':
      return { family: action.type, subject: action.entityId }
    case 'set-faction':
      return action.ceasefire ? undefined
        : { family: JSON.stringify([action.type, action.factionId]), subject: action.entityId }
    case 'set-visibility':
      // Brick/structure writes may refer to overlapping portions of the
      // scene. Keep those author-controlled rather than inferring independence.
      return action.target.kind === 'entity'
        ? { family: JSON.stringify([action.type, action.visible]), subject: action.target.id }
        : undefined
    default:
      return undefined
  }
}

// Bounded fan-out leaves room for other transitions in the same game tick.
const maxParallelActions = 8

/**
 * Rewire straight g.acts() lists only. Do not infer independence from a
 * user's imported canvas, change action node IDs, or rewrite saved tokens.
 * Reuse the engine's existing fork + wait-for-all, with a single downstream
 * continuation. Keep the insertion order of every set of branch writes.
 */
export function parallelizeScenarioActions(input: WorldScenarioGraph, actionLists: readonly string[][]): WorldScenarioGraph {
  const nodes = [...input.nodes]
  let edges = [...input.edges]
  const byId = new Map(nodes.map(node => [node.id, node]))
  const allocated = new Set(byId.keys())
  const nextId = (first: string) => {
    const base = `${first.slice(0, 155)}-parallel-all`
    let id = base, suffix = 2
    while (allocated.has(id)) id = `${base}-${suffix++}`
    allocated.add(id)
    return id
  }
  let edgeSequence = edges.length + 1
  const toNode = (from: string, to: string): WorldScenarioGraphEdge => ({
    id: `e${edgeSequence++}`, from: { nodeId: from, port: 'out' }, to,
  })

  const fork = (ids: string[]) => {
    const group = new Set(ids)
    const incoming = ids.map(id => edges.filter(edge => edge.to === id))
    const outgoing = ids.map(id => edges.filter(edge => edge.from.nodeId === id))
    const ingress = incoming[0][0]
    const exits = outgoing[outgoing.length - 1]
    if (incoming.some(n => n.length !== 1) || !ingress || group.has(ingress.from.nodeId) ||
      exits.some(edge => group.has(edge.to))) return
    if (edges.filter(edge => edge.from.nodeId === ingress.from.nodeId && edge.from.port === ingress.from.port).length !== 1) return
    for (let i = 0; i + 1 < ids.length; i++) {
      if (outgoing[i].length !== 1 || outgoing[i][0] !== incoming[i + 1][0]) return
    }
    const join = nextId(ids[0])
    nodes.push({ id: join, kind: 'join', mode: 'all' })
    const interior = new Set(incoming.slice(1).map(([edge]) => edge))
    const after = new Set(exits)
    edges = edges.flatMap(edge => {
      if (edge === ingress) {
        return [edge, ...ids.slice(1).map(id => ({ ...toNode(edge.from.nodeId, id), from: { ...edge.from } }))]
      }
      if (interior.has(edge)) return []
      if (after.has(edge)) return [{ ...edge, from: { nodeId: join, port: 'out' } }]
      return [edge]
    })
    edges.push(...ids.map(id => toNode(id, join)))
  }

  for (const list of actionLists) {
    let ids: string[] = []
    let family: string | undefined
    let subjects = new Set<string>()
    const flush = () => {
      if (ids.length > 1) fork(ids)
      ids = []
      subjects = new Set()
      family = undefined
    }
    for (const id of list) {
      const node = byId.get(id)
      const write = node?.kind === 'action' ? parallelWrite(node.action) : undefined
      if (!write) { flush(); continue }
      if (family !== write.family || subjects.has(write.subject) || ids.length >= maxParallelActions) flush()
      family = write.family
      subjects.add(write.subject)
      ids.push(id)
    }
    flush()
  }

  return { ...input, nodes, edges }
}

import type { WorldEntity, WorldScenarioAction, WorldScenarioGraph, WorldScenarioRuntime } from '../types/world'

export const isJourneyWestAsset = (id: string) =>
  id === 'scenario-journey-west-flaming-mountain' || id === 'scenario-journey-west-long-road'

// Only recognize the original straight-through dialogue exits. An author
// replacing either leg of this hand-off owns both, not a partial upgrade.
function originalExit(graph: WorldScenarioGraph, prefix: string, id: string) {
  if (graph.nodes.some(n => n.id === id) || graph.edges.some(e => e.id === id)) return
  const exits = graph.edges.filter(e => e.from.nodeId === prefix + '-say')
  const edge = exits[0]
  if (exits.length !== 1 || edge.from.port !== 'out' || edge.to !== prefix + '-act-1') return
  return (action: WorldScenarioAction) => {
    graph.nodes.push({ kind: 'action', id, action })
    graph.edges.push({ id, from: { nodeId: id, port: 'out' }, to: edge.to })
    edge.to = id
  }
}

// Called on freshly parsed objects only. Saves contain the graph itself, not
// just progress, and imports remap every entity and campaign independently.
export function migrateJourneyWestExile(scenarios: WorldScenarioRuntime[], entities: WorldEntity[]) {
  for (const main of scenarios) {
    if (!isJourneyWestAsset(main.assetId) || main.authoringVersion !== 9 ||
      main.campaignId?.split('~')[0] !== 'xy-journey-west') continue
    const exile = originalExit(main.graph, 'xy-m6-banish', 'xy-m6-exile-truce')
    if (!exile) continue
    const recall = scenarios.find(s => s.campaignId === main.campaignId && s.assetId === main.assetId &&
      s.authoringVersion === 9 && s.graph.nodes.some(n => n.id === 'xy-s3-2-say'))
    if (!recall) continue
    const rejoin = originalExit(recall.graph, 'xy-s3-2', 'xy-s3-2-rejoin-blue')
    const leave = main.graph.nodes.find(n => n.id === 'xy-m6-banish-act-3')
    const takeOver = recall.graph.nodes.find(n => n.id === 'xy-s3-2-act-2')
    if (!rejoin || leave?.kind !== 'action' || leave.action.type !== 'leave-party' ||
      takeOver?.kind !== 'action' || takeOver.action.type !== 'set-controller' ||
      takeOver.action.controller !== 'player' || takeOver.action.entityId !== leave.action.entityId) continue
    const entityId = leave.action.entityId
    const actor = entities.find(e => e.id === entityId && e.autonomy.decisionKey === 'xy-wukong')
    if (!actor || actor.factionId !== 'blue') continue

    exile({ type: 'set-faction', entityId, factionId: 'neutral', ceasefire: true })
    rejoin({ type: 'set-faction', entityId, factionId: 'blue' })
    actor.autonomy.holdPositionWhenIdle = true

    if (!main.graphState?.nodeRunCounts[leave.id] || recall.graphState?.nodeRunCounts[takeOver.id] ||
      actor.partyId || actor.controller !== 'rule') continue
    actor.factionId = 'neutral'
    actor.combat.lastAttackerId = undefined
    if (actor.activeCommand?.type === 'attack' && actor.activeCommand.autonomous) {
      actor.activeCommand = undefined
      actor.combat.attackTargetId = undefined
      actor.behaviorState = 'idle'
    }
  }
}

import type { WorldScenarioCondition, WorldState } from '../types/world'
import { issueWorldEntityCommand } from './worldEntityCore'

// A catalogue save includes its graph and imported coordinates. Repair only
// the stock, pre-shrine-post hand-off already waiting with the real fan;
// never replay a dialogue, reset a token, or move an entity on deserialisation.
export function resumeJourneyWestShrineEscort(world: WorldState): WorldState {
  if (world.scenarioSource || world.scenarioAssetId !== 'scenario-journey-west-long-road') return world
  const main = world.scenarios.find(s => s.assetId === world.scenarioAssetId && s.authoringVersion === 9 &&
    s.campaignId?.split('~')[0] === 'xy-journey-west' && !s.outcomeId &&
    s.graphState?.tokens.some(t => t.nodeId === 'xy-m12' && t.status === 'waiting') &&
    !s.graph.nodes.some(n => n.id === 'xy-m7-wait-at-shrine') &&
    s.graph.edges.some(e => e.from.nodeId === 'xy-m7-check' && e.from.port === 'else' && e.to === 'xy-m8'))
  if (!main) return world
  const bull = world.scenarios.find(s => s.assetId === main.assetId && s.campaignId === main.campaignId &&
    s.authoringVersion === 9 && s.graphState?.tokens.some(t => t.nodeId === 'xy-s5-4' && t.status === 'waiting'))
  if (!bull) return world
  const exit = bull.graph.edges.find(e => e.from.nodeId === 'xy-s5-4' && e.from.port === 'ambush')
  const gate = bull.graph.nodes.find(n => n.id === 'xy-s5-3-clear-gate')
  const wait = bull.graph.nodes.find(n => n.id === 'xy-s5-4')
  const reserve = main.graph.nodes.find(n => n.id === 'xy-m2-hold-ridge')
  const rejoin = main.graph.nodes.find(n => n.id === 'xy-m2-rejoin')
  if (exit?.to !== 'xy-s5-4-disguise-1' || gate?.kind !== 'action' || gate.action.type !== 'issue-command' ||
    gate.action.command.type !== 'move' || gate.action.command.target.kind !== 'waypoint' ||
    wait?.kind !== 'wait' || reserve?.kind !== 'action' || reserve.action.type !== 'join-party' ||
    reserve.action.status !== 'reserve' || rejoin?.kind !== 'action' || rejoin.action.type !== 'join-party' ||
    rejoin.action.status === 'reserve' || rejoin.action.entityId !== gate.action.entityId) return world
  const trigger = wait.cases.find(c => c.id === 'ambush')?.trigger
  const monkId = gate.action.entityId
  const monk = world.entities.find(e => e.id === monkId && e.autonomy.decisionKey === 'xy-tang')
  if (!monk || monk.health <= 0 || monk.controller === 'player' ||
    !world.narrative.cluesByEntityId[monk.id]?.some(c => c.id === 'xy-clue-true-fan') ||
    !trigger?.targetId || trigger.eventType !== 'area-enter' || trigger.actorId !== rejoin.action.leaderId ||
    trigger.readyWhen || trigger.cancelWhen || !trigger.alternatives?.length || trigger.alternatives.some(t => t.eventType !== 'interaction' || !t.conditions) ||
    !world.parties.some(p => p.members.some(m => m.entityId === monk.id && m.status === 'active'))) return world
  // Preserve any deliberate player ordering of the monk. The stock healer
  // follows automatically; a manual move, queued cast, etc. is not ours.
  if (monk.commandQueue.length || (monk.activeCommand && !('autonomous' in monk.activeCommand && monk.activeCommand.autonomous))) return world
  // The old gate-clearing action already contains the real imported shrine
  // forecourt waypoint. Use the walking planner to regain a raised plate if
  // the crowd pushes him off the paved road; guard only after arrival.
  const anchor = /^point:([-\d.]+),([-\d.]+),([-\d.]+)$/.exec(gate.action.command.target.id)
  if (!anchor) return world
  const [x, y, z] = anchor.slice(1).map(Number)
  if (![x, y, z].every(Number.isFinite)) return world
  // At the horn gate a direct diagonal to the shrine cuts through the
  // beacon rocks. Follow the authored bronze-lamp lane out to its fork.
  const approach = monk.transform.z <= z - 5 && monk.transform.z >= z - 21 &&
    monk.transform.x >= x - 4 && monk.transform.x <= x + 10
  const targets = approach ? [
    ...(monk.transform.z < z - 7 ? [{ kind: 'waypoint' as const, id: `point:${x + 4},${y},${z - 6}` }] : []),
    { kind: 'waypoint' as const, id: `point:${x + 4},${y},${z}` },
    gate.action.command.target,
  ] : [gate.action.command.target]
  let walking = world
  for (const [i, target] of targets.entries()) {
    const walk = issueWorldEntityCommand(walking, monk.id, { type: 'move', target }, () => true, i ? 'append' : 'replace')
    if (!walk.ok) return world
    walking = walk.world
  }
  const result = issueWorldEntityCommand(walking, monk.id, { type: 'guard', target: gate.action.command.target }, () => true, 'append')
  if (!result.ok) return world
  const bothAtShrine: WorldScenarioCondition[] = [
    { type: 'in-area', entityId: trigger.actorId, areaId: trigger.targetId },
    { type: 'in-area', entityId: monk.id, areaId: trigger.targetId },
  ]
  trigger.readyWhen = { mode: 'all', conditions: bothAtShrine }
  trigger.cancelWhen = { mode: 'all', negate: true, conditions: [bothAtShrine[0]] }
  for (const t of trigger.alternatives) t.conditions = { ...t.conditions!, conditions: [...t.conditions!.conditions, ...bothAtShrine] }
  const id = 'xy-s5-4-rejoin-master'
  bull.graph.nodes.push({ id, kind: 'action', action: { ...rejoin.action } })
  bull.graph.edges.push({ id: id + '-out', from: { nodeId: id, port: 'out' }, to: exit.to })
  exit.to = id
  return result.world
}

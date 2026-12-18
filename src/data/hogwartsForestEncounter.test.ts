import { expect, it } from 'vitest'
import { issueWorldEntityCommand, parseStoredWorldState } from '../lib/worldEntity'
import { createScenarioGraphState } from '../lib/worldScenarioGraph'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { createHarryPotterScenario, HP_ENTITY_IDS as E } from './worldScenarioHarryPotter'
import type { WorldState } from '../types/world'

const engine = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false, suspendAutomaticControllers: true }

function encounter(locale: 'zh-CN' | 'en-US') {
  const asset = createHarryPotterScenario(locale)
  let id = 1
  const { world, plan } = startWorldScenario(asset, prefix => prefix + '-forest-' + id++)!
  const find = (key: string) => world.entities.find(e => e.autonomy.decisionKey === key)!
  const harry = find(E.harry), shadow = find(E.forestShadow), other = find(E.chessArcher)
  const grove = { ...shadow.transform }, yard = { ...find(E.hagrid).transform }
  const quest = world.scenarios.find(s => s.graph.nodes.some(n => n.id === 'hp-s6-2'))!
  // A checkpoint just after hearing Hagrid's request: preserve the imported
  // IDs and quest, isolate unrelated NPCs, and unmask its authored opponent.
  quest.graphState = createScenarioGraphState(quest.graph, 0)
  quest.graphState.tokens[0] = { ...quest.graphState.tokens[0], nodeId: 'hp-s6-2', status: 'waiting' }
  world.hiddenTargets = world.hiddenTargets.filter(t => t.id !== shadow.id && t.id !== other.id)
  const state = { ...world, paused: false, entities: [harry, shadow, other], scenarios: [quest] }
  return { state, plan, harry, shadow, other, grove, yard }
}

it('ignores a different shooter and an environmental knockout with a stale last attacker, including after reload', () => {
  const { state, plan, harry, shadow, other, yard } = encounter('zh-CN')
  harry.transform = { ...yard }
  harry.health = Math.floor(harry.maxHealth * .4)
  harry.combat.lastAttackerId = shadow.id
  // Deliver a real arrow from a different opponent. The native damage,
  // reduced health and story evaluation all happen in the same frame.
  state.pendingImpacts = [{
    id: 'archer-arrow-in-flight', actorId: other.id, target: { kind: 'entity', id: harry.id },
    projectileKind: 'arrow', damage: Math.ceil(harry.maxHealth * .2), impactAtSeconds: .01,
    impactPoint: { x: yard.x, y: yard.y + 2, z: yard.z },
  }]
  const step = (s: WorldState) => advanceWorldSimulationSteps({ ...s, paused: false }, plan, 1, engine)
  const loaded = parseStoredWorldState(JSON.parse(JSON.stringify(state)), plan.id)!
  const hit = step(loaded)
  expect(hit.events).toContainEqual(expect.objectContaining({ type: 'damage', actorId: other.id, targetId: harry.id }))
  expect(hit.scenarios[0].outcomeId).toBeUndefined()
  expect(hit.entities.find(e => e.id === harry.id)!.health).toBeLessThanOrEqual(harry.maxHealth * .3)

  // In rule-controlled play (watching another party member), landing after
  // a fall damages an actor but does not overwrite the old lastAttackerId.
  const falling = { ...hit, entities: hit.entities.map(e => e.id !== harry.id ? e : {
    ...e, controller: 'rule' as const, health: 2, transform: { ...e.transform, y: yard.y + .15 },
    physics: { vx: 0, vy: -18, vz: 0 }, combat: { ...e.combat, lastAttackerId: shadow.id },
  }) }
  let afterFall = step(falling)
  for (let i = 0; i < 10 && !afterFall.events.some(e => e.type === 'downed'); i++) afterFall = step(afterFall)
  expect(afterFall.events).toContainEqual(expect.objectContaining({ type: 'downed', actorId: shadow.id, targetId: harry.id }))
  expect(afterFall.scenarios[0].outcomeId).toBeUndefined()
  expect(afterFall.hiddenTargets).not.toContainEqual({ kind: 'entity', id: shadow.id })
  expect(afterFall.teleportCue).toBeUndefined()
})

it.each([['zh-CN', .36], ['en-US', .01]] as const)(
  'a real shadow melee hit rescues Harry, including a lethal hit (%s, pre-hit ratio %s)', (locale, ratio) => {
    const { state, plan, harry, shadow, grove, yard } = encounter(locale)
    // A chased encounter may end beyond the grove. Stage one paired checkpoint
    // there; the subsequent strike, injury, knockout and rescue are all native.
    const meeting = ratio < .1 ? yard : grove
    shadow.transform = { ...meeting }
    harry.transform = { ...meeting, x: meeting.x + 1.5 }
    if (ratio < .1) expect(Math.hypot(yard.x - grove.x, yard.z - grove.z)).toBeGreaterThan(10)
    harry.health = Math.max(1, Math.round(harry.maxHealth * ratio))
    const cmd = issueWorldEntityCommand(state, shadow.id, { type: 'attack', target: { kind: 'entity', id: harry.id } }, () => true, 'replace')
    expect(cmd.ok).toBe(true)
    let w = advanceWorldScenarios({ ...cmd.world, paused: false }, { plan, enableAi: false })
    for (let i = 0; i < 90 && !w.scenarios[0].outcomeId; i++) w = advanceWorldSimulationSteps(w, plan, 1, engine)
    expect(w.events).toContainEqual(expect.objectContaining({ type: 'damage', actorId: shadow.id, targetId: harry.id }))
    if (ratio < .1) expect(w.events).toContainEqual(expect.objectContaining({ type: 'downed', actorId: shadow.id, targetId: harry.id }))
    expect(w.scenarios[0].outcomeId).toBe('hp-forest-retreat')
    expect(w.entities.find(e => e.id === harry.id)!.health).toBe(Math.round(harry.maxHealth * .5))
    expect(w.teleportCue?.entityId).toBe(harry.id)
    expect(w.hiddenTargets).toContainEqual({ kind: 'entity', id: shadow.id })
  },
)

it('keeps the dark-parasite clue available by defeating the shadow without retreating', () => {
  const { state, plan, harry, shadow, grove } = encounter('en-US')
  harry.transform = { ...grove, x: grove.x + 4 }
  shadow.health = 1
  const issued = issueWorldEntityCommand(state, harry.id, { type: 'attack', target: { kind: 'entity', id: shadow.id } }, () => true, 'replace')
  expect(issued.ok).toBe(true)
  let w = { ...issued.world, paused: false }
  const loot = () => w.narrative.cluesByEntityId[harry.id]?.filter(c => c.id === 'hp-clue-dark-parasite') ?? []
  for (let i = 0; i < 150 && !loot().length; i++) w = advanceWorldSimulationSteps(w, plan, 1, engine)
  expect(w.events).toContainEqual(expect.objectContaining({ type: 'defeated', actorId: harry.id, targetId: shadow.id }))
  expect(loot()).toHaveLength(1)
  expect(w.scenarios[0].outcomeId).not.toBe('hp-forest-retreat')
  expect(w.teleportCue).toBeUndefined()
})

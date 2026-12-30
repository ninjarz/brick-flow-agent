import { expect, it } from 'vitest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import type { WorldEntity, WorldState } from '../types/world'
import { createEmptyWorldState, createWorldEntity, parseStoredWorldState } from './worldEntity'
import { stepWorldSimulation } from './worldSimulation'
import { chooseAutoAttack, chooseAutoHeal } from './worldSkillPolicy'
import { getCommandLocks } from './worldCommandPolicy'

const unit = (id: string, role: string, factionId: string, x: number, z: number) =>
  createWorldEntity(worldEntityDefinitionById.get(role)!, {
    id, factionId, controller: factionId === 'blue' ? 'rule' : 'player', transform: { x, z, rotationRadians: 0 },
  })
const world = (...entities: WorldEntity[]): WorldState => ({ ...createEmptyWorldState('skills'), entities })
const context = (w: WorldState) => ({
  world: w, now: 1, hidden: new Set<string>(), locks: getCommandLocks(w),
  nearby: () => w.entities, visible: () => true,
})
function firstCast(w: WorldState) {
  for (let n = 0; n < 40 && !w.events.some(e => e.type === 'attack' || e.type === 'heal'); n++) {
    w = stepWorldSimulation(w, [])
  }
  return w
}

it('uses one sweep in a crowd, preserves the deadline on load and respects player control', () => {
  const actor = unit('entity-892', 'monkey-king', 'blue', 0, 0)
  actor.autonomy.decisionKey = 'xy-wukong'
  const a = unit('a', 'archer', 'red', 0, 3)
  const b = unit('b', 'archer', 'red', 3, 0)
  const w = firstCast(world(actor, a, b))
  expect(w.entities.map(e => e.health)).toEqual([actor.health, a.health - 32, b.health - 32])
  const saved = parseStoredWorldState(w, 'skills')!
  expect(saved.entities[0].combat.autoSkillReadyAt?.staffSweep).toBeCloseTo(w.elapsedSeconds + 6)
  expect(chooseAutoAttack(saved.entities[0], a, context(saved))).toBeUndefined()
  expect(chooseAutoAttack({ ...actor, controller: 'player' }, a, context(w))).toBeUndefined()
  expect(chooseAutoAttack(actor, a, context(world(actor, a, { ...b, storylineId: 'elsewhere' })))).toBeUndefined()
})

it('reserves focused strikes for finishers and leaves a neutral bystander untouched', () => {
  const victim = { ...unit('a', 'archer', 'red', 0, 2.5), health: 20 }
  for (const role of ['knight','mage']) {
    const actor = unit(role, role, 'blue', 0, 0)
    const neutral = unit('b', 'archer', 'neutral', 2, 2.5)
    const w = firstCast(world(actor, victim, neutral))
    expect(w.entities[1].health).toBe(0)
    expect(w.entities[2].health).toBe(neutral.health)
    expect(w.entities[0].combat.autoSkillReadyAt?.[role === 'mage' ? 'bolt' : 'bash']).toBeGreaterThan(0)
    const regular = firstCast(world(actor, { ...victim, health: 80 }, neutral))
    expect(regular.entities[2].health).toBe(neutral.health)
  }
})

it('rechecks diplomatic relations for all arrows in flight', () => {
  const actor = unit('bow', 'archer', 'blue', 0, 0)
  const targets = [0, -2, 2].map(x => unit('target' + x, 'archer', 'red', x, 13))
  let w = firstCast(world(actor, ...targets))
  expect(w.pendingImpacts).toHaveLength(3)
  w = { ...w, factionRelations: [{ a: 'blue', b: 'red', relation: 'neutral' }] }
  for (let i = 0; i < 30 && w.pendingImpacts.length; i++) w = stepWorldSimulation(w, [])
  expect(w.pendingImpacts).toHaveLength(0)
  expect(w.entities.slice(1).map(e => e.health)).toEqual(targets.map(e => e.health))
})

it('coordinates group healing across allied factions, skipping claimed or deferred allies', () => {
  const healer = unit('p', 'priest', 'blue', 0, 0)
  const a = { ...unit('a', 'knight', 'blue', 0, 3), health: 50 }
  const b = { ...unit('b', 'knight', 'jade', 3, 0), health: 60 }
  const w = world(healer, a, b)
  w.factionRelations = [{ a: 'blue', b: 'jade', relation: 'allied' }]
  expect(chooseAutoHeal(healer, a, context(w), new Map([['b', 'treated']]))).toBeUndefined()
  const result = firstCast(w)
  expect(result.entities.slice(1).map(e => e.health)).toEqual([68, 78])
  expect(new Set(result.events.filter(e => e.type === 'heal').map(e => e.id)).size).toBe(2)
  const tang = { ...healer, id: 'xy-tang' }
  expect(chooseAutoHeal(tang, a, context(w), new Map())?.skill).toBe('mercy')
  expect(chooseAutoHeal(tang, { ...a, combat: { ...a.combat, deferSupportUntilSeconds: 9 } }, context(w), new Map())).toBeUndefined()
})

it('drops an autonomous pursuit when a recent attacker becomes neutral', () => {
  const fighter = unit('bajie', 'rake-warrior', 'blue', 0, 0)
  const target = unit('fan', 'fan-princess', 'neutral', 0, 2.5)
  fighter.combat.lastAttackerId = target.id
  fighter.combat.lastDamagedAtSeconds = 0
  fighter.activeCommand = { type: 'attack', autonomous: true, target: { kind: 'entity', id: target.id } }
  let state = world(fighter, target)
  for (let i = 0; i < 20; i++) state = stepWorldSimulation(state, [])
  expect(state.entities[0].activeCommand?.type).not.toBe('attack')
  expect(state.entities[1].health).toBe(target.health)
})

it('reserves volley for two visible flanks and favors a finishing shot', () => {
  const archer = unit('bow', 'archer', 'blue', 0, 0)
  const primary = unit('center', 'knight', 'red', 0, 6)
  const left = unit('left', 'knight', 'red', -.7, 5)
  const right = unit('right', 'knight', 'red', .7, 5)
  const weak = { ...unit('weak', 'knight', 'red', -1, 7), health: 1 }
  const c = context(world(archer, primary, left, right, weak))
  expect(chooseAutoAttack(archer, primary, c)?.targets).toEqual(['center', 'weak', 'right'])
  expect(chooseAutoAttack(archer, primary, { ...c, visible: (_, u) => u !== right })).toBeUndefined()
})

it('saves blessing when two scratches would waste the group cooldown', () => {
  const priest = unit('p', 'priest', 'blue', 0, 0)
  const a = unit('a', 'knight', 'blue', 0, 2)
  const b = unit('b', 'knight', 'blue', 2, 0)
  a.health = a.maxHealth - 1
  b.health = b.maxHealth - 1
  expect(chooseAutoHeal(priest, a, context(world(priest, a, b)), new Map())).toBeUndefined()
})

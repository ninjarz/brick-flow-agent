import { describe, expect, it } from 'vitest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { applyFirstPersonCombatHit } from './firstPersonCombatHit'
import { createEmptyWorldState, createWorldEntity } from './worldEntity'
import { canWorldLightningHit, getWorldLightningChain } from './worldSimulation'
import type { WorldState } from '../types/world'

const actor = (id: string, factionId: string, x: number) => ({
  ...createWorldEntity(worldEntityDefinitionById.get('knight')!, {
    id, factionId, transform: { x, y: 0, z: 0, rotationRadians: 0 },
  }), health: 50, maxHealth: 100,
})
const entities = [actor('bull','court',-2), actor('princess','jade',0), actor('guard','court',1), actor('wukong','pilgrim',.5)]
const world: WorldState = { ...createEmptyWorldState('manual'), entities,
  factionRelations: [{ a: 'court', b: 'jade', relation: 'allied' }, {a:'court', b:'pilgrim',relation:'hostile'}] }
const hit = {actorId:'bull',roleId:'knight', impact:{ x:0,y:0,z:0 },radius:3, damage:20,splashRatio:.5}
describe('first person uses the current scene diplomacy', () => {
  it('leaves allied actors unhurt at the center; closest eligible opponent takes full damage', () => {
    expect(applyFirstPersonCombatHit(world,hit).entities.map(e=>e.health)).toEqual([50,50,50,30])
    expect(applyFirstPersonCombatHit(world,{...hit,healAllies:true,canHealSelf:true,healAmount:8}).entities.map(e=>e.health)).toEqual([58,58,58,30])
  })
  it('checks current alliances at impact even if the ray selected a now-allied target', () => {
    expect(applyFirstPersonCombatHit(world,{...hit,lightningDamage:new Map([['princess',20]])})).toBe(world)
    expect(canWorldLightningHit(entities[0],entities[1],world)).toBe(false)
    expect(getWorldLightningChain(entities[0],entities[3],20,()=>entities,()=>true,undefined,undefined,world).map(s=>s.targetId)).toEqual(['wukong'])
  })
  it('does not make neutral characters immune to intentional direct attacks', () => {
    const neutral = {...entities[3],factionId:'neutral'}
    expect(canWorldLightningHit(entities[0],neutral,world)).toBe(true)
    expect(applyFirstPersonCombatHit({...world,entities:[entities[0],neutral]},hit).entities[1].health).toBe(30)
  })
})

describe('controlled priest', () => {
  const priest = { ...entities[0], definitionId: 'priest' }
  const fallen = { ...entities[1], health: 0, behaviorState: 'dead' as const }
  const scene = { ...world, entities: [priest, fallen, { ...entities[3], health: 0 }] }
  const cast = { ...hit, roleId: 'priest', damage: 0, reviveId: fallen.id }

  it('revives one allied target with the configured health, once', () => {
    const result = applyFirstPersonCombatHit(scene, cast)
    expect(result.entities[1]).toMatchObject({ health: 45, behaviorState: 'idle', commandQueue: [] })
    expect(result.entities[2].health).toBe(0)
    expect(applyFirstPersonCombatHit(result, cast)).toBe(result)
  })

  it('rejects hidden, distant and hostile targets', () => {
    const hidden: WorldState = { ...scene, hiddenTargets: [{ kind: 'entity', id: fallen.id }] }
    expect(applyFirstPersonCombatHit(hidden, cast)).toBe(hidden)
    const distant = { ...scene, entities: [priest, { ...fallen, transform: { ...fallen.transform, x: 20 } }] }
    expect(applyFirstPersonCombatHit(distant, { ...cast, impact: { ...cast.impact, x: 20 } })).toBe(distant)
    expect(applyFirstPersonCombatHit(scene, { ...cast, reviveId: 'wukong' })).toBe(scene)
  })

  it('keeps ordinary healing separate from revival', () => {
    const downed = { ...fallen, health: 1, combat: { ...fallen.combat, downedUntilSeconds: 20 } }
    const state = { ...world, entities: [priest, downed, entities[2], entities[3]] }
    const healed = applyFirstPersonCombatHit(state, { ...hit, damage: 0, healAllies: true })
    expect(healed.entities.map(e => e.health)).toEqual([50, 1, 60, 50])
    expect(applyFirstPersonCombatHit(healed, cast).entities[1].combat.downedUntilSeconds).toBeUndefined()
  })
})

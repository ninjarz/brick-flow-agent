import { describe, expect, it } from 'vitest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import type { WorldEntity, WorldState } from '../types/world'
import { createEmptyWorldState, createWorldEntity } from './worldEntity'
import { getWorldLightningChain, stepWorldSimulation } from './worldSimulation'
import { findBestEnemy } from './battleTarget'
import { canAutoRevive } from './worldSupportPolicy'

const unit = (id: string, factionId: string, x: number, z: number, def = 'knight'): WorldEntity => ({
  ...createWorldEntity(worldEntityDefinitionById.get(def)!, { id, factionId, transform: { x, y: 0, z, rotationRadians: 0 } }),
  controller: 'player',
})
const world = (...entities: WorldEntity[]): WorldState => ({
  ...createEmptyWorldState('diplomacy'),
  factions: [{ id: 'moyun', name: '摩云洞', color: '#623045' }],
  factionRelations: [{ a: 'moyun', b: 'blue', relation: 'hostile' }, { a: 'moyun', b: 'red', relation: 'allied' }],
  entities,
})
function run(w: WorldState, count = 10) {
  for (let i=0; i<count; i++) w = stepWorldSimulation(w, [], 0.1)
  return w
}
describe('authored combat diplomacy uses the live world', () => {
  it('Bull King quake still hits foes and neutral bystanders, but not Jade nor a distinct allied faction', () => {
    const bull = unit('bull','moyun',0,0,'bull-demon-king')
    bull.activeCommand = { type: 'attack', target: { kind: 'entity', id: 'enemy' } }
    const units = [bull, unit('enemy','blue',0,2.4), unit('jade','moyun',1.8,2.4), unit('ally','red',-1.6,2.5), unit('innkeeper','neutral',0,4.0)]
    const result = run(world(...units))
    for (const id of ['jade','ally']) {
      const after = result.entities.find(e=>e.id===id)!
      expect(after.health).toBe(after.maxHealth)
      expect(after.combat.knockdown).toBeUndefined()
    }
    for (const id of ['enemy','innkeeper']) expect(result.events.some(e=>e.type==='damage'&&e.actorId==='bull'&&e.targetId===id)).toBe(true)
  })
  it('a piercing attack skips a sworn ally standing immediately behind its target', () => {
    const pike = unit('pike', 'moyun', 0, 0, 'pikeman')
    pike.activeCommand = { type: 'attack', target: { kind: 'entity', id: 'enemy' } }
    const result = run(world(pike, unit('enemy', 'blue', 0, 2.5), unit('ally', 'red', 0, 4)), 8)
    expect(result.events.some(e => e.type === 'damage' && e.targetId === 'enemy')).toBe(true)
    expect(result.events.some(e => e.type === 'damage' && e.targetId === 'ally')).toBe(false)
  })
  it('a launched stone retains collateral damage but does not damage or launch a treaty ally', () => {
    const catapult = unit('thrower', 'moyun', 0, -13, 'catapult')
    const alias = unit('ally', 'red', 1.8, 0)
    alias.controller = 'rule'
    const w = world(catapult, unit('target', 'blue', 0, 0), alias, unit('bystander', 'neutral', -1.8, 0))
    w.pendingImpacts = [{ id:'shot', actorId:'thrower', target:{kind:'entity',id:'target'}, damage:45,
      projectileKind:'stone', impactPoint:{x:0,y:1,z:0}, impactAtSeconds:0.1 }]
    const result = stepWorldSimulation(w, [], 0.1, [], { suspendAutomaticControllers: true })
    expect(result.events.some(e => e.type === 'damage' && e.targetId === 'bystander')).toBe(true)
    const ally = result.entities.find(e=>e.id==='ally')!
    expect(ally.health).toBe(ally.maxHealth)
    expect(ally.physics?.tumbleUntilSeconds).toBeUndefined()
  })
  it('a stale command and remembered attacker cannot start an allied fight', () => {
    const bull = unit('a','moyun',0,0)
    bull.controller='rule'
    bull.activeCommand = { type:'attack', target:{kind:'entity',id:'ally'} }
    bull.combat = {...bull.combat, lastAttackerId:'ally', lastDamagedAtSeconds:0}
    const result = run(world(bull, unit('ally','red',0,2)), 30)
    expect(result.events.some(e=>e.type==='damage')).toBe(false)
  })
  it('auto-attacks the declared hostile but does not acquire unaffiliated nearby characters', () => {
    const a=unit('a','moyun',0,0); a.controller='rule'
    const result=run(world(a,unit('bystander','unaffiliated',1,0),unit('enemy','blue',0,2.4)), 30)
    expect(result.events.filter(e=>e.actorId==='a'&&e.type==='attack').map(e=>e.targetId)).toContain('enemy')
    expect(result.events.some(e=>e.actorId==='a'&&e.type==='attack'&&e.targetId==='bystander')).toBe(false)
  })
  it('chains skip allied units; support includes declared allies but not neutral strangers', () => {
    const caster=unit('a','moyun',0,0), enemy=unit('b','blue',1,1), ally=unit('c','red',2,1), bystander=unit('d','neutral',3,1)
    const w=world(caster,enemy,ally,bystander)
    expect(getWorldLightningChain(caster,enemy,20,()=>w.entities,()=>true,8,[1,0.5],w).map(e=>e.targetId)).toEqual(['b','d'])
    expect(canAutoRevive(caster,ally,0,w)).toBe(true)
    expect(canAutoRevive(caster,bystander,0,w)).toBe(false)
  })
})

describe('bounded cluster scoring', () => {
  it('evaluates a possible tie but skips a target that cannot win even with all jumps', () => {
    const mage = unit('mage', 'blue', 0, 0, 'mage')
    const close = unit('z', 'red', 3, 0)
    const tie = unit('a', 'red', 7, 0)
    const far = unit('far', 'red', 8, 0)
    close.autonomy.decisionKey = 'z'
    tie.autonomy.decisionKey = 'a'
    const candidates = [close, tie, far]
    const checked: string[] = []
    const selected = findBestEnemy({}, mage, candidates, new Map(), 0, undefined, undefined,
      undefined, candidate => {
        checked.push(candidate.id)
        return candidate === close ? 0 : 4
      }, Infinity, 4)
    expect(selected).toBe(tie)
    expect(checked).toEqual(['z', 'a'])
  })

  it('includes wall elevation in the maximum catapult bonus', () => {
    const siege = unit('siege', 'blue', 0, 0, 'catapult')
    const close = unit('close', 'red', 10, 0)
    const wall = unit('wall', 'red', 12, 0)
    wall.transform.y = 2
    const group = [close, wall, ...[1, 2, 3, 4].map(i => unit('guard' + i, 'red', 11, i / 2))]
    expect(findBestEnemy({}, siege, [close, wall], new Map(), 0, undefined, group)).toBe(wall)
  })
})

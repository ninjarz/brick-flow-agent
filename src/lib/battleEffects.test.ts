import { expect, it } from 'vitest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { absorb, enchant, selectTechnique, techniques, type Technique } from './battleEffects'
import { createEmptyWorldState, createWorldEntity, parseStoredWorldState } from './worldEntity'
import { stepWorldSimulation } from './worldSimulation'
import { skillLoadout } from './firstPersonSkills'

const unit = (id: string, factionId: string, x: number, z: number) =>
  createWorldEntity(worldEntityDefinitionById.get('knight')!, {
    id, factionId, controller: 'player', transform: { x, z, rotationRadians: 0 },
  })
const a = unit('a','blue',0,0)
const b = unit('b','red',0,4)
const c = unit('c','blue',0,-3)
const pool = [a,b,c,unit('neutral','neutral',0,3),unit('side','red',4,0)]
const select = (id: Technique) => selectTechnique(id,a,0,pool,{},new Set(),0,()=>true)

it('exposes every technique and keeps support and attack geometry separate', () => {
  const roles = ['knight','archer','mage','priest','bull-demon-king','fan-princess','monkey-king','rake-warrior','pikeman']
  const skills = roles.flatMap(role => ['xy-wukong','xy-bajie','xy-wujing','xy-tang'].flatMap(key=>skillLoadout(role,key).skills))
  for (const name of Object.keys(techniques)) expect(skills).toContain(name)
  for (const id of ['pierce','rush','wind'] as const) expect(select(id)).toEqual(['b'])
  for (const id of ['frost','quake'] as const) expect(select(id)).toEqual(['b','side'])
  expect(select('wall')).toEqual(['a','c'])
  expect(select('cloud')).toEqual(['a'])
  expect(select('defend')).toEqual(['c'])
  expect(select('cleanse')).toEqual([])
  expect(selectTechnique('pierce',a,0,pool,{},new Set(),0,()=>false)).toEqual([])
})

it('refreshes shields without stacking, handles overflow and armor', () => {
  const guard = enchant(enchant(a,a,'barrier',0),a,'wall',1)
  const first = absorb(guard,20)
  expect(first.damage).toBe(0)
  expect(absorb(first.unit,20).damage).toBe(8)
  expect(enchant(guard,b,'quake',1).combat.buffs?.stun).toBeUndefined()
  expect(enchant(guard,b,'wind',1).physics).toBeUndefined()
  const stunned = enchant(a,b,'quake',1)
  expect(stunned.combat.buffs?.stun).toBeDefined()
  expect(enchant(stunned,c,'cleanse',1).combat.buffs?.stun).toBeUndefined()
})

it('persists periodic effects, ticks once per second and expires them', () => {
  const u = enchant({...a,health:50},a,'barrier',0)
  const victim = enchant(b,a,'pierce',0)
  const w = {...createEmptyWorldState('buffs'),entities:[u,victim],paused:false}
  let world = parseStoredWorldState(JSON.parse(JSON.stringify(w)), 'buffs')!
  for(let i=0;i<51;i++) world=stepWorldSimulation({...world,paused:false},[])
  expect(world.entities[0].health).toBe(62)
  expect(world.entities[1].health).toBe(b.health-6)
  expect(world.entities.every(e=>!e.combat.buffs)).toBe(true)
})

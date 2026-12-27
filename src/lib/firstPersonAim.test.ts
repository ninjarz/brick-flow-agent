import { Ray, Vector3 } from 'three'
import { expect, it } from 'vitest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { createEmptyWorldState, createWorldEntity } from './worldEntity'
import { aimedStrikes } from './firstPersonAim'
import { arrowSpread, canEquipSkill, skillCooldown, type SkillChoice } from './firstPersonSkills'
import { applyFirstPersonCombatHit, priestHit } from './firstPersonCombatHit'

const unit = (id: string, x: number, factionId = 'red') => createWorldEntity(worldEntityDefinitionById.get(id)!, {
  id, factionId, transform: { x, y: 0, z: 0, rotationRadians: 0 },
})
const ray = new Ray(new Vector3(0, 2, 0), new Vector3(1, 0, 0))
const targets = [unit('archer', 3), unit('priest', 5)]
const aim = (skill: SkillChoice, visible = true, hidden = new Set<string>()) =>
  aimedStrikes(unit(skill === 'bash' ? 'knight' : 'mage', 0, 'blue'), skill, ray, targets, {}, hidden, 0, () => visible)

it('keeps normal chain jumps and limits focused strikes to one visible opponent', () => {
  expect(aim('weapon')).toHaveLength(2)
  expect(aim('bolt')).toMatchObject([{ targetId: 'archer', damage: 24 }])
  expect(aim('bash')).toMatchObject([{ targetId: 'archer', damage: 28 }])
  expect(aim('bash', true, new Set(['archer']))).toEqual([])
  expect(aim('bolt', false)).toEqual([])
})

it('fans arrows symmetrically without changing speed or vertical aim', () => {
  const v = { x: 0, y: 3, z: 10 }
  expect(arrowSpread(v, 'weapon')).toEqual([v])
  const [center, left, right] = arrowSpread(v, 'volley')
  expect(center).toEqual(v)
  expect(left.x).toBeLessThan(0)
  expect(right.x).toBeCloseTo(-left.x)
  expect(Math.hypot(left.x, left.z)).toBeCloseTo(10)
  expect(left.y).toBe(3)
})

it('blesses the caster and nearby allies without harming enemies or reviving', () => {
  const entities = [unit('priest', 0, 'blue'), unit('knight', 4, 'blue'), unit('mage', 1), unit('archer', 1, 'blue')]
    .map((u, i) => ({ ...u, health: i === 3 ? 0 : 20, maxHealth: 100 }))
  const hit = priestHit('priest', 'blessing', entities[0].transform)
  expect(applyFirstPersonCombatHit({ ...createEmptyWorldState('manual'), entities }, hit)
    .entities.map(u => u.health)).toEqual([38, 38, 20, 0])
})

it('restricts special attacks by role and gives each a longer cooldown', () => {
  for (const [role, skill] of [['knight', 'bash'], ['mage', 'bolt'], ['archer', 'volley'], ['priest', 'blessing']] as const) {
    expect(canEquipSkill(role, skill)).toBe(true)
    expect(canEquipSkill('catapult', skill)).toBe(false)
    const def = worldEntityDefinitionById.get(role)!
    expect(skillCooldown(def, skill)).toBeGreaterThan(skillCooldown(def, 'weapon'))
  }
})

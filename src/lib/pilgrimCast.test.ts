import { expect, it } from 'vitest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { JOURNEY_WEST_ENTITY_IDS as ids } from '../data/worldScenarioJourneyWest'
import { createEmptyWorldState, createWorldEntity } from './worldEntity'
import { applyFirstPersonCombatHit } from './firstPersonCombatHit'
import { pilgrimCast } from './pilgrimCast'
import { canEquipSkill, type SkillChoice } from './firstPersonSkills'

const unit = (id: string, x: number, z: number, role = 'knight', factionId = 'red') => ({
  ...createWorldEntity(worldEntityDefinitionById.get(role)!, {
    id, factionId, transform: { x, y: 0, z, rotationRadians: 0 },
  }), health: 100, maxHealth: 100,
})
const monkey = unit(ids.wukong, 0, 0, 'monkey-king', 'blue')
const rake = unit(ids.bajie, 0, 0, 'rake-warrior', 'blue')
const sand = unit(ids.wujing, 0, 0, 'pikeman', 'blue')
const tang = unit(ids.tang, 0, 0, 'priest', 'blue')
const foes = [unit('front', 0, 3), unit('side', 3, 3), unit('behind', 0, -3), unit('far', 0, 9)]
const cast = (actor: typeof monkey, skill: SkillChoice, yaw = 0) =>
  pilgrimCast(actor, skill, yaw, foes, {}, new Set(), 0, () => true)?.hit.selectedIds

it('separates circular sweep, forward fan and narrow piercing line relative to yaw', () => {
  expect(cast(monkey, 'staffSweep')).toEqual(new Set(['front', 'side', 'behind']))
  expect(cast(rake, 'rakeFan')).toEqual(new Set(['front', 'side']))
  expect(cast(sand, 'riverPierce')).toEqual(new Set(['front', 'far']))
  expect(cast(sand, 'riverPierce', Math.PI)).toEqual(new Set(['behind']))
  expect(canEquipSkill('pikeman', 'riverPierce', 'other')).toBe(false)
  expect(canEquipSkill('priest', 'mercy', 'other')).toBe(false)
  expect(canEquipSkill('knight', 'staffSweep', ids.wukong)).toBe(false)
})

it('skips hidden, downed, neutral and occluded units and rechecks diplomacy on impact', () => {
  const neutral = { ...foes[0], factionId: 'neutral' }
  const down = { ...foes[1], combat: { ...foes[1].combat, downedUntilSeconds: 2 } }
  expect(pilgrimCast(monkey, 'staffSweep', 0, [neutral, down, foes[2]], {}, new Set(['behind']), 0, () => true)).toBeNull()
  expect(pilgrimCast(monkey, 'staffSweep', 0, foes, {}, new Set(), 0, () => false)).toBeNull()
  const result = pilgrimCast(monkey, 'staffSweep', 0, foes, {}, new Set(), 0, () => true)!
  const world = { ...createEmptyWorldState('manual'), entities: [monkey, neutral, foes[1]] }
  expect(applyFirstPersonCombatHit(world, result.hit).entities.map(e => e.health)).toEqual([100, 100, 68])
})

it('heals only the lowest health ratio in sight without reviving fallen allies', () => {
  const entities = [tang, { ...sand, health: 15, maxHealth: 30 }, { ...monkey, health: 20 }, { ...rake, health: 0 }]
  const world = { ...createEmptyWorldState('manual'), entities }
  const result = pilgrimCast(tang, 'mercy', 0, entities, world, new Set(), 0, () => true)!
  expect(applyFirstPersonCombatHit(world, result.hit).entities.map(e => e.health)).toEqual([100, 15, 56, 0])
  expect(pilgrimCast(tang, 'mercy', 0, [tang], world, new Set(), 0, () => true)).toBeNull()
})

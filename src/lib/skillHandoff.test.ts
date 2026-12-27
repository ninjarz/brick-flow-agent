import { expect, it } from 'vitest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { createWorldEntity } from './worldEntity'
import { transferSkills } from './skillHandoff'
import { createVisualCooldown } from './worldMotion'

it('transfers remaining skill time between clocks without leaking it across instances', () => {
  const actor = createWorldEntity(worldEntityDefinitionById.get('priest')!, {
    id: 'copy', factionId: 'blue', transform: { x: 0, z: 0 },
  })
  actor.autonomy.decisionKey = 'xy-tang'
  const hud = transferSkills(actor, { mercy: 15, blessing: 9, revive: 17 }, 10, 100, true)
  expect(hud).toEqual({ 'copy:mercy': 105, 'copy:revive': 107 })
  expect(transferSkills(actor, { ...hud, 'other:heal': 120 }, 106, 12, false)).toEqual({ revive: 13 })
})

it('interpolates recovery and resets at a new attack or pause', () => {
  const read = createVisualCooldown()
  expect(read(1, .5, .02, false)).toBe(.5)
  expect(read(1, .5, .02, false)).toBeCloseTo(.48)
  expect(read(1, 2, .02, false)).toBe(2)
  expect(read(1, 2, .02, true)).toBe(2)
})

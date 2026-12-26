import { expect, it } from 'vitest'
import type { BuildPlan } from '../types/bricks'
import { makeBrick } from './planUtils'
import { patchBrickLight, updateBrickLights } from './brickLighting'

it('preserves per-lamp settings and skips redundant plan updates', () => {
  const bricks = [8, 28].map((radius, i) => patchBrickLight(makeBrick('brick-1x1', 'red', i, 0, 0),
    { enabled: true, radius, tone: i ? 'moon' : 'warm' }))
  const plan: BuildPlan = { id: 'p', title: '', prompt: '', source: 'template-local', bricks, steps: [] }
  const ids = new Set(bricks.map(b => b.id))
  const off = updateBrickLights(plan, ids, { enabled: false })
  expect(updateBrickLights(off, ids, { enabled: false })).toBe(off)
  expect(updateBrickLights(off, ids, { enabled: true })).toEqual(plan)
  const auto = updateBrickLights(off, new Set([bricks[0].id]))
  expect(auto.bricks[0]).not.toHaveProperty('emissiveLight')
  expect(auto.bricks[1]).toBe(off.bricks[1])
  expect(updateBrickLights(auto, new Set(['missing']))).toBe(auto)
})

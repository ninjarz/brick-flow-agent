import { expect, it } from 'vitest'
import { makeBrick } from './planUtils'
import { paintBricks } from './brickPaint'
import type { BuildPlan } from '../types/bricks'

const bricks = [0, 6, 7].map(x => makeBrick('brick-1x1', 'red', x, 0, 0))
const plan: BuildPlan = { id: 'p', title: '', prompt: '', source: 'template-local', bricks, steps: [] }

it('counts only actual edits and preserves the original for a no-op or stale click', () => {
  expect(paintBricks(plan, bricks[0], 'red', true).plan).toBe(plan)
  expect(paintBricks(plan, { ...bricks[0] }, 'blue', true).plan).toBe(plan)
  expect(paintBricks(plan, bricks[0], 'blue', false).count).toBe(1)
  expect(paintBricks(plan, bricks[0], 'blue', true).count).toBe(2)
  expect(bricks[0].color).toBe('red')
})

it('restricts grouped painting to the selected building even across the radius boundary', () => {
  const structure = { id: 's', name: 'house', description: '', brickIds: [bricks[0].id, bricks[2].id] }
  const result = paintBricks({ ...plan, structures: [structure] }, bricks[0], 'blue', true)
  expect(result.plan.bricks.map(b => b.color)).toEqual(['blue', 'red', 'blue'])
})

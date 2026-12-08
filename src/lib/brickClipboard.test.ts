import { describe, expect, it } from 'vitest'
import { makeBrick } from './planUtils'
import {
  copyBrickGroupToClipboard,
  findClipboardInventoryViolation,
  instantiateBrickClipboard,
} from './brickClipboard'

describe('brickClipboard', () => {
  it('copies selected bricks with exact relative poses and isolates clipboard from later edits', () => {
    const base = makeBrick('brick-2x4', 'red', 2, 0, 4, 1)
    const upper = makeBrick('brick-2x2', 'yellow', 3, 1.2, 5, 2)
    upper.voxelState = { slabHalf: 'top' }
    const other = makeBrick('brick-1x1', 'blue', 10, 0, 10)

    const payload = copyBrickGroupToClipboard([base, upper, other], [base.id, upper.id], base.id)
    expect(payload).toBeDefined()
    expect(payload!.bricks).toHaveLength(2)

    // Mutate source bricks after copying; clipboard must stay untouched.
    base.pose.xStud = 99
    upper.voxelState.slabHalf = 'bottom'

    expect(payload!.bricks[0].pose.xStud).toBe(2)
    expect(payload!.bricks[1].pose.xStud).toBe(3)
    expect(payload!.bricks[1].pose.yStud).toBe(1.2)
    expect(payload!.bricks[1].pose.zStud).toBe(5)
    expect(payload!.bricks[1].pose.rotationQuarterTurns).toBe(2)
    expect(payload!.bricks[1].voxelState?.slabHalf).toBe('top')
  })

  it('instantiates fresh unique IDs on each paste while preserving relative offsets and anchor mapping', () => {
    const a = makeBrick('brick-2x2', 'red', 0, 0, 0)
    const b = makeBrick('brick-2x2', 'blue', 4, 1.2, 2, 1)
    const payload = copyBrickGroupToClipboard([a, b], [a.id, b.id], a.id)!

    let seq = 0
    const first = instantiateBrickClipboard(payload, () => `clone-${++seq}`)
    const second = instantiateBrickClipboard(payload, () => `clone-${++seq}`)

    expect(first.bricks.map((brick) => brick.id)).toEqual(['clone-1', 'clone-2'])
    expect(second.bricks.map((brick) => brick.id)).toEqual(['clone-3', 'clone-4'])
    expect(first.bricks.some((brick) => brick.id === first.anchorBrickId)).toBe(true)
    expect(second.bricks.some((brick) => brick.id === second.anchorBrickId)).toBe(true)

    // Relative offsets between the two bricks remain identical.
    expect(first.bricks[1].pose.xStud - first.bricks[0].pose.xStud).toBe(4)
    expect(first.bricks[1].pose.yStud - first.bricks[0].pose.yStud).toBeCloseTo(1.2)
    expect(first.bricks[1].pose.zStud - first.bricks[0].pose.zStud).toBe(2)
  })

  it('detects inventory limit violations across multi-brick clipboard groups', () => {
    const a = makeBrick('brick-2x2', 'red', 0, 0, 0)
    const b = makeBrick('brick-2x2', 'red', 2, 0, 0)
    const payload = copyBrickGroupToClipboard([a, b], [a.id, b.id])!

    expect(findClipboardInventoryViolation(payload, { 'brick-2x2': 2 }, () => 4)).toBeUndefined()
    expect(findClipboardInventoryViolation(payload, { 'brick-2x2': 3 }, () => 4)).toMatchObject({
      brickId: 'brick-2x2',
      inventory: 4,
    })
  })
})

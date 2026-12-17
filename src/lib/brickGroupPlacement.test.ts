import { describe, expect, it, vi } from 'vitest'
import { createPlanSpatialState, getBrickBounds, isBrickSupported, makeBrick } from './planUtils'
import { dropBrickGroupAtPoint, getBrickGroupDragPointerOffset, offsetBrickGroupDragPoint } from './brickGroupPlacement'

const spatialDataFor = (stationaryBricks: ReturnType<typeof makeBrick>[]) => ({
  stationaryBricks,
  spatialState: createPlanSpatialState(stationaryBricks),
})

describe('dropBrickGroupAtPoint', () => {
  it('aligns the anchor centre to the pointer and lands on the ground', () => {
    const brick = makeBrick('brick-2x2', 'red', 0, 0, 0)
    const result = dropBrickGroupAtPoint([brick], brick.id, { x: 4, z: 3 }, spatialDataFor([]))

    expect(result).toHaveLength(1)
    expect(result?.[0].pose).toMatchObject({ xStud: 3, yStud: 0, zStud: 2 })
  })

  it('stops on the uppermost occupied surface instead of tunnelling through it', () => {
    const base = makeBrick('brick-2x2', 'gray', 3, 3, 2)
    const moving = makeBrick('brick-2x2', 'red', 0, 0, 0)
    const result = dropBrickGroupAtPoint([moving], moving.id, { x: 4, z: 3 }, spatialDataFor([base]))

    expect(result?.[0].pose).toMatchObject({ xStud: 3, zStud: 2 })
    expect(getBrickBounds(result![0])?.minY).toBeCloseTo(getBrickBounds(base)!.maxY)
  })

  it('fits a support under a bridge when pointing at the ground and on top when pointing at the deck', () => {
    const pier = makeBrick('brick-1x1', 'gray', 0, 0, 0)
    const deck = makeBrick('brick-1x4', 'gray', 0, 1.2, 0)
    const support = makeBrick('brick-1x1', 'red', 0, 0, 0)
    const source = [support]
    const stationary = spatialDataFor([pier, deck])
    const point = { x: 2.5, z: 0.5 }
    expect(dropBrickGroupAtPoint(source, support.id, { ...point, surfaceY: 0 }, stationary)?.[0].pose)
      .toMatchObject({ xStud: 2, yStud: 0, zStud: 0 })
    expect(dropBrickGroupAtPoint(source, support.id, { ...point, surfaceY: 2.6 }, stationary)?.[0].pose)
      .toMatchObject({ xStud: 2, yStud: 2.4, zStud: 0 })
  })

  it('tries the next support above the pointed opening when the part is too tall', () => {
    const deck = makeBrick('brick-1x4', 'gray', 0, 0.8, 0)
    const moving = makeBrick('brick-1x1', 'red', 0, 0, 0)
    const result = dropBrickGroupAtPoint([moving], moving.id, { x: 2.5, z: 0.5, surfaceY: 0 }, spatialDataFor([deck]))
    expect(result?.[0].pose).toMatchObject({ xStud: 2, yStud: 2, zStud: 0 })
  })

  it('tries the pointed ledge below a higher obstacle', () => {
    const ledge = makeBrick('plate-2x3', 'gray', 0, 0, 0)
    const canopy = makeBrick('brick-1x4', 'gray', 0, 2.4, 0)
    const moving = makeBrick('brick-1x1', 'red', 0, 0, 0)
    const result = dropBrickGroupAtPoint([moving], moving.id, { x: 2.5, z: 0.5, surfaceY: 0.4 }, spatialDataFor([ledge, canopy]))
    expect(result?.[0].pose).toMatchObject({ xStud: 2, yStud: 0.4, zStud: 0 })
  })

  it('preserves offsets while dropping an arbitrary multi-selection', () => {
    const anchor = makeBrick('brick-1x1', 'red', 0, 0, 0)
    const companion = makeBrick('brick-1x1', 'blue', 1, 0, 0)
    const result = dropBrickGroupAtPoint(
      [anchor, companion],
      anchor.id,
      { x: 4.5, z: 2.5 },
      spatialDataFor([]),
    )

    expect(result?.map((brick) => brick.pose)).toMatchObject([
      { xStud: 4, yStud: 0, zStud: 2 },
      { xStud: 5, yStud: 0, zStud: 2 },
    ])
  })

  it('keeps the group still when long-press begins away from the anchor centre', () => {
    const anchor = makeBrick('brick-2x2', 'red', 2, 0, 3)
    const companion = makeBrick('brick-1x1', 'blue', 4, 0, 3)
    const grabPoint = { x: 2.2, z: 4.7 }
    const pointerOffset = getBrickGroupDragPointerOffset([anchor, companion], anchor.id, grabPoint)
    const result = dropBrickGroupAtPoint(
      [anchor, companion],
      anchor.id,
      offsetBrickGroupDragPoint(grabPoint, pointerOffset),
      spatialDataFor([]),
    )

    expect(result?.map((brick) => brick.pose)).toMatchObject([
      { xStud: 2, zStud: 3 },
      { xStud: 4, zStud: 3 },
    ])
  })

  it('moves a selection by whole studs while preserving existing sub-grid offsets', () => {
    const anchor = makeBrick('brick-1x1', 'red', 0.2, 0, 0.3)
    const companion = makeBrick('brick-1x1', 'blue', 1.2, 0, 0.3)
    const anchorBounds = getBrickBounds(anchor)!
    const result = dropBrickGroupAtPoint(
      [anchor, companion],
      anchor.id,
      { x: anchorBounds.minX + 4.43, z: anchorBounds.minZ + 2.68 },
      spatialDataFor([]),
    )

    expect(result?.map((brick) => brick.pose)).toMatchObject([
      { xStud: 4.2, zStud: 2.3 },
      { xStud: 5.2, zStud: 2.3 },
    ])
    expect(result![0].pose.xStud - anchor.pose.xStud).toBeCloseTo(4)
    expect(result![0].pose.zStud - anchor.pose.zStud).toBeCloseTo(2)
    expect(result![0].pose.xStud % 1).toBeCloseTo(anchor.pose.xStud % 1)
    expect(result![0].pose.zStud % 1).toBeCloseTo(anchor.pose.zStud % 1)
  })

  it('keeps vertical layers rigid after the lowest brick reaches the ground', () => {
    const base = makeBrick('plate-4x6', 'green', 0, 0, 0)
    const wall = makeBrick('brick-2x4', 'tan', 1, 0.4, 1)
    const result = dropBrickGroupAtPoint(
      [base, wall],
      base.id,
      { x: 8, z: 5 },
      spatialDataFor([]),
    )!

    expect(result[0].pose.yStud).toBe(0)
    expect(result[1].pose.yStud - result[0].pose.yStud).toBeCloseTo(0.4)
    expect(getBrickBounds(result[0])!.maxY).toBeCloseTo(getBrickBounds(result[1])!.minY)
  })
})

it('queries nearby connectors for suspended bricks and agrees with exhaustive support', () => {
  const base = makeBrick('brick-2x2', 'gray', 0, 0, 0)
  const state = createPlanSpatialState([base])
  const query = vi.spyOn(state, 'getConnectorSnapCandidates')
  for (const y of [1.2, 1.3, 2, 4]) {
    const brick = makeBrick('brick-2x2', 'red', 0, y, 0)
    expect(isBrickSupported(brick, state.bricks, state.collisionIndex, undefined, state))
      .toBe(isBrickSupported(brick, state.bricks, state.collisionIndex))
  }
  expect(query).toHaveBeenCalled()
})

import { describe, expect, it } from 'vitest'
import { brickById } from '../data/basicBricks'
import type { BrickPose, BrickStructure, PlacedBrick } from '../types/bricks'
import { seedLDrawContactHull, seedLDrawLocalBounds } from './ldrawBounds'
import { registerLDrawVisualChunk } from './ldrawVisualRegistry'
import { getBrickBounds, makeBrick } from './planUtils'
import { getStructureTargetCenter } from './worldStructureTargetCenter'

const group = { id: 'structure', name: '', description: '', brickIds: [] } satisfies BrickStructure

const matchOriginal = (bricks: PlacedBrick[], brickIds = bricks.map(brick => brick.id)) => {
  const byId = new Map(bricks.map(brick => [brick.id, brick]))
  const structure = { ...group, brickIds }
  const lookup = { brickById: byId, structureById: new Map([[structure.id, structure]]) }
  const bounds = brickIds.flatMap(id => {
    const brick = byId.get(id)
    const box = brick && getBrickBounds(brick)
    return box ? [box] : []
  })
  const expected = bounds.length ? {
    x: (Math.min(...bounds.map(b => b.minX)) + Math.max(...bounds.map(b => b.maxX))) / 2,
    y: Math.min(...bounds.map(b => b.minY)),
    z: (Math.min(...bounds.map(b => b.minZ)) + Math.max(...bounds.map(b => b.maxZ))) / 2,
  } : undefined
  const actual = getStructureTargetCenter(structure.id, lookup)
  expect(actual).toEqual(expected)
  if (actual && expected) {
    for (const axis of ['x', 'y', 'z'] as const) expect(Object.is(actual[axis], expected[axis])).toBe(true)
  }
  return actual
}

describe('call-local navigation mould extrema', () => {
  it('preserves translated extrema for every quarter turn and the exact matrix fallback', () => {
    const points = [[-0, -0, -0], [0, 0, 0], [1.25, -.4, -2.25], [1e11, .8, -1e11], [-1e11, -3.2, 1e11]]
    for (let r = 0; r < 4; r++) for (let v = 0; v < 4; v++) for (let t = 0; t < 4; t++) {
      const bricks = points.map(([x, y, z], i) => ({
        ...makeBrick('brick-2x4', 'gray', x, y, z), id: 'brick-' + i,
        pose: { xStud: x, yStud: y, zStud: z, rotationQuarterTurns: r, verticalQuarterTurns: v, rollQuarterTurns: t } as BrickPose,
      }))
      // Member order, duplicate membership, missing identifiers, and a subset all use the same oracle.
      matchOriginal(bricks, ['brick-4', 'missing', 'brick-0', 'brick-1', 'brick-4', 'brick-2', 'brick-3'])
      matchOriginal(bricks.slice(0, 1))
      matchOriginal(bricks, ['missing'])
      bricks[2].pose.orientationMatrix = [0, 0, 1, 0, 1, 0, -1, 0, 0]
      matchOriginal(bricks)
    }
  })

  it('reads changed memberships, positions and geometry anew on every query', () => {
    const id = 'target-center-fixture'
    const part = 'target-center-fixture-part'
    const definition = { ...brickById.get('brick-2x4')!, id, partNumber: part }
    brickById.set(id, definition)
    try {
      const a = { ...makeBrick('brick-2x4', 'gray', 7, 2, -4), id: 'a', brickId: id }
      const b = { ...a, id: 'b', pose: { ...a.pose, xStud: 41 } }
      const initial = matchOriginal([a, b])
      const seeded = { minX: -10, maxX: 21, minY: -3, maxY: 10, minZ: 2, maxZ: 19 }
      seedLDrawLocalBounds(part, seeded)
      const withSeed = matchOriginal([a, b])
      expect(withSeed).not.toEqual(initial)
      // The seed API accepts a mutable object; an epoch alone would miss this update.
      seeded.minX -= 20; seeded.minY -= 4
      expect(matchOriginal([a, b])).not.toEqual(withSeed)
      const priorVisual = matchOriginal([a, b])
      registerLDrawVisualChunk([part], {
        getLDrawGeneratedPrintLayers: () => undefined,
        getLDrawGeneratedVisualTriangles: () => [],
        getLDrawGeneratedVisualValues: () => [-40, 0, -5, 40, 14, 11, -10, 3, 30],
      })
      const withVisual = matchOriginal([a, b])
      expect(withVisual).not.toEqual(priorVisual)
      seedLDrawContactHull(part, [-57, 12, 11, 32, 9, -15, 7, 2, 49])
      expect(matchOriginal([a, b])).not.toEqual(withVisual)
      const beforeMove = matchOriginal([a, b])
      a.pose.xStud += 8
      b.pose.orientationMatrix = [0, 0, 1, 0, 1, 0, -1, 0, 0]
      expect(matchOriginal([a, b])).not.toEqual(beforeMove)
      matchOriginal([a, b], ['b'])
      matchOriginal([a], ['b'])
    } finally {
      brickById.delete(id)
    }
  })
})

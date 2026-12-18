import { describe, expect, it } from 'vitest'
import { makeBrick } from './planUtils'
import { createWorldObstacleIndex, getWorldGroundBounds, queryWorldObstacleBounds } from './worldObstacleIndex'

describe('world obstacle spatial index', () => {
  it('derives exact ground extrema beyond the engine argument count', () => {
    const east = makeBrick('brick-2x8', 'gray', 245, 0, 68)
    const west = makeBrick('brick-2x8', 'gray', -312, 0, -121)
    const bricks = new Array(145_000).fill(east) as (typeof east)[]
    bricks[bricks.length - 1] = west
    const bounds = getWorldGroundBounds(bricks)
    expect(bounds).toEqual(getWorldGroundBounds([east, west]))
    expect(getWorldGroundBounds(bricks)).toBe(bounds)
  })

  it('retains default bounds and ignores both holes and unknown moulds', () => {
    const base = makeBrick('brick-1x1', 'gray', 68, 0, 75)
    const unknown = { ...base, brickId: 'not-a-real-mould', pose: { ...base.pose, xStud: 5000 } }
    const sparse = new Array<typeof base>(3)
    sparse[1] = unknown
    sparse[2] = base
    expect(getWorldGroundBounds(sparse)).toEqual(getWorldGroundBounds([base]))
    expect(getWorldGroundBounds([unknown])).toEqual({ minX: -15, maxX: 15, minZ: -15, maxZ: 15 })
  })

  it('returns only nearby bounds from a large static brick field', () => {
    const bricks = Array.from({ length: 1_000 }, (_, index) => makeBrick('brick-1x1', 'gray', index * 3, 0, 0))
    const obstacleIndex = createWorldObstacleIndex(bricks)
    const nearby = queryWorldObstacleBounds(obstacleIndex, { minX: 29, maxX: 31, minZ: -1, maxZ: 1 })
    expect(obstacleIndex.bounds).toHaveLength(1_000)
    expect(nearby.length).toBeGreaterThan(0)
    expect(nearby.length).toBeLessThan(5)
    expect(nearby.some((bounds) => bounds.minX <= 30 && bounds.maxX >= 30)).toBe(true)
  })

  it('deduplicates large bricks that span several buckets', () => {
    const brick = makeBrick('brick-2x8', 'gray', 0, 0, 0)
    const obstacleIndex = createWorldObstacleIndex([brick])
    expect(queryWorldObstacleBounds(obstacleIndex, { minX: 0, maxX: 8, minZ: 0, maxZ: 2 })).toHaveLength(1)
  })

  it('removes an open voxel door from navigation obstacles', () => {
    const closed = makeBrick('minecraft-oak-door', 'brown', 0, 0, 0)
    const open = { ...closed, id: 'open-door', voxelState: { open: true } }
    expect(createWorldObstacleIndex([closed]).bounds).toHaveLength(1)
    expect(createWorldObstacleIndex([open]).bounds).toHaveLength(0)
  })
})

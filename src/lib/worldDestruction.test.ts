import { describe, expect, it } from 'vitest'
import { makeBrick } from './planUtils'
import { getWorldMasonryDust, resolveStructuralHitDestruction } from './worldDestruction'
import type { WorldEvent } from '../types/world'

describe('resolveStructuralHitDestruction', () => {
  it('blasts all nearby bricks within catapult radius on stone brick-hit', () => {
    const center = makeBrick('brick-2x4', 'gray', 0, 0, 0)
    const adjacent = makeBrick('brick-2x4', 'gray', 0, 1.2, 0)
    const farAway = makeBrick('brick-2x4', 'gray', 20, 0, 0)
    const processed = new Set<string>()
    const events: WorldEvent[] = [{
      id: 'ev-stone-1',
      timeSeconds: 5.0,
      type: 'brick-hit',
      actorId: 'red-cat',
      targetId: center.id,
      projectileKind: 'stone',
      impactPoint: { x: 1, y: 0.6, z: 1 },
    }]

    const result = resolveStructuralHitDestruction([center, adjacent, farAway], [], events, processed, 5.1)
    expect(result.destroyedIds.has(center.id)).toBe(true)
    expect(result.destroyedIds.has(adjacent.id)).toBe(true)
    expect(result.destroyedIds.has(farAway.id)).toBe(false)
    expect(result.bursts).toHaveLength(1)
    expect(result.bursts[0]).toMatchObject({ bricks: [center, adjacent], masonry: true })

    // Re-running with the same processed set is idempotent
    const second = resolveStructuralHitDestruction([center, adjacent, farAway], [], events, processed, 5.2)
    expect(second.destroyedIds.size).toBe(0)
  })

  it('requires repeated weak hits and only breaks the targeted brick', () => {
    const wall = makeBrick('brick-2x4', 'gray', 0, 0, 0)
    const adjacent = makeBrick('brick-2x4', 'gray', 0, 1.2, 0)
    const processed = new Set<string>()
    const damage = new WeakMap()
    const hit: WorldEvent = {
      id: 'arrow',
      timeSeconds: 5.0,
      type: 'brick-hit',
      actorId: 'archer',
      targetId: wall.id,
      projectileKind: 'arrow',
      amount: 10,
      impactPoint: { x: 1, y: 1.1, z: 1 },
    }
    const fire = (id: number) => resolveStructuralHitDestruction([wall, adjacent], [], [{ ...hit, id: String(id) }], processed, 5.1, damage)
    for (let i = 0; i < 7; i += 1) expect(fire(i).destroyedIds.size).toBe(0)
    expect(fire(6).destroyedIds.size).toBe(0)
    expect(fire(7).destroyedIds).toEqual(new Set([wall.id]))
  })
})

describe('masonry dust', () => {
  it('follows a horizontal breach and rises higher from stacked courses', () => {
    const impact = { x: 1, y: 3, z: 2 }
    const across = [0, 2, 4].map(z => makeBrick('brick-2x2', 'gray', 0, 0, z))
    const stacked = [2.4, 3.6, 4.8].map(y => makeBrick('brick-2x2', 'gray', 0, y, 0))
    const low = getWorldMasonryDust(across, impact)!.masonryShape
    const high = getWorldMasonryDust(stacked, impact)!.masonryShape
    expect(low.spreadZ).toBeGreaterThan(low.spreadX)
    expect(high.spreadZ).toBeCloseTo(high.spreadX)
    expect(high.rise).toBeGreaterThan(low.rise)
    expect(low.baseY).toBeCloseTo(.28)
    expect(high.baseY).toBeCloseTo(2.68)
    expect(getWorldMasonryDust(across.slice(0, 2), impact)).toBeUndefined()
  })
})

import { describe, expect, it } from 'vitest'
import { makeBrick } from './planUtils'
import { resolveStructuralHitDestruction } from './worldDestruction'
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

    // Re-running with the same processed set is idempotent
    const second = resolveStructuralHitDestruction([center, adjacent, farAway], [], events, processed, 5.2)
    expect(second.destroyedIds.size).toBe(0)
  })

  it('ignores arrow brick hits', () => {
    const wall = makeBrick('brick-2x4', 'gray', 0, 0, 0)
    const events: WorldEvent[] = [{
      id: 'ev-arrow-1',
      timeSeconds: 5.0,
      type: 'brick-hit',
      actorId: 'blue-archer',
      targetId: wall.id,
      projectileKind: 'arrow',
      impactPoint: { x: 1, y: 0.6, z: 1 },
    }]

    const result = resolveStructuralHitDestruction([wall], [], events, new Set(), 5.1)
    expect(result.destroyedIds.size).toBe(0)
  })
})

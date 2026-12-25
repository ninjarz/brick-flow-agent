import { Vector4 } from 'three'
import { describe, expect, it } from 'vitest'
import { makeBrick } from './planUtils'
import {
  buildWaterSurfaceIndex,
  createWaterRippleController,
  MAX_WATER_RIPPLES,
  WATER_RIPPLE_LIFETIME_SECONDS,
} from './waterRipples'

describe('waterRipples', () => {
  it('indexes low horizontal water tiles and ignores elevated blue roofs or non-water bricks', () => {
    const bricks = [
      makeBrick('plate-2x4', 'blue', 4, 0, 6),
      makeBrick('brick-2x2', 'blue', 4, 8, 6), // elevated roof: ignored
      makeBrick('plate-2x4', 'red', 12, 0, 6), // non-water: ignored
    ]
    const index = buildWaterSurfaceIndex(bricks)
    expect(index.cellCount).toBeGreaterThan(0)
    expect(index.getWaterY(4.5, 6.5)).toBeDefined()
    expect(index.getWaterY(4.5, 6.5)!).toBeLessThan(1)
    expect(index.getWaterY(12.5, 6.5)).toBeUndefined()
  })

  it('tracks wading ripples, caps ring buffer at MAX_WATER_RIPPLES, and prunes expired ripples', () => {
    const controller = createWaterRippleController()
    const slots = Array.from({ length: MAX_WATER_RIPPLES }, () => new Vector4(0, 0, 99, 0))
    const count = { value: 0 }

    for (let i = 0; i < MAX_WATER_RIPPLES + 3; i += 1) {
      controller.pushRipple(i * 2, i, 10 + i * 0.05, 0.9)
    }
    expect(controller.syncUniforms(10.6, slots, count)).toBe(true)
    expect(count.value).toBe(MAX_WATER_RIPPLES)
    expect(slots[0].z).toBeGreaterThan(0)

    expect(controller.syncUniforms(10.6 + WATER_RIPPLE_LIFETIME_SECONDS + 0.5, slots, count)).toBe(false)
    expect(count.value).toBe(0)
  })
})

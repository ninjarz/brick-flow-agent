import { describe, expect, it } from 'vitest'
import { computeFocusedShadowFrustum } from './focusShadowFrustum'

const largeWorld = { centerX: 400, centerY: 6, centerZ: 200, extent: 620 }
const sunDir = { x: -1.12, y: 1, z: 0.62 }

describe('computeFocusedShadowFrustum', () => {
  it('keeps small scenes on their full building frame untouched', () => {
    const small = { centerX: 10, centerY: 4, centerZ: 10, extent: 48 }
    const res = computeFocusedShadowFrustum(small, { x: 10, y: 18, z: 36 }, { x: 0, y: -0.5, z: -0.86 }, { x: 10, y: 2, z: 10 }, sunDir, undefined)
    expect(res).toEqual({ ...small, isFull: true })
  })

  it('tightens shadow frustum on close courtyard views and holds steady inside the deadzone', () => {
    const target = { x: 520, y: 2, z: 180 }
    const cam = { x: 520, y: 28, z: 220 } // dist ~48 <= 62 -> tightest 68-stud tier
    const first = computeFocusedShadowFrustum(largeWorld, cam, { x: 0, y: -0.5, z: -0.86 }, target, sunDir, undefined)
    expect(first.isFull).toBe(false)
    expect(first.extent).toBe(68)
    expect(Math.hypot(first.centerX - target.x, first.centerZ - target.z)).toBeLessThan(1)

    // Panning 12 studs stays well within deadzone (68 * 0.34 = 23.12): returns exact same object reference (zero re-bake!).
    const panned = computeFocusedShadowFrustum(
      largeWorld,
      { x: 532, y: 28, z: 220 },
      { x: 0, y: -0.5, z: -0.86 },
      { x: 532, y: 2, z: 180 },
      sunDir,
      first,
    )
    expect(panned).toBe(first)

    // Panning 35 studs crosses the deadzone and snaps smoothly to the new courtyard center.
    const movedFar = computeFocusedShadowFrustum(
      largeWorld,
      { x: 560, y: 28, z: 220 },
      { x: 0, y: -0.5, z: -0.86 },
      { x: 560, y: 2, z: 180 },
      sunDir,
      first,
    )
    expect(movedFar).not.toBe(first)
    expect(movedFar.extent).toBe(68)
    expect(Math.hypot(movedFar.centerX - 560, movedFar.centerZ - 180)).toBeLessThan(1)
  })

  it('applies zoom hysteresis and restores full frame at wide overview distances', () => {
    const close = computeFocusedShadowFrustum(largeWorld, { x: 400, y: 28, z: 240 }, { x: 0, y: -0.5, z: -0.86 }, { x: 400, y: 2, z: 200 }, sunDir, undefined)
    expect(close.extent).toBe(68)

    // Stepping to dist = 70 stays in 68 tier due to hysteresis (exitDist = 78).
    const hysteresis = computeFocusedShadowFrustum(largeWorld, { x: 400, y: 40, z: 260 }, { x: 0, y: -0.5, z: -0.86 }, { x: 400, y: 2, z: 200 }, sunDir, close)
    expect(hysteresis.extent).toBe(68)

    // Zooming all the way out restores full world shadow coverage.
    const overview = computeFocusedShadowFrustum(largeWorld, { x: 400, y: 260, z: 540 }, { x: 0, y: -0.6, z: -0.8 }, { x: 400, y: 2, z: 200 }, sunDir, close)
    expect(overview.isFull).toBe(true)
    expect(overview.extent).toBe(largeWorld.extent)
  })
})

import { describe, expect, it } from 'vitest'
import { getFocusCameraPosition, getSceneCameraFrameRequestKey } from './sceneCamera'
import { getBattleShotDistance } from './worldBattleFocus'

describe('scene camera framing', () => {
  it('keeps an explicit editing-session frame key stable when bricks change', () => {
    const frameKey = 'plan-1:asset-import-0'

    expect(getSceneCameraFrameRequestKey(frameKey, ['a', 'b', 'c'])).toBe(frameKey)
    expect(getSceneCameraFrameRequestKey(frameKey, ['a'])).toBe(frameKey)
    expect(getSceneCameraFrameRequestKey(frameKey, ['a', 'new-part'])).toBe(frameKey)
  })

  it('tracks brick membership only when a caller has not supplied framing intent', () => {
    expect(getSceneCameraFrameRequestKey(undefined, ['a', 'b'])).toBe('a|b')
    expect(getSceneCameraFrameRequestKey(undefined, ['a'])).toBe('a')
  })

  it.each([16 / 9, 9 / 16])('lands on the same authored shot at opening and after orbiting (aspect %s)', aspect => {
    const shot = { x: 68, y: 5.6, z: 51, radius: 12, azimuthDegrees: 16, elevationDegrees: 37 }
    const position = getFocusCameraPosition(shot, { x: 1, z: 1 }, 42, aspect)
    expect(getFocusCameraPosition(shot, { x: 0, z: -10 }, 42, aspect)).toEqual(position)
    const offset = position.sub(shot)
    expect(Math.atan2(offset.x, offset.z) * 180 / Math.PI).toBeCloseTo(16)
    expect(Math.asin(offset.y / offset.length()) * 180 / Math.PI).toBeCloseTo(37)
    expect(offset.length()).toBeCloseTo(getBattleShotDistance(12, 42, aspect))
  })

  it('retains the current travel heading for a waypoint without an authored approach', () => {
    const waypoint = { x: 12, y: 2, z: -30, radius: 6 }
    const offset = getFocusCameraPosition(waypoint, { x: -3, z: 4 }, 42, 1).sub(waypoint)
    expect(offset.x / offset.z).toBeCloseTo(-3 / 4)
    expect(offset.y / Math.hypot(offset.x, offset.z)).toBeCloseTo(1.16)
  })
})

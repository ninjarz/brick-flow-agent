import { describe, expect, it } from 'vitest'
import { Box3, Frustum, Matrix4, PerspectiveCamera, Vector3 } from 'three'
import { generateBuildPlan } from './localGenerator'
import { getBrickBounds } from './planUtils'
import { MAX_CAMERA_ORBIT_DISTANCE } from './cameraDepthNavigation'
import { getFocusCameraPosition, getFocusTravelProgress, getSceneCameraFar, getSceneCameraFrameRequestKey, getSceneCameraNear } from './sceneCamera'
import { getBattleShotDistance } from './worldBattleFocus'

describe('scene camera framing', () => {
  it('completes a tour by elapsed time rather than requiring 20 slow renders', () => {
    expect(getFocusTravelProgress(.4, .7, .8, 1.5, true)).toBeCloseTo(.8 / 1.5)
    expect(getFocusTravelProgress(.4, 2.5, 2.5, 1.5, true)).toBe(1)
    expect(getFocusTravelProgress(.4, 2.5, 2.5, 1.5, false)).toBeCloseTo(.45)
    expect(getFocusTravelProgress(.4, .01, .04, 1.5, true)).toBe(.4)
  })

  it.each([2.09, 1.45, .72])('fits a real-scale elongated panorama without losing distant corners (aspect %s)', aspect => {
    const shot = {
      x: -107, y: 11, z: 40, radius: 511, azimuthDegrees: 0, elevationDegrees: 58,
      overviewHalfExtents: { x: 493, y: 11, z: 136 },
    }
    const camera = new PerspectiveCamera(42, aspect, .1, 8_000)
    camera.position.copy(getFocusCameraPosition(shot, { x: 1, z: -1 }, 42, aspect))
    camera.lookAt(shot.x, shot.y, shot.z)
    camera.updateMatrixWorld(true)
    const projected = []
    for (const x of [-493, 493]) for (const y of [-11, 11]) for (const z of [-136, 136]) {
      const ndc = new Vector3(shot.x + x, shot.y + y, shot.z + z).project(camera)
      expect(Math.abs(ndc.x)).toBeLessThanOrEqual(.921)
      expect(Math.abs(ndc.y)).toBeLessThanOrEqual(.831)
      expect(Math.abs(ndc.z)).toBeLessThan(1)
      projected.push(ndc.x)
    }
    expect(Math.max(...projected) - Math.min(...projected)).toBeGreaterThan(1.65)
    const legacyDistance = getBattleShotDistance(shot.radius, 42, aspect)
    expect(camera.position.distanceTo(new Vector3(shot.x, shot.y, shot.z))).toBeLessThan(legacyDistance)
  })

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

  it('renders the compact robot at the wheel limit without clipping its rear corners', () => {
    const model = new Box3(new Vector3(), new Vector3())
    for (const brick of generateBuildPlan({ prompt: '搭建一个机器人' }).bricks) {
      const bounds = getBrickBounds(brick)!
      model.expandByPoint(new Vector3(bounds.minX, bounds.minY, bounds.minZ))
      model.expandByPoint(new Vector3(bounds.maxX, bounds.maxY, bounds.maxZ))
    }
    const target = model.getCenter(new Vector3())
    const size = model.getSize(new Vector3())
    const frameSize = Math.max(size.x + 8, size.z + 8, size.y * 1.4 + 8)
    const camera = new PerspectiveCamera(42, 16 / 9, .1, Math.max(100, frameSize * 8))
    camera.position.copy(new Vector3(.3, .6, .9).setLength(MAX_CAMERA_ORBIT_DISTANCE).add(target))
    camera.lookAt(target)
    camera.updateMatrixWorld()
    const frustum = () => new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    // This is the original regression: the model's orbit pivot is past far.
    expect(frustum().containsPoint(target)).toBe(false)
    camera.far = getSceneCameraFar(frameSize)
    camera.updateProjectionMatrix()
    const corrected = frustum()
    for (const x of [model.min.x, model.max.x]) for (const y of [model.min.y, model.max.y]) for (const z of [model.min.z, model.max.z]) {
      expect(corrected.containsPoint(new Vector3(x, y, z))).toBe(true)
    }
    expect(getSceneCameraFar(150)).toBe(150 * 8)
  })

  it('retains the current travel heading for a waypoint without an authored approach', () => {
    const waypoint = { x: 12, y: 2, z: -30, radius: 6 }
    const offset = getFocusCameraPosition(waypoint, { x: -3, z: 4 }, 42, 1).sub(waypoint)
    expect(offset.x / offset.z).toBeCloseTo(-3 / 4)
    expect(offset.y / Math.hypot(offset.x, offset.z)).toBeCloseTo(1.16)
  })
})

describe('scene camera depth precision', () => {
  it('keeps the original near clip for close views and protected camera modes', () => {
    expect(getSceneCameraNear(16, true)).toBe(0.1)
    expect(getSceneCameraNear(500, false)).toBe(0.1)
  })

  it('ramps up with height, caps at 8, and returns to near-view precision', () => {
    expect([16, 112, 208, 500, 79].map(y => getSceneCameraNear(y, true)))
      .toEqual([0.1, 2, 8, 8, 0.1])
  })
})

import { describe, expect, it } from 'vitest'
import { Box3, PerspectiveCamera, Vector2, Vector3 } from 'three'
import {
  computeDepthZoomStep,
  computeScreenSpacePanDelta,
  MIN_CAMERA_ORBIT_DISTANCE,
  MAX_CAMERA_ORBIT_DISTANCE,
  sampleViewportFocusDepth,
} from './cameraDepthNavigation'

const makeCamera = (x = 0, y = 10, z = 20, target = new Vector3(0, 0, 0)) => {
  const camera = new PerspectiveCamera(45, 16 / 9, 0.1, 1000)
  camera.position.set(x, y, z)
  camera.lookAt(target)
  camera.updateMatrixWorld()
  return camera
}

describe('cameraDepthNavigation', () => {
  it('samples nearest brick bound depth first and falls back to ground plane y=0', () => {
    const camera = makeCamera(0, 10, 20)
    const brickBox = new Box3(new Vector3(-2, 0, 8), new Vector3(2, 4, 12))

    const hitDepth = sampleViewportFocusDepth(camera, new Vector2(0, 0), [brickBox], 50)
    const groundDepth = sampleViewportFocusDepth(camera, new Vector2(0, 0), [], 50)

    expect(hitDepth).toBeLessThan(groundDepth)
    expect(groundDepth).toBeCloseTo(Math.hypot(10, 20), 1)
  })

  it('pushes orbit target forward instead of collapsing orbit distance when zooming in close', () => {
    const target = new Vector3(0, 0, 0)
    const camera = makeCamera(0, 2, 4.5, target)

    const stepped = computeDepthZoomStep(camera, target, new Vector2(0, 0), -240, [])
    const newDist = stepped.position.distanceTo(stepped.target)

    // Camera moved forward AND target pushed forward to maintain MIN_CAMERA_ORBIT_DISTANCE
    expect(stepped.position.z).toBeLessThan(camera.position.z)
    expect(stepped.target.z).toBeLessThan(target.z)
    expect(newDist).toBeCloseTo(MIN_CAMERA_ORBIT_DISTANCE, 4)
  })

  it('scales zoom travel proportionally to viewport depth', () => {
    const nearTarget = new Vector3(0, 0, 0)
    const nearCam = makeCamera(0, 4, 8, nearTarget)
    const farTarget = new Vector3(0, 0, 0)
    const farCam = makeCamera(0, 20, 40, farTarget)

    const nearStep = computeDepthZoomStep(nearCam, nearTarget, new Vector2(0, 0), -120, [])
    const farStep = computeDepthZoomStep(farCam, farTarget, new Vector2(0, 0), -120, [])

    const nearTravel = nearCam.position.distanceTo(nearStep.position)
    const farTravel = farCam.position.distanceTo(farStep.position)
    expect(farTravel).toBeCloseTo(nearTravel * 5, 2)
  })

  it('clamps the whole off-center wheel step at the far limit and never pans on further ticks', () => {
    const target = new Vector3()
    const camera = makeCamera(0, 0, MAX_CAMERA_ORBIT_DISTANCE - 1, target)
    const pointer = new Vector2(.8, -.45)
    const clamped = computeDepthZoomStep(camera, target, pointer, 360, [])
    const unconstrained = computeDepthZoomStep(camera, target, pointer, .9, [])
    expect(clamped.position.distanceTo(clamped.target)).toBeCloseTo(MAX_CAMERA_ORBIT_DISTANCE, 6)
    // Axial and lateral motion are limited by the same ratio.
    expect(clamped.target.length()).toBeLessThan(2)
    expect(clamped.target.clone().normalize().dot(unconstrained.target.clone().normalize())).toBeCloseTo(1, 6)

    const settled = makeCamera(clamped.position.x, clamped.position.y, clamped.position.z, clamped.target)
    for (const cursor of [pointer, new Vector2(-.9, .9), new Vector2()]) {
      const extra = computeDepthZoomStep(settled, clamped.target, cursor, 360, [])
      expect(extra.position.toArray()).toEqual(settled.position.toArray())
      expect(extra.target.toArray()).toEqual(clamped.target.toArray())
    }
    const inward = computeDepthZoomStep(settled, clamped.target, pointer, -120, [])
    expect(inward.position.distanceTo(inward.target)).toBeLessThan(MAX_CAMERA_ORBIT_DISTANCE)
  })

  it('does not move an overview deliberately framed beyond the wheel maximum', () => {
    const target = new Vector3(0, 5, 2)
    const camera = makeCamera(15, 60, 280, target)
    const extra = computeDepthZoomStep(camera, target, new Vector2(.99, .7), 120, [])
    expect(extra.position).toEqual(camera.position)
    expect(extra.target).toEqual(target)
  })

  it('computes exact 1:1 screen-space pan delta proportional to sampled depth', () => {
    const camera = makeCamera(0, 0, 20, new Vector3(0, 0, 0))
    const viewportHeight = 800
    const depth = 20
    const expectedViewHeight = 2 * depth * Math.tan((45 * Math.PI) / 360)

    // Dragging half the viewport height downward should pan camera upward by half the world view height
    const delta = computeScreenSpacePanDelta(camera, 0, viewportHeight / 2, viewportHeight, depth)
    expect(delta.y).toBeCloseTo(expectedViewHeight / 2, 4)
    expect(delta.x).toBeCloseTo(0, 6)
    expect(delta.z).toBeCloseTo(0, 6)
  })
})

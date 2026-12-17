import { describe, expect, it } from 'vitest'
import { OrthographicCamera, PerspectiveCamera, Vector3 } from 'three'
import { getCameraNavigationDelta, getCameraViewHeight, getManualCameraFrameTime } from './cameraNavigation'

const setup = () => {
  const camera = new PerspectiveCamera(45, 1.5, .1, 1000)
  camera.position.set(10, 12, 20); camera.lookAt(0, 0, 0); camera.updateMatrixWorld()
  return camera
}
describe('zoom-aware camera navigation', () => {
  it('scales perspective movement with orbit distance', () => {
    const camera = setup(), target = new Vector3(), keys = new Set(['w'])
    const near = getCameraNavigationDelta(camera, target, keys, .1)
    camera.position.multiplyScalar(4)
    expect(getCameraNavigationDelta(camera, target, keys, .1).length()).toBeCloseTo(near.length() * 4, 10)
  })
  it('pans 40% of the view height per second for more controlled WASD movement', () => {
    const camera = setup(), target = new Vector3(), keys = new Set(['d'])
    const viewHeight = getCameraViewHeight(camera, target)
    expect(getCameraNavigationDelta(camera, target, keys, .25).length()).toBeCloseTo(viewHeight * .1, 10)
  })
  it('respects lens zoom and orthographic zoom', () => {
    const camera = setup(), target = new Vector3(), keys = new Set(['d'])
    const base = getCameraNavigationDelta(camera, target, keys, .1).length()
    camera.zoom = 2
    expect(getCameraNavigationDelta(camera, target, keys, .1).length()).toBeCloseTo(base / 2, 10)
    const ortho = new OrthographicCamera(-10, 10, 8, -8, .1, 1000)
    const first = getCameraNavigationDelta(ortho, target, keys, .1).length()
    ortho.zoom = 4
    expect(getCameraNavigationDelta(ortho, target, keys, .1).length()).toBeCloseTo(first / 4, 10)
  })
  it('has consistent diagonal speed, cancels opposing keys, and preserves height', () => {
    const camera = setup(), target = new Vector3()
    const w = getCameraNavigationDelta(camera, target, new Set(['w']), .1)
    const diagonal = getCameraNavigationDelta(camera, target, new Set(['w', 'd']), .1)
    expect(diagonal.length()).toBeCloseTo(w.length(), 10)
    expect(diagonal.y).toBe(0)
    expect(getCameraNavigationDelta(camera, target, new Set(['w', 's']), .1).length()).toBe(0)
    expect(getCameraNavigationDelta(camera, target, new Set(['a']), .2).length()).toBeCloseTo(w.length() * 2, 10)
  })
  it('uses the visible depth when a close orbit pivot faces a distant scene', () => {
    const camera = new PerspectiveCamera(45, 1.5, .1, 1000)
    camera.position.set(0, 1, 4); camera.lookAt(0, 1, 0)
    const target = new Vector3(0, 1, 0), keys = new Set(['d'])
    const local = getCameraNavigationDelta(camera, target, keys, .1)
    expect(getCameraNavigationDelta(camera, target, keys, .1, 40).length()).toBeCloseTo(local.length() * 10, 10)
    expect(getCameraNavigationDelta(camera, target, keys, .1, 1)).toEqual(local)
  })

  it('integrates ordinary slow frames but bounds one-off stalls', () => {
    expect(getManualCameraFrameTime(.12)).toBe(.12)
    expect(getManualCameraFrameTime(1.25)).toBe(.15)
    expect(getManualCameraFrameTime(-.4)).toBe(0)
    expect(getManualCameraFrameTime(NaN)).toBe(0)
  })

  it('continues panning when looking straight down', () => {
    const camera = setup(); camera.position.set(0, 20, 0); camera.lookAt(0, 0, 0); camera.updateMatrixWorld()
    const delta = getCameraNavigationDelta(camera, new Vector3(), new Set(['w']), .1)
    expect(delta.length()).toBeGreaterThan(0)
    expect(delta.y).toBe(0)
  })
})

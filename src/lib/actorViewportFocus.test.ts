import { describe, expect, it } from 'vitest'
import { PerspectiveCamera } from 'three'
import { makeActorViewportVisibilityProbe } from './actorViewportFocus'

const actor = { x: 0, y: -1, z: 0, height: 2, radius: 0.5 }
const cameraAtOrigin = () => {
  const camera = new PerspectiveCamera(60, 1, 0.1, 100)
  camera.position.set(0, 0, 10)
  return camera
}

describe('actor camera viewport', () => {
  it('counts a visible or partially clipped body as onscreen', () => {
    const visible = makeActorViewportVisibilityProbe(cameraAtOrigin())
    expect(visible(actor)).toBe(true)
    expect(visible({ ...actor, x: 6 })).toBe(true)
    expect(visible({ ...actor, x: 7 })).toBe(false)
  })

  it('excludes actors behind the camera, past the far plane, or outside vertically', () => {
    const visible = makeActorViewportVisibilityProbe(cameraAtOrigin())
    expect(visible({ ...actor, z: 15 })).toBe(false)
    expect(visible({ ...actor, z: -110 })).toBe(false)
    expect(visible({ ...actor, y: 7 })).toBe(false)
  })

  it('uses the current camera pose and projection on each selection', () => {
    const camera = cameraAtOrigin()
    const visible = makeActorViewportVisibilityProbe(camera)
    const nearby = { ...actor, x: 12 }
    expect(visible(nearby)).toBe(false)
    camera.position.x = 12
    expect(visible(nearby)).toBe(true)
    expect(visible(actor)).toBe(false)
    camera.aspect = 2.5
    camera.updateProjectionMatrix()
    expect(visible(actor)).toBe(true)
  })
})

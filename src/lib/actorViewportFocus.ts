import { Box3, Frustum, Matrix4, type Camera } from 'three'

export type ActorViewportBounds = {
  x: number
  y: number
  z: number
  height: number
  radius: number
}
export type ActorViewportVisibility = (actor: ActorViewportBounds) => boolean

// A partially visible actor is still onscreen. Sample the current camera at
// click time rather than keeping another per-frame visibility list.
export const makeActorViewportVisibilityProbe = (camera: Camera): ActorViewportVisibility => {
  const projection = new Matrix4()
  const frustum = new Frustum()
  const bounds = new Box3()

  return ({ x, y, z, height, radius }) => {
    camera.updateWorldMatrix(true, false)
    projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    frustum.setFromProjectionMatrix(projection, camera.coordinateSystem)
    bounds.min.set(x - radius, y, z - radius)
    bounds.max.set(x + radius, y + height, z + radius)
    return frustum.intersectsBox(bounds)
  }
}

import { shellCounts, shellVisibleTopCounts, upright } from './ldrawShell'
import { getLDrawLinePixelDensity } from './ldrawLineVisibility'
import { Frustum, Matrix4, Vector2, type Box3, type Camera, type InstancedMesh } from 'three'

const viewport = new Vector2()
const view = new Matrix4()
const clip = new Matrix4()
const frustum = new Frustum()

/**
 * Authored structures are usually contiguous in a mould batch. Three first
 * culls the whole batch by sphere. Walk backwards only to the last box that
 * could contribute a pixel: a shorter prefix needs no reordering, matrix or
 * colour uploads, extra draws, or instanceId remaps.
 */
export function visibleBodyPrefix(bounds: readonly Box3[], camera: Camera, matrixWorld: Matrix4) {
  clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(matrixWorld)
  frustum.setFromProjectionMatrix(clip)
  // Allow for the Float32 instance matrix and shader arithmetic. These are
  // full transformed mould bounds, not centres or guessed stud dimensions.
  for (const plane of frustum.planes) plane.constant += .025
  let n = bounds.length
  while (n > 0 && !frustum.intersectsBox(bounds[n - 1])) n--
  return n
}

/** Only the colour draw sees the reduced count. Three's shadow camera uses
 * onBeforeShadow, not this hook. Prepared uploads and any other partial
 * draw must keep their own limits. Recycled meshes read the current bounds.
 */
export function limitLDrawBodyDrawRange(
  mesh: InstancedMesh,
  currentBounds: () => readonly Box3[] | undefined,
  isWideTerrainLod?: () => boolean,
) {
  const before = mesh.onBeforeRender, after = mesh.onAfterRender
  const shell = shellCounts.get(mesh.geometry)
  const visibleTop = shellVisibleTopCounts.get(mesh.geometry)
  let distant = false
  let midDistant = false
  let trimmed = false
  let previous: number | undefined
  mesh.onBeforeRender = (renderer, scene, camera, geometry, material, group) => {
    before.call(mesh, renderer, scene, camera, geometry, material, group)
    if (!mesh.frustumCulled || mesh.geometry !== geometry) return
    const bounds = currentBounds()
    if (!bounds || bounds.length !== mesh.count) return
    if (shell && mesh.boundingBox && geometry.drawRange.start === 0 && geometry.drawRange.count === Infinity &&
        upright(mesh.matrixWorld)) {
      const camY = camera.matrixWorld.elements[13]
      const baseY = mesh.matrixWorld.elements[13]
      const cameraAboveAll = camY > mesh.boundingBox.max.y + baseY + 1
      const wideLod = Boolean(isWideTerrainLod?.())
      const cameraAboveBase = wideLod && camY > mesh.boundingBox.min.y + baseY + 2
      if (cameraAboveAll || cameraAboveBase) {
        renderer.getSize(viewport)
        view.multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld)
        const density = getLDrawLinePixelDensity(mesh.boundingBox, view, camera.projectionMatrix,
          viewport.x, viewport.y) * mesh.matrixWorld.getMaxScaleOnAxis()
        if (wideLod) {
          // On 30k+ brick panoramas, strip sub-pixel studs (<~2.5px wide, <1px tall)
          // and always strip occluded hollow underside tubes when viewing from above.
          // Hysteresis on both bands prevents frame-to-frame popping during rapid panning.
          distant = density <= (distant ? 5.4 : 4.6)
          midDistant = density <= (midDistant ? 7.4 : 6.4)
          if (distant) {
            geometry.setDrawRange(0, shell)
            trimmed = true
          } else if (visibleTop && (cameraAboveAll || midDistant)) {
            geometry.setDrawRange(0, visibleTop)
            trimmed = true
          }
        } else {
          // A stud is .6 studs wide. Restore detail before it spans a CSS pixel.
          distant = density <= (distant ? 1.6 : 1.35)
          if (distant) {
            geometry.setDrawRange(0, shell)
            trimmed = true
          }
        }
      }
    }
    previous = mesh.count
    mesh.count = visibleBodyPrefix(bounds, camera, mesh.matrixWorld)
  }
  mesh.onAfterRender = (renderer, scene, camera, geometry, material, group) => {
    if (trimmed) { geometry.setDrawRange(0, Infinity); trimmed = false }
    if (previous !== undefined) { mesh.count = previous; previous = undefined }
    after.call(mesh, renderer, scene, camera, geometry, material, group)
  }
}

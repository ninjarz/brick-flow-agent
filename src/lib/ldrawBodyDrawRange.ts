import { Frustum, Matrix4, type Box3, type Camera, type InstancedMesh } from 'three'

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
export function limitLDrawBodyDrawRange(mesh: InstancedMesh, currentBounds: () => readonly Box3[] | undefined) {
  const before = mesh.onBeforeRender, after = mesh.onAfterRender
  let previous: number | undefined
  mesh.onBeforeRender = (renderer, scene, camera, geometry, material, group) => {
    before.call(mesh, renderer, scene, camera, geometry, material, group)
    if (!mesh.frustumCulled || mesh.geometry !== geometry) return
    const bounds = currentBounds()
    if (!bounds || bounds.length !== mesh.count) return
    previous = mesh.count
    mesh.count = visibleBodyPrefix(bounds, camera, mesh.matrixWorld)
  }
  mesh.onAfterRender = (renderer, scene, camera, geometry, material, group) => {
    if (previous !== undefined) { mesh.count = previous; previous = undefined }
    after.call(mesh, renderer, scene, camera, geometry, material, group)
  }
}

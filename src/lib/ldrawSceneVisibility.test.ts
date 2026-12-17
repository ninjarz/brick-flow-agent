import { Frustum, Matrix4, PerspectiveCamera, Raycaster, Vector3 } from 'three'
import { expect, it } from 'vitest'
import { getBrickObbCameraPeekAlpha, updateCameraPeekSphere } from './cameraPeekShader'
import { loadLDrawGeneratedVisual } from './ldrawGeneratedVisualLoader'
import { buildLDrawSceneBatches, createLDrawBatchMesh } from './ldrawSceneBatches'
import { makeBrick } from './planUtils'

it('keeps the right wall pickable through a full orbit, including an actor cutaway across batches', async () => {
  await loadLDrawGeneratedVisual(['3001'])
  const walls = [
    makeBrick('brick-2x4', 'red', -2, 2, 3),
    makeBrick('brick-2x4', 'blue', 3, 2, -2, 1),
    makeBrick('brick-2x4', 'gray', -2, 2, -5),
    makeBrick('brick-2x4', 'tan', -5, 2, -2, 1),
  ]
  const rim = makeBrick('brick-2x4', 'gray', 3.5, 2, 3)
  // Four distant blocks of the very same mould. Interleave the wall IDs
  // so the original global instance index cannot identify a local hit.
  const bricks = walls.flatMap((wall, i) => [wall, ...Array.from({ length: 200 }, (_, j) =>
    makeBrick('brick-2x4', 'gray', (i % 2 ? 1 : -1) * (60 + j % 10 * 4), 0, (i < 2 ? 1 : -1) * (60 + Math.floor(j / 10) * 2)),
  )])
  bricks.push(rim)
  const options = {
    excludedIds: new Set<string>(), highlightedIds: new Set<string>(),
    supportedByBrickId: new Map<string, boolean>(), showEdges: true,
  }
  const original = buildLDrawSceneBatches(bricks, options)
  const spatial = buildLDrawSceneBatches(bricks, { ...options, spatialBodies: true }, original)
  expect(original.meshBatches).toHaveLength(1)
  expect(spatial.meshBatches.length).toBeGreaterThan(1)
  expect(spatial.lineBatches.length).toBe(original.lineBatches.length)
  spatial.lineBatches.forEach((batch, i) => expect(batch).toBe(original.lineBatches[i]))

  const meshes = spatial.meshBatches.map(createLDrawBatchMesh)
  const actor = { x: 0, y: 0, z: 0, height: 4.8 }
  const camera = new PerspectiveCamera(42, 1, .1, 40)
  const forward = new Vector3()
  try {
    expect(meshes.every(mesh => mesh.castShadow && mesh.receiveShadow)).toBe(true)
    for (const [i, [x, z]] of [[0, 15], [15, 0], [0, -15], [-15, 0]].entries()) {
      camera.position.set(x, 2.5, z)
      camera.lookAt(0, 2.5, 0)
      camera.updateMatrixWorld()
      camera.getWorldDirection(forward)
      const frustum = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
      const visible = meshes.filter(mesh => frustum.intersectsObject(mesh))
      const ray = new Raycaster(camera.position, forward, camera.near, camera.far)
      const pick = () => {
        const hit = ray.intersectObjects(visible)[0]
        const index = meshes.findIndex(mesh => mesh === hit.object)
        return spatial.meshBatches[index].instances[hit.instanceId!].brick.id
      }
      // The front wall is beyond the near-camera cut. Selecting the actor
      // opens only that wall: the back wall remains a real pick target.
      updateCameraPeekSphere(camera.position, forward, true)
      expect(pick()).toBe(walls[i].id)
      updateCameraPeekSphere(camera.position, forward, true, undefined, camera.matrixWorld, actor)
      expect(pick()).toBe(walls[(i + 2) % 4].id)
      if (i === 0) {
        const edge = spatial.lineBatches.flatMap(batch => batch.sources).find(source => source.brick === rim)!
        const alpha = getBrickObbCameraPeekAlpha(edge.matrix, meshes[0].geometry.boundingBox!)
        expect(alpha).toBeGreaterThan(0)
        expect(alpha).toBeLessThan(.999)
      }
    }
  } finally {
    updateCameraPeekSphere(camera.position, forward, false)
    for (const mesh of meshes) { mesh.dispose(); mesh.material.dispose() }
  }
  const selected = buildLDrawSceneBatches(bricks, { ...options, spatialBodies: true, selectedId: walls[0].id }, spatial)
  expect(selected.individualBricks).toEqual([walls[0]])
  expect(selected.meshBatches.some(batch => batch.instances.some(instance => instance.brick === walls[0]))).toBe(false)
  expect(buildLDrawSceneBatches(bricks, options, spatial).meshBatches).toHaveLength(1)
}, 15_000)

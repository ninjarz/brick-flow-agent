import { indexedBody } from './ldrawIndexedBody'
import { shellFirst, shellCounts, shellVisibleTopCounts } from './ldrawShell'
import { createLoadedLDrawBodyGeometry } from './ldrawVisualGeometry'
import { Box3, BoxGeometry, Frustum, Group, Matrix4, OrthographicCamera, PerspectiveCamera, Raycaster, Scene, Vector2, Vector3, type Camera, type WebGLRenderer } from 'three'
import { expect, it } from 'vitest'
import { brickById } from '../data/basicBricks'
import { LONG_ROAD_APPROACHES, LONG_ROAD_ID } from '../data/journeyWestLongRoad'
import { createDefaultWorldScenario } from '../data/worldScenarios'
import { visibleBodyPrefix } from './ldrawBodyDrawRange'
import { loadLDrawGeneratedVisual } from './ldrawGeneratedVisualLoader'
import { buildLDrawSceneBatches, createLDrawBatchMesh, updateLDrawBatchMesh } from './ldrawSceneBatches'
import { makeBrick } from './planUtils'
import { startWorldScenario } from './worldScenarioImport'
import { createWorldHiddenTargetIndex } from './worldVisibility'

const scene = new Scene(), group = new Group()
const renderer = { getSize: (v: Vector2) => v.set(800, 600) } as WebGLRenderer

function draw(mesh: ReturnType<typeof createLDrawBatchMesh>, camera: Camera) {
  const args = [renderer, scene, camera, mesh.geometry, mesh.material, group] as const
  mesh.onBeforeRender(...args)
  const count = mesh.count
  mesh.onAfterRender(...args)
  return count
}

it('skips a hidden suffix only for the colour pass, without changing picking, uploads or pooled meshes', () => {
  const geometry = new BoxGeometry(1, 1, 1)
  const batch = {
    key: 'terrain', geometry, print: false, doubleSide: false, cullTail: true,
    instances: [10, 0, 20].map(x => ({
      brick: makeBrick('brick-1x1', 'red', x, 0, 0),
      matrix: new Matrix4().makeTranslation(x, 0, -5), color: '#ff0000',
    })),
  }
  const mesh = createLDrawBatchMesh(batch)
  const camera = new PerspectiveCamera(42, 1, .1, 300)
  const before = [mesh.instanceMatrix.version, mesh.instanceColor!.version]
  expect(draw(mesh, camera)).toBe(2)
  expect(mesh.count).toBe(3)
  expect(mesh.castShadow && mesh.receiveShadow).toBe(true)
  expect([mesh.instanceMatrix.version, mesh.instanceColor!.version]).toEqual(before)
  const ray = new Raycaster(new Vector3(20, 0, 0), new Vector3(0, 0, -1))
  expect(ray.intersectObject(mesh)[0].instanceId).toBe(2)
  mesh.frustumCulled = false
  expect(draw(mesh, camera)).toBe(3)
  mesh.frustumCulled = true
  mesh.count = 1
  expect(draw(mesh, camera)).toBe(1)
  updateLDrawBatchMesh(mesh, { ...batch, cullTail: false })
  expect(draw(mesh, camera)).toBe(3)
  updateLDrawBatchMesh(mesh, { ...batch, instances: [batch.instances[1], batch.instances[2]] })
  expect(draw(mesh, camera)).toBe(1)
  mesh.position.x = -20
  mesh.updateMatrixWorld(true)
  expect(draw(mesh, camera)).toBe(2)
  mesh.position.x = 100
  mesh.updateMatrixWorld(true)
  expect(draw(mesh, camera)).toBe(0)
  expect(mesh.count).toBe(2)
  mesh.dispose(); mesh.material.dispose(); geometry.dispose()
})

it('keeps overhangs and a rounding margin even on an orthographic camera', () => {
  const camera = new OrthographicCamera(-2, 2, 2, -2, .1, 100)
  const boxes = [1.99, 2.001, 2.1].map(x => new Box3(new Vector3(x, 0, -10), new Vector3(15, 1, -5)))
  expect(visibleBodyPrefix(boxes, camera, new Matrix4())).toBe(2)
  expect(visibleBodyPrefix(boxes, camera, new Matrix4().makeTranslation(-16, 0, 0))).toBe(3)
})

/** PROFILE_LDRAW_BODY=1 npx vitest run src/lib/ldrawBodyDrawRange.test.ts
 * CPU submission oracle only. Samples both authored approaches in imported
 * coordinates. No tiling, no lines, prints, individual bricks, shadow pass
 * or claim about hardware performance.
 */
it.skipIf(process.env.PROFILE_LDRAW_BODY !== '1')('measures actual Long Road body draws and checks every skipped AABB', async () => {
  const asset = createDefaultWorldScenario('zh-CN', LONG_ROAD_ID)!
  const { plan, world } = startWorldScenario(asset)!
  const hidden = createWorldHiddenTargetIndex(world.hiddenTargets, plan.structures ?? [])
  const visible = plan.bricks.filter(brick => !hidden.hiddenBrickIds.has(brick.id))
  await loadLDrawGeneratedVisual([...new Set(visible.flatMap(brick => {
    const part = brickById.get(brick.brickId)
    return part?.pack === 'lego' ? [part.partNumber] : []
  }))])
  const batches = buildLDrawSceneBatches(visible, {
    highlightedIds: new Set(), supportedByBrickId: new Map(), excludedIds: new Set(),
    spatialBodies: true, showEdges: false,
  })
  const meshes = batches.meshBatches.map(createLDrawBatchMesh)
  const camera = new PerspectiveCamera(42, 1070 / 420, .1, 2400)
  const dx = plan.bricks[0].pose.xStud - asset.plan.bricks[0].pose.xStud
  const dz = plan.bricks[0].pose.zStud - asset.plan.bricks[0].pose.zStud
  const frustum = new Frustum(), matrix = new Matrix4(), box = new Box3()
  let missed = 0
  const sample = (target: Vector3, offset: Vector3, view: Camera = camera) => {
    view.position.copy(target).add(offset)
    view.lookAt(target)
    view.updateMatrixWorld(true)
    frustum.setFromProjectionMatrix(matrix.multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse))
    let before = 0, after = 0, draws = 0, kept = 0
    for (const mesh of meshes) {
      if (!frustum.intersectsObject(mesh)) continue
      const triangles = (mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position').count) / 3
      const n = draw(mesh, view)
      draws++
      if (n > 0) kept++
      before += triangles * mesh.count
      after += triangles * n
      for (let i = n; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix)
        if (frustum.intersectsBox(box.copy(mesh.geometry.boundingBox!).applyMatrix4(matrix))) missed++
      }
    }
    return { before, after, draws, kept }
  }
  const targets = Object.values(LONG_ROAD_APPROACHES).flat().map(p => new Vector3(p.x + dx, p.y, p.z + dz))
  const axis = new Vector3(0, 1, 0)
  const samples = targets.flatMap(p => Array.from({ length: 12 }, (_, i) =>
    sample(p, new Vector3(-3, 5.5, 11).applyAxisAngle(axis, i * Math.PI / 6))))
  const mean = (key: keyof typeof samples[number]) => samples.reduce((n, s) => n + s[key], 0) / samples.length
  // Frame every real body mesh. A fixed opening-village camera does not
  // contain the far western sectors once the map is expanded.
  const fullBounds = new Box3()
  for (const mesh of meshes) {
    mesh.computeBoundingBox()
    fullBounds.union(box.copy(mesh.boundingBox!).applyMatrix4(mesh.matrixWorld))
  }
  const center = fullBounds.getCenter(new Vector3())
  const extent = fullBounds.getSize(new Vector3()).multiplyScalar(0.51)
  const overhead = new OrthographicCamera(-extent.x, extent.x, extent.z, -extent.z, .1, extent.y * 2 + 40)
  overhead.up.set(0, 0, -1)
  const overview = sample(center, new Vector3(0, extent.y + 20, 0), overhead)
  console.log({ authored: plan.bricks.length, visible: visible.length, batches: meshes.length, samples: samples.length,
    triangles: [mean('before'), mean('after')], draws: [mean('draws'), mean('kept')], overview, missed })
  expect(missed).toBe(0)
  expect(mean('after')).toBeLessThan(mean('before'))
  expect(overview.draws).toBe(meshes.length)
  expect(overview.after).toBe(overview.before)
  for (const mesh of meshes) { mesh.dispose(); mesh.material.dispose() }
}, 90_000)

it('keeps the underside for close views, tilted transforms, BVH picking and subsequent shadow draws', async () => {
  await loadLDrawGeneratedVisual(['3001'])
  const brick = makeBrick('brick-2x4', 'red', 0, 0, 0)
  const def = brickById.get(brick.brickId)!
  const body = createLoadedLDrawBodyGeometry(def.partNumber, def.footprint)!
  const geometry = shellFirst(indexedBody(body))
  const prefix = shellCounts.get(geometry)!
  expect(prefix).toBeGreaterThan(0)
  expect(prefix).toBeLessThan(geometry.index!.count)
  const initial = geometry.index!.array.slice()
  const mesh = createLDrawBatchMesh({
    key: 'test', geometry, print: false, doubleSide: false, cullTail: true,
    instances: [{ brick, matrix: new Matrix4(), color: '#ff0000' }],
  })
  expect(geometry.index!.array).toEqual(initial)
  const camera = new PerspectiveCamera(42, 1, .1, 2000)
  const range = (y: number) => {
    camera.position.set(0, y, 25)
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld()
    const args = [renderer, scene, camera, geometry, mesh.material, group] as const
    mesh.onBeforeRender(...args)
    const value = geometry.drawRange.count
    mesh.onAfterRender(...args)
    expect(geometry.drawRange.count).toBe(Infinity)
    return value
  }
  expect(range(500)).toBe(Infinity)
  expect(range(1000)).toBe(prefix)
  expect(range(5)).toBe(Infinity)
  expect(range(-500)).toBe(Infinity)
  mesh.matrixWorld.makeRotationX(Math.PI / 2)
  expect(range(500)).toBe(Infinity)
  mesh.material.dispose()
})

it('uses 3-stage wide-terrain LOD: strips hollow underside tubes from above and sub-pixel studs at panorama range', async () => {
  await loadLDrawGeneratedVisual(['3001'])
  const brick = makeBrick('brick-2x4', 'red', 0, 0, 0)
  const def = brickById.get(brick.brickId)!
  const body = createLoadedLDrawBodyGeometry(def.partNumber, def.footprint)!
  const geometry = shellFirst(indexedBody(body))
  const outerShell = shellCounts.get(geometry)!
  const visibleTop = shellVisibleTopCounts.get(geometry)!
  expect(outerShell).toBeGreaterThan(0)
  expect(visibleTop).toBeGreaterThan(outerShell)
  expect(visibleTop).toBeLessThan(geometry.index!.count)
  const mesh = createLDrawBatchMesh({
    key: 'wide-test', geometry, print: false, doubleSide: false, cullTail: true, wideTerrainLod: true,
    instances: [{ brick, matrix: new Matrix4(), color: '#ff0000' }],
  })
  const camera = new PerspectiveCamera(42, 1, .1, 2000)
  const range = (y: number, z = 25) => {
    camera.position.set(0, y, z)
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld()
    const args = [renderer, scene, camera, geometry, mesh.material, group] as const
    mesh.onBeforeRender(...args)
    const value = geometry.drawRange.count
    mesh.onAfterRender(...args)
    expect(geometry.drawRange.count).toBe(Infinity)
    return value
  }
  // Close overhead: keeps top studs, drops occluded hollow underside tubes.
  expect(range(18, 20)).toBe(visibleTop)
  // Panorama distance (density <= 4.6 px/stud): drops both underside tubes and sub-pixel studs.
  expect(range(160, 220)).toBe(outerShell)
  // Looking up from below: keeps full geometry including underside.
  expect(range(-15, 25)).toBe(Infinity)
  mesh.material.dispose()
})

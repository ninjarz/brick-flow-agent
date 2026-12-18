import { BoxGeometry, Matrix4, Raycaster, Vector3, type InstancedMesh } from 'three'
import { beforeAll, describe, expect, it } from 'vitest'
import { brickById } from '../data/basicBricks'
import { getVisibleBricksDuringPlacement } from './brickPlacementPreview'
import { loadLDrawGeneratedVisual } from './ldrawGeneratedVisualLoader'
import { buildLDrawSceneBatches, createLDrawBatchMesh, createPickupLDrawBatchMesh, getPickupLDrawSceneBatches, type LDrawSceneBatches } from './ldrawSceneBatches'
import { makeBrick } from './planUtils'

beforeAll(() => loadLDrawGeneratedVisual(['3005', '3024', '3068bpbf71043s60']), 30_000)

function fixture() {
  const print = [...brickById.values()].find(def => def.partNumber === '3068bpbf71043s60')!
  const bricks = Array.from({ length: 802 }, (_, i) =>
    makeBrick(i === 2 || i === 77 ? print.id : i === 502 ? 'plate-1x1' : 'brick-1x1', i === 3 || i === 210 ? 'trans-clear' : i % 5 ? 'blue' : 'red',
      i * 2, 0, i % 9))
  const ids = bricks.slice(1, 68).map(b => b.id)
  const options = { selectedId: ids[0], highlightedIds: new Set(ids.slice(1)), excludedIds: new Set<string>(),
    hiddenPrintIds: new Set<string>(), supportedByBrickId: new Map<string, boolean>([[bricks[210].id, false]]),
    showEdges: true, keepSelectionInBaseBatches: true, spatialBodies: true, streamInk: true }
  return { bricks, ids, options, visible: getVisibleBricksDuringPlacement(bricks, ids), settled: buildLDrawSceneBatches(bricks, options) }
}

function visualRecords(scene: LDrawSceneBatches) {
  return {
    bodies: scene.meshBatches.flatMap(batch => batch.instances.map(item =>
      [item.brick.id, batch.geometry.uuid, item.matrix.toArray(), item.color, batch.doubleSide, batch.opacity])).sort(),
    individuals: scene.individualBricks.map(b => b.id),
    prints: scene.printBatches.map(batch => [batch.key, batch.brickIds, [...batch.triangleBrickIndices],
      [...batch.geometry.getAttribute('position').array], [...batch.geometry.getAttribute('color').array]]),
    ink: scene.lineCells?.flatMap(cell => cell.group.items.map(item =>
      [cell.key, cell.group.color, item.brick.id, item.matrix.toArray(), item.points.length])),
    extras: scene.lineBatches.map(line => [line.key, line.color, [...line.points]]),
  }
}

describe('large scene pickup snapshot', () => {
  it('matches full-detail bodies, ink, individually sorted transparencies, artwork and pick owners without touching the settled snapshot', () => {
    const { bricks, ids, options, visible, settled } = fixture()
    const candidate = getPickupLDrawSceneBatches(visible, options, settled)!
    expect(candidate).toBeDefined()
    expect(candidate.printBatches.length).toBeGreaterThan(0)
    expect(visualRecords(candidate)).toEqual(visualRecords(buildLDrawSceneBatches(visible, options, settled)))
    expect(candidate.lineCells!.some(cell => settled.lineCells!.includes(cell))).toBe(true)
    expect(candidate.meshBatches.some(batch => settled.meshBatches.includes(batch))).toBe(true)
    expect(settled.individualBricks.some(b => ids.includes(b.id))).toBe(true)
    expect(buildLDrawSceneBatches(bricks, options, settled)).toBe(settled)
  })

  it('refuses a changed pose, reordering, a direct deletion, a partial lift, or a changed display policy', () => {
    const { bricks, visible, options, settled } = fixture()
    expect(getPickupLDrawSceneBatches([{ ...visible[0], pose: { ...visible[0].pose, yStud: 1 } }, ...visible.slice(1)], options, settled)).toBeUndefined()
    expect(getPickupLDrawSceneBatches([...visible].reverse(), options, settled)).toBeUndefined()
    expect(getPickupLDrawSceneBatches(visible.slice(1), options, settled)).toBeUndefined()
    expect(getPickupLDrawSceneBatches(bricks.slice(2), options, settled)).toBeUndefined()
    expect(getPickupLDrawSceneBatches(visible, { ...options, supportedByBrickId: new Map() }, settled)).toBeUndefined()
    expect(getPickupLDrawSceneBatches(visible, { ...options, hiddenPrintIds: new Set([visible[0].id]) }, settled)).toBeUndefined()
    expect(getPickupLDrawSceneBatches(visible, { ...options, showEdges: false }, settled)).toBeUndefined()
  })
})

it('keeps exact-distance pick ties and immediate cancel on the original meshes', () => {
  const geometry = new BoxGeometry()
  const instances = Array.from({ length: 33 }, (_, i) => ({
    brick: makeBrick('brick-1x1', 'red', i, 0, 0),
    matrix: new Matrix4().makeTranslation(i % 3 ? 0 : 2, 0, 0),
    color: i % 2 === 0 ? '#d86347' : '#074355',
  }))
  const batch = { key: 'exact-ties', geometry, instances, print: false, doubleSide: false, cullTail: true }
  const sources = createLDrawBatchMesh(batch)
  const bits = (mesh: InstancedMesh) => [Array.from(mesh.instanceMatrix.array), Array.from(mesh.instanceColor!.array)]
  const settledBuffers = bits(sources)
  const lifted = { ...batch, instances: instances.filter((_, i) => i % 4 !== 2) }
  const rebuilt = createLDrawBatchMesh(lifted)
  const refitted = createPickupLDrawBatchMesh(lifted, sources)
  const ray = new Raycaster()
  const ordered = (mesh: InstancedMesh) => ray.intersectObject(mesh).map(hit =>
    [hit.instanceId, hit.distance, hit.faceIndex, ...hit.point.toArray()])
  expect(bits(refitted)).toEqual(bits(rebuilt))
  expect(bits(sources)).toEqual(settledBuffers)
  expect(refitted.geometry).toBe(rebuilt.geometry)
  for (const ancestor of [
    new Matrix4(), new Matrix4().makeRotationY(.63).scale(new Vector3(.6, 1.1, 2)).setPosition(7, 5, -10),
  ]) {
    for (const mesh of [sources, rebuilt, refitted]) mesh.matrixWorld.copy(ancestor)
    for (const x of [0, -.5 - 1e-12, -.5, -.5 + 1e-12, .5 - 1e-12, .5, .5 + 1e-12, 2]) {
      ray.set(new Vector3(x, 4, 0).applyMatrix4(ancestor), new Vector3(0, -1, 0).transformDirection(ancestor))
      if (x === 0) expect(ordered(rebuilt).length).toBeGreaterThan(10)
      const beforeCancel = ordered(sources)
      expect(ordered(refitted)).toEqual(ordered(rebuilt))
      expect(ordered(sources)).toEqual(beforeCancel)
    }
  }
  ray.set(new Vector3(0, 10, 0), new Vector3(0, -1, 0))
  for (const mesh of [sources, rebuilt, refitted]) mesh.matrixWorld.identity()
  const stable = ordered(refitted)
  sources.dispose()
  sources.material.dispose()
  expect(ordered(refitted)).toEqual(stable)
  for (const mesh of [rebuilt, refitted]) {
    mesh.dispose()
    mesh.material.dispose()
  }
  geometry.dispose()
})

import { beforeAll, describe, expect, it } from 'vitest'
import { BoxGeometry, Color, DoubleSide, FrontSide, Matrix3, Matrix4, Mesh, MeshStandardMaterial, Raycaster, Vector3 } from 'three'
import { brickById } from '../data/basicBricks'
import { getBrickWorldFrame } from './brickUnits'
import { loadLDrawGeneratedVisual } from './ldrawGeneratedVisualLoader'
import { buildLDrawSceneBatches, partitionLDrawSpatialBodies, clearPreparedLDrawScenes, prepareLDrawSceneBatches, createLDrawBatchMesh, updateLDrawBatchMesh, getBrickOrientedBoundsMatrix, getLDrawSceneMatrix, getPositiveLDrawGeometry } from './ldrawSceneBatches'
import { createLDrawPrintBatchMesh, mergeLDrawPrintBatches, prepareLDrawPrintBatches } from './ldrawPrintBatches'
import { makeBrick } from './planUtils'

describe('exact LEGO render batching', () => {
  beforeAll(() => loadLDrawGeneratedVisual(['3005', '3024', '3068bpbf71043s60']), 30_000)

  it('matches the original nested group transform, including reflected source matrices', () => {
    const brick = makeBrick('brick-1x1', 'red', 2, 3, 4)
    const definition = brickById.get(brick.brickId)!
    for (const source of [[1,0,0,0,1,0,0,0,1], [-1,0,0,0,1,0,0,0,1], [0,1,0,-1,0,0,0,0,1]]) {
      for (const yaw of [0,1,2,3] as const) for (const pitch of [0,1,2,3] as const) {
        const placed = { ...brick, pose: { ...brick.pose, rotationQuarterTurns: yaw, verticalQuarterTurns: pitch, rollQuarterTurns: 1 as const, orientationMatrix: source as NonNullable<typeof brick.pose.orientationMatrix> } }
        const frame = getBrickWorldFrame(definition, placed.pose)
        const root = new Mesh(); root.position.set(frame.x, frame.y, frame.z)
        const y = new Mesh(); y.rotation.y = -yaw*Math.PI/2; root.add(y)
        const x = new Mesh(); x.rotation.x = pitch === 3 ? Math.PI/2 : pitch === 2 ? Math.PI : -pitch*Math.PI/2; y.add(x)
        const z = new Mesh(); z.rotation.z = Math.PI/2; x.add(z)
        const leaf = new Mesh(); leaf.matrix.set(source[0],source[1],source[2],0,source[3],source[4],source[5],0,source[6],source[7],source[8],0,0,0,0,1); leaf.matrixAutoUpdate=false; z.add(leaf); root.updateMatrixWorld(true)
        const point = new Vector3(.2,.7,-.4)
        expect(point.clone().applyMatrix4(getLDrawSceneMatrix(definition,placed)).distanceTo(point.clone().applyMatrix4(leaf.matrixWorld))).toBeLessThan(1e-12)
      }
    }
  })

  it('keeps reflected world vertices and front faces with positive instance matrices', () => {
    const geometry = new BoxGeometry(1,2,3).toNonIndexed()
    const source = new Matrix4().makeScale(-1,1,1).setPosition(4,5,6)
    const result = getPositiveLDrawGeometry(geometry,source)
    expect(result.matrix.determinant()).toBeGreaterThan(0)
    expect(result.geometry.index!.getX(1)).toBe(2)
    for(let i=0;i<geometry.getAttribute('position').count;i++) {
      const expected = new Vector3().fromBufferAttribute(geometry.getAttribute('position'),i).applyMatrix4(source)
      const actual = new Vector3().fromBufferAttribute(result.geometry.getAttribute('position'),i).applyMatrix4(result.matrix)
      expect(actual.distanceTo(expected)).toBeLessThan(1e-12)
    }
    expect(getPositiveLDrawGeometry(geometry,source).geometry).toBe(result.geometry)
  })

  it('batches opaque bodies and retains transparent, selected and transformed pieces individually', () => {
    const pieces = Array.from({length:12},(_,i)=>makeBrick('brick-1x1',i===2?'trans-clear':'red',i*2,0,0))
    const result = buildLDrawSceneBatches(pieces,{selectedId:pieces[0].id,excludedIds:new Set([pieces[1].id]),highlightedIds:new Set(),supportedByBrickId:new Map(),showEdges:true})
    expect(result.individualBricks.map(p=>p.id)).toEqual(pieces.slice(0,3).map(p=>p.id))
    expect(result.meshBatches).toHaveLength(1)
    expect(result.meshBatches[0].instances).toHaveLength(9)
    expect(result.lineBatches.reduce((n,b)=>n+b.points.length,0)).toBeGreaterThan(0)
  })

  it('returns the same exact hit point and instance ID with BVH picking', () => {
    const geometry = new BoxGeometry(1,1,1)
    const brick = makeBrick('brick-1x1','red',0,0,0)
    const matrix = new Matrix4().makeTranslation(3,0,0)
    const batch = createLDrawBatchMesh({key:'test',geometry,print:false,doubleSide:false,instances:[{brick,matrix,color:'#ff0000'}]})
    batch.updateMatrixWorld(true)
    const reference = new Mesh(geometry,new MeshStandardMaterial({side:FrontSide}));reference.matrixWorld.copy(matrix)
    const ray = new Raycaster(new Vector3(3,0,5),new Vector3(0,0,-1))
    const expected=ray.intersectObject(reference)[0]
    const actual=ray.intersectObject(batch)[0]
    expect(actual.instanceId).toBe(0); expect(actual.point.distanceTo(expected.point)).toBeLessThan(1e-12)
    const color = new Color(); batch.getColorAt(0,color);expect(color.getHexString()).toBe('ff0000')
    expect(batch.material.side).not.toBe(DoubleSide)
    batch.dispose();batch.material.dispose()
  })

  it('preserves individual risk-colour transparency when batching', () => {
    const brick = makeBrick('brick-1x1', 'red', 0, 0, 0)
    const options = { excludedIds: new Set<string>(), highlightedIds: new Set<string>(), supportedByBrickId: new Map<string, boolean>(), showEdges: false }
    const result = buildLDrawSceneBatches([brick], {
      ...options, displayColorByBrickId: new Map([[brick.id, '#ef4444']]),
    })
    expect(result.individualBricks).toHaveLength(0)
    const mesh = createLDrawBatchMesh(result.meshBatches[0])
    expect(mesh.material.transparent).toBe(true)
    expect(mesh.material.opacity).toBe(0.92)
    expect(mesh.material.depthWrite).toBe(false)
    mesh.dispose(); mesh.material.dispose()

    const opaque = createLDrawBatchMesh(buildLDrawSceneBatches([brick], options).meshBatches[0])
    expect(opaque.material.transparent).toBe(false)
    expect(opaque.material.depthWrite).toBe(true)
    opaque.dispose(); opaque.material.dispose()
  })
  it('keeps opaque print colours, normals and editable piece IDs after merging', () => {
    const geometry = new BoxGeometry(1,1,1).toNonIndexed()
    const red = makeBrick('brick-1x1','red',0,0,0), blue = makeBrick('brick-1x1','blue',0,0,0)
    const source = {key:'ink',geometry,print:true,doubleSide:false,instances:[
      {brick:red,matrix:new Matrix4().makeTranslation(-3,0,0),color:'#ff0000'},
      {brick:blue,matrix:new Matrix4().makeTranslation(3,0,0),color:'#0000ff'},
    ]}
    const batches=mergeLDrawPrintBatches([source])
    expect(batches.reduce((n,b)=>n+b.geometry.getAttribute('position').count,0)).toBe(72)
    for (const [x,id,hex] of [[-3,red.id,'ff0000'],[3,blue.id,'0000ff']] as const) {
      const ray=new Raycaster(new Vector3(x,0,5),new Vector3(0,0,-1))
      const results=batches.flatMap(batch=>ray.intersectObject(createLDrawPrintBatchMesh(batch)).map(hit=>({hit,batch})))
      expect(results).toHaveLength(1)
      const {hit,batch}=results[0]
      expect(batch.brickIds[batch.triangleBrickIndices[hit.faceIndex!]]).toBe(id)
      expect(new Color().fromBufferAttribute(batch.geometry.getAttribute('color'),hit.face!.a).getHexString()).toBe(hex)
      expect(hit.point.z).toBeCloseTo(.5)
    }
    const reused=mergeLDrawPrintBatches([source],batches)
    expect(reused[0]).toBe(batches[0])
    // Adding/removing another piece in a mould batch must not rebuild chunks
    // whose actual geometry, colours and piece transforms are unchanged.
    const equivalent = mergeLDrawPrintBatches([{ ...source, instances: [...source.instances] }], batches)
    expect(equivalent).toEqual(batches)
    expect(equivalent[0]).toBe(batches[0])
  })

  it('reuses unaffected body and edge batches when selecting another piece', () => {
    const pieces=[makeBrick('brick-1x1','red',0,0,0),makeBrick('plate-1x1','blue',40,0,0)]
    const options={excludedIds:new Set<string>(),highlightedIds:new Set<string>(),supportedByBrickId:new Map<string,boolean>(),showEdges:true}
    const first=buildLDrawSceneBatches(pieces,options)
    const second=buildLDrawSceneBatches(pieces,{...options,selectedId:pieces[0].id},first)
    expect(second.meshBatches[0]).toBe(first.meshBatches[1])
    expect(second.lineBatches[0]).toBe(first.lineBatches[1])
    expect(second.individualBricks[0]).toBe(pieces[0])
  })

  it('keeps selected artwork in its unchanged batch, but removes it during movement', () => {
    const definition = [...brickById.values()].find(def => def.partNumber === '3068bpbf71043s60')!
    const brick = makeBrick(definition.id, definition.colors[0], 0, 0, 0)
    const options = { excludedIds: new Set<string>(), highlightedIds: new Set<string>(), supportedByBrickId: new Map<string, boolean>(), showEdges: true }
    const initial = buildLDrawSceneBatches([brick], options)
    expect(initial.printBatches.length).toBeGreaterThan(0)
    const selected = buildLDrawSceneBatches([brick], { ...options, selectedId: brick.id }, initial)
    expect(selected.printBatches[0]).toBe(initial.printBatches[0])
    expect(selected.individualBricks).toEqual([brick])
    expect(selected.meshBatches).toHaveLength(0)
    const moving = buildLDrawSceneBatches([brick], { ...options, selectedId: brick.id, excludedIds: new Set([brick.id]) }, selected)
    expect(moving.printBatches).toHaveLength(0)
    expect(moving.individualBricks).toEqual([brick])
  })

  it('keeps exact picking with translated and scaled parents and near/far clipping', () => {
    const geometry = new BoxGeometry(1, 1, 1)
    const brick = makeBrick('brick-1x1', 'red', 0, 0, 0)
    const batch = createLDrawBatchMesh({ key: 'parent', geometry, print: false, doubleSide: false, instances: [{ brick, matrix: new Matrix4().makeTranslation(3, 0, 0), color: '#ff0000' }] })
    batch.position.set(2, 0, 0); batch.scale.set(2, 3, 1); batch.updateMatrixWorld(true)
    const reference = new Mesh(geometry, new MeshStandardMaterial())
    reference.matrixAutoUpdate = false
    reference.matrix.copy(batch.matrixWorld).multiply(new Matrix4().makeTranslation(3, 0, 0))
    reference.updateMatrixWorld(true)
    const ray = new Raycaster(new Vector3(8, 0, 5), new Vector3(0, 0, -1))
    expect(ray.intersectObject(batch)[0].point.distanceTo(ray.intersectObject(reference)[0].point)).toBeLessThan(1e-12)
    ray.far = 4
    expect(ray.intersectObject(batch)).toHaveLength(0)
    batch.dispose(); batch.material.dispose(); reference.material.dispose(); geometry.dispose()
  })

  it('prepares identical print vertices cooperatively and preserves rotated hit normals', async () => {
    const geometry = new BoxGeometry(1, 1, 1).toNonIndexed()
    const brick = makeBrick('brick-1x1', 'red', 0, 0, 0)
    const matrix = new Matrix4().makeRotationY(Math.PI / 2).setPosition(2, 0, 0)
    const source = { key: 'rotated', geometry, print: true, doubleSide: false, instances: [{ brick, matrix, color: '#ff0000' }] }
    const sync = mergeLDrawPrintBatches([source])
    const asyncBatches = await prepareLDrawPrintBatches([source])
    for (const attribute of ['position', 'normal', 'color']) {
      expect(asyncBatches[0].geometry.getAttribute(attribute).array).toEqual(sync[0].geometry.getAttribute(attribute).array)
    }
    const mesh = createLDrawPrintBatchMesh(asyncBatches[0])
    const reference = new Mesh(sync[0].geometry, new MeshStandardMaterial())
    const ray = new Raycaster(new Vector3(2, 0, 5), new Vector3(0, 0, -1))
    const actual = ray.intersectObject(mesh)[0], expected = ray.intersectObject(reference)[0]
    expect(actual.point.distanceTo(expected.point)).toBeLessThan(1e-6)
    expect(actual.face!.normal.distanceTo(expected.face!.normal)).toBeLessThan(1e-6)
    expect(asyncBatches[0].brickIds[asyncBatches[0].triangleBrickIndices[actual.faceIndex!]]).toBe(brick.id)
    mesh.material.dispose(); reference.material.dispose()
    for (const batch of [...sync, ...asyncBatches]) batch.geometry.dispose()
    geometry.dispose()
  })

  it('restores an unchanged large scene without rebuilding its resources', () => {
    const pieces = Array.from({ length: 800 }, (_, i) => makeBrick('brick-1x1', 'red', i * 2, 0, 0))
    const options = { excludedIds: new Set<string>(), highlightedIds: new Set<string>(), supportedByBrickId: new Map<string, boolean>(), showEdges: false }
    const initial = buildLDrawSceneBatches(pieces, options)
    expect(buildLDrawSceneBatches(pieces, { ...options, excludedIds: new Set() }, initial)).toBe(initial)
    options.excludedIds.add(pieces[0].id)
    const changed = buildLDrawSceneBatches(pieces, options, initial)
    expect(changed).not.toBe(initial)
    expect(changed.individualBricks).toContain(pieces[0])
  })

})

it('reuses rigid artwork buffers while preserving world hits, normals and piece identities', () => {
  const geometry = new BoxGeometry(1, 1, 1).toNonIndexed()
  const pieces = [makeBrick('brick-1x1', 'red', 1, 0, 1), makeBrick('brick-1x1', 'blue', 3, 0, 1)]
  const source = { key: 'rigid', geometry, print: true, doubleSide: false, instances: pieces.map((brick, i) => ({ brick, matrix: new Matrix4().makeTranslation(1 + i * 2, 0, 1), color: '#ff0000' })) }
  const original = mergeLDrawPrintBatches([source])
  let previous = original
  for (const delta of [new Matrix4().makeTranslation(0, 10, 0), new Matrix4().makeRotationY(.1).setPosition(16, 20, 0)]) {
    const moved = { ...source, instances: source.instances.map(item => ({ ...item, brick: { ...item.brick, pose: { ...item.brick.pose, yStud: 20 } }, matrix: new Matrix4().multiplyMatrices(delta, item.matrix) })) }
    const reused = mergeLDrawPrintBatches([moved], previous)
    const rebuilt = mergeLDrawPrintBatches([moved])
    expect(reused[0].geometry).toBe(original[0].geometry)
    const actual = createLDrawPrintBatchMesh(reused[0]), reference = createLDrawPrintBatchMesh(rebuilt[0])
    const parent = new Mesh()
    parent.scale.set(-2, .5, 3)
    parent.rotation.y = .3
    parent.add(actual, reference)
    parent.updateMatrixWorld(true)
    const center = new Vector3(1, 0, 1).applyMatrix4(delta)
    const ray = new Raycaster(center.clone().add(new Vector3(0, 0, 5)).applyMatrix4(parent.matrixWorld), new Vector3(0, 0, -1).transformDirection(parent.matrixWorld))
    const hit = ray.intersectObject(actual)[0], expected = ray.intersectObject(reference)[0]
    expect(hit, 'reused artwork hit').toBeDefined()
    expect(expected, 'rebuilt artwork hit').toBeDefined()
    expect(hit.point.distanceTo(expected.point)).toBeLessThan(1e-6)
    const worldNormal = hit.face!.normal.clone().applyNormalMatrix(new Matrix3().getNormalMatrix(actual.matrixWorld))
    expect(worldNormal.distanceTo(expected.face!.normal.clone().applyNormalMatrix(new Matrix3().getNormalMatrix(reference.matrixWorld)))).toBeLessThan(1e-6)
    expect(reused[0].brickIds[reused[0].triangleBrickIndices[hit.faceIndex!]]).toBe(pieces[0].id)
    actual.material.dispose(); reference.material.dispose(); rebuilt[0].geometry.dispose()
    previous = reused
  }
  const changed = { ...source, instances: source.instances.map((item, i) => i === 0 ? { ...item, brick: { ...item.brick }, matrix: new Matrix4().makeTranslation(1, 2, 1) } : item) }
  const changedBatches = mergeLDrawPrintBatches([changed], original)
  expect(changedBatches[0].geometry).not.toBe(original[0].geometry)
  for (const batch of [...changedBatches, ...original]) batch.geometry.dispose()
  geometry.dispose()
})

it('keeps edge buffers through rigid translations and matches freshly generated world endpoints', () => {
  const pieces = [makeBrick('brick-1x1', 'red', 1, 0, 1), makeBrick('brick-1x1', 'blue', 3, 0, 1)]
  const options = { excludedIds: new Set<string>(), highlightedIds: new Set(pieces.map(piece => piece.id)), supportedByBrickId: new Map<string, boolean>(), showEdges: true }
  const original = buildLDrawSceneBatches(pieces, options)
  let previous = original
  for (const height of [10, 20]) {
    const moved = pieces.map(piece => ({ ...piece, pose: { ...piece.pose, yStud: height, xStud: piece.pose.xStud + 32 } }))
    const reused = buildLDrawSceneBatches(moved, options, previous)
    const fresh = buildLDrawSceneBatches(moved, options)
    for (const batch of reused.lineBatches) {
      expect(original.lineBatches.some(line => line.points === batch.points)).toBe(true)
      const expected = fresh.lineBatches.find(line => line.color === batch.color && line.sources.map(source => source.brick.id).join('|') === batch.sources.map(source => source.brick.id).join('|'))!.points
      for (let i = 0; i < batch.points.length; i += 3) {
        const point = new Vector3().fromArray(batch.points, i).applyMatrix4(batch.transform!)
        expect(point.distanceTo(new Vector3().fromArray(expected, i))).toBeLessThan(4e-6)
      }
    }
    previous = reused
  }
})

it('updates reused body storage, dirty spans, bounds and picking after reordering and shrinking', () => {
  const geometry = new BoxGeometry(1, 1, 1)
  const pieces = [0, 1, 2].map(i => makeBrick('brick-1x1', 'red', i * 2, 0, 0))
  const first = { key: 'updates', geometry, print: false, doubleSide: false, instances: pieces.map((brick, i) => ({ brick, matrix: new Matrix4().makeTranslation(i * 2, 0, 0), color: '#ff0000' })) }
  const mesh = createLDrawBatchMesh(first)
  const storage = mesh.instanceMatrix.array
  mesh.instanceMatrix.clearUpdateRanges(); mesh.instanceColor!.clearUpdateRanges()
  const moved = { ...first, instances: first.instances.map((instance, i) => i === 1 ? { ...instance, brick: { ...instance.brick }, matrix: new Matrix4().makeTranslation(9, 0, 0), color: '#0000ff' } : instance) }
  updateLDrawBatchMesh(mesh, moved)
  expect(mesh.instanceMatrix.array).toBe(storage)
  expect(mesh.instanceMatrix.updateRanges).toEqual([{ start: 16, count: 16 }])
  expect(mesh.instanceColor!.updateRanges).toEqual([{ start: 3, count: 3 }])
  mesh.updateMatrixWorld(true)
  const hit = new Raycaster(new Vector3(9, 0, 5), new Vector3(0, 0, -1)).intersectObject(mesh)[0]
  expect(hit.instanceId).toBe(1)
  expect(mesh.boundingBox!.containsPoint(hit.point)).toBe(true)
  const reordered = { ...moved, instances: [moved.instances[2], moved.instances[1]] }
  updateLDrawBatchMesh(mesh, reordered)
  expect(mesh.count).toBe(2)
  expect(new Raycaster(new Vector3(4, 0, 5), new Vector3(0, 0, -1)).intersectObject(mesh)[0].instanceId).toBe(0)
  expect(new Raycaster(new Vector3(0, 0, 5), new Vector3(0, 0, -1)).intersectObject(mesh)).toHaveLength(0)
  expect(() => updateLDrawBatchMesh(mesh, { ...first, instances: [...first.instances, first.instances[0]] })).toThrow('LDRAW_BATCH_CAPACITY')
  mesh.dispose(); mesh.material.dispose(); geometry.dispose()
})

it('uses prepared destination artwork when jumping from another printed step', async () => {
  const definition = [...brickById.values()].find(def => def.partNumber === '3068bpbf71043s60')!
  const pieces = Array.from({ length: 800 }, (_, i) => makeBrick(i === 0 ? definition.id : 'brick-1x1', 'red', i * 2, 0, 0))
  const options = { excludedIds: new Set<string>(), highlightedIds: new Set<string>(), supportedByBrickId: new Map<string, boolean>(), showEdges: true }
  const firstStep = buildLDrawSceneBatches(pieces.slice(0, 1), options)
  await prepareLDrawSceneBatches(pieces)
  const prepared = buildLDrawSceneBatches(pieces, options)
  const finalStep = buildLDrawSceneBatches(pieces, { ...options, highlightedIds: new Set([pieces[1].id]) }, firstStep)
  expect(firstStep.printBatches.length).toBeGreaterThan(0)
  expect(finalStep.printBatches[0].geometry).toBe(prepared.printBatches[0].geometry)
  expect(finalStep.lineBatches.filter(batch => batch.key.startsWith('body:')).map(batch => batch.points))
    .toEqual(prepared.lineBatches.map(batch => batch.points))
  expect(finalStep.lineBatches.some(batch => batch.key.startsWith('highlight:'))).toBe(true)
})

it('keeps large editor body, artwork and ordinary edges when a group highlight changes', () => {
  const printed = [...brickById.values()].find(def => def.partNumber === '3068bpbf71043s60')!
  const pieces = [
    makeBrick('brick-1x1', 'red', 0, 0, 0),
    makeBrick(printed.id, 'red', 3, 0, 0),
    makeBrick('brick-1x1', 'red', 5, 0, 0),
  ]
  const options = {
    excludedIds: new Set<string>(), highlightedIds: new Set<string>(),
    supportedByBrickId: new Map([[pieces[1].id, false]]), showEdges: true, keepSelectionInBaseBatches: true,
  }
  const before = buildLDrawSceneBatches(pieces, options)
  const after = buildLDrawSceneBatches(pieces, { ...options, highlightedIds: new Set(pieces.slice(1).map(piece => piece.id)) }, before)
  expect(before.meshBatches.length).toBeGreaterThan(0)
  expect(before.printBatches.length).toBeGreaterThan(0)
  expect(after.meshBatches).toHaveLength(before.meshBatches.length)
  expect(after.printBatches).toHaveLength(before.printBatches.length)
  before.meshBatches.forEach((batch, index) => expect(after.meshBatches[index]).toBe(batch))
  before.printBatches.forEach((batch, index) => expect(after.printBatches[index]).toBe(batch))
  for (const batch of before.lineBatches) expect(after.lineBatches.find(line => line.key === batch.key)).toBe(batch)
  expect(after.lineBatches.filter(line => line.key.startsWith('highlight:')).flatMap(line => line.sources.map(source => source.brick.id)))
    .toEqual(pieces.slice(1).map(piece => piece.id))
})

it('keeps active print chunks and stationary artwork uploaded across rigid chunk boundary edits', () => {
  const geometry = new BoxGeometry(1, 1, 1).toNonIndexed()
  const pieces = [7.9, 8.1, 8.2].map(x => makeBrick('brick-1x1', 'red', x, 0, 0))
  const source = { key: 'active', scope: 'active' as const, geometry, print: true, doubleSide: false, instances: pieces.slice(0, 2).map(brick => ({ brick, matrix: new Matrix4().makeTranslation(brick.pose.xStud, 0, 0), color: '#ff0000' })) }
  const stationary = { ...source, key: 'stationary', scope: undefined, instances: [{ brick: pieces[2], matrix: new Matrix4().makeTranslation(8.2, 0, 0), color: '#ff0000' }] }
  const first = mergeLDrawPrintBatches([stationary, source])
  const delta = new Matrix4().makeRotationY(Math.PI / 2).setPosition(30, 4, 16)
  const moved = { ...source, instances: source.instances.map(item => ({ ...item, brick: { ...item.brick }, matrix: new Matrix4().multiplyMatrices(delta, item.matrix) })) }
  const reused = mergeLDrawPrintBatches([stationary, moved], first)
  const fresh = mergeLDrawPrintBatches([stationary, moved])
  expect(reused).toHaveLength(first.length)
  for (const batch of reused) expect(first.some(old => old.geometry === batch.geometry)).toBe(true)
  const vertices = (batches: typeof reused) => batches.flatMap(batch => {
    const position = batch.geometry.getAttribute('position')
    return Array.from({ length: position.count }, (_, i) => new Vector3().fromBufferAttribute(position, i).applyMatrix4(batch.transform ?? new Matrix4()).toArray().map(value => value.toFixed(5)).join(','))
  }).sort()
  expect(vertices(reused)).toEqual(vertices(fresh))
  const edited = { ...moved, instances: moved.instances.map((item, i) => i ? { ...item, brick: { ...item.brick, pose: { ...item.brick.pose, xStud: 0, yStud: 2 } }, matrix: item.matrix.clone().setPosition(0, 2, 0) } : item) }
  const rebuilt = mergeLDrawPrintBatches([stationary, edited], reused)
  const reference = mergeLDrawPrintBatches([stationary, edited])
  expect(vertices(rebuilt)).toEqual(vertices(reference))
  for (const batch of new Set([...first, ...reused, ...fresh, ...rebuilt, ...reference].map(batch => batch.geometry))) batch.dispose()
  geometry.dispose()
})

it('changes only the root transform for rigid bodies while retaining upload storage and correct world picking', () => {
  const geometry = new BoxGeometry(1, 1, 1)
  const brick = makeBrick('brick-1x1', 'red', 2, 0, 0)
  const batch = { key: 'body-root', geometry, print: false, doubleSide: false, instances: [{ brick, matrix: new Matrix4().makeTranslation(2, 0, 0), color: '#ff0000' }] }
  const mesh = createLDrawBatchMesh(batch)
  mesh.instanceMatrix.clearUpdateRanges()
  const version = mesh.instanceMatrix.version
  const bounds = mesh.boundingBox
  const delta = new Matrix4().makeRotationY(Math.PI / 2).setPosition(20, 10, 0)
  updateLDrawBatchMesh(mesh, { ...batch, transform: delta, instances: batch.instances.map(item => ({ ...item, brick: { ...item.brick }, matrix: new Matrix4().multiplyMatrices(delta, item.matrix) })) })
  expect(mesh.instanceMatrix.version).toBe(version)
  expect(mesh.instanceMatrix.updateRanges).toEqual([])
  expect(mesh.boundingBox).toBe(bounds)
  mesh.updateMatrixWorld(true)
  const center = new Vector3(2, 0, 0).applyMatrix4(delta)
  const hit = new Raycaster(center.clone().add(new Vector3(0, 0, 5)), new Vector3(0, 0, -1)).intersectObject(mesh)[0]
  expect(hit.instanceId).toBe(0)
  expect(hit.point.distanceTo(center)).toBeCloseTo(.5, 8)
  mesh.dispose(); mesh.material.dispose(); geometry.dispose()
})

it('bounds derived scene retention even when undo history keeps old plan arrays alive', async () => {
  clearPreparedLDrawScenes()
  const plans = Array.from({ length: 3 }, () => Array.from({ length: 800 }, (_, i) => makeBrick('brick-1x1', 'red', i * 2, 0, 0)))
  for (const pieces of plans) await prepareLDrawSceneBatches(pieces)
  const options = { excludedIds: new Set<string>(), highlightedIds: new Set<string>(), supportedByBrickId: new Map<string, boolean>(), showEdges: true }
  let previousLines: unknown
  buildLDrawSceneBatches(plans[0], options, undefined, () => [], (_lines, previous) => { previousLines = previous; return [] })
  expect(previousLines).toBeUndefined()
  buildLDrawSceneBatches(plans[1], options, undefined, () => [], (_lines, previous) => { previousLines = previous; return [] })
  expect(previousLines).toBeDefined()
  expect(await prepareLDrawSceneBatches(plans[0], undefined, undefined, () => true)).toBeUndefined()
  clearPreparedLDrawScenes()
})

it('keeps translucent diagnostic instances in their original group and source order', () => {
  const pieces = Array.from({ length: 3 }, (_, i) => makeBrick('brick-1x1', 'red', i, 0, 0))
  const result = buildLDrawSceneBatches(pieces, {
    excludedIds: new Set(), highlightedIds: new Set(pieces.slice(0, 2).map(brick => brick.id)), supportedByBrickId: new Map(), showEdges: true,
    displayColorByBrickId: new Map(pieces.map(brick => [brick.id, '#ef4444'])),
  })
  expect(result.meshBatches).toHaveLength(1)
  expect(result.meshBatches[0].opacity).toBe(.92)
  expect(result.meshBatches[0].scope).toBeUndefined()
  expect(result.meshBatches[0].instances.map(instance => instance.brick.id)).toEqual(pieces.map(brick => brick.id))
})

it('defers pending official artwork while retaining its mould and restores it on installation', async () => {
  await loadLDrawGeneratedVisual(['3068bpbf71043s60'])
  const definition = [...brickById.values()].find(brick => brick.partNumber === '3068bpbf71043s60')!
  expect(definition).toBeDefined()
  const brick = makeBrick(definition.id, 'tan', 0, 0, 0)
  const options = { excludedIds: new Set<string>(), highlightedIds: new Set<string>(), supportedByBrickId: new Map<string, boolean>(), showEdges: true }
  const complete = buildLDrawSceneBatches([brick], options)
  expect(complete.printSources.some(batch => batch.print)).toBe(true)
  const pending = buildLDrawSceneBatches([brick], { ...options, hiddenPrintIds: new Set([brick.id]) })
  expect(pending.printSources.some(batch => batch.print)).toBe(false)
  expect(pending.meshBatches.filter(batch => !batch.print)).toEqual(complete.meshBatches.filter(batch => !batch.print))
  const restored = buildLDrawSceneBatches([brick], options)
  expect(restored.printSources.some(batch => batch.print)).toBe(true)
})

it('builds tightly fitted oriented bounding boxes for angled bricks instead of world AABBs', () => {
  const angle = (33.7 * Math.PI) / 180
  const cos = Math.cos(-angle)
  const sin = Math.sin(-angle)
  const brick = {
    ...makeBrick('plate-1x3', 'gray', 10, 0, 10),
    pose: {
      xStud: 10,
      yStud: 0,
      zStud: 10,
      rotationQuarterTurns: 0 as const,
      orientationMatrix: [cos, 0, sin, 0, 1, 0, -sin, 0, cos] as [number, number, number, number, number, number, number, number, number],
    },
  }
  const definition = brickById.get(brick.brickId)!
  const obb = getBrickOrientedBoundsMatrix(definition, brick, 0, 0, 0)
  // Extract column lengths (OBB side extents) and verify they match the uninflated 3x0.4x1 plate
  const colX = new Vector3().setFromMatrixColumn(obb, 0)
  const colZ = new Vector3().setFromMatrixColumn(obb, 2)
  expect(colX.length()).toBeCloseTo(3, 1)
  expect(colZ.length()).toBeCloseTo(1, 1)
  // And the X axis is rotated by -33.7 deg around Y (not aligned with world X)
  expect(Math.abs(colX.clone().normalize().z)).toBeGreaterThan(0.5)
})

it('keeps the prepared scene in sync when switching spatial batching on the same plan', async () => {
  await loadLDrawGeneratedVisual(['3001'])
  const bricks = Array.from({ length: 1024 }, (_, i) => makeBrick('brick-2x4', 'red', (i % 32) * 4, 0, Math.floor(i / 32) * 2))
  const options = { excludedIds: new Set<string>(), highlightedIds: new Set<string>(), supportedByBrickId: new Map<string, boolean>(), showEdges: false }
  const spatial = { ...options, spatialBodies: true }
  try {
    const global = await prepareLDrawSceneBatches(bricks, undefined, options)
    expect(global?.meshBatches).toHaveLength(1)
    const regional = await prepareLDrawSceneBatches(bricks, undefined, spatial)
    expect(regional!.meshBatches.length).toBeGreaterThan(1)
    expect(regional!.meshBatches.length).toBeLessThanOrEqual(8)
    expect(buildLDrawSceneBatches(bricks, spatial)).toBe(regional)
    const ids = regional!.meshBatches.flatMap(batch => batch.instances.map(instance => instance.brick.id))
    expect(ids.sort()).toEqual(bricks.map(brick => brick.id).sort())
    const restored = await prepareLDrawSceneBatches(bricks, undefined, options)
    expect(restored?.meshBatches).toHaveLength(1)
    expect(buildLDrawSceneBatches(bricks, options)).toBe(restored)

    // The same cost in a compact tower should not add overview or shadow calls.
    const tower = bricks.map((_, i) => makeBrick('brick-2x4', 'red', (i % 8) * 4, Math.floor(i / 64) * 2, (Math.floor(i / 8) % 8) * 2))
    expect(buildLDrawSceneBatches(tower, spatial).meshBatches).toHaveLength(1)
  } finally {
    clearPreparedLDrawScenes()
  }
}, 15_000)

it('applies the wide-map split only with room in a bounded overview draw budget', () => {
  const mould = new BoxGeometry(1, 1, 1, 8, 8, 8)
  const brick = makeBrick('brick-1x1', 'gray', 0, 0, 0)
  const heavy = {
    key: 'dense-road', geometry: mould, print: false, doubleSide: false,
    instances: Array.from({ length: 6400 }, (_, i) => ({
      brick: { ...brick, id: 'road:' + i }, matrix: new Matrix4().makeTranslation(Math.floor(i / 400) * 96 + (i % 400) / 400, 0, 0), color: '#555555',
    })),
  }
  const ordinary = partitionLDrawSpatialBodies([heavy], 29_999)
  // Six split levels would double the directional-light and skyline draws
  // if only this high-cost mould existed. Keep its eight original batches.
  expect(ordinary).toHaveLength(8)
  expect(partitionLDrawSpatialBodies([heavy], 30_000)).toHaveLength(ordinary.length)
  const singletonGroups = Array.from({ length: 32 }, (_, i) => ({
    ...heavy, key: 'singleton:' + i, instances: [{ ...heavy.instances[0], brick: { ...brick, id: 'single:' + i } }],
  }))
  const groups = [heavy, ...singletonGroups]
  const usual = partitionLDrawSpatialBodies(groups, 29_999)
  const wide = partitionLDrawSpatialBodies(groups, 30_000)
  expect(usual).toHaveLength(40)
  expect(wide).toHaveLength(48)
  const ids = (batches: typeof wide) => batches.flatMap(batch => batch.instances.map(instance => instance.brick.id)).sort()
  expect(ids(wide)).toEqual(ids(usual))
  expect(wide.every(batch => batch.geometry === mould && batch.cullTail)).toBe(true)
  mould.dispose()
})

it('updates only group outlines for a fixed selected brick and restores the base on deselect', async () => {
  await loadLDrawGeneratedVisual(['3005'])
  const pieces = Array.from({ length: 800 }, (_, i) => makeBrick('brick-1x1', 'red', i, 0, 0))
  const options = {
    selectedId: pieces[0].id, excludedIds: new Set([pieces[2].id]), highlightedIds: new Set<string>(),
    supportedByBrickId: new Map([[pieces[1].id, false]]), showEdges: true, keepSelectionInBaseBatches: true,
  }
  const base = buildLDrawSceneBatches(pieces, options)
  const group = { ...options, highlightedIds: new Set(pieces.slice(0, 5).map(b => b.id)) }
  const selected = buildLDrawSceneBatches(pieces, group, base)
  expect(selected.meshBatches).toBe(base.meshBatches)
  const outlines = (scene: typeof base) => scene.lineBatches.filter(b => b.key.startsWith('highlight:'))
  expect(outlines(selected)).toEqual(outlines(buildLDrawSceneBatches(pieces, group)))
  expect(outlines(selected)).not.toHaveLength(0)
  expect(buildLDrawSceneBatches(pieces, options, selected).lineBatches).toEqual(base.lineBatches)
  expect(buildLDrawSceneBatches(pieces, { ...group, showEdges: false }, selected).meshBatches).not.toBe(base.meshBatches)
})

it('reuses streamed terrain ink, but invalidates batches after real edits', async () => {
  await loadLDrawGeneratedVisual(['3005'])
  const pieces = Array.from({ length: 805 }, (_, i) => makeBrick('brick-1x1', 'red', i * 2, 0, 0))
  const options = {
    highlightedIds: new Set<string>(), supportedByBrickId: new Map([[pieces[1].id, false]]),
    excludedIds: new Set<string>(), showEdges: true, keepSelectionInBaseBatches: true,
    spatialBodies: true, streamInk: true,
  }
  const base = buildLDrawSceneBatches(pieces, options)
  const picking = { ...options, highlightedIds: new Set([pieces[1].id, pieces[2].id]) }
  const selected = buildLDrawSceneBatches(pieces, picking, base)
  const reference = buildLDrawSceneBatches(pieces, picking)
  const byKey = <T extends { key: string }>(items: T[]) => [...items].sort((a, b) => a.key.localeCompare(b.key))
  expect(base.lineCells?.length).toBeGreaterThan(0)
  expect(selected.lineCells).toBe(base.lineCells)
  expect(selected.meshBatches).toBe(base.meshBatches)
  expect(selected.printBatches).toBe(base.printBatches)
  expect(byKey(selected.lineBatches)).toEqual(byKey(reference.lineBatches))
  expect(buildLDrawSceneBatches(pieces, options, selected).lineBatches).toEqual(base.lineBatches)

  const moved = { ...pieces[1], pose: { ...pieces[1].pose, xStud: 33 } }
  const recolored = { ...pieces[1], color: 'blue' as const }
  const displayed = { ...picking, displayColorByBrickId: new Map([[pieces[1].id, '#334455']]) }
  for (const [edited, state] of [
    [[pieces[0], moved, ...pieces.slice(2)], picking],
    [[pieces[0], recolored, ...pieces.slice(2)], picking],
    [[pieces[0], ...pieces.slice(2)], picking],
    [pieces, displayed],
  ] satisfies Array<[typeof pieces, typeof picking & { displayColorByBrickId?: Map<string, string> }]>) {
    const updated = buildLDrawSceneBatches(edited, state, selected)
    const fresh = buildLDrawSceneBatches(edited, state)
    const digest = (scene: typeof base) => scene.meshBatches.flatMap(batch => batch.instances.map(
      item => [item.brick.id, item.color, item.matrix.toArray()],
    ))
    expect(updated.meshBatches).not.toBe(base.meshBatches)
    expect(digest(updated)).toEqual(digest(fresh))
    expect(byKey(updated.lineBatches).map(line => line.sources.map(source => source.brick.id)))
      .toEqual(byKey(fresh.lineBatches).map(line => line.sources.map(source => source.brick.id)))
  }
})

import { cameraPeekUniforms } from './cameraPeekShader'
import { Box3, FloatType, Matrix4, OrthographicCamera, PerspectiveCamera, Vector3 } from 'three'
import { expect, it, vi } from 'vitest'
import { makeBrick } from './planUtils'
import { loadLDrawGeneratedVisual } from './ldrawGeneratedVisualLoader'
import { buildLDrawSceneBatches } from './ldrawSceneBatches'
import { describeLDrawLineCell, LDrawInkBudget, LDrawResidentInk } from './ldrawLineCells'
import { mergeLDrawLineBatches } from './ldrawLineBatches'
import { LDrawInkLinearCache, packIndexedInk } from './ldrawInkTable'

const compatible = { isWebGL2: true, maxVertexTextures: 16, maxTextureSize: 2048, precision: 'highp' }

it('stores exact endpoints and the same per-segment AABB for real moulds with unequal edge counts', async () => {
  await loadLDrawGeneratedVisual(['3001', '3003'])
  const bricks = [makeBrick('brick-2x4', 'gray', 4, 0, 1), makeBrick('brick-2x2', 'blue', 8, 1, 2)]
  const scene = buildLDrawSceneBatches(bricks, {
    supportedByBrickId: new Map(), highlightedIds: new Set(), excludedIds: new Set(),
    showEdges: true, spatialBodies: true, streamInk: true,
  })
  expect(scene.lineCells).toHaveLength(1)
  const cell = scene.lineCells![0]
  expect(new Set(cell.group.items.map(item => item.points.length)).size).toBe(2)
  const [eager] = mergeLDrawLineBatches(new Map([[cell.key, cell.group]]))
  const { geometry, texture } = packIndexedInk(cell.group)
  try {
    expect(geometry.getAttribute('instanceStart').array).toEqual(eager.points)
    expect(texture.type).toBe(FloatType)
    const ids = geometry.getAttribute('aPeekBrickIndex').array
    expect(ids).toBeInstanceOf(Uint8Array)
    expect(geometry.getAttribute('aPeekBoxMin')).toBeUndefined()
    const table = texture.image.data!
    for (let i = 0; i < ids.length; i++) for (let axis = 0; axis < 3; axis++) {
      if (table[8 * ids[i] + axis] !== eager.boxMins![3 * i + axis] ||
          table[8 * ids[i] + 4 + axis] !== eager.boxMaxs![3 * i + axis]) throw new Error('Incorrect bounds for segment ' + i)
    }
    expect(ids.byteLength + table.byteLength).toBeLessThan(eager.boxMins!.byteLength)
  } finally { geometry.dispose(); texture.dispose() }
})

const makeCell = (n: number) => {
  const brick = makeBrick('brick-2x4', 'blue', 0, 0, 0)
  const points = [1, 1, 0, 1, 0, 1, 1, 0, 1, 2, 1, 0, 2, 1, 0, 1, 1, 0, 1, 1, 0, 2, 2, 1]
  const items = Array.from({ length: n }, (_, i) => ({
    brick: { ...brick, id: 'brick-' + i }, points, matrix: new Matrix4().makeTranslation(i * .01, 0, -10),
  }))
  return describeLDrawLineCell('body:0:-1', { items, color: '#111111', length: points.length * n })
}

it('matches Three endpoint transforms and exact Float32 bounds, including empty and non-affine sources', () => {
  const { group } = makeCell(3)
  group.items[0].matrix.makeRotationY(.74).setPosition(1234.5678, .1, -15)
  group.items[1].matrix.elements[3] = .017
  group.length -= group.items[2].points.length
  group.items[2].points = []
  const expected = new Float32Array(group.length)
  const point = new Vector3()
  let write = 0
  for (const { points, matrix } of group.items) for (let i = 0; i < points.length; i += 3) {
    point.fromArray(points, i).applyMatrix4(matrix).toArray(expected, write)
    write += 3
  }
  const { geometry, texture } = packIndexedInk(group)
  try {
    expect(geometry.getAttribute('instanceStart').array).toEqual(expected)
    expect(geometry.boundingBox).toEqual(new Box3().setFromArray(expected))
    const changed = new Float32Array([9, 10, 11, 12, 13, 14])
    geometry.setPositions(changed)
    expect(geometry.boundingBox).toEqual(new Box3().setFromArray(changed))
  } finally { geometry.dispose(); texture.dispose() }
})

it.each([255, 256, 257, 513])('packs indices across texture rows for %d sources', n => {
  const { geometry, texture } = packIndexedInk(makeCell(n).group)
  try {
    const ids = geometry.getAttribute('aPeekBrickIndex').array
    expect(ids).toBeInstanceOf(n <= 256 ? Uint8Array : Uint16Array)
    expect(ids[ids.length - 1]).toBe(n - 1)
    expect(texture.image.width).toBe(Math.min(n, 256) * 2)
    expect(texture.image.height).toBe(Math.ceil(n / 256))
    expect(texture.image.data![(n - 1) * 8]).toBe(Math.fround(1 + (n - 1) * .01))
  } finally { geometry.dispose(); texture.dispose() }
})

it('does not allocate lookup storage on fallback renderers or change a mounted shader', () => {
  for (const caps of [{ isWebGL2: false }, { precision: 'mediump' }, { maxTextureSize: 256 }, { maxVertexTextures: 0 }]) {
    const ink = new LDrawResidentInk(makeCell(4))
    try {
      ink.enableIndexedInk({ ...compatible, ...caps })
      ink.update(new PerspectiveCamera())
      expect(ink.line!.geometry.getAttribute('aPeekBoxMin')).toBeDefined()
      ink.enableIndexedInk(compatible)
      expect(ink.table).toBeUndefined()
    } finally { ink.dispose() }
  }
})

it('releases the lookup texture on retirement and reuses the uniform slot on re-entry', () => {
  const ink = new LDrawResidentInk(makeCell(8))
  const camera = new PerspectiveCamera()
  ink.enableIndexedInk(compatible)
  const slot = ink.table!
  const version = ink.material.version
  try {
    ink.update(camera)
    const texture = slot.value!
    const release = vi.fn()
    texture.addEventListener('dispose', release)
    const shader = {
      uniforms: { ...ink.material.uniforms }, vertexShader: ink.material.vertexShader, fragmentShader: ink.material.fragmentShader,
    } as Parameters<typeof ink.material.onBeforeCompile>[0]
    ink.material.onBeforeCompile(shader, {} as Parameters<typeof ink.material.onBeforeCompile>[1])
    expect(shader.uniforms.uPeekBrickTable).toBe(slot)
    expect(shader.vertexShader).toMatch(/if \(uPeekEnabled > 0.5\) \{[^}]+texelFetch\(uPeekBrickTable/)
    expect(shader.vertexShader).toContain('computePeekAlpha( peekCenter')
    camera.position.set(300, 0, 0)
    camera.updateMatrixWorld()
    ink.update(camera)
    expect(release).toHaveBeenCalledTimes(1)
    expect(slot.value).toBeNull()
    camera.position.copy(new Vector3())
    camera.updateMatrixWorld()
    ink.enableIndexedInk(compatible)
    ink.update(camera)
    expect(slot.value).toBeTruthy()
    expect(slot.value).not.toBe(texture)
    expect(ink.material.version).toBe(version)
  } finally { ink.dispose() }
  expect(slot.value).toBeNull()
})

function mountInk(budget: LDrawInkBudget, count = 8) {
  const ink = new LDrawResidentInk(makeCell(count))
  const camera = new PerspectiveCamera()
  const focus = (x: number) => {
    camera.position.x = x
    camera.updateMatrixWorld()
    ink.update(camera)
  }
  ink.setResidencyViewport(640, 640)
  ink.enableIndexedInk(compatible)
  focus(0) // staged before a mounted budget exists
  ink.budget = budget
  const line = ink.line!, texture = ink.table!.value!
  const freed = vi.fn()
  line.geometry.addEventListener('dispose', freed)
  texture.addEventListener('dispose', freed)
  return { ink, focus, line, texture, freed }
}

it('removes idle children, reuses exact indexed buffers and resets draw state without delaying a near re-entry', () => {
  const invalidate = vi.fn()
  const budget = new LDrawInkBudget(invalidate)
  const { ink, focus, line, texture, freed } = mountInk(budget)
  try {
    focus(-24)
    expect(ink.line).toBeUndefined()
    expect(ink.children).toHaveLength(0)
    expect(ink.table!.value).toBeNull()
    expect(freed).not.toHaveBeenCalled()
    budget.charge(10)
    ink.position.x = 1
    ink.updateMatrixWorld()
    ink.material.color.set(0x404b58)
    focus(0)
    expect(invalidate).not.toHaveBeenCalled()
    expect(ink.line).not.toBe(line)
    expect(ink.line!.geometry).toBe(line.geometry)
    expect(ink.line!.material).toBe(ink.material)
    expect(ink.line!.matrixWorld.elements[12]).toBe(1)
    expect(ink.table!.value).toBe(texture)
    focus(-24)
  } finally { ink.dispose() }
  expect(freed).toHaveBeenCalledTimes(2)
})

it('bounds idle buffers by bytes and lifetime and never reuses another cell at the same address', () => {
  const budget = new LDrawInkBudget(() => {}, 1600) // fits only one 32-segment cell
  const a = mountInk(budget), b = mountInk(budget), large = mountInk(budget, 100)
  try {
    a.focus(-24)
    expect(a.freed).not.toHaveBeenCalled()
    large.focus(-24)
    expect(large.freed).toHaveBeenCalledTimes(2)
    expect(a.freed).not.toHaveBeenCalled()
    b.focus(-24)
    expect(a.freed).toHaveBeenCalledTimes(2)
    a.focus(0)
    expect(a.ink.line!.geometry).not.toBe(b.line.geometry)
    expect(a.ink.line!.geometry).not.toBe(a.line.geometry)
    expect(b.freed).not.toHaveBeenCalled()
    for (let i = 0; i < 120; i++) budget.beginFrame()
    expect(b.freed).toHaveBeenCalledTimes(2)
  } finally { for (const cell of [a, b, large]) cell.ink.dispose() }
})

it('releases dormant cells on budget replacement and disposes distant departures immediately', () => {
  const budget = new LDrawInkBudget(() => {})
  const a = mountInk(budget), b = mountInk(budget)
  try {
    a.focus(-24)
    b.focus(300)
    expect(a.freed).not.toHaveBeenCalled()
    expect(b.freed).toHaveBeenCalledTimes(2)
    a.ink.budget = new LDrawInkBudget(() => {})
    expect(a.freed).toHaveBeenCalledTimes(2)
  } finally { a.ink.dispose(); b.ink.dispose() }
})

it('caps tiny idle geometries by count and never parks compatibility buffers', () => {
  const budget = new LDrawInkBudget(() => {})
  const cells = Array.from({ length: 25 }, () => mountInk(budget, 1))
  const fallback = new LDrawResidentInk(makeCell(8))
  try {
    for (const cell of cells) cell.focus(-24)
    expect(cells[0].freed).toHaveBeenCalledTimes(2)
    expect(cells[1].freed).not.toHaveBeenCalled()
    const camera = new PerspectiveCamera()
    fallback.budget = budget
    fallback.setResidencyViewport(640, 640)
    fallback.update(camera)
    const released = vi.fn()
    fallback.line!.geometry.addEventListener('dispose', released)
    camera.position.x = -24
    camera.updateMatrixWorld()
    fallback.update(camera)
    expect(released).toHaveBeenCalledTimes(1)
  } finally {
    for (const cell of cells) cell.ink.dispose()
    fallback.dispose()
  }
  for (const cell of cells) expect(cell.freed).toHaveBeenCalledTimes(2)
})

it('keeps every segment paired with its own peek bounds and retains shell and nonrectangular strokes at distance', () => {
  const points = [-1, 0, -1, -1, .2, -1, 0, 0, 0, .1, 0, 0, 1, 0, 1, -1, 0, 1, 0, .2, 0, 0, .6, 0]
  const items = ['plate-2x2', 'slope-2x2'].map((name, i) => ({
    points, brick: makeBrick(name, 'blue', i * 4, 0, 0), matrix: new Matrix4().makeTranslation(i * 4, 0, -10),
  }))
  const group = { items, color: '#172033', length: points.length * 2 }
  const eager = packIndexedInk(group), sorted = packIndexedInk(group, true)
  const segments = ({ geometry }: typeof eager) => {
    const ids = geometry.getAttribute('aPeekBrickIndex').array
    const endpoints = geometry.getAttribute('instanceStart').array
    return Array.from(ids, (id, i) => id + ':' + endpoints.slice(i * 6, i * 6 + 6).join(','))
  }
  try {
    expect(sorted.structuralSegments).toBe(7)
    expect(segments(sorted).at(-1)).toBe(segments(eager)[1])
    expect(segments(sorted).sort()).toEqual(segments(eager).sort())
    expect(sorted.texture.image.data).toEqual(eager.texture.image.data)
    expect(sorted.geometry.boundingBox).toEqual(eager.geometry.boundingBox)
  } finally {
    for (const item of [eager, sorted]) { item.geometry.dispose(); item.texture.dispose() }
  }
})

it('only trims ordinary distant ink, restores full close draws and leaves upload probes intact', async () => {
  await loadLDrawGeneratedVisual(['3001'])
  const brick = makeBrick('brick-2x4', 'gray', 0, 0, 0)
  const scene = buildLDrawSceneBatches([brick], {
    supportedByBrickId: new Map(), highlightedIds: new Set(), excludedIds: new Set(),
    showEdges: true, spatialBodies: true, streamInk: true,
  })
  const ink = new LDrawResidentInk(scene.lineCells![0])
  ink.enableIndexedInk(compatible)
  const camera = new OrthographicCamera(-50, 50, 50, -50, .1, 200)
  camera.position.z = 50
  camera.updateMatrixWorld()
  ink.update(camera)
  const line = ink.line!, geo = line.geometry
  const draw = (density: number) => {
    ink.material.resolution.set(100 * density, 100 * density)
    const renderer = { getViewport: (v: { z: number; w: number }) => { v.z = v.w = 100 * density } }
    const args = [renderer, {}, camera, geo, ink.material, null] as unknown as Parameters<typeof line.onBeforeRender>
    const saved = geo.instanceCount
    line.onBeforeRender(...args)
    const count = Math.min(geo.instanceCount, geo.getAttribute('instanceStart').count)
    line.onAfterRender(...args)
    expect(geo.instanceCount).toBe(saved)
    return count
  }
  try {
    const full = geo.getAttribute('instanceStart').count
    expect(draw(1)).toBe(full)
    ink.simplifyDistantInk = true
    expect(draw(3.8)).toBe(full)
    const far = draw(3)
    expect(far).toBeGreaterThan(0)
    expect(far).toBeLessThan(full / 2)
    expect(draw(3.8)).toBe(far)
    expect(draw(12)).toBe(full)
    expect(draw(3.8)).toBe(full)
    geo.instanceCount = 1
    geo.setDrawRange(0, 3)
    expect(draw(1)).toBe(1)
    expect(geo.drawRange).toEqual({ start: 0, count: 3 })
  } finally { ink.dispose() }
})

it('reuses only the exact linear source transform, retaining float bytes, IDs, cutaway boxes and order', () => {
  const { group } = makeCell(8)
  const p = group.items[0].points
  p[0] = -0; p[3] = 0; p[9] = -0
  const cache = new LDrawInkLinearCache(4096)
  const check = (g: typeof group, split: boolean) => {
    const ordinary = packIndexedInk(g, split), linear = packIndexedInk(g, split, cache)
    try {
      const arrays = (value: typeof linear) => [value.geometry.getAttribute('instanceStart').array,
        value.geometry.getAttribute('aPeekBrickIndex').array,value.texture.image.data!]
      expect(linear.structuralSegments).toBe(ordinary.structuralSegments)
      expect(linear.geometry.boundingBox).toEqual(ordinary.geometry.boundingBox)
      arrays(linear).forEach((a, i) => {
        const b = arrays(ordinary)[i]
        expect(new Uint8Array(a.buffer,a.byteOffset,a.byteLength)).toEqual(new Uint8Array(b.buffer,b.byteOffset,b.byteLength))
      })
    } finally { ordinary.geometry.dispose();ordinary.texture.dispose();linear.geometry.dispose();linear.texture.dispose() }
  }
  // Same array/opposite yaw/remapped offsets, rotated mirror, scale, shear,
  // and a nonaffine transform must all stay byte-for-byte correct.
  group.items[0].matrix.makeTranslation(0,-0,2400)
  group.items[1].matrix.makeRotationY(Math.PI / 2)
  group.items[2].matrix.copy(group.items[1].matrix).setPosition(-20,30,-1200)
  group.items[3].matrix.makeRotationY(Math.PI)
  group.items[4].matrix.makeScale(-1,1,1).setPosition(2.25,-.3,7)
  group.items[5].matrix.makeScale(2,1,1)
  group.items[6].matrix.elements[3] = .006
  group.items[7].matrix.elements[4] = .01
  check(group,true); check(group,false)
  const cached = cache.storedBytes
  expect(cached).toBeGreaterThan(0)
  group.items[2].matrix.setPosition(-231,-82,3.4)
  check(group,true)
  expect(cache.storedBytes).toBe(cached)
  // A new mould array (even reused with the same matrix) invalidates by identity.
  group.items[2].points=Array.from(p)
  group.items[2].points[0] = 4.75
  check(group,true)
  expect(cache.storedBytes).toBeGreaterThan(cached)
})

it('keeps existing cache entries and uses exact uncached fallback at its byte and orientation limits', () => {
  const { group } = makeCell(2)
  const matrix = new Matrix4(), p=group.items[0].points
  const cache = new LDrawInkLinearCache(p.length * 8, 1)
  expect(cache.resolve(p, matrix)).toBeDefined()
  expect(cache.resolve(p, matrix.makeRotationY(Math.PI / 2))).toBeUndefined()
  expect(cache.resolve(p, matrix.makeRotationY(.1))).toBeUndefined()
  matrix.identity();matrix.elements[8] = 1e-16 // same coarse bucket, different exact coefficient
  expect(cache.resolve(p, matrix)).toBeUndefined()
  expect(cache.resolve(p, matrix.identity().setPosition(25,16,-44))).toBeDefined()
  expect(cache.storedBytes).toBe(p.length * 8)
})

it('skips indexed lookups only beyond the lens, restoring them for near cells and actor cutaways', () => {
  const ink = new LDrawResidentInk(makeCell(8))
  const camera = new PerspectiveCamera()
  const u = cameraPeekUniforms
  const enabled = u.uPeekEnabled.value
  const actor = u.uPeekActor.value.x
  const position = u.uPeekCameraPos.value.clone()
  const direction = u.uPeekCameraForward.value.clone()
  try {
    ink.enableIndexedInk(compatible)
    const shader = {
      uniforms: { ...ink.material.uniforms }, vertexShader: ink.material.vertexShader, fragmentShader: ink.material.fragmentShader,
    } as Parameters<typeof ink.material.onBeforeCompile>[0]
    ink.material.onBeforeCompile(shader, {} as Parameters<typeof ink.material.onBeforeCompile>[1])
    const flag = shader.uniforms.uPeekEnabled
    expect(flag).not.toBe(u.uPeekEnabled)
    u.uPeekEnabled.value = 1
    u.uPeekActor.value.x = 0
    u.uPeekCameraPos.value.set(0, 0, 0)
    u.uPeekCameraForward.value.set(0, 0, -1)
    ink.update(camera)
    expect(flag.value).toBe(0)
    ink.position.z = 2
    ink.updateMatrixWorld()
    ink.update(camera)
    expect(flag.value).toBe(1)
    ink.position.z = 0
    ink.updateMatrixWorld()
    u.uPeekActor.value.x = 15
    ink.update(camera)
    expect(flag.value).toBe(1)
    u.uPeekEnabled.value = 0
    ink.update(camera)
    expect(flag.value).toBe(0)
  } finally {
    u.uPeekEnabled.value = enabled
    u.uPeekActor.value.x = actor
    u.uPeekCameraPos.value.copy(position)
    u.uPeekCameraForward.value.copy(direction)
    ink.dispose()
  }
})

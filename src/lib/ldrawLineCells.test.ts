import { Frustum, Matrix4, OrthographicCamera, PerspectiveCamera, Sphere } from 'three'
import { expect, it, vi } from 'vitest'
import { loadLDrawGeneratedVisual } from './ldrawGeneratedVisualLoader'
import { buildLDrawSceneBatches, clearPreparedLDrawScenes, prepareLDrawSceneBatches } from './ldrawSceneBatches'
import { prepareLDrawResources, releasePreparedLDrawResources } from './prepareLDrawResources'
import { makeBrick } from './planUtils'
import { describeLDrawLineCell, LDrawInkBudget, LDrawResidentInk } from './ldrawLineCells'
import { mergeLDrawLineBatches } from './ldrawLineBatches'
import { LDrawLineGeometry } from './ldrawLineGeometry'

const options = {
  supportedByBrickId: new Map<string, boolean>(), highlightedIds: new Set<string>(), excludedIds: new Set<string>(),
  showEdges: true, spatialBodies: true, streamInk: true,
}

it('only expands resident terrain ink and restores exact endpoints and peek attributes on re-entry', async () => {
  await loadLDrawGeneratedVisual(['3001'])
  const pieces = [-160, 0, 160].map(x => makeBrick('brick-2x4', 'red', x, 0, 0))
  const eager = buildLDrawSceneBatches(pieces, { ...options, streamInk: false })
  const lazy = buildLDrawSceneBatches(pieces, options, eager)
  expect(lazy.lineBatches).toEqual([])
  expect(lazy.lineCells).toHaveLength(3)
  expect(lazy.meshBatches).toEqual(eager.meshBatches)
  const resources = (await prepareLDrawResources(lazy, () => false))!
  const cells = Array.from(resources.cells.values())
  const camera = new PerspectiveCamera(50, 1, .1, 2000)
  const focus = (x: number) => {
    camera.position.set(x, 2, 14)
    camera.lookAt(x, 0, 0)
    camera.updateMatrixWorld(true)
    for (const cell of cells) cell.update(camera)
  }
  const checkExact = (i: number) => {
    const geometry = cells[i].line!.geometry
    const original = eager.lineBatches.find(line => line.key === cells[i].cell.key)!
    expect(geometry.getAttribute('instanceStart').array).toEqual(original.points)
    expect(geometry.getAttribute('aPeekBoxMin').array).toEqual(original.boxMins)
    expect(geometry.getAttribute('aPeekBoxMax').array).toEqual(original.boxMaxs)
  }
  try {
    expect(cells.every(cell => !cell.line)).toBe(true)
    focus(0)
    expect(cells.map(cell => Boolean(cell.line))).toEqual([false, true, false])
    checkExact(1)
    const old = cells[1].line!
    const disposed = vi.fn()
    old.geometry.addEventListener('dispose', disposed)
    focus(0)
    expect(cells[1].line).toBe(old)
    focus(15)
    expect(cells[1].line).toBe(old)
    focus(160)
    expect(disposed).toHaveBeenCalledTimes(1)
    expect(cells.map(cell => Boolean(cell.line))).toEqual([false, false, true])
    checkExact(2)
    focus(0)
    expect(cells[1].line).not.toBe(old)
    checkExact(1)
    const selected = buildLDrawSceneBatches(pieces, { ...options, selectedId: pieces[1].id }, lazy)
    expect(selected.lineCells).toHaveLength(2)
    expect(selected.lineCells![0]).toBe(lazy.lineCells![0])
    expect(selected.individualBricks).toEqual([pieces[1]])
    const rigid = buildLDrawSceneBatches(pieces, { ...options, highlightedIds: new Set(pieces.map(piece => piece.id)) }, lazy)
    expect(rigid.lineCells).toHaveLength(0)
    expect(rigid.lineBatches.every(batch => batch.rigid)).toBe(true)
    expect(rigid.lineBatches.some(batch => batch.key.startsWith('highlight:'))).toBe(true)
  } finally {
    releasePreparedLDrawResources(resources)
  }
  expect(resources.cells.size).toBe(0)
  expect(cells.every(cell => !cell.line)).toBe(true)
})

it('does not cull a cell whose true sphere is visible, including rotated overhangs and transformed parents', () => {
  const group = {
    color: '#172033', length: 12,
    items: [{
      points: [-20, 4, -3, 24, 1, 1, 5, -12, 3, 4, 3, 3],
      matrix: new Matrix4().makeRotationY(.78).setPosition(20, 0, -39),
      brick: makeBrick('brick-2x4', 'blue', 20, 0, -39),
    }],
  }
  const ink = new LDrawResidentInk(describeLDrawLineCell('body:1:-3', group))
  const [eager] = mergeLDrawLineBatches(new Map([[ink.cell.key, group]]))
  const exact = new LDrawLineGeometry().setPositions(eager.points)
  ink.position.set(9, 0, -4)
  ink.scale.set(1.3, .84, 1)
  ink.updateMatrixWorld(true)
  const worldSphere = new Sphere().copy(exact.boundingSphere!).applyMatrix4(ink.matrixWorld)
  const frustum = new Frustum()
  try {
    for (const camera of [new PerspectiveCamera(45, 1, .1, 200), new OrthographicCamera(-5, 5, 4, -4, .1, 200)]) {
      for (let i = -140; i < 180; i++) {
        camera.position.set(i, 10, 50)
        camera.lookAt(i, 0, -30)
        camera.updateMatrixWorld()
        frustum.setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
        if (frustum.intersectsSphere(worldSphere)) expect(ink.needsInk(camera)).toBe(true)
      }
    }
  } finally { ink.dispose(); exact.dispose() }
})

it('keeps prepared and eager caches separate and honors canceled work', async () => {
  await loadLDrawGeneratedVisual(['3001'])
  const pieces = Array.from({ length: 800 }, (_, i) => makeBrick('brick-2x4', 'gray', 4 * (i % 40), 0, Math.floor(i / 40) * 2))
  try {
    const prepared = (await prepareLDrawSceneBatches(pieces, undefined, options))!
    expect(prepared.lineCells!.length).toBeGreaterThan(0)
    expect(prepared.lineBatches).toHaveLength(0)
    expect(buildLDrawSceneBatches(pieces, options)).toBe(prepared)
    expect(await prepareLDrawResources(prepared, () => true)).toBeUndefined()
    const eager = (await prepareLDrawSceneBatches(pieces, undefined, { ...options, streamInk: false }))!
    expect(eager.lineBatches.length).toBe(prepared.lineCells!.length)
    expect(eager.lineCells).toHaveLength(0)
    expect(buildLDrawSceneBatches(pieces, { ...options, showEdges: false }).lineCells).toHaveLength(0)
  } finally { clearPreparedLDrawScenes() }
}, 20_000)

it('keeps near cells immediate, requests only one extra frame and finishes deferred far cells', () => {
  const request = vi.fn()
  const budget = new LDrawInkBudget(request)
  const camera = new PerspectiveCamera(42, 1, .1, 1000)
  const cells = [10, 200, 220].map(z => {
    const ink = new LDrawResidentInk(describeLDrawLineCell('body:0:' + z, {
      color: '#172033', length: 6, items: [{
        points: [0, 0, 0, 1, 1, 1], brick: makeBrick('brick-2x4', 'gray', 0, 0, -z),
        matrix: new Matrix4().makeTranslation(0, 0, -z),
      }],
    }))
    ink.budget = budget
    return ink
  })
  try {
    budget.beginFrame()
    budget.charge(10)
    for (const cell of cells) cell.update(camera)
    expect(cells.map(cell => Boolean(cell.line))).toEqual([true, false, false])
    expect(request).toHaveBeenCalledTimes(1)
    for (let i = 0; i < 2; i++) {
      budget.beginFrame()
      for (const cell of cells) cell.update(camera)
    }
    expect(cells.every(cell => cell.line)).toBe(true)
  } finally { for (const cell of cells) cell.dispose() }
})

it('avoids sphere false positives before packing and retains a wider exit margin', () => {
  const ink = new LDrawResidentInk(describeLDrawLineCell('body:right', {
    color: '#172033', length: 6, items: [{
      points: [4, -3, -10, 5, 3, -10], matrix: new Matrix4(),
      brick: makeBrick('brick-1x1', 'blue', 0, 0, 0),
    }],
  }))
  const camera = new OrthographicCamera(-2, 2, 5, -5, .1, 100)
  const update = (eyeX: number) => {
    camera.position.x = eyeX
    camera.updateMatrixWorld(true)
    ink.update(camera)
  }
  try {
    expect(ink.needsInk(camera)).toBe(true) // enlarged sphere by itself
    ink.setResidencyViewport(600, 600)
    update(0)
    expect(ink.line).toBeUndefined()
    update(2.5)
    const resident = ink.line
    expect(resident).toBeDefined()
    update(0)
    expect(ink.line).toBe(resident)
    update(-4)
    expect(ink.line).toBeUndefined()
  } finally { ink.dispose() }
})

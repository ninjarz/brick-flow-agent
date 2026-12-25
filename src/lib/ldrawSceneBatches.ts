import { shellCounts, shellFirst, upright } from './ldrawShell'
import { indexedBody } from './ldrawIndexedBody'
import { limitLDrawBodyDrawRange } from './ldrawBodyDrawRange'
import { describeLDrawLineCell, type LDrawLineCell } from './ldrawLineCells'
import { mergeLDrawLineBatches, prepareLDrawLineBatches, type LDrawLineGroup } from './ldrawLineBatches'
import type { LDrawLineBatch } from './ldrawLineBatches'
export type { LDrawLineBatch } from './ldrawLineBatches'
import { createInstanceBoundsQuery } from './instanceBoundsTree'
import { getSharedBatchTransform } from './sharedBatchTransform'
import { yieldToBrowser } from './yieldToBrowser'
import { Box3, Sphere, DynamicDrawUsage, BoxGeometry, BufferGeometry, Color, DoubleSide, FrontSide, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Vector3, type Intersection, type Raycaster } from 'three'
import { acceleratedRaycast, MeshBVH } from 'three-mesh-bvh'
import { brickById, colorHex, colorOpacity } from '../data/basicBricks'
import type { BrickDefinition, PlacedBrick } from '../types/bricks'
import { mergeLDrawPrintBatches, prepareLDrawPrintBatches, prepareLDrawPickingGeometry, type LDrawPrintBatch } from './ldrawPrintBatches'
import { getLDrawSceneMatrix } from './ldrawSceneMatrix'
export { getLDrawSceneMatrix } from './ldrawSceneMatrix'
import { getBrickLocalBounds } from './ldrawBounds'
import { getLDrawEdgePoints } from './ldrawEdgePoints'
import { onLDrawGeneratedVisualLoaded } from './ldrawGeneratedVisualLoader'
import { createLoadedLDrawBodyGeometry, createLDrawPrintGeometries } from './ldrawVisualGeometry'
import { attachCameraPeekToStandardMaterial, isBrickObbInsideCameraPeek } from './cameraPeekShader'

const mirrorX = new Matrix4().makeScale(-1, 1, 1)
const reflected = new WeakMap<BufferGeometry, BufferGeometry>()
const box = new BoxGeometry(1, 1, 1)
const boxEdges = getLDrawEdgePoints(box)
const edgeChunkSize = 16
const edgeChunk = (brick: PlacedBrick, size = edgeChunkSize) =>
  `${Math.floor(brick.pose.xStud / size)}:${Math.floor(brick.pose.zStud / size)}`
const highlightKey = (brick: PlacedBrick, rigid: boolean) =>
  `highlight:${rigid ? 'active:' : ''}${edgeChunk(brick)}`
/** Tightly fitted oriented bounding-box matrix in world space for selection/highlight outlines. */
export const getBrickOrientedBoundsMatrix = (
  definition: BrickDefinition,
  brick: PlacedBrick,
  paddingX = 0,
  paddingY = 0,
  paddingZ = 0,
) => {
  const local = getBrickLocalBounds(definition)
  const localBox = new Matrix4()
    .makeTranslation(
      (local.minX + local.maxX) / 2 - definition.footprint.widthStuds / 2,
      (local.minY + local.maxY) / 2 - definition.footprint.heightStuds / 2,
      (local.minZ + local.maxZ) / 2 - definition.footprint.depthStuds / 2,
    )
    .scale(new Vector3(
      local.maxX - local.minX + paddingX,
      local.maxY - local.minY + paddingY,
      local.maxZ - local.minZ + paddingZ,
    ))
  return getLDrawSceneMatrix(definition, brick).clone().multiply(localBox)
}

// InstancedMesh does not support negative determinants. Reflect the shared mould
// once and reverse its winding, then give every instance a positive transform.
export const getPositiveLDrawGeometry = (geometry: BufferGeometry, matrix: Matrix4) => {
  if (matrix.determinant() >= 0) return { geometry, matrix }
  let mirrored = reflected.get(geometry)
  if (!mirrored) {
    mirrored = geometry.clone().applyMatrix4(mirrorX)
    const indices = geometry.index?.array ?? Array.from({ length: geometry.getAttribute('position').count }, (_, i) => i)
    const reversed: number[] = []
    for (let i = 0; i < indices.length; i += 3) reversed.push(indices[i], indices[i + 2], indices[i + 1])
    mirrored.setIndex(reversed)
    reflected.set(geometry, mirrored)
  }
  return { geometry: mirrored, matrix: matrix.clone().multiply(mirrorX) }
}

export type LDrawBatchInstance = { brick: PlacedBrick; matrix: Matrix4; color: string }
export type LDrawMeshBatch = { key: string; geometry: BufferGeometry; instances: LDrawBatchInstance[]; print: boolean; doubleSide: boolean; opacity?: number; scope?: 'active'; transform?: Matrix4; cullTail?: boolean; wideTerrainLod?: boolean }


export type LDrawSceneBatches = { meshBatches: LDrawMeshBatch[]; printBatches: LDrawPrintBatch[]; lineBatches: LDrawLineBatch[]; lineCells?: LDrawLineCell[]; individualBricks: PlacedBrick[]; printSources: LDrawMeshBatch[] }

/** Matches the opacity used by an individually rendered, risk-coloured brick. */
const DISPLAY_COLOR_BATCH_OPACITY = 0.92

type Options = {
  selectedId?: string
  highlightedIds: Set<string>
  supportedByBrickId: Map<string, boolean>
  displayColorByBrickId?: Map<string, string>
  excludedIds: Set<string>
  hiddenPrintIds?: Set<string>
  showEdges: boolean
  keepSelectionInBaseBatches?: boolean
  spatialBodies?: boolean
  streamInk?: boolean
}

// A map-wide mould group intersects almost every view, even at eye level.
const normalTerrainSplit = { triangles: 160_000, span: 48, depth: 3 }
const wideTerrainSplit = { triangles: 230_000, span: 84, depth: 6 }
const wideTerrainMinBricks = 30_000

const splitSpatialBodies = (batch: LDrawMeshBatch, policy = normalTerrainSplit): LDrawMeshBatch[] => {
  if (batch.print || batch.scope || (batch.opacity ?? 1) < 1) return [batch]
  batch.cullTail = true
  if (batch.instances.length < 16) return [batch]
  const triangles = (batch.geometry.index?.count ?? batch.geometry.getAttribute('position').count) / 3
  const result: LDrawMeshBatch[] = []
  const visit = (instances: LDrawBatchInstance[], path: string) => {
    if (path.length < policy.depth && instances.length * triangles >= policy.triangles) {
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
      for (const { matrix: { elements } } of instances) {
        minX = Math.min(minX, elements[12]); maxX = Math.max(maxX, elements[12])
        minZ = Math.min(minZ, elements[14]); maxZ = Math.max(maxZ, elements[14])
      }
      const width = maxX - minX, depth = maxZ - minZ
      if (Math.max(width, depth) >= policy.span) {
        // Centers assign ownership only. updateLDrawBatchMesh still unions the
        // full transformed geometry, including any overhang across a split.
        const axis = width > depth ? 12 : 14
        const mid = width > depth ? (minX + maxX) / 2 : (minZ + maxZ) / 2
        const low: LDrawBatchInstance[] = [], high: LDrawBatchInstance[] = []
        for (const instance of instances) (instance.matrix.elements[axis] < mid ? low : high).push(instance)
        visit(low, path + '0')
        visit(high, path + '1')
        return
      }
    }
    result.push(path ? { ...batch, key: batch.key + ':region:' + path, instances } : batch)
  }
  visit(batch.instances, '')
  return result
}

/** On fourfold maps, subdivide the expensive, widely scattered moulds more
 * precisely without multiplying small batches. Full overview and the light
 * frustum see all of these extra draws, so cap growth against the ordinary
 * policy and leave narrower or unusual maps on that reliable baseline. */
export function partitionLDrawSpatialBodies(batches: LDrawMeshBatch[], brickCount: number) {
  const ordinary = batches.flatMap(batch => splitSpatialBodies(batch))
  if (brickCount < wideTerrainMinBricks) return ordinary
  const wide = batches.flatMap(batch => splitSpatialBodies(batch, wideTerrainSplit))
  const fullDraws = (groups: LDrawMeshBatch[]) => groups.reduce((n, batch) => n + Number(!batch.print), 0)
  return fullDraws(wide) <= Math.floor(1.25 * fullDraws(ordinary)) ? wide : ordinary
}

let visualVersion = 0
onLDrawGeneratedVisualLoaded(() => { visualVersion++ })
const snapshots = new WeakMap<LDrawSceneBatches, { bricks: PlacedBrick[]; options: Options; version: number }>()
const sameSet = (a: Set<string>, b: Set<string>) => a === b || (a.size === b.size && [...a].every(id => b.has(id)))
const emptyPrintIds = new Set<string>()

const MAX_PREPARED_SCENES = 2
const preparedScenes = new Map<PlacedBrick[], LDrawSceneBatches>()
export const clearPreparedLDrawScenes = () => preparedScenes.clear()

const sameBrickList = (a: readonly PlacedBrick[], b: readonly PlacedBrick[]) => {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i += 1) {
    const ba = a[i]
    const bb = b[i]
    if (ba === bb) continue
    if (
      ba.id !== bb.id
      || ba.brickId !== bb.brickId
      || ba.color !== bb.color
      || ba.pose.xStud !== bb.pose.xStud
      || ba.pose.yStud !== bb.pose.yStud
      || ba.pose.zStud !== bb.pose.zStud
      || ba.pose.rotationQuarterTurns !== bb.pose.rotationQuarterTurns
      || ba.pose.verticalQuarterTurns !== bb.pose.verticalQuarterTurns
      || ba.pose.rollQuarterTurns !== bb.pose.rollQuarterTurns
    ) return false
  }
  return true
}

const getPreparedSceneForBricks = (bricks: PlacedBrick[]): LDrawSceneBatches | undefined => {
  const direct = preparedScenes.get(bricks)
  if (direct) {
    preparedScenes.delete(bricks)
    preparedScenes.set(bricks, direct)
    return direct
  }
  if (bricks.length < 800) return undefined
  for (const [cachedBricks, scene] of preparedScenes) {
    if (cachedBricks.length !== bricks.length) continue
    if (sameBrickList(cachedBricks, bricks)) {
      preparedScenes.delete(cachedBricks)
      preparedScenes.set(bricks, scene)
      const snap = snapshots.get(scene)
      if (snap) snapshots.set(scene, { ...snap, bricks })
      return scene
    }
  }
  return undefined
}

function* generateLDrawSceneBatches(bricks: PlacedBrick[], options: Options, previous?: LDrawSceneBatches,
  mergePrints = mergeLDrawPrintBatches, mergeLines = mergeLDrawLineBatches): Generator<void, LDrawSceneBatches> {
  // A prepared destination supersedes the previous step, including when that
  // step already contains artwork. Otherwise jumping steps merges every print
  // triangle synchronously despite the completed cooperative preparation.
  const prepared = getPreparedSceneForBricks(bricks)
  if (prepared && snapshots.get(prepared)?.version === visualVersion
    && (!previous || snapshots.get(previous)?.bricks !== bricks)) previous = prepared
  const snapshot = previous && snapshots.get(previous)
  const sameBase = bricks.length >= 800 && snapshot?.version === visualVersion && snapshot.bricks === bricks && snapshot.options.selectedId === options.selectedId
    && Boolean(snapshot.options.streamInk) === Boolean(options.streamInk)
    && Boolean(snapshot.options.spatialBodies) === Boolean(options.spatialBodies)
    && snapshot.options.showEdges === options.showEdges
    && snapshot.options.keepSelectionInBaseBatches === options.keepSelectionInBaseBatches
    && snapshot.options.supportedByBrickId === options.supportedByBrickId
    && snapshot.options.displayColorByBrickId === options.displayColorByBrickId
    && sameSet(snapshot.options.hiddenPrintIds ?? emptyPrintIds, options.hiddenPrintIds ?? emptyPrintIds)
    && sameSet(snapshot.options.excludedIds, options.excludedIds)
  if (sameBase && sameSet(snapshot.options.highlightedIds, options.highlightedIds)) return previous!
  const groups = new Map<string, LDrawMeshBatch>()
  const lines = new Map<string, LDrawLineGroup>()
  const individualBricks: PlacedBrick[] = []
  // The editor's placement preview has its own rigid meshes. Keep ordinary
  // geometry together when selection merely changes the outline.
  const splitSelection = !options.keepSelectionInBaseBatches && options.highlightedIds.size > 1
  const appendLines = (key: string, color: string, points: number[], matrix: Matrix4, brick: PlacedBrick, rigid = false) => {
    const group = lines.get(key) ?? { color, items: [], length: 0, rigid }
    group.items.push({ points, matrix, brick }); group.length += points.length
    lines.set(key, group)
  }
  // With ordinary edges enabled, connected selection only changes the
  // orange outlines. Keep the exact body, ink, print and warning resources.
  if (sameBase && previous && options.keepSelectionInBaseBatches && options.showEdges
    && mergeLines === mergeLDrawLineBatches && mergePrints === mergeLDrawPrintBatches) {
    const individual = new Set(previous.individualBricks)
    const rigid = options.highlightedIds.size > 1
    for (const brick of bricks) {
      if (!options.highlightedIds.has(brick.id) || individual.has(brick)) continue
      const matrix = getBrickOrientedBoundsMatrix(brickById.get(brick.brickId)!, brick, .16, .2, .16)
      appendLines(highlightKey(brick, rigid), '#f59e0b', boxEdges, matrix, brick, rigid)
    }
    const base = previous.lineBatches.filter(batch => !batch.key.startsWith('highlight:'))
    const highlights = mergeLines(lines, previous.lineBatches.filter(batch => batch.key.startsWith('highlight:')))
    const result = { ...previous, lineBatches: [...base, ...highlights] }
    snapshots.set(result, { ...snapshot, options: { ...snapshot.options, highlightedIds: new Set(options.highlightedIds) } })
    return result
  }
  // Full-map GPU savings outweigh index preparation only on wide terrain.
  const reuseVertices = bricks.length >= wideTerrainMinBricks
  const terrainInkSize = reuseVertices && options.streamInk && options.spatialBodies ? 32 : edgeChunkSize
  const addMesh = (geometry: BufferGeometry, matrix: Matrix4, brick: PlacedBrick, color: string, print: boolean, doubleSide: boolean, opacity: number) => {
    const positive = getPositiveLDrawGeometry(geometry, matrix)
    const scope = opacity >= 1 && splitSelection && options.highlightedIds.has(brick.id) ? 'active' as const : undefined
    const key = `${positive.geometry.uuid}:${print}:${doubleSide}:${opacity}:${scope ?? ''}`
    const group = groups.get(key) ?? { key, geometry: positive.geometry, instances: [], print, doubleSide, opacity, scope, ...(reuseVertices && !print ? { wideTerrainLod: true } : {}) }
    group.instances.push({ brick, matrix: positive.matrix, color }); groups.set(key, group)
  }
  // Body/print geometries only depend on the mould, not on the placed brick.
  // A 6,000-piece castle reuses ~390 of them; resolve each mould once.
  const geometryCache = new Map<string, {
    body: BufferGeometry | undefined
    prints: ReturnType<typeof createLDrawPrintGeometries>
  }>()
  let sliceStart = performance.now()
  for (const brick of bricks) {
    if (performance.now() - sliceStart >= 8) { yield; sliceStart = performance.now() }
    const definition = brickById.get(brick.brickId)
    let resources = definition ? geometryCache.get(definition.id) : undefined
    if (definition && !resources) {
      const body = definition.pack === 'lego'
        ? createLoadedLDrawBodyGeometry(definition.partNumber, definition.footprint)
        : undefined
      resources = { body, prints: body ? createLDrawPrintGeometries(definition.partNumber, definition.footprint) : [] }
      geometryCache.set(definition.id, resources)
    }
    const body = resources?.body
    const prints = options.hiddenPrintIds?.has(brick.id) ? [] : resources?.prints ?? []
    const displayColor = options.displayColorByBrickId?.get(brick.id)
    // Printed faces keep their own colours and still need the independent
    // renderer. Plain coloured bricks can stay instanced with an overridden
    // instance colour, which avoids thousands of individual meshes in xray.
    const needsIndividualRender = !definition || !body || options.excludedIds.has(brick.id)
      || (displayColor !== undefined && prints.length > 0)
      || colorOpacity[brick.color] < 1 || prints.some(layer => layer.opacity < 1) || brick.brickId.startsWith('tile-eye-')
    // Preserve the original sorted transparent path and procedural eye artwork.
    if (needsIndividualRender) {
      individualBricks.push(brick); continue
    }
    const matrix = getLDrawSceneMatrix(definition!, brick)
    const opacity = displayColor !== undefined ? DISPLAY_COLOR_BATCH_OPACITY : 1
    if (brick.id === options.selectedId) individualBricks.push(brick)
    else {
      const geo = reuseVertices ? indexedBody(body!) : body!
      const shell = reuseVertices && opacity === 1 && /^(brick|plate)-\d+x\d+$/.test(brick.brickId) && upright(matrix)
      addMesh(shell ? shellFirst(geo) : geo, matrix, brick, displayColor ?? colorHex[brick.color], false, definition!.kind === 'slope', opacity)
    }
    for (const layer of prints) addMesh(layer.geometry, matrix, brick, layer.color, true, false, opacity)
    if (brick.id === options.selectedId) continue
    const highlighted = options.highlightedIds.has(brick.id)
    const floating = options.supportedByBrickId.get(brick.id) === false
    const splitBaseLines = splitSelection && highlighted
    const chunk = edgeChunk(brick, splitBaseLines ? edgeChunkSize : terrainInkSize)
    if (options.showEdges || highlighted || floating) {
      appendLines(`body:${splitBaseLines ? 'active:' : ''}${chunk}`, '#172033', getLDrawEdgePoints(body), matrix, brick, splitBaseLines)
    }
    if (highlighted || floating) {
      const boundsMatrix = (x: number, y: number, z: number) => getBrickOrientedBoundsMatrix(definition, brick, x, y, z)
      const rigid = options.highlightedIds.size > 1 && highlighted
      if (highlighted) appendLines(highlightKey(brick, rigid), '#f59e0b', boxEdges, boundsMatrix(.16, .2, .16), brick, rigid)
      if (floating) appendLines(`floating:${splitBaseLines ? 'active:' : ''}${edgeChunk(brick)}`, '#ef4444', boxEdges, boundsMatrix(.14, .18, .14), brick, splitBaseLines)
    }
  }
  const lineCells: LDrawLineCell[] = []
  if (options.streamInk && options.spatialBodies && options.showEdges) {
    const previousCells = new Map(previous?.lineCells?.map(cell => [cell.key, cell]))
    for (const [key, group] of lines) {
      if (group.rigid || !key.startsWith('body:') || !group.length) continue
      lineCells.push(describeLDrawLineCell(key, group, previousCells.get(key)))
      lines.delete(key)
      if (performance.now() - sliceStart >= 8) { yield; sliceStart = performance.now() }
    }
  }
  const lineBatches = mergeLines(lines, previous?.lineBatches)
  const previousMeshes = new Map([...(previous?.meshBatches ?? []), ...(previous?.printSources ?? [])].map(batch => [batch.key, batch]))
  const batches = [...groups.values()]
  const allMeshes = (options.spatialBodies ? partitionLDrawSpatialBodies(batches, bricks.length) : batches).map(batch => {
    const cached = previousMeshes.get(batch.key)
    const sameInstances = cached?.instances.length === batch.instances.length
    if (sameInstances && cached.cullTail === batch.cullTail && batch.instances.every((instance, i) => instance.brick === cached.instances[i].brick && instance.color === cached.instances[i].color)) return cached
    if (!batch.print && batch.scope === 'active' && sameInstances && batch.instances.every((instance, i) => instance.brick.id === cached.instances[i].brick.id)) {
      const delta = getSharedBatchTransform(batch.instances.map(instance => instance.matrix), cached.instances.map(instance => instance.matrix))
      if (delta) return { ...batch, transform: delta.multiply(cached.transform ?? new Matrix4()) }
    }
    return batch
  })
  const printSources = allMeshes.filter(batch => batch.print)
  const result = { meshBatches: allMeshes.filter(batch => !batch.print), printBatches: mergePrints(printSources, previous?.printBatches), printSources, lineBatches, lineCells, individualBricks }
  snapshots.set(result, { bricks, version: visualVersion, options: { ...options, highlightedIds: new Set(options.highlightedIds), excludedIds: new Set(options.excludedIds) } })
  return result
}

// A pickup hides exactly the selection. Keep the settled scene's existing
// regions rather than reclassifying the entire map and splitting unaffected
// moulds around new midpoints before the first ghost can paint.
export function getPickupLDrawSceneBatches(bricks: PlacedBrick[], options: Options, settled?: LDrawSceneBatches) {
  const previous = settled && snapshots.get(settled)
  if (!settled || !previous || previous.version !== visualVersion || previous.bricks.length < 800
    || bricks.length >= previous.bricks.length || !options.selectedId || !options.keepSelectionInBaseBatches
    || !options.showEdges || !options.streamInk || !options.spatialBodies) return
  const original = previous.options
  if (original.selectedId !== options.selectedId || !original.keepSelectionInBaseBatches || !original.showEdges
    || !original.streamInk || !original.spatialBodies || original.supportedByBrickId !== options.supportedByBrickId
    || original.displayColorByBrickId !== options.displayColorByBrickId || !sameSet(original.excludedIds, options.excludedIds)
    || !sameSet(original.highlightedIds, options.highlightedIds)
    || !sameSet(original.hiddenPrintIds ?? emptyPrintIds, options.hiddenPrintIds ?? emptyPrintIds)) return
  const lifted = (brick: PlacedBrick) => brick.id === options.selectedId || options.highlightedIds.has(brick.id)
  // Exact identity and order: an unrelated edit, a paste or another landmark
  // always falls back. Hidden selection members need not occur in this layer.
  let index = 0
  for (const brick of previous.bricks) {
    if (!lifted(brick) && bricks[index++] !== brick) return
  }
  if (index !== bricks.length) return

  // Mixed warning/highlight batches have their own rigid-chunk and peek rules.
  // Delegate those uncommon cases to the general builder.
  const lineBatches: LDrawLineBatch[] = []
  for (const line of settled.lineBatches) {
    if (!line.sources.some(item => lifted(item.brick))) lineBatches.push(line)
    else if (!line.sources.every(item => lifted(item.brick))) return
  }
  const stationary = (batches: LDrawMeshBatch[]) => batches.flatMap(batch => {
    if (!batch.instances.some(item => lifted(item.brick))) return [batch]
    const instances = batch.instances.filter(item => !lifted(item.brick))
    return instances.length ? [{ ...batch, instances }] : []
  })
  const hasLiftedPrints = settled.printSources.some(batch => batch.instances.some(item => lifted(item.brick)))
  const printSources = hasLiftedPrints ? stationary(settled.printSources) : settled.printSources
  const lineCells = settled.lineCells?.flatMap(cell => {
    if (!cell.group.items.some(item => lifted(item.brick))) return [cell]
    const items = cell.group.items.filter(item => !lifted(item.brick))
    if (!items.length) return []
    const length = items.reduce((sum, item) => sum + item.points.length, 0)
    return [describeLDrawLineCell(cell.key, { ...cell.group, items, length })]
  })
  return {
    meshBatches: stationary(settled.meshBatches), printSources, lineBatches, lineCells,
    printBatches: hasLiftedPrints ? mergeLDrawPrintBatches(printSources, settled.printBatches) : settled.printBatches,
    individualBricks: settled.individualBricks.filter(brick => !lifted(brick)),
  }
}

export const buildLDrawSceneBatches = (bricks: PlacedBrick[], options: Options, previous?: LDrawSceneBatches,
  mergePrints = mergeLDrawPrintBatches, mergeLines = mergeLDrawLineBatches): LDrawSceneBatches => {
  const builder = generateLDrawSceneBatches(bricks, options, previous, mergePrints, mergeLines)
  while (true) {
    const next = builder.next()
    if (next.done === true) return next.value
  }
}

const geometryPosition = (geometry: BufferGeometry) => geometry.getAttribute('position')
const positionVersion = (attribute: ReturnType<typeof geometryPosition>) => 'data' in attribute ? attribute.data.version : attribute.version
type BatchMeshState = {
  batch: LDrawMeshBatch
  bounds: Box3[]
  localMatrices: Matrix4[]
  query: ReturnType<typeof createInstanceBoundsQuery>
  position: ReturnType<typeof geometryPosition>
  positionVersion: number
}
const batchMeshStates = new WeakMap<InstancedMesh, BatchMeshState>()

/** Reuse allocated GPU storage while preserving the instance IDs used by picking. */
const writeLDrawBatchMesh = (mesh: InstancedMesh, batch: LDrawMeshBatch, pickup?: { bounds: Box3[]; query: BatchMeshState['query'] }) => {
  const previous = batchMeshStates.get(mesh)
  if (mesh.geometry !== batch.geometry || mesh.instanceMatrix.count < batch.instances.length) throw new Error('LDRAW_BATCH_CAPACITY')
  const color = new Color()
  const transform = batch.transform ?? new Matrix4()
  const inverse = transform.clone().invert()
  const localMatrices = batch.instances.map(instance => batch.transform ? new Matrix4().multiplyMatrices(inverse, instance.matrix) : instance.matrix)
  mesh.matrix.copy(transform)
  mesh.matrixAutoUpdate = !batch.transform
  mesh.matrixWorldNeedsUpdate = true
  let firstMatrix = Infinity, lastMatrix = -1, firstColor = Infinity, lastColor = -1
  batch.instances.forEach((instance, index) => {
    const old = previous?.batch.instances[index]
    const matrix = localMatrices[index]
    if (!previous?.localMatrices[index] || matrix.elements.some((value, i) => Math.abs(value - previous.localMatrices[index].elements[i]) > 1e-10)) {
      mesh.setMatrixAt(index, matrix)
      firstMatrix = Math.min(firstMatrix, index); lastMatrix = index
    } else localMatrices[index] = previous!.localMatrices[index]
    if (!old || old.color !== instance.color) {
      mesh.setColorAt(index, color.set(instance.color))
      firstColor = Math.min(firstColor, index); lastColor = index
    }
  })
  // Merge pending writes as a single span, including updates made before the
  // renderer next uploads the attribute. Three r168 submits each range separately.
  const mark = (attribute: typeof mesh.instanceMatrix, first: number, last: number, stride: number) => {
    if (last < 0) return
    let start = first * stride, end = (last + 1) * stride
    for (const range of attribute.updateRanges) { start = Math.min(start, range.start); end = Math.max(end, range.start + range.count) }
    attribute.clearUpdateRanges()
    attribute.addUpdateRange(start, end - start)
    attribute.needsUpdate = true
  }
  mark(mesh.instanceMatrix, firstMatrix, lastMatrix, 16)
  if (mesh.instanceColor) { mesh.instanceColor.setUsage(DynamicDrawUsage); mark(mesh.instanceColor, firstColor, lastColor, 3) }
  mesh.count = batch.instances.length
  if (firstMatrix === Infinity && previous?.localMatrices.length === localMatrices.length) {
    batchMeshStates.set(mesh, { ...previous, batch, localMatrices })
    return
  }
  if (!batch.geometry.boundingBox) batch.geometry.computeBoundingBox()
  const bounds = pickup?.bounds ?? localMatrices.map(matrix => batch.geometry.boundingBox!.clone().applyMatrix4(matrix))
  const envelope = new Box3()
  for (const box of bounds) envelope.union(box)
  mesh.boundingBox = envelope
  mesh.boundingSphere = envelope.getBoundingSphere(new Sphere())
  const position = geometryPosition(batch.geometry)
  batchMeshStates.set(mesh, {
    batch, localMatrices, bounds, query: pickup?.query ?? createInstanceBoundsQuery(bounds),
    position, positionVersion: positionVersion(position),
  })
}

export const updateLDrawBatchMesh = (mesh: InstancedMesh, batch: LDrawMeshBatch) => {
  writeLDrawBatchMesh(mesh, batch)
}

// Ordered instances in a pickup are a filtered view of the settled region.
// A pose edit just below the update threshold may have retained a different
// local matrix: require the exact matrix used to compute the old bounds.
const pickupBounds = (batch: LDrawMeshBatch, mesh?: InstancedMesh) => {
  const source = mesh && batchMeshStates.get(mesh)
  if (!source || !batch.cullTail || batch.instances.length < 16 || batch.transform || source.batch.transform
    || source.batch.geometry !== batch.geometry || batch.instances.length >= source.batch.instances.length) return
  const position = geometryPosition(batch.geometry)
  if (source.position !== position || source.positionVersion !== positionVersion(position)) return
  const bounds: Box3[] = []
  const sourceRows = new Int32Array(source.batch.instances.length).fill(-1)
  let cursor = 0
  for (const instance of batch.instances) {
    while (cursor < source.batch.instances.length && source.batch.instances[cursor] !== instance) cursor += 1
    if (cursor === source.batch.instances.length || source.localMatrices[cursor] !== instance.matrix) return
    sourceRows[cursor] = bounds.length
    bounds.push(source.bounds[cursor++])
  }
  return { bounds, query: source.query.subset(bounds, sourceRows) }
}

/** Local BVH per shared mould, without changing Mesh.prototype or other scenes. */
const createLDrawBodyMesh = (batch: LDrawMeshBatch, pickupSource?: InstancedMesh) => {
  const geometry = batch.geometry
  const opacity = batch.opacity ?? 1
  // The direct BVH builder reorders indices, invalidating the shell prefix.
  if (shellCounts.has(geometry)) prepareLDrawPickingGeometry(geometry)
  else if (!geometry.boundsTree) geometry.boundsTree = new MeshBVH(geometry)
  if (!geometry.boundingBox) geometry.computeBoundingBox()
  const localBox = geometry.boundingBox!
  const material = attachCameraPeekToStandardMaterial(new MeshStandardMaterial({ color: 'white', roughness: batch.print ? .4 : .48, metalness: batch.print ? 0 : .02,
    side: batch.doubleSide ? DoubleSide : FrontSide, polygonOffset: batch.print, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    transparent: opacity < 1, opacity, depthWrite: opacity >= 1 }), localBox)
  const mesh = new InstancedMesh(geometry, material, batch.instances.length)
  mesh.instanceMatrix.setUsage(DynamicDrawUsage)
  mesh.castShadow = !batch.print; mesh.receiveShadow = !batch.print; mesh.renderOrder = batch.print ? 1 : 0
  writeLDrawBatchMesh(mesh, batch, pickupBounds(batch, pickupSource))
  limitLDrawBodyDrawRange(
    mesh,
    () => {
      const state = batchMeshStates.get(mesh)
      return state?.batch.cullTail ? state.bounds : undefined
    },
    () => Boolean(batchMeshStates.get(mesh)?.batch.wideTerrainLod),
  )
  const proxy = new Mesh(geometry, material)
  const hits: Intersection[] = []
  const nativeRaycast = mesh.raycast.bind(mesh)
  mesh.raycast = (raycaster: Raycaster, intersects: Intersection[]) => {
    if (!geometry.boundsTree) return nativeRaycast(raycaster, intersects)
    const state = batchMeshStates.get(mesh)!
    const previous = raycaster.firstHitOnly
    raycaster.firstHitOnly = true
    try {
      for (const instanceId of state.query(raycaster.ray, mesh.matrixWorld)) {
        proxy.matrixWorld.multiplyMatrices(mesh.matrixWorld, state.localMatrices[instanceId])
        if (isBrickObbInsideCameraPeek(proxy.matrixWorld, localBox)) continue
        acceleratedRaycast.call(proxy, raycaster, hits)
        for (const hit of hits) intersects.push({ ...hit, object: mesh, instanceId })
        hits.length = 0
      }
    } finally { raycaster.firstHitOnly = previous }
  }
  return mesh
}

export const createLDrawBatchMesh = (batch: LDrawMeshBatch) => createLDrawBodyMesh(batch)

export const createPickupLDrawBatchMesh = (batch: LDrawMeshBatch, settled?: InstancedMesh) =>
  createLDrawBodyMesh(batch, settled)

/** Prepare immutable large scenes cooperatively before enabling detailed view. */
export const prepareLDrawSceneBatches = async (bricks: PlacedBrick[], onProgress?: (fraction: number) => void, options?: Options, canceled: () => boolean = () => false) => {
  const prepared = getPreparedSceneForBricks(bricks)
  const prior = prepared && snapshots.get(prepared)?.options
  if (bricks.length < 800 || (prepared && Boolean(prior?.spatialBodies) === Boolean(options?.spatialBodies)
    && Boolean(prior?.streamInk) === Boolean(options?.streamInk))) {
    onProgress?.(1)
    return prepared
  }
  let lineSources = new Map<string, LDrawLineGroup>()
  const builder = generateLDrawSceneBatches(bricks, options ?? {
    highlightedIds: new Set(), excludedIds: new Set(), supportedByBrickId: new Map(), showEdges: true,
  }, undefined, () => [], sources => { lineSources = sources; return [] })
  const collect = async () => {
    while (!canceled()) {
      const next = builder.next()
      if (next.done === true) return next.value
      await yieldToBrowser()
    }
  }
  const scene = await collect()
  if (!scene) return undefined
  const geometries = new Set([...scene.meshBatches, ...scene.printSources].map(batch => batch.geometry))
  let completed = 0
  let sliceStart = performance.now()
  for (const geometry of geometries) {
    if (canceled()) return undefined
    prepareLDrawPickingGeometry(geometry)
    onProgress?.(.4 * ++completed / geometries.size)
    if (performance.now() - sliceStart >= 8) { await yieldToBrowser(); sliceStart = performance.now() }
  }
  scene.printBatches = await prepareLDrawPrintBatches(scene.printSources, fraction => onProgress?.(.4 + fraction * .4), canceled)
  scene.lineBatches = await prepareLDrawLineBatches(lineSources, fraction => onProgress?.(.8 + fraction * .2), canceled)
  if (canceled()) return undefined
  // Keep up to 6 prepared large scenes in LRU order so switching between major maps
  // (e.g. Long Road <-> Hogwarts <-> Odyssey) restores instantly without rebuilding BVH/batches.
  if (preparedScenes.has(bricks)) preparedScenes.delete(bricks)
  else if (preparedScenes.size >= MAX_PREPARED_SCENES) preparedScenes.delete(preparedScenes.keys().next().value!)
  preparedScenes.set(bricks, scene)
  onProgress?.(1)
  return scene
}

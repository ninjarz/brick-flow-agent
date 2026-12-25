import { Box3, Frustum, LOD, Matrix4, Sphere, Vector3, type Camera, type DataTexture, type WebGLCapabilities } from 'three'
import { LineMaterial, LineSegments2 } from 'three-stdlib'
import { LDrawInkLinearCache, packIndexedInk } from './ldrawInkTable'
import { cameraPeekUniforms, attachCameraPeekToLineMaterial, attachIndexedPeekToLineMaterial } from './cameraPeekShader'
import { mergeLDrawLineBatches, type LDrawLineGroup } from './ldrawLineBatches'
import { limitLDrawLineDrawRange } from './ldrawLineDrawRange'
import { LDrawLineGeometry } from './ldrawLineGeometry'
import { getLDrawLinePixelDensity, isLDrawLineBoxOffscreen } from './ldrawLineVisibility'

export type LDrawLineCell = { key: string; group: LDrawLineGroup; sphere: Sphere; bounds: Box3 }

const mouldBounds = new WeakMap<number[], Box3>()
const sourceBounds = new Box3()

/** Keep mould references, not millions of transformed endpoints and repeated
 * peek attributes. Never assume that a brick fits in its owning grid cell. */
export function describeLDrawLineCell(key: string, group: LDrawLineGroup, previous?: LDrawLineCell): LDrawLineCell {
  if (previous && previous.group.color === group.color && previous.group.items.length === group.items.length
    && group.items.every(({ brick, matrix, points }, i) => {
      const old = previous.group.items[i]
      return old.brick === brick && old.matrix === matrix && old.points === points
    })) return previous
  const bounds = new Box3()
  for (const { points, matrix } of group.items) {
    if (!points.length) continue
    let local = mouldBounds.get(points)
    if (!local) { local = new Box3().setFromArray(points); mouldBounds.set(points, local) }
    bounds.union(sourceBounds.copy(local).applyMatrix4(matrix))
  }
  const sphere = bounds.getBoundingSphere(new Sphere())
  // Float32 rounding may expand a world-space endpoint. A rotated mould's
  // exact box can also be a subset with a different centre. For half-extents
  // h >= k, |h-k| + |k| <= sqrt(2) |h|, so even its sphere is enclosed.
  const rounding = (1 + sphere.center.length() + sphere.radius) * 1e-6
  sphere.radius = Math.SQRT2 * (sphere.radius + rounding)
  return { key, group, sphere, bounds: bounds.expandByScalar(rounding) }
}

const clip = new Matrix4()
const viewLocal = new Matrix4()
const frustum = new Frustum()
const probe = new Sphere()
const inflatedBox = new Box3()
const eye = new Vector3()
const immediateDistance = 48
const maxIdleCells = 24
const idleFrames = 120

type IndexedInk = { geometry: LineSegments2['geometry']; texture: DataTexture; structuralSegments: number }

// Count each backing store once. In particular, instanceStart and instanceEnd
// are views into one buffer. Include the index, quad attributes and table.
function inkBytes({ geometry, texture }: IndexedInk) {
  const buffers = new Set(Object.values(geometry.attributes).map(attribute => attribute.array.buffer))
  if (geometry.index) buffers.add(geometry.index.array.buffer)
  if (texture.image.data) buffers.add(texture.image.data.buffer)
  let bytes = 0
  for (const buffer of buffers) bytes += buffer.byteLength
  return bytes
}

/** Limit far-only catch-up work after a jump to the overview. Never delay a
 * nearby outline, picking, bodies or shadows. Time is a soft budget: the
 * last cell may overrun it. Re-request a frame for demand-driven canvases. */
export class LDrawInkBudget {
  readonly linear = new LDrawInkLinearCache()
  private spent = 0
  private requested = false

  private frame = 0
  private idleBytes = 0
  private idle = new Map<LDrawResidentInk, IndexedInk & { bytes: number; expires: number }>()

  constructor(private invalidate: () => void, private maxIdleBytes = 16 * 1024 * 1024) {}

  beginFrame() {
    this.spent = 0
    this.requested = false
    this.frame++
    // Entries are in retirement order. Do not wake a sleeping canvas for GC.
    for (const [cell, entry] of this.idle) {
      if (entry.expires > this.frame) break
      this.discard(cell)
    }
  }

  /** Only detached indexed buffers from this mounted scene can rest here.
   * Key by owner, not grid address: editing a brick replaces the owner. */
  park(cell: LDrawResidentInk, packed: IndexedInk) {
    if (!this.maxIdleBytes) return false
    const bytes = inkBytes(packed)
    if (bytes > this.maxIdleBytes) return false
    for (const oldest of this.idle.keys()) {
      if (this.idleBytes + bytes <= this.maxIdleBytes && this.idle.size < maxIdleCells) break
      this.discard(oldest)
    }
    this.idle.set(cell, { ...packed, bytes, expires: this.frame + idleFrames })
    this.idleBytes += bytes
    return true
  }

  take(cell: LDrawResidentInk) {
    const entry = this.idle.get(cell)
    if (entry) {
      this.idle.delete(cell)
      this.idleBytes -= entry.bytes
    }
    return entry
  }

  discard(cell: LDrawResidentInk) {
    const entry = this.take(cell)
    entry?.geometry.dispose()
    entry?.texture.dispose()
  }

  canStart() {
    if (this.spent < 4) return true
    if (!this.requested) { this.requested = true; this.invalidate() }
    return false
  }

  charge(ms: number) { this.spent += ms }
}

/** Three calls LOD.update with its final camera before traversing children
 * and uploading geometry. Initial staging is cooperatively sliced by the
 * uploader. Once mounted, only distant catch-up can wait for another frame.
 * The exact child still uses the unchanged sphere/box/ink/peek decisions. */
export class LDrawResidentInk extends LOD {
  readonly material: LineMaterial
  table?: { value: DataTexture | null }
  line?: LineSegments2
  simplifyDistantInk = false
  /** On large multi-cell terrain panoramas, skip allocating & drawing ultra-far edge cells
   * whose bricks span ~1.5 CSS pixels or less (preventing muddy horizon moire & draw-call churn). */
  cullUltraFarInk = false
  private owner?: LDrawInkBudget
  get budget() { return this.owner }
  set budget(next: LDrawInkBudget | undefined) {
    if (this.owner !== next) this.owner?.discard(this)
    this.owner = next
  }
  private structuralSegments = Infinity
  private viewportWidth = 0
  private viewportHeight = 0

  constructor(readonly cell: LDrawLineCell) {
    super()
    this.material = attachCameraPeekToLineMaterial(new LineMaterial({ linewidth: 1 }))
    this.material.color.set(cell.group.color)
    this.raycast = () => undefined
  }

  /** Called once before upload and when mounted. Never switch shaders on
   * camera motion; the original attributes remain the compatibility path. */
  enableIndexedInk(caps: Pick<WebGLCapabilities, 'isWebGL2' | 'maxVertexTextures' | 'maxTextureSize' | 'precision'>) {
    if (this.table || this.line || !caps.isWebGL2 || caps.maxVertexTextures < 1
      || caps.maxTextureSize < 512 || caps.precision !== 'highp') return
    const count = this.cell.group.items.length
    // Tiny groups cost more in lookup state than they can save. Very large
    // imported groups must never wrap a 16-bit index.
    if (count > 0 && count <= 65536 && this.cell.group.length >= 6 * count * 4) {
      this.table = { value: null }
      attachIndexedPeekToLineMaterial(this.material, this.table, this.peekEnabled)
      this.material.needsUpdate = true
    }
  }

  setResidencyViewport(width: number, height: number) {
    this.viewportWidth = width
    this.viewportHeight = height
  }

  needsInk(camera: Camera) {
    clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    frustum.setFromProjectionMatrix(clip)
    probe.copy(this.cell.sphere).applyMatrix4(this.matrixWorld)
    // A wider exit margin keeps oscillations near a boundary allocation-free.
    probe.radius += this.line ? 12 : 2
    if (!frustum.intersectsSphere(probe)) return false
    if (!(this.viewportWidth > 0 && this.viewportHeight > 0) || this.material.worldUnits) return true
    // The packed exact endpoints would be rejected by the draw's clip-box
    // test anyway. Exclude them before allocating world-space segment buffers
    // and uploading them to the GPU. Culling an already resident cell is
    // deliberately looser to keep orbit jitter near the edge allocation-free.
    inflatedBox.copy(this.cell.bounds).expandByScalar(this.line ? 5 : 1)
    if (isLDrawLineBoxOffscreen(inflatedBox, clip.multiply(this.matrixWorld),
      this.viewportWidth, this.viewportHeight, this.material.linewidth)) return false
    if (this.cullUltraFarInk && this.simplifyDistantInk) {
      viewLocal.multiplyMatrices(camera.matrixWorldInverse, this.matrixWorld)
      const density = getLDrawLinePixelDensity(this.cell.bounds, viewLocal, camera.projectionMatrix,
        this.viewportWidth, this.viewportHeight) * this.matrixWorld.getMaxScaleOnAxis()
      if (Number.isFinite(density) && density < (this.line ? 1.55 : 1.85)) return false
    }
    return true
  }

  private outsidePeek() {
    const u = cameraPeekUniforms
    if (u.uPeekEnabled.value <= 0.5) return true
    if (u.uPeekActor.value.x > 0) return false
    // Every endpoint box lies inside the expanded world bounds. Project
    // the closest corner on the peek axis, allowing for shader rounding.
    const { min, max } = inflatedBox.copy(this.cell.bounds).applyMatrix4(this.matrixWorld)
    const f = u.uPeekCameraForward.value
    eye.set(f.x < 0 ? max.x : min.x, f.y < 0 ? max.y : min.y, f.z < 0 ? max.z : min.z)
    const depth = eye.sub(u.uPeekCameraPos.value).dot(f)
    return depth > u.uPeekCutDepth.value + 0.1
  }

  private readonly peekEnabled = { value: 1 }

  override update(camera: Camera) {
    // Preserve the exact program, depth and draw order. Skip the per-brick
    // table reads only when the entire cell is clear of the cutaway.
    if (this.table) this.peekEnabled.value = this.outsidePeek() ? 0 : 1
    const needed = this.needsInk(camera)
    if (needed === Boolean(this.line)) return
    // needsInk set probe to the cell's expanded world sphere. Protect the
    // non-deferrable band from churn without caching an entire panorama.
    const near = probe.distanceToPoint(eye.setFromMatrixPosition(camera.matrixWorld)) <= immediateDistance
    if (!needed) { this.retire(near); return }
    if (this.budget && !near && !this.budget.canStart()) return
    const started = performance.now()
    const { key, group } = this.cell
    let geometry: LineSegments2['geometry']
    let structuralSegments = Infinity
    if (this.table) {
      // Recreate the child to reset draw-range hysteresis exactly as on a
      // cold admission. The GPU buffers and the peek texture can be reused.
      const packed = this.budget?.take(this) ?? packIndexedInk(group, true, this.budget?.linear)
      geometry = packed.geometry
      structuralSegments = packed.structuralSegments
      this.table.value = packed.texture
    } else {
      const [batch] = mergeLDrawLineBatches(new Map([[key, group]]))
      geometry = new LDrawLineGeometry().setPositions(batch.points).setBrickBounds(batch.boxMins, batch.boxMaxs)
    }
    this.line = new LineSegments2(geometry, this.material)
    this.line.raycast = () => undefined
    this.structuralSegments = structuralSegments
    limitLDrawLineDrawRange(this.line, true, () => this.simplifyDistantInk ? structuralSegments : Infinity)
    this.add(this.line)
    // The scene's world-matrix traversal has already happened this frame.
    this.line.updateMatrixWorld(true)
    this.budget?.charge(performance.now() - started)
  }

  private retire(near: boolean) {
    if (!this.line) return
    const { geometry } = this.line
    const texture = this.table?.value
    this.remove(this.line)
    this.line = undefined
    if (this.table) this.table.value = null
    if (near && texture && this.budget?.park(this, { geometry, texture, structuralSegments: this.structuralSegments })) return
    geometry.dispose()
    texture?.dispose()
  }

  dispose() {
    this.budget = undefined
    this.retire(false)
    this.material.dispose()
  }
}

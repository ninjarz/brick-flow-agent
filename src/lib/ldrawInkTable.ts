import { Box3, DataTexture, FloatType, InstancedBufferAttribute, RGBAFormat, Vector3, type Matrix4 } from 'three'
import type { LDrawLineGroup } from './ldrawLineBatches'
import { LDrawLineGeometry } from './ldrawLineGeometry'

// A 2×8 plate has 1,464 strokes, mostly the tiny facets of studs and
// underside tubes. Only ordinary rectangular moulds may shed those details.
// Keep the entire outer rim, every long segment and every other mould.
// Classify once per shared mould; no per-frame segment walk or extra GPU buffer.
const masks = new WeakMap<number[], Uint8Array>()
function microInk(points: number[]) {
  let mask = masks.get(points)
  if (mask) return mask
  mask = new Uint8Array(points.length / 6)
  const { min, max } = new Box3().setFromArray(points)
  for (let i = 0; i < points.length; i += 6) {
    const x = points[i], y = points[i + 1], z = points[i + 2]
    const u = points[i + 3], v = points[i + 4], w = points[i + 5]
    if (Math.min(x, u) <= min.x + .01 || Math.max(x, u) >= max.x - .01 ||
        Math.min(z, w) <= min.z + .01 || Math.max(z, w) >= max.z - .01) continue
    if ((x - u) ** 2 + (y - v) ** 2 + (z - w) ** 2 <= .21 ** 2) mask[i / 6] = 1
  }
  masks.set(points, mask)
  return mask
}

const linearIndices = [0, 4, 8, 1, 5, 9, 2, 6, 10] as const
type LinearInk = { points: Float64Array; matrix: number[]; min: [number, number, number]; max: [number, number, number] }
const ordinaryRow = (a: number, b: number, c: number) =>
  (Math.abs(a) === 1 && Math.abs(b) < 1e-12 && Math.abs(c) < 1e-12)
  || (Math.abs(b) === 1 && Math.abs(a) < 1e-12 && Math.abs(c) < 1e-12)
  || (Math.abs(c) === 1 && Math.abs(a) < 1e-12 && Math.abs(b) < 1e-12)
const axisCode = (coefficient: number) => coefficient === -1 ? 0 : coefficient === 1 ? 2 : 1

/**
 * A mounted scene's authored mould arrays are immutable. The same mould and
 * rotation often repeat hundreds of times, then re-enter view after a turn.
 * Cache the original Float64 linear terms and exact extrema, not world-space
 * buffers. Translation is still added in the same operation order per brick.
 * Low-frequency custom rotations are not allowed to grow the cache unbounded.
 */
export class LDrawInkLinearCache {
  private byMould = new WeakMap<number[], Map<number, LinearInk>>()
  private entries = 0
  private bytes = 0

  constructor(private byteLimit = 4 * 1024 * 1024, private entryLimit = 200) {}
  get storedBytes() { return this.bytes }

  resolve(points: number[], matrix: Matrix4) {
    const e = matrix.elements
    if (points.length < 24 || e[3] !== 0 || e[7] !== 0 || e[11] !== 0 || e[15] !== 1
      || !Number.isFinite(e[12]) || !Number.isFinite(e[13]) || !Number.isFinite(e[14])) return undefined
    // Numeric keys avoid generating per-brick strings during orbit. A
    // coarse axis code is just a bucket: never reuse data if any exact input
    // differs, including the sign of zero or a tiny sin/cos residual.
    if (!ordinaryRow(e[0], e[4], e[8]) || !ordinaryRow(e[1], e[5], e[9]) || !ordinaryRow(e[2], e[6], e[10])) return undefined
    let key = 0
    for (const index of linearIndices) key = key * 3 + axisCode(e[index])
    const group = this.byMould.get(points)
    const cached = group?.get(key)
    if (cached) {
      for (let i = 0; i < linearIndices.length; i++) if (!Object.is(e[linearIndices[i]], cached.matrix[i])) return undefined
      return cached
    }
    if (this.entries >= this.entryLimit || this.bytes + points.length * 8 > this.byteLimit) return undefined
    const transformed = new Float64Array(points.length)
    const lo: LinearInk['min'] = [Infinity, Infinity, Infinity], hi: LinearInk['max'] = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < points.length; i += 3) {
      const x = points[i], y = points[i+1], z = points[i+2]
      const ax = e[0] * x + e[4] * y + e[8] * z
      const ay = e[1] * x + e[5] * y + e[9] * z
      const az = e[2] * x + e[6] * y + e[10] * z
      if (!Number.isFinite(ax) || !Number.isFinite(ay) || !Number.isFinite(az)) return undefined
      transformed[i] = ax; transformed[i + 1] = ay; transformed[i + 2] = az
      lo[0] = Math.min(lo[0], ax); lo[1] = Math.min(lo[1], ay); lo[2] = Math.min(lo[2], az)
      hi[0] = Math.max(hi[0], ax); hi[1] = Math.max(hi[1], ay); hi[2] = Math.max(hi[2], az)
    }
    const result = { points: transformed, matrix: linearIndices.map(index => e[index]), min: lo, max: hi }
    if (group) group.set(key, result)
    else this.byMould.set(points, new Map([[key, result]]))
    this.entries++
    this.bytes += transformed.byteLength
    return result
  }
}

/**
 * Static ink has no individual drag updates. Pack it directly, without first
 * materializing a Float32 min/max pair for every segment. WebGL2's minimum
 * texture size is 2048; two RGBA32F texels per brick fit even the largest
 * supported (16-bit) source index in at most 512 x 256 texels.
 */
export function packIndexedInk(group: LDrawLineGroup, splitMicroInk = false, authoredCache?: LDrawInkLinearCache) {
  const count = group.items.length
  if (!count || count > 65536) throw new RangeError('Invalid ink table size')
  const columns = Math.min(count, 256)
  const rows = Math.ceil(count / columns)
  const points = new Float32Array(group.length)
  const ids = count <= 256 ? new Uint8Array(group.length / 6) : new Uint16Array(group.length / 6)
  const data = new Float32Array(columns * rows * 8)
  const bounds = new Box3()
  const boundsPoint = new Vector3()
  let write = 0, tail = points.length
  for (let id = 0; id < count; id++) {
    const source = group.items[id]
    if (!source.points.length) continue
    const fine = splitMicroInk && /^(?:plate|brick)-\d+x\d+$/.test(source.brick.brickId)
      && source.matrix.getMaxScaleOnAxis() <= 1.00001 ? microInk(source.points) : undefined
    const e = source.matrix.elements
    const affine = e[3] === 0 && e[7] === 0 && e[11] === 0 && e[15] === 1
    let x0 = Infinity, y0 = Infinity, z0 = Infinity
    let x1 = -Infinity, y1 = -Infinity, z1 = -Infinity
    const cached = authoredCache?.resolve(source.points, source.matrix)
    if (cached) {
      const linear = cached.points, tx = e[12], ty = e[13], tz = e[14]
      for (let i = 0; i < linear.length; i += 6) {
        let offset: number
        if (fine?.[i / 6]) { tail -= 6; offset = tail }
        else { offset = write; write += 6 }
        ids[offset / 6] = id
        points[offset] = linear[i] + tx
        points[offset + 1] = linear[i + 1] + ty
        points[offset + 2] = linear[i + 2] + tz
        points[offset + 3] = linear[i + 3] + tx
        points[offset + 4] = linear[i + 4] + ty
        points[offset + 5] = linear[i + 5] + tz
      }
      // IEEE's addition with the same finite translation is monotone, also
      // for the pair +0/-0 (min(-0,+0) = -0). The same set of rounded extrema
      // is written below, regardless of segment layout.
      x0 = cached.min[0] + tx; y0 = cached.min[1] + ty; z0 = cached.min[2] + tz
      x1 = cached.max[0] + tx; y1 = cached.max[1] + ty; z1 = cached.max[2] + tz
    } else for (let i = 0; i < source.points.length; i += 6) {
      let offset: number
      if (fine?.[i / 6]) { tail -= 6; offset = tail }
      else { offset = write; write += 6 }
      ids[offset / 6] = id
      for (let j = i; j < i + 6; j += 3) {
        // Same operation order as Vector3.applyMatrix4, without computing
        // the homogeneous divisor for ordinary affine brick transforms.
        const x = source.points[j], y = source.points[j + 1], z = source.points[j + 2]
        const w = affine ? 1 : 1 / (e[3] * x + e[7] * y + e[11] * z + e[15])
        const px = (e[0] * x + e[4] * y + e[8] * z + e[12]) * w
        const py = (e[1] * x + e[5] * y + e[9] * z + e[13]) * w
        const pz = (e[2] * x + e[6] * y + e[10] * z + e[14]) * w
        points[offset++] = px
        points[offset++] = py
        points[offset++] = pz
        x0 = Math.min(x0, px); y0 = Math.min(y0, py); z0 = Math.min(z0, pz)
        x1 = Math.max(x1, px); y1 = Math.max(y1, py); z1 = Math.max(z1, pz)
      }
    }
    const k = id * 8
    data[k] = x0; data[k + 1] = y0; data[k + 2] = z0
    data[k + 4] = x1; data[k + 5] = y1; data[k + 6] = z1
    // Float32 rounding is monotone: the rounded extrema in the peek
    // table are also the extrema of the packed endpoints.
    bounds.min.min(boundsPoint.fromArray(data, k))
    bounds.max.max(boundsPoint.fromArray(data, k + 4))
  }
  const geometry = new LDrawLineGeometry().setPackedPositions(points, bounds)
  geometry.setAttribute('aPeekBrickIndex', new InstancedBufferAttribute(ids, 1))
  const texture = new DataTexture(data, columns * 2, rows, RGBAFormat, FloatType)
  texture.needsUpdate = true
  return { geometry, texture, structuralSegments: write / 6 }
}

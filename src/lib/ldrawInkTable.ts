import { Box3, DataTexture, FloatType, InstancedBufferAttribute, RGBAFormat, Vector3 } from 'three'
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

/**
 * Static ink has no individual drag updates. Pack it directly, without first
 * materializing a Float32 min/max pair for every segment. WebGL2's minimum
 * texture size is 2048; two RGBA32F texels per brick fit even the largest
 * supported (16-bit) source index in at most 512 x 256 texels.
 */
export function packIndexedInk(group: LDrawLineGroup, splitMicroInk = false) {
  const count = group.items.length
  if (!count || count > 65536) throw new RangeError('Invalid ink table size')
  const columns = Math.min(count, 256)
  const rows = Math.ceil(count / columns)
  const points = new Float32Array(group.length)
  const ids = count <= 256 ? new Uint8Array(group.length / 6) : new Uint16Array(group.length / 6)
  const data = new Float32Array(columns * rows * 8)
  const point = new Vector3()
  let write = 0, tail = points.length
  for (let id = 0; id < count; id++) {
    const source = group.items[id]
    if (!source.points.length) continue
    const fine = splitMicroInk && /^(?:plate|brick)-\d+x\d+$/.test(source.brick.brickId)
      && source.matrix.getMaxScaleOnAxis() <= 1.00001 ? microInk(source.points) : undefined
    let offset = 0
    let x0 = Infinity, y0 = Infinity, z0 = Infinity
    let x1 = -Infinity, y1 = -Infinity, z1 = -Infinity
    for (let i = 0; i < source.points.length; i += 3) {
      if (i % 6 === 0) {
        if (fine?.[i / 6]) { tail -= 6; offset = tail }
        else { offset = write; write += 6 }
        ids[offset / 6] = id
      }
      point.fromArray(source.points, i).applyMatrix4(source.matrix)
      points[offset++] = point.x
      points[offset++] = point.y
      points[offset++] = point.z
      x0 = Math.min(x0, point.x); y0 = Math.min(y0, point.y); z0 = Math.min(z0, point.z)
      x1 = Math.max(x1, point.x); y1 = Math.max(y1, point.y); z1 = Math.max(z1, point.z)
    }
    const k = id * 8
    data[k] = x0; data[k + 1] = y0; data[k + 2] = z0
    data[k + 4] = x1; data[k + 5] = y1; data[k + 6] = z1
  }
  const geometry = new LDrawLineGeometry().setPositions(points)
  geometry.setAttribute('aPeekBrickIndex', new InstancedBufferAttribute(ids, 1))
  const texture = new DataTexture(data, columns * 2, rows, RGBAFormat, FloatType)
  texture.needsUpdate = true
  return { geometry, texture, structuralSegments: write / 6 }
}

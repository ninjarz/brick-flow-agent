import { BufferAttribute, BufferGeometry } from 'three'

const indexed = new WeakMap<BufferGeometry, BufferGeometry>()

// Only immutable body moulds enter this cache. Keep original triangle arrays
// for outline extraction and print masks. Never smooth a hard edge.
export function indexedBody(source: BufferGeometry): BufferGeometry {
  const cached = indexed.get(source)
  if (cached) return cached
  const result = compactBody(source)
  indexed.set(source, result)
  return result
}

function compactBody(source: BufferGeometry) {
  const { position, normal } = source.attributes
  if (source.index || source.groups.length || Object.keys(source.morphAttributes).length ||
      Object.keys(source.attributes).length !== 2 ||
      !(position instanceof BufferAttribute) || !(normal instanceof BufferAttribute) ||
      position.itemSize !== 3 || normal.itemSize !== 3 || position.count !== normal.count ||
      position.normalized || normal.normalized || !(position.array instanceof Float32Array) ||
      !(normal.array instanceof Float32Array)) return source

  // Hash raw float bits, including signed zero. Resolve collisions by checking
  // all six words. Store original offsets + 1 so zero denotes an empty slot.
  const bits = (a: Float32Array) => new Uint32Array(a.buffer, a.byteOffset, a.length)
  const p = bits(position.array), n = bits(normal.array)
  const count = position.count
  const slots = new Uint32Array(2 ** Math.ceil(Math.log2(Math.max(1, count * 2))))
  const mask = slots.length - 1
  const indices = count <= 65535 ? new Uint16Array(count) : new Uint32Array(count)
  let size = 0
  for (let i = 0; i < count; i++) {
    const a = i * 3
    let hash = 0
    for (let k = a; k < a + 3; k++) {
      hash = Math.imul(hash ^ p[k], 16777619)
      hash = Math.imul(hash ^ n[k], 16777619)
    }
    hash = Math.imul(hash ^ (hash >>> 16), 0x9e3779b1)
    let slot = (hash ^ (hash >>> 16)) & mask
    while (slots[slot]) {
      const b = (slots[slot] - 1) * 3
      if (p[a] === p[b] && p[a + 1] === p[b + 1] && p[a + 2] === p[b + 2] &&
          n[a] === n[b] && n[a + 1] === n[b + 1] && n[a + 2] === n[b + 2]) break
      slot = (slot + 1) & mask
    }
    if (slots[slot]) indices[i] = indices[slots[slot] - 1]
    else {
      slots[slot] = i + 1
      indices[i] = size++
    }
  }
  if (size * 24 + indices.byteLength >= count * 24) return source
  const result = new BufferGeometry()
  for (const [name, words] of [['position', p], ['normal', n]] as const) {
    const data = new Uint32Array(size * 3)
    let next = 0
    for (let i = 0; i < count; i++) {
      if (indices[i] !== next) continue
      for (let k = 0; k < 3; k++) data[next * 3 + k] = words[i * 3 + k]
      next++
    }
    result.setAttribute(name, new BufferAttribute(new Float32Array(data.buffer), 3))
  }
  result.setIndex(new BufferAttribute(indices, 1))
  result.setDrawRange(source.drawRange.start, source.drawRange.count)
  return result
}

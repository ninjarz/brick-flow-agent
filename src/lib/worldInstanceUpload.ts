import type { InstancedBufferAttribute } from 'three'

// Only for packed batches that rewrite every live row each frame. The newest
// prefix supersedes any pending writes, even if a draw was skipped in between.
export function markInstancePrefix(attribute: InstancedBufferAttribute, count: number) {
  if (!count) return
  attribute.clearUpdateRanges()
  if (count < attribute.count) attribute.addUpdateRange(0, count * attribute.itemSize)
  attribute.needsUpdate = true
}

// A stationary rig should not dirty the GPU upload. Compare what WebGL will
// actually read, rather than comparing Float64 pose math to a stored Float32.
export function writeInstanceMatrixIfChanged(
  attribute: InstancedBufferAttribute, index: number, elements: readonly number[],
) {
  const values = attribute.array
  const offset = index * attribute.itemSize
  for (let i = 0; i < 16; i += 1) {
    if (!Object.is(values[offset + i], Math.fround(elements[i]))) {
      values.set(elements, offset)
      return true
    }
  }
  return false
}

// With partial rewrites, previous dirty rows can still be pending if Three
// culled the previous frame before buffer upload. Retain that range until
// Three uploads and clears it; otherwise a later local edit can lose writes.
export function markInstanceRows(attribute: InstancedBufferAttribute, first: number, last: number) {
  if (first > last) return
  let start = first * attribute.itemSize
  let end = (last + 1) * attribute.itemSize
  for (const pending of attribute.updateRanges) {
    start = Math.min(start, pending.start)
    end = Math.max(end, pending.start + pending.count)
  }
  attribute.clearUpdateRanges()
  attribute.addUpdateRange(start, end - start)
  attribute.needsUpdate = true
}

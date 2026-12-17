import type { BufferAttribute, InstancedMesh, InterleavedBufferAttribute } from 'three'

// These effects repack every live instance into [0, count) on every sync.
// A burst can leave large dormant tails. Replace even unconsumed ranges:
// the latest prefix is complete, including any slots that became live again.
export function uploadVfxPrefix(attribute: BufferAttribute | InterleavedBufferAttribute, count: number) {
  if (!count) return
  if ('clearUpdateRanges' in attribute) {
    attribute.clearUpdateRanges()
    // No ranges means a full upload, also the cheap path for tiny buffers.
    if (attribute.count - count >= 16) attribute.addUpdateRange(0, count * attribute.itemSize)
  }
  attribute.needsUpdate = true
}

export function uploadVfxInstances(mesh: InstancedMesh) {
  uploadVfxPrefix(mesh.instanceMatrix, mesh.count)
  if (mesh.instanceColor) uploadVfxPrefix(mesh.instanceColor, mesh.count)
}

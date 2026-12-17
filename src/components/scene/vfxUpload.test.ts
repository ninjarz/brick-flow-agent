import { describe, expect, it } from 'vitest'
import { BoxGeometry, InstancedBufferAttribute, InstancedMesh, MeshBasicMaterial } from 'three'
import { uploadVfxInstances, uploadVfxPrefix } from './vfxUpload'

describe('active VFX uploads', () => {
  it('uses scalar offsets, replacing pending ranges on shrink and expansion', () => {
    const mesh = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), 64)
    mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(64 * 3), 3)
    for (const count of [36, 3, 19]) {
      mesh.count = count
      uploadVfxInstances(mesh)
      expect(mesh.instanceMatrix.updateRanges).toEqual([{ start: 0, count: count * 16 }])
      expect(mesh.instanceColor.updateRanges).toEqual([{ start: 0, count: count * 3 }])
    }
    mesh.count = 64
    uploadVfxInstances(mesh)
    expect(mesh.instanceMatrix.updateRanges).toEqual([])
    expect(mesh.instanceColor.updateRanges).toEqual([])
    expect(mesh.instanceMatrix.version).toBe(4)
    mesh.dispose()
    mesh.geometry.dispose()
    mesh.material.dispose()
  })

  it('matches full-buffer live data across bursts, empty frames and deferred draws', () => {
    for (const size of [1, 2, 3, 4, 16]) {
      const source = new Float32Array(128 * size)
      const live = new InstancedBufferAttribute(source, size)
      const uploaded = source.slice()
      for (const [frame, count] of [128, 19, 0, 3, 64, 127, 5, 33].entries()) {
        for (let i = 0; i < count * size; i++) source[i] = frame + i * .0123
        const version = live.version
        uploadVfxPrefix(live, count)
        if (!count) expect(live.version).toBe(version)
        if (!count || frame === 1 || frame === 6) continue
        if (!live.updateRanges.length) uploaded.set(source)
        for (const range of live.updateRanges) {
          uploaded.set(source.subarray(range.start, range.start + range.count), range.start)
        }
        live.clearUpdateRanges()
        expect(uploaded.subarray(0, count * size)).toEqual(source.subarray(0, count * size))
      }
    }
  })
})

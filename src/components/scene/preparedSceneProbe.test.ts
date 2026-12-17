import { BoxGeometry, DirectionalLight, InstancedMesh, Mesh, MeshStandardMaterial, WebGLRenderTarget } from 'three'
import { LineMaterial, LineSegments2 } from 'three-stdlib'
import { expect, it, vi } from 'vitest'
import { LDrawLineGeometry } from '../../lib/ldrawLineGeometry'
import { cloneProbeLight, renderUploadProbe } from './preparedSceneProbe'

it('warms the actual VAO and full instance arrays while limiting only a synchronous draw', () => {
  const geometry = new BoxGeometry()
  geometry.setDrawRange(6, 18)
  const groups = structuredClone(geometry.groups)
  const mesh = new InstancedMesh(geometry, new MeshStandardMaterial(), 128)
  mesh.count = 72
  const matrices = mesh.instanceMatrix.array
  renderUploadProbe(mesh, () => {
    expect(mesh.count).toBe(1)
    expect(mesh.instanceMatrix.count).toBe(128)
    expect(mesh.instanceMatrix.array).toBe(matrices)
    expect(geometry.drawRange).toEqual({ start: 6, count: 3 })
  })
  expect(mesh.count).toBe(72)
  expect(geometry.drawRange).toEqual({ start: 6, count: 18 })
  expect(geometry.groups).toEqual(groups)
  const print = new Mesh(geometry)
  expect(() => renderUploadProbe(print, () => { throw Error('lost context') })).toThrow('lost context')
  expect(geometry.drawRange).toEqual({ start: 6, count: 18 })
  mesh.count = 0
  geometry.setDrawRange(0, 0)
  renderUploadProbe(mesh, () => {
    expect(mesh.count).toBe(0)
    expect(geometry.drawRange.count).toBe(0)
  })
})

it('restores the line instance and cap range even after interrupted rendering', () => {
  const geometry = new LDrawLineGeometry().setPositions(new Float32Array(120))
  const line = new LineSegments2(geometry, new LineMaterial())
  const initial = geometry.instanceCount
  expect(() => renderUploadProbe(line, () => {
    expect(geometry.instanceCount).toBe(1)
    expect(geometry.getAttribute('instanceStart').count).toBe(20)
    expect(geometry.drawRange.count).toBe(3)
    throw Error('lost context')
  })).toThrow('lost context')
  expect(geometry.instanceCount).toBe(initial)
  expect(geometry.drawRange).toEqual({ start: 0, count: Infinity })
})

it('keeps the shadow shader variant and owns only a disposable one-pixel map', () => {
  const sun = new DirectionalLight()
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.map = new WebGLRenderTarget(2048, 2048)
  const liveDispose = vi.spyOn(sun.shadow.map, 'dispose')
  const clone = cloneProbeLight(sun) as DirectionalLight
  expect(clone.castShadow).toBe(true)
  expect(clone.shadow.mapSize.toArray()).toEqual([1, 1])
  expect(clone.shadow.map).toBeNull()
  clone.shadow.map = new WebGLRenderTarget(1, 1)
  const probeDispose = vi.spyOn(clone.shadow.map, 'dispose')
  clone.dispose()
  expect(probeDispose).toHaveBeenCalledOnce()
  expect(liveDispose).not.toHaveBeenCalled()
  expect(sun.shadow.mapSize.toArray()).toEqual([2048, 2048])
  sun.dispose()
})

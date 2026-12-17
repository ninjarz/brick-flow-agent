import { BoxGeometry, InstancedMesh, Matrix4, MeshBasicMaterial } from 'three'
import { describe, expect, it } from 'vitest'
import { markInstanceRows, writeInstanceMatrixIfChanged } from './worldInstanceUpload'

describe('dynamic actor instance uploads', () => {
  it('sends only changed Float32 matrices and preserves their exact Three byte representation', () => {
    const geometry = new BoxGeometry()
    const material = new MeshBasicMaterial()
    const mesh = new InstancedMesh(geometry, material, 4)
    const oracle = new InstancedMesh(geometry, material, 4)
    const matrix = new Matrix4().makeTranslation(-.04, 1 / 3, -0)
    expect(writeInstanceMatrixIfChanged(mesh.instanceMatrix, 1, matrix.elements)).toBe(true)
    oracle.setMatrixAt(1, matrix)
    expect(new Uint8Array(mesh.instanceMatrix.array.buffer)).toEqual(new Uint8Array(oracle.instanceMatrix.array.buffer))
    markInstanceRows(mesh.instanceMatrix, 1, 1)
    expect(mesh.instanceMatrix.updateRanges).toEqual([{ start: 16, count: 16 }])
    const version = mesh.instanceMatrix.version
    expect(writeInstanceMatrixIfChanged(mesh.instanceMatrix, 1, matrix.elements)).toBe(false)
    markInstanceRows(mesh.instanceMatrix, Infinity, -1)
    expect(mesh.instanceMatrix.version).toBe(version)
    mesh.dispose(); oracle.dispose(); geometry.dispose(); material.dispose()
  })

  it('keeps pending dirty rows across a missed draw then returns to local ranges after upload', () => {
    const geometry = new BoxGeometry()
    const material = new MeshBasicMaterial()
    const mesh = new InstancedMesh(geometry, material, 8)
    const attribute = mesh.instanceMatrix
    const pose = new Matrix4().makeRotationY(.37)
    expect(writeInstanceMatrixIfChanged(attribute, 1, pose.elements)).toBe(true)
    markInstanceRows(attribute, 1, 1)
    expect(writeInstanceMatrixIfChanged(attribute, 5, pose.elements)).toBe(true)
    markInstanceRows(attribute, 5, 5)
    expect(attribute.updateRanges).toEqual([{ start: 16, count: 80 }])
    attribute.clearUpdateRanges() // WebGLAttributes clears completed partial uploads
    expect(writeInstanceMatrixIfChanged(attribute, 5, new Matrix4().elements)).toBe(true)
    markInstanceRows(attribute, 5, 5)
    expect(attribute.updateRanges).toEqual([{ start: 80, count: 16 }])
    mesh.dispose(); geometry.dispose(); material.dispose()
  })
})

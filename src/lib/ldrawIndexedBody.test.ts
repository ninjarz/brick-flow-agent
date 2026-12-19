import { BufferAttribute, BufferGeometry, Matrix4 } from 'three'
import { expect, it } from 'vitest'
import { indexedBody } from './ldrawIndexedBody'
import { getPositiveLDrawGeometry } from './ldrawSceneBatches'

function mould() {
  const g = new BufferGeometry()
  const triangle = [0,0,0, 1,0,0, 0,1,0]
  const points = [...triangle, ...triangle, ...triangle, ...triangle]
  points[9] = -0
  points[12] = Math.fround(1 + 2 ** -23)
  g.setAttribute('position', new BufferAttribute(new Float32Array(points), 3))
  const normals = new Float32Array(points.length)
  for (let i = 2; i < normals.length; i += 3) normals[i] = i < 27 ? 1 : -1
  g.setAttribute('normal', new BufferAttribute(normals, 3))
  return g
}

it('shares exact vertices without changing triangle order, signed zero, seams or hard normals', () => {
  const g = mould()
  const body = indexedBody(g)
  expect(indexedBody(g)).toBe(body)
  expect(g.index).toBeNull()
  expect(body.index?.array).toBeInstanceOf(Uint16Array)
  expect(body.attributes.position.count).toBe(8)
  const expanded = body.toNonIndexed()
  for (const name of ['position', 'normal']) {
    expect([...expanded.attributes[name].array]).toEqual([...g.attributes[name].array])
  }
  const mirrored = getPositiveLDrawGeometry(body, new Matrix4().makeScale(-1, 1, 1))
  expect([...mirrored.geometry.index!.array]).toEqual([0,2,1, 3,2,4, 0,2,1, 5,7,6])
})

it('leaves extra attributes and already indexed bodies alone', () => {
  const g = mould()
  const body = indexedBody(g)
  expect(indexedBody(body)).toBe(body)
  const textured = mould()
  textured.setAttribute('uv', new BufferAttribute(new Float32Array(24), 2))
  expect(indexedBody(textured)).toBe(textured)
})

import { expect, it } from 'vitest'
import { Box3, Matrix4, Ray, Vector3 } from 'three'
import { createInstanceBoundsQuery } from './instanceBoundsTree'

it('matches exhaustive world-space bounds queries with transformed parents and stable ordering', () => {
  const bounds = Array.from({ length: 160 }, (_, i) => {
    const min = new Vector3((i % 10) * 3, Math.floor(i / 40), Math.floor(i / 10) * 2)
    return new Box3(min, min.clone().addScalar(1))
  })
  const query = createInstanceBoundsQuery(bounds)
  const transforms = [new Matrix4(), new Matrix4().makeRotationY(.7).scale(new Vector3(-2, .5, 3)).setPosition(10, -3, 2)]
  for (const matrix of transforms) {
    for (let i = 0; i < 100; i++) {
      const ray = new Ray(new Vector3(i - 30, i % 7, -30), new Vector3(.1, -.02, 1).normalize())
      const expected = bounds.flatMap((box, index) => ray.intersectsBox(box.clone().applyMatrix4(matrix)) ? [index] : [])
      expect(query(ray, matrix)).toEqual(expected)
    }
  }
  expect(createInstanceBoundsQuery([])(new Ray(), new Matrix4())).toEqual([])
})

it('preserves complete ordered candidate sets for coplanar duplicated bounds and exact tangencies after removing rows', () => {
  const bounds = Array.from({ length: 54 }, (_, i) => {
    const index = i % 18
    // Three separate slots contain each identical AABB.
    const min = new Vector3((index % 6) * 2, Math.floor(index / 6), 0)
    return new Box3(min, min.clone().addScalar(1))
  })
  const original = createInstanceBoundsQuery(bounds)
  const retained = bounds.filter((_, i) => i % 4 !== 2 && i < 48)
  const mapping = new Int32Array(bounds.length).fill(-1)
  for (let i = 0, j = 0; i < bounds.length; i += 1) if (i % 4 !== 2 && i < 48) mapping[i] = j++
  const refit = original.subset(retained, mapping)
  const rebuilt = createInstanceBoundsQuery(retained)
  const transformed = new Matrix4().makeRotationY(Math.PI / 3).scale(new Vector3(-2, .5, 1)).setPosition(9, -3, 6)
  const identities = [new Matrix4(), transformed]
  for (const parent of identities) {
    for (let x = -2; x <= 13; x += .5) for (const wiggle of [0, 1e-10, -1e-10]) {
      const ray = new Ray(new Vector3(x + wiggle, 1, -20), new Vector3(0, 0, 1)).applyMatrix4(parent)
      expect(refit(ray, parent)).toEqual(rebuilt(ray, parent))
      expect(original(ray, parent)).toEqual(bounds.flatMap((box, i) => ray.intersectsBox(box.clone().applyMatrix4(parent)) ? [i] : []))
    }
  }
  expect(original.subset([], new Int32Array(bounds.length).fill(-1))(new Ray(), new Matrix4())).toEqual([])
})

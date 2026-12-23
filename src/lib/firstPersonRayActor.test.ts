import { Object3D } from 'three'
import { expect, it } from 'vitest'
import { firstPersonRayActor } from './firstPersonRayActor'
it('resolves individual and instanced allies without turning scenery into an actor', () => {
  const parent = new Object3D(), child = new Object3D()
  parent.add(child)
  expect(firstPersonRayActor(child)).toBeUndefined()
  parent.userData.worldActorId = 'princess'
  expect(firstPersonRayActor(child)).toBe('princess')
  child.userData.entityIds = ['pilgrim','guard']
  expect(firstPersonRayActor(child,1)).toBe('guard')
})

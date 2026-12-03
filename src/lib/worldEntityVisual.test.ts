import { beforeAll, describe, expect, it } from 'vitest'
import { Box3, Mesh, MeshStandardMaterial, Vector3 } from 'three'
import { createWorldEntityVisual, loadMinifigureMoulds } from './worldEntityVisual'

beforeAll(async () => { await loadMinifigureMoulds() })

describe('native minifigure actors', () => {
  it.each(['knight', 'archer', 'priest'])('assembles grounded %s figures at the existing actor scale', id => {
    const model = createWorldEntityVisual(id)
    const bounds = new Box3().setFromObject(model)
    expect(bounds.min.y).toBeCloseTo(0, 5)
    expect(bounds.max.y).toBeLessThan(5.1)
    expect(bounds.max.y).toBeGreaterThan(4.7)
    for (const name of ['left-leg', 'right-leg', 'left-arm', 'right-arm']) expect(model.getObjectByName(name)).toBeDefined()
  })
  it('shares immutable moulds while keeping joint transforms independent', () => {
    const first = createWorldEntityVisual('knight')
    const second = createWorldEntityVisual('knight')
    first.getObjectByName('left-arm')!.rotation.x = 1
    expect(second.getObjectByName('left-arm')!.rotation.x).toBeCloseTo(0)
    const meshes: Mesh[] = []
    first.traverse(object => { if (object instanceof Mesh) meshes.push(object) })
    expect(meshes.some(mesh => mesh.geometry.getAttribute('position').count > 1000)).toBe(true)
  })
  it('builds a grounded mage with its hat and a staff in place of a shield', () => {
    const model = createWorldEntityVisual('mage')
    const bounds = new Box3().setFromObject(model, true)
    expect(bounds.min.y).toBeCloseTo(0, 5)
    expect(bounds.max.y).toBeGreaterThan(5.5)
    expect(model.getObjectByName('right-arm')?.getObjectByName('weapon')).toBeDefined()
    expect(model.getObjectByName('shield')).toBeUndefined()
  })
  it.each(['knight', 'archer', 'priest', 'mage'])('anchors the %s hand and equipment to an articulated grip', id => {
    const model = createWorldEntityVisual(id)
    const grip = model.getObjectByName('right-grip')!
    const weapon = model.getObjectByName('weapon')!
    expect(weapon.parent).toBe(grip)
    expect(weapon.position.length()).toBe(0)
    expect(grip.getObjectByName('right-hand')).toBeDefined()
    const wristBefore = grip.getObjectByName('right-wrist')!.getWorldPosition(new Vector3())
    const spacing = wristBefore.distanceTo(grip.getWorldPosition(new Vector3()))
    expect(spacing).toBeCloseTo(.496, 2)
    model.getObjectByName('right-arm')!.rotation.x = -.9
    const wristAfter = grip.getObjectByName('right-wrist')!.getWorldPosition(new Vector3())
    expect(wristAfter.distanceTo(grip.getWorldPosition(new Vector3()))).toBeCloseTo(spacing)
    expect(wristAfter.distanceTo(wristBefore)).toBeGreaterThan(.1)
  })

  it('attaches the knight shield to the left hand and seats both catapult hands on their control bar', () => {
    const knight = createWorldEntityVisual('knight')
    expect(knight.getObjectByName('shield')?.parent?.name).toBe('left-grip')
    const catapult = createWorldEntityVisual('catapult')
    const handle = catapult.getObjectByName('crew-handle')!.getWorldPosition(new Vector3())
    for (const side of ['left', 'right']) {
      const grip = catapult.getObjectByName(`${side}-grip`)!
      const position = grip.getWorldPosition(new Vector3())
      expect(position.y).toBeCloseTo(handle.y, 4)
      expect(position.z).toBeCloseTo(handle.z, 4)
      const gripAxis = new Vector3(0, 1, 0).applyQuaternion(grip.getWorldQuaternion(grip.quaternion.clone()))
      expect(Math.abs(gripAxis.x)).toBeCloseTo(1, 4)
    }
  })

  it('keeps placement ghost materials separate from solid actor materials', () => {
    const ghost = createWorldEntityVisual('priest', 'red', true)
    ghost.traverse(object => {
      if (object instanceof Mesh) {
        expect((object.material as MeshStandardMaterial).transparent).toBe(true)
        expect((object.material as MeshStandardMaterial).depthWrite).toBe(false)
      }
    })
  })

  it('keeps the seated crew and front axle aimed in the movement direction', () => {
    const model = createWorldEntityVisual('catapult', 'red')
    const crew = model.getObjectByName('catapult-crew')!
    const arm = model.getObjectByName('throwing-arm')!
    const stone = model.getObjectByName('loaded-stone')!
    const bounds = new Box3().setFromObject(model, true)
    expect(bounds.min.y).toBeCloseTo(0, 5)
    expect(bounds.getSize(new Vector3()).z).toBeLessThan(4.75)
    expect(crew.getObjectByName('left-leg')!.rotation.x).toBeCloseTo(-Math.PI / 2)
    expect(crew.getObjectByName('weapon')).toBeUndefined()
    expect(crew.position.z).toBeGreaterThan(arm.position.z)
    expect(stone.getWorldPosition(new Vector3()).z).toBeLessThan(arm.position.z)
    arm.rotation.x = 1.52
    const release = stone.getWorldPosition(new Vector3())
    expect(release.y).toBeCloseTo(3.5, 1)
    expect(Math.abs(release.z)).toBeLessThan(.1)
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      model.rotation.y = yaw
      const movementHeading = new Vector3(Math.sin(yaw), 0, Math.cos(yaw))
      expect(crew.getWorldDirection(new Vector3()).dot(movementHeading)).toBeCloseTo(1)
      expect(model.getObjectByName('front-axle')!.getWorldPosition(new Vector3()).dot(movementHeading)).toBeGreaterThan(1)
    }
  })
})

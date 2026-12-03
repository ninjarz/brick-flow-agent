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

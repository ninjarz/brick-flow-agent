import { beforeAll, describe, expect, it } from 'vitest'
import { Box3, Group, Matrix4, Mesh, MeshStandardMaterial, Vector3 } from 'three'
import { createWorldEntityVisual, getDistantWorldEntityVisual, loadMinifigureMoulds } from './worldEntityVisual'
import { registerWorldEntityRig, updateWorldEntityRigJoints, updateWorldEntityRigRoot, type WorldEntityModelRegistry } from './worldEntityRig'

beforeAll(async () => { await loadMinifigureMoulds() })

describe('native minifigure actors', () => {
  it.each([
    'knight', 'pikeman', 'archer', 'mage', 'priest', 'catapult', 'skeleton', 'golem', 'dragon',
    'monkey-king', 'rake-warrior', 'white-horse', 'disguise-villager', 'bone-demon', 'bull-demon-king', 'fan-princess',
    'crowned-knight', 'court-wizard', 'enchantress', 'green-giant-knight', 'grail-knight', 'lake-spirit', 'heavy-knight',
  ])('shares a lightweight, grounded %s silhouette', role => {
    const distant = getDistantWorldEntityVisual(role, 'blue')
    const detailed = createWorldEntityVisual(role, 'blue')
    let detailedVertices = 0
    detailed.traverse(part => {
      if (part instanceof Mesh && part.visible) detailedVertices += part.geometry.index?.count ?? part.geometry.getAttribute('position').count
    })
    expect(distant.geometry.getAttribute('position').count).toBeLessThan(detailedVertices / 8)
    expect(new Box3().setFromObject(distant).min.y).toBeCloseTo(0)
    expect(getDistantWorldEntityVisual(role, 'blue')).toBe(distant)
    expect(getDistantWorldEntityVisual(role, 'red')).not.toBe(distant)
  })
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

  it.each(['knight', 'catapult'])('matches hierarchical poses when batching the %s model', role => {
    const model = createWorldEntityVisual(role)
    const scene = new Group()
    const root = new Group()
    const pivot = new Group()
    const anchor = new Group()
    const batch = new Group()
    scene.rotation.y = .55
    scene.position.set(4, 2, 7)
    root.position.set(3, 7.2, -4)
    root.rotation.y = -.4
    pivot.position.y = 2.2
    anchor.position.y = -2.2
    scene.add(root, batch)
    root.add(pivot)
    pivot.add(anchor)
    const animatedParts = role === 'catapult'
      ? [model.getObjectByName('throwing-arm')!, ...['front-axle', 'rear-axle'].flatMap(name => model.getObjectByName(name)!.children)]
      : ['left-leg', 'right-leg', 'left-arm', 'right-arm'].map(name => model.getObjectByName(name)!)
    const registry: WorldEntityModelRegistry = new Map()
    const unregister = registerWorldEntityRig(registry, role, model, anchor, animatedParts, undefined, { root, pivot })
    const rig = registry.get(model)!
    expect(rig.pose).toBeDefined()
    anchor.add(model)
    for (const angle of [-.8, .37]) {
      animatedParts.forEach((object, index) => { object.rotation.x = angle + index * .13 })
      root.position.z += .6
      pivot.rotation.set(.3, angle, .18)
      if (angle > 0) batch.position.set(-2, 0, 2)
      scene.updateMatrixWorld(true)
      const inverse = batch.matrixWorld.clone().invert()
      updateWorldEntityRigRoot(rig, inverse, batch)
      updateWorldEntityRigJoints(rig)
      for (const { mesh, parent, local } of Object.values(rig.parts).flat()) {
        const actual = local ? parent.clone().multiply(local) : parent
        const expected = new Matrix4().multiplyMatrices(inverse, mesh.matrixWorld)
        expect(actual.elements.every((value, index) => Math.abs(value - expected.elements[index]) < 1e-9)).toBe(true)
      }
    }
    unregister()
    expect(registry.size).toBe(0)
  })
  it('builds a grounded mage with its hat and a staff in place of a shield', () => {
    const model = createWorldEntityVisual('mage')
    const bounds = new Box3().setFromObject(model, true)
    expect(bounds.min.y).toBeCloseTo(0, 5)
    expect(bounds.max.y).toBeGreaterThan(5.5)
    expect(model.getObjectByName('right-arm')?.getObjectByName('weapon')).toBeDefined()
    expect(model.getObjectByName('shield')).toBeUndefined()
  })
  it.each([
    'knight', 'pikeman', 'archer', 'priest', 'mage', 'skeleton',
    'monkey-king', 'rake-warrior', 'disguise-villager', 'bone-demon', 'fan-princess',
    'crowned-knight', 'court-wizard', 'enchantress', 'grail-knight', 'lake-spirit', 'heavy-knight',
  ])('anchors the %s hand and equipment to an articulated grip', id => {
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
    const crewBounds = new Box3().setFromObject(crew, true)
    expect(release.y).toBeCloseTo(4.6, 1)
    expect(release.y).toBeGreaterThan(crewBounds.max.y)
    expect(Math.abs(release.z)).toBeLessThan(.1)
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      model.rotation.y = yaw
      const movementHeading = new Vector3(Math.sin(yaw), 0, Math.cos(yaw))
      expect(crew.getWorldDirection(new Vector3()).dot(movementHeading)).toBeCloseTo(1)
      expect(model.getObjectByName('front-axle')!.getWorldPosition(new Vector3()).dot(movementHeading)).toBeGreaterThan(1)
    }
  })

  it('builds grounded bespoke brick models for Journey to the West prototypes with expected props and joints', () => {
    const jttwRoles = [
      'monkey-king', 'rake-warrior', 'white-horse', 'disguise-villager', 'bone-demon', 'bull-demon-king', 'fan-princess',
    ] as const
    for (const role of jttwRoles) {
      const model = createWorldEntityVisual(role, 'blue')
      const bounds = new Box3().setFromObject(model, true)
      expect(bounds.min.y).toBeCloseTo(0, 4)
      for (const joint of ['left-leg', 'right-leg', 'left-arm', 'right-arm']) {
        expect(model.getObjectByName(joint)).toBeDefined()
      }
      const ghost = createWorldEntityVisual(role, 'red', true)
      ghost.traverse(object => {
        if (object instanceof Mesh) {
          expect((object.material as MeshStandardMaterial).transparent).toBe(true)
          expect((object.material as MeshStandardMaterial).depthWrite).toBe(false)
        }
      })
    }

    const horse = createWorldEntityVisual('white-horse', 'blue')
    const horseBounds = new Box3().setFromObject(horse, true)
    expect(horseBounds.max.y).toBeGreaterThan(4.2)
    expect(horseBounds.max.y).toBeLessThan(4.8)

    const bull = createWorldEntityVisual('bull-demon-king', 'red')
    const bullBounds = new Box3().setFromObject(bull, true)
    expect(bullBounds.max.y).toBeGreaterThan(6.1)
    expect(bull.getObjectByName('right-arm')?.getObjectByName('weapon')).toBeDefined()

    const villager = createWorldEntityVisual('disguise-villager', 'neutral')
    expect(villager.getObjectByName('left-grip')?.getObjectByName('basket')).toBeDefined()
    expect(villager.getObjectByName('shield')).toBeUndefined()

    const princess = createWorldEntityVisual('fan-princess', 'red')
    expect(princess.getObjectByName('banana-fan')).toBeDefined()
    expect(princess.getObjectByName('left-grip')?.getObjectByName('offhand-weapon')).toBeDefined()
  })

  it('builds grounded bespoke brick models for King Arthur prototypes with expected props, scale, and faction variants', () => {
    const arthurRoles = [
      'crowned-knight', 'court-wizard', 'enchantress', 'green-giant-knight', 'grail-knight', 'lake-spirit', 'heavy-knight',
    ] as const
    for (const role of arthurRoles) {
      const model = createWorldEntityVisual(role, 'blue')
      const bounds = new Box3().setFromObject(model, true)
      expect(bounds.min.y).toBeCloseTo(0, 4)
      for (const joint of ['left-leg', 'right-leg', 'left-arm', 'right-arm']) {
        expect(model.getObjectByName(joint)).toBeDefined()
      }
      const ghost = createWorldEntityVisual(role, 'red', true)
      ghost.traverse(object => {
        if (object instanceof Mesh) {
          expect((object.material as MeshStandardMaterial).transparent).toBe(true)
          expect((object.material as MeshStandardMaterial).depthWrite).toBe(false)
        }
      })
    }

    const crowned = createWorldEntityVisual('crowned-knight', 'blue')
    expect(crowned.getObjectByName('scabbard')).toBeDefined()
    expect(crowned.getObjectByName('shield')).toBeUndefined()

    // Merlin wears a brimless cowl/hood (never a tall Disney pointed hat)
    const merlin = createWorldEntityVisual('court-wizard', 'blue')
    const merlinBounds = new Box3().setFromObject(merlin, true)
    expect(merlinBounds.max.y).toBeLessThan(5.35)
    expect(merlin.getObjectByName('right-grip')?.getObjectByName('weapon')).toBeDefined()

    // Green Giant Knight towers ~1.5x minifigure height with greataxe on right-arm
    const greenGiant = createWorldEntityVisual('green-giant-knight', 'neutral')
    const giantBounds = new Box3().setFromObject(greenGiant, true)
    expect(giantBounds.max.y).toBeGreaterThan(6.8)
    expect(greenGiant.getObjectByName('right-arm')?.getObjectByName('weapon')).toBeDefined()

    // Lake Spirit has translucent skirt hem & orbiting water droplets
    const spirit = createWorldEntityVisual('lake-spirit', 'neutral')
    const skirt = spirit.getObjectByName('skirt-hem') as Mesh
    expect(skirt).toBeDefined()
    expect((skirt.material as MeshStandardMaterial).transparent).toBe(true)
    expect(spirit.getObjectByName('water-droplets')?.children.length).toBeGreaterThanOrEqual(4)

    // Heavy Knight carries a rectangular tower shield and swaps silver (blue) vs black (red) armor
    const heavyBlue = createWorldEntityVisual('heavy-knight', 'blue')
    const heavyRed = createWorldEntityVisual('heavy-knight', 'red')
    expect(heavyBlue.getObjectByName('shield')?.parent?.name).toBe('left-grip')
    expect(heavyRed.getObjectByName('shield')?.parent?.name).toBe('left-grip')
    expect(getDistantWorldEntityVisual('heavy-knight', 'blue')).not.toBe(getDistantWorldEntityVisual('heavy-knight', 'red'))
  })
})

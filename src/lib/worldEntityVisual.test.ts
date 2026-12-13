import { beforeAll, describe, expect, it } from 'vitest'
import { Box3, Color, Group, Matrix4, Mesh, MeshStandardMaterial, Vector3 } from 'three'
import { createWorldEntityVisual, getDistantWorldEntityVisual, loadMinifigureMoulds } from './worldEntityVisual'
import { registerWorldEntityRig, updateWorldEntityRigJoints, updateWorldEntityRigRoot, type WorldEntityModelRegistry } from './worldEntityRig'

beforeAll(async () => { await loadMinifigureMoulds() })

describe('native minifigure actors', () => {
  it.each([
    'knight', 'pikeman', 'archer', 'mage', 'priest', 'catapult', 'skeleton', 'golem', 'dragon',
    'monkey-king', 'rake-warrior', 'white-horse', 'disguise-villager', 'bone-demon', 'bull-demon-king', 'fan-princess',
    'crowned-knight', 'court-wizard', 'enchantress', 'green-giant-knight', 'grail-knight', 'lake-spirit', 'heavy-knight',
    'wanderer-hero', 'wanderer-beggar', 'cyclops', 'swine', 'sacred-cattle', 'six-headed-monster', 'shade',
    'gryffindor-wizard', 'scholar-witch', 'archmage', 'potions-master', 'dark-wizard', 'cerberus', 'mountain-troll',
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
    'wanderer-hero', 'wanderer-beggar', 'shade',
    'gryffindor-wizard', 'scholar-witch', 'archmage', 'potions-master', 'dark-wizard',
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

  it('keeps Bajie peach-toned in both the detailed and distant models', () => {
    const model = createWorldEntityVisual('rake-warrior', 'blue')
    const distant = getDistantWorldEntityVisual('rake-warrior', 'blue')
    const hasColor = (mesh: Mesh, hex: string) => {
      const match = new Color(hex)
      const paint = mesh.geometry.getAttribute('color')
      if (!paint) return (mesh.material as MeshStandardMaterial).color?.equals(match) ?? false
      for (let i = 0; i < paint.count; i++) {
        if (Math.abs(paint.getX(i) - match.r) + Math.abs(paint.getY(i) - match.g) + Math.abs(paint.getZ(i) - match.b) < 1e-6) return true
      }
      return false
    }
    const detailed: Mesh[] = []
    model.traverse(node => { if (node instanceof Mesh) detailed.push(node) })
    expect(hasColor(distant, '#f3c3a9')).toBe(true)
    for (const color of ['#f3c3a9', '#e5a396', '#eeb19e', '#27272a', '#2e5d74']) {
      expect(detailed.some(mesh => hasColor(mesh, color)), color).toBe(true)
    }
    expect(detailed.some(mesh => hasColor(mesh, '#4b4952'))).toBe(false)
    for (const hand of ['left-hand', 'right-hand']) {
      expect(hasColor(model.getObjectByName(hand) as Mesh, '#f3c3a9')).toBe(true)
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

  it('builds grounded bespoke brick models for all 7 Odyssey prototypes with expected props, scale, and translucency', () => {
    const odysseyRoles = [
      'wanderer-hero', 'wanderer-beggar', 'cyclops', 'swine', 'sacred-cattle', 'six-headed-monster', 'shade',
    ] as const
    for (const role of odysseyRoles) {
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

    // Odysseus (wanderer-hero): Great Bow slung across back + bronze sword in right grip
    const hero = createWorldEntityVisual('wanderer-hero', 'blue')
    expect(hero.getObjectByName('back-bow')).toBeDefined()
    expect(hero.getObjectByName('right-grip')?.getObjectByName('weapon')).toBeDefined()
    expect(hero.getObjectByName('shield')).toBeUndefined()

    // Beggar guise (wanderer-beggar): bald top, sculpted long white beard & crooked wooden staff
    const beggar = createWorldEntityVisual('wanderer-beggar', 'blue')
    expect(beggar.getObjectByName('beard')).toBeDefined()
    expect(beggar.getObjectByName('right-grip')?.getObjectByName('weapon')).toBeDefined()
    expect(beggar.getObjectByName('shield')).toBeUndefined()

    // Cyclops (Polyphemus): towering ~8.6-stud multi-brick giant with central forehead eye & rough club
    const cyclops = createWorldEntityVisual('cyclops', 'neutral')
    const cyclopsBounds = new Box3().setFromObject(cyclops, true)
    expect(cyclopsBounds.max.y).toBeGreaterThan(8.2)
    expect(cyclopsBounds.max.y).toBeLessThan(9.1)
    expect(cyclops.getObjectByName('cyclops-eye')).toBeDefined()
    expect(cyclops.getObjectByName('right-arm')?.getObjectByName('weapon')).toBeDefined()

    // Enchanted Swine: compact pink brick quadruped (~2.2 studs tall) with snout
    const swine = createWorldEntityVisual('swine', 'blue')
    const swineBounds = new Box3().setFromObject(swine, true)
    expect(swineBounds.max.y).toBeGreaterThan(1.9)
    expect(swineBounds.max.y).toBeLessThan(2.5)
    expect(swine.getObjectByName('pig-snout')).toBeDefined()

    // Sacred Cattle of Helios: white brick-2x4 ox (~3.4 studs tall) with curved reddish-brown horns
    const cattle = createWorldEntityVisual('sacred-cattle', 'neutral')
    const cattleBounds = new Box3().setFromObject(cattle, true)
    expect(cattleBounds.max.y).toBeGreaterThan(3.1)
    expect(cattleBounds.max.y).toBeLessThan(3.8)
    expect(cattle.getObjectByName('cattle-horns')).toBeDefined()

    // Six-Headed Sea Monster (Scylla): tall rock lair (~7.4 studs) with all 6 named serpent heads
    const scylla = createWorldEntityVisual('six-headed-monster', 'neutral')
    const scyllaBounds = new Box3().setFromObject(scylla, true)
    expect(scyllaBounds.max.y).toBeGreaterThan(6.8)
    for (let i = 1; i <= 6; i += 1) {
      expect(scylla.getObjectByName(`serpent-head-${i}`)).toBeDefined()
    }

    // Underworld Shade: fully translucent trans-clear figure + floating mist wisps + staff
    const shade = createWorldEntityVisual('shade', 'neutral')
    expect(shade.getObjectByName('shade-wisps')?.children.length).toBeGreaterThanOrEqual(4)
    expect(shade.getObjectByName('beard')).toBeDefined()
    shade.traverse(object => {
      if (object instanceof Mesh) {
        expect((object.material as MeshStandardMaterial).transparent).toBe(true)
        expect((object.material as MeshStandardMaterial).depthWrite).toBe(false)
      }
    })
  })

  it('builds grounded bespoke brick models for all 7 Harry Potter prototypes and supports 1.3x Hagrid scaling', () => {
    const hpRoles = [
      'gryffindor-wizard', 'scholar-witch', 'archmage', 'potions-master', 'dark-wizard', 'cerberus', 'mountain-troll',
    ] as const
    for (const role of hpRoles) {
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

    // Gryffindor Wizard: crimson-gold scarf & wand, no shield
    const harry = createWorldEntityVisual('gryffindor-wizard', 'blue')
    expect(harry.getObjectByName('scarf')).toBeDefined()
    expect(harry.getObjectByName('right-grip')?.getObjectByName('weapon')).toBeDefined()
    expect(harry.getObjectByName('shield')).toBeUndefined()

    // Scholar Witch: left-hand spellbook & right-hand wand
    const hermione = createWorldEntityVisual('scholar-witch', 'blue')
    expect(hermione.getObjectByName('left-grip')?.getObjectByName('spellbook')).toBeDefined()
    expect(hermione.getObjectByName('right-grip')?.getObjectByName('weapon')).toBeDefined()

    // Grand Archmage: purple-gold pointed hat, long white beard & tall golden-core staff
    const dumbledore = createWorldEntityVisual('archmage', 'blue')
    expect(dumbledore.getObjectByName('wizard-hat')).toBeDefined()
    expect(dumbledore.getObjectByName('beard')).toBeDefined()
    expect(new Box3().setFromObject(dumbledore, true).max.y).toBeGreaterThan(5.5)

    // Potions Master: left-hand emerald potion flask & right-hand wand
    const snape = createWorldEntityVisual('potions-master', 'neutral')
    expect(snape.getObjectByName('left-grip')?.getObjectByName('potion-flask')).toBeDefined()
    expect(snape.getObjectByName('right-grip')?.getObjectByName('weapon')).toBeDefined()

    // Dark Wizard: double-cylinder purple turban & dark red wand
    const quirrell = createWorldEntityVisual('dark-wizard', 'red')
    expect(quirrell.getObjectByName('turban')).toBeDefined()
    expect(quirrell.getObjectByName('right-grip')?.getObjectByName('weapon')).toBeDefined()

    // Cerberus (Fluffy): 4-legged giant with three independent named hound heads
    const fluffy = createWorldEntityVisual('cerberus', 'red')
    const fluffyBounds = new Box3().setFromObject(fluffy, true)
    expect(fluffyBounds.max.y).toBeGreaterThan(4.1)
    expect(fluffyBounds.max.y).toBeLessThan(5.2)
    expect(fluffy.getObjectByName('hound-head-left')).toBeDefined()
    expect(fluffy.getObjectByName('hound-head-center')).toBeDefined()
    expect(fluffy.getObjectByName('hound-head-right')).toBeDefined()

    // Mountain Troll: ~6.8-stud gray-green giant wielding wooden club on right-arm
    const troll = createWorldEntityVisual('mountain-troll', 'red')
    const trollBounds = new Box3().setFromObject(troll, true)
    expect(trollBounds.max.y).toBeGreaterThan(6.4)
    expect(trollBounds.max.y).toBeLessThan(7.3)
    expect(troll.getObjectByName('right-arm')?.getObjectByName('weapon')).toBeDefined()

    // Hagrid 1.3x visualScale variant keeps grounded min.y === 0 and scales height proportionally
    const normalKnight = createWorldEntityVisual('knight', 'blue', false, 1)
    const hagrid = createWorldEntityVisual('knight', 'blue', false, 1.3)
    const normalBounds = new Box3().setFromObject(normalKnight, true)
    const hagridBounds = new Box3().setFromObject(hagrid, true)
    expect(hagridBounds.min.y).toBeCloseTo(0, 4)
    expect(hagridBounds.max.y / normalBounds.max.y).toBeCloseTo(1.3, 2)
  })
})

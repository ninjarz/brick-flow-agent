import { describe, expect, it } from 'vitest'
import { localizeWorldEntityDefinition, worldEntityDefinitionById, worldEntityDefinitions } from '../data/worldEntityDefinitions'
import { getWorldProjectileProfile, isWorldProjectileKind } from '../data/worldProjectileProfiles'
import { WORLD_PROJECTILE_KINDS, type WorldEntity } from '../types/world'
import { makeBrick } from './planUtils'
import { createEmptyWorldState, createWorldEntity, joinWorldParty } from './worldEntity'
import { getWorldAttackVisualProfile, getWorldProjectileFlightSeconds, getWorldProjectileVisuals } from './worldProjectiles'
import { stepWorldSimulation } from './worldSimulation'
import { parseStoredWorldState } from './worldStateStorage'

const def = (id: string) => {
  const found = worldEntityDefinitionById.get(id)
  if (!found) throw new Error(`Missing definition: ${id}`)
  return found
}

const makeUnit = (
  definitionId: string,
  id: string,
  factionId: string,
  x: number,
  z: number,
  overrides: Partial<WorldEntity> = {},
): WorldEntity => {
  const base = createWorldEntity(def(definitionId), {
    id,
    factionId,
    transform: { x, y: 0, z, rotationRadians: 0 },
  })
  return { ...base, ...overrides }
}

const advanceSteps = (world: ReturnType<typeof createEmptyWorldState>, steps: number, bricks: ReturnType<typeof makeBrick>[] = []) => {
  let current = world
  for (let i = 0; i < steps; i += 1) {
    current = stepWorldSimulation(current, bricks, 0.1, [])
  }
  return current
}

describe('declarative projectile profiles & storage', () => {
  it('defines profiles for all 15 projectile kinds and preserves them across storage round-trips', () => {
    expect(WORLD_PROJECTILE_KINDS).toHaveLength(15)
    for (const kind of WORLD_PROJECTILE_KINDS) {
      expect(isWorldProjectileKind(kind)).toBe(true)
      const profile = getWorldProjectileProfile(kind)
      expect(profile.kind).toBe(kind)
      expect(getWorldProjectileFlightSeconds(kind, 10)).toBeGreaterThan(0)
    }

    const boneDemon = makeUnit('bone-demon', 'bd', 'red', 0, 0)
    const target = makeUnit('knight', 'k1', 'blue', 6, 0)
    const world = {
      ...createEmptyWorldState('proj-storage'),
      entities: [boneDemon, target],
      events: [
        { id: 'e-fire', timeSeconds: 1, type: 'attack' as const, actorId: 'bd', targetId: 'k1', projectileKind: 'fireball' as const },
        { id: 'e-bone', timeSeconds: 1, type: 'attack' as const, actorId: 'bd', targetId: 'k1', projectileKind: 'bone-shard' as const },
        { id: 'e-gale', timeSeconds: 1, type: 'attack' as const, actorId: 'bd', targetId: 'k1', projectileKind: 'gale' as const },
      ],
      pendingImpacts: [{
        id: 'imp-1',
        actorId: 'bd',
        target: { kind: 'entity' as const, id: 'k1' },
        damage: 16,
        projectileKind: 'bone-shard' as const,
        impactPoint: { x: 6, y: 2, z: 0 },
        impactAtSeconds: 2,
      }],
    }
    const restored = parseStoredWorldState(JSON.parse(JSON.stringify(world)), world.planId)!
    expect(restored.events.map((event) => event.projectileKind)).toEqual(['fireball', 'bone-shard', 'gale'])
    expect(restored.pendingImpacts[0]?.projectileKind).toBe('bone-shard')
    expect(getWorldProjectileVisuals(restored.events, restored.entities, 1.05)).toHaveLength(3)
  })
})

describe('Journey to the West 7 prototypes & declarative combat skills', () => {
  const jttwIds = [
    'monkey-king',
    'rake-warrior',
    'white-horse',
    'disguise-villager',
    'bone-demon',
    'bull-demon-king',
    'fan-princess',
  ] as const

  it('registers all 7 Journey to the West prototypes with zh-CN and en-US metadata', () => {
    for (const id of jttwIds) {
      const zhDef = def(id)
      const enDef = localizeWorldEntityDefinition(zhDef, 'en-US')
      expect(zhDef.displayName).toBeTruthy()
      expect(enDef.displayName).not.toBe(zhDef.displayName)
      expect(['melee', 'ranged', 'siege', 'civilian', 'utility']).toContain(zhDef.role)
    }
  })

  it('monkey-king cone splash hits forward flank enemies, spares enemies behind, and knocks back', () => {
    const wukong = makeUnit('monkey-king', 'wk', 'blue', 0, 0, {
      transform: { x: 0, y: 0, z: 0, rotationRadians: 0 },
      activeCommand: { type: 'attack', target: { kind: 'entity', id: 'front' } },
    })
    const front = makeUnit('knight', 'front', 'red', 0, 2.2, { controller: 'player' })
    const flank = makeUnit('knight', 'flank', 'red', 1.4, 1.8)
    const behind = makeUnit('knight', 'behind', 'red', 0, -2.0, { controller: 'player' })

    let result = {
      ...createEmptyWorldState('wk-cone'),
      entities: [wukong, front, flank, behind],
    }
    let peakFlankKnockback = 0
    for (let i = 0; i < 10; i += 1) {
      result = stepWorldSimulation(result, [], 0.1, [])
      const currentFlank = result.entities.find((item) => item.id === 'flank')!
      peakFlankKnockback = Math.max(
        peakFlankKnockback,
        Math.hypot(currentFlank.physics?.vx ?? 0, currentFlank.physics?.vz ?? 0),
      )
    }

    const frontAfter = result.entities.find((item) => item.id === 'front')!
    const flankAfter = result.entities.find((item) => item.id === 'flank')!
    const behindAfter = result.entities.find((item) => item.id === 'behind')!

    expect(frontAfter.health).toBeLessThan(front.maxHealth)
    expect(flankAfter.health).toBeLessThan(flank.maxHealth)
    expect(behindAfter.health).toBe(behind.maxHealth)
    expect(peakFlankKnockback).toBeGreaterThan(0.8)
    expect(Math.hypot(flankAfter.transform.x - flank.transform.x, flankAfter.transform.z - flank.transform.z)).toBeGreaterThan(0.3)
  })

  it('rake-warrior deals double structural damage to bricks', () => {
    const wallBrick = makeBrick('brick-2x2', 'gray', 0, 0, 2)
    const bajie = makeUnit('rake-warrior', 'bj', 'blue', 0, 0, {
      transform: { x: 0, y: 0, z: 0, rotationRadians: 0 },
      activeCommand: { type: 'attack', target: { kind: 'brick', id: wallBrick.id } },
    })

    const result = advanceSteps({
      ...createEmptyWorldState('bj-brick'),
      entities: [bajie],
    }, 12, [wallBrick])

    const brickHit = result.events.find((event) => event.type === 'brick-hit' && event.actorId === 'bj')
    expect(brickHit?.amount).toBe(def('rake-warrior').combat.damage * 2)
  })

  it('bull-demon-king is knockback-immune while its seismic quake splashes and knocks down foes', () => {
    const bull = makeUnit('bull-demon-king', 'bull', 'red', 0, 0, {
      transform: { x: 0, y: 0, z: 0, rotationRadians: 0 },
      activeCommand: { type: 'attack', target: { kind: 'entity', id: 'foe1' } },
    })
    const foe1 = makeUnit('knight', 'foe1', 'blue', 0, 2.5, {
      transform: { x: 0, y: 0, z: 2.5, rotationRadians: Math.PI },
      activeCommand: { type: 'attack', target: { kind: 'entity', id: 'bull' } },
    })
    const foe2 = makeUnit('knight', 'foe2', 'blue', 1.8, 2.5)

    const result = advanceSteps({
      ...createEmptyWorldState('bull-quake'),
      entities: [bull, foe1, foe2],
    }, 12)

    const bullAfter = result.entities.find((item) => item.id === 'bull')!
    const foe1After = result.entities.find((item) => item.id === 'foe1')!
    const foe2After = result.entities.find((item) => item.id === 'foe2')!

    expect(bullAfter.physics).toBeUndefined()
    expect(foe1After.health).toBeLessThan(foe1.maxHealth)
    expect(foe2After.health).toBeLessThan(foe2.maxHealth)
    expect(foe2After.combat.knockdown).toBeDefined()
  })

  it('bone-demon bone-shard adds cooldown slow and splashes nearby foes on impact', () => {
    const demon = makeUnit('bone-demon', 'bd', 'red', 0, 0, {
      transform: { x: 0, y: 0, z: 0, rotationRadians: 0 },
      activeCommand: { type: 'attack', target: { kind: 'entity', id: 'target' } },
    })
    const target = makeUnit('knight', 'target', 'blue', 0, 6, {
      controller: 'player',
      combat: { cooldownRemainingSeconds: 0 },
    })
    const nearby = makeUnit('knight', 'nearby', 'blue', 1.2, 6, { controller: 'player' })

    const result = advanceSteps({
      ...createEmptyWorldState('bone-shard'),
      entities: [demon, target, nearby],
    }, 12)

    const targetAfter = result.entities.find((item) => item.id === 'target')!
    const nearbyAfter = result.entities.find((item) => item.id === 'nearby')!
    expect(targetAfter.health).toBeLessThan(target.maxHealth)
    expect(nearbyAfter.health).toBeLessThan(nearby.maxHealth)
    expect(targetAfter.combat.cooldownRemainingSeconds).toBeGreaterThan(0.2)
  })

  it('fan-princess gale projectile pushes non-player units and interrupts player move commands', () => {
    const princess = makeUnit('fan-princess', 'fp', 'red', 0, 0, {
      transform: { x: 0, y: 0, z: 0, rotationRadians: 0 },
      activeCommand: { type: 'attack', target: { kind: 'entity', id: 'runner' } },
    })
    const runner = makeUnit('knight', 'runner', 'blue', 0, 6, {
      controller: 'player',
      activeCommand: { type: 'move', target: { kind: 'waypoint', id: 'point:0,0,20' } },
    })

    const result = advanceSteps({
      ...createEmptyWorldState('gale-interrupt'),
      entities: [princess, runner],
    }, 14)

    const runnerAfter = result.entities.find((item) => item.id === 'runner')!
    expect(runnerAfter.health).toBeLessThan(runner.maxHealth)
    expect(runnerAfter.activeCommand).toBeUndefined()

    const princess2 = makeUnit('fan-princess', 'fp2', 'red', 0, 0, {
      transform: { x: 0, y: 0, z: 0, rotationRadians: 0 },
      activeCommand: { type: 'attack', target: { kind: 'entity', id: 'guard' } },
    })
    const guard = makeUnit('knight', 'guard', 'blue', 0, 6, {
      activeCommand: { type: 'stop' },
    })
    let pushWorld = {
      ...createEmptyWorldState('gale-push'),
      entities: [princess2, guard],
    }
    let peakPushSpeed = 0
    for (let i = 0; i < 14; i += 1) {
      pushWorld = stepWorldSimulation(pushWorld, [], 0.1, [], { suspendAutomaticControllers: true })
      const g = pushWorld.entities.find((item) => item.id === 'guard')!
      peakPushSpeed = Math.max(peakPushSpeed, Math.hypot(g.physics?.vx ?? 0, g.physics?.vz ?? 0))
    }
    const guardAfter = pushWorld.entities.find((item) => item.id === 'guard')!
    expect(peakPushSpeed).toBeGreaterThan(1.5)
    expect(guardAfter.transform.z).toBeGreaterThan(guard.transform.z + 0.8)
  })

  it('white-horse and disguise-villager never initiate attacks; white-horse flees toward its party leader when hit', () => {
    const leader = makeUnit('monkey-king', 'wk', 'blue', 10, 0, { controller: 'player' })
    const horse = makeUnit('white-horse', 'horse', 'blue', 0, 0, {
      combat: {
        cooldownRemainingSeconds: 0,
        lastAttackerId: 'foe',
        lastDamagedAtSeconds: 0,
      },
    })
    const villager = makeUnit('disguise-villager', 'villager', 'blue', -4, 0)
    const foe = makeUnit('knight', 'foe', 'red', -2, 0, { controller: 'player' })

    let world = {
      ...createEmptyWorldState('non-combatants'),
      elapsedSeconds: 1,
      entities: [leader, horse, villager, foe],
    }
    world = joinWorldParty(world, 'horse', 'wk')

    const after = advanceSteps(world, 10)
    const horseAfter = after.entities.find((item) => item.id === 'horse')!
    const villagerAfter = after.entities.find((item) => item.id === 'villager')!

    expect(horseAfter.activeCommand?.type).toBe('follow')
    expect(horseAfter.transform.x).toBeGreaterThan(0)
    expect(villagerAfter.activeCommand?.type).not.toBe('attack')
  })

  it('preserves declarative skeleton lifesteal, pikeman pierce, and priest support healing', () => {
    const skel = makeUnit('skeleton', 'sk', 'red', 0, 0, {
      health: 50,
      transform: { x: 0, y: 0, z: 0, rotationRadians: 0 },
      activeCommand: { type: 'attack', target: { kind: 'entity', id: 'dummy' } },
    })
    const dummy = makeUnit('knight', 'dummy', 'blue', 0, 2, { controller: 'player' })
    const afterSkel = advanceSteps({
      ...createEmptyWorldState('skel-lifesteal'),
      entities: [skel, dummy],
    }, 8)
    expect(afterSkel.entities.find((item) => item.id === 'sk')!.health).toBeGreaterThan(50)

    const pike = makeUnit('pikeman', 'pk', 'blue', 0, 0, {
      transform: { x: 0, y: 0, z: 0, rotationRadians: 0 },
      activeCommand: { type: 'attack', target: { kind: 'entity', id: 'front' } },
    })
    const front = makeUnit('knight', 'front', 'red', 0, 2.5, { controller: 'player' })
    const back = makeUnit('knight', 'back', 'red', 0, 4.0, { controller: 'player' })
    const afterPike = advanceSteps({
      ...createEmptyWorldState('pike-pierce'),
      entities: [pike, front, back],
    }, 8)
    expect(afterPike.entities.find((item) => item.id === 'back')!.health).toBeLessThan(back.maxHealth)

    const priest = makeUnit('priest', 'pr', 'blue', 0, 0)
    const hurtAlly = makeUnit('knight', 'ally', 'blue', 2, 0, { health: 80, controller: 'player' })
    const afterHeal = advanceSteps({
      ...createEmptyWorldState('priest-heal'),
      entities: [priest, hurtAlly],
    }, 6)
    expect(afterHeal.entities.find((item) => item.id === 'ally')!.health).toBeGreaterThan(80)
  })
})

describe('All 37 prototypes (HP, Arthur, Odyssey 21 additions) & declarative skill matrix', () => {
  const remaining21Ids = [
    // Harry Potter (7)
    'gryffindor-wizard', 'scholar-witch', 'archmage', 'potions-master', 'dark-wizard', 'cerberus', 'mountain-troll',
    // King Arthur (7)
    'crowned-knight', 'court-wizard', 'enchantress', 'green-giant-knight', 'grail-knight', 'lake-spirit', 'heavy-knight',
    // Odyssey (7)
    'wanderer-hero', 'wanderer-beggar', 'cyclops', 'swine', 'sacred-cattle', 'six-headed-monster', 'shade',
  ] as const

  it('registers all 37 global prototypes with unique ids, legal roles, and zh-CN / en-US localization', () => {
    expect(worldEntityDefinitions).toHaveLength(37)
    expect(new Set(worldEntityDefinitions.map((item) => item.id)).size).toBe(37)
    for (const id of remaining21Ids) {
      const zhDef = def(id)
      const enDef = localizeWorldEntityDefinition(zhDef, 'en-US')
      expect(zhDef.displayName).toBeTruthy()
      expect(enDef.displayName).not.toBe(zhDef.displayName)
      expect(['melee', 'ranged', 'siege', 'civilian', 'utility']).toContain(zhDef.role)
      if (zhDef.combat.projectileKind) {
        expect(isWorldProjectileKind(zhDef.combat.projectileKind)).toBe(true)
      }
    }
    expect(def('cerberus').perception.detectionRangeStuds).toBe(6)
    expect(def('mountain-troll').combat.structureDamageMultiplier).toBe(2)
  })

  it('archmage phoenix-nova splashes nearby enemies and heals allies inside the blast ring', () => {
    const mage = makeUnit('archmage', 'am', 'blue', 0, 0, {
      activeCommand: { type: 'attack', target: { kind: 'entity', id: 'foe1' } },
    })
    const foe1 = makeUnit('knight', 'foe1', 'red', 0, 6, { controller: 'player' })
    const foe2 = makeUnit('knight', 'foe2', 'red', 2.0, 6, { controller: 'player' })
    const ally = makeUnit('knight', 'ally', 'blue', -2.0, 6, { health: 80, controller: 'player' })

    const after = advanceSteps({
      ...createEmptyWorldState('phoenix-nova'),
      entities: [mage, foe1, foe2, ally],
    }, 15)

    expect(after.entities.find((e) => e.id === 'foe1')!.health).toBeLessThan(foe1.maxHealth)
    expect(after.entities.find((e) => e.id === 'foe2')!.health).toBeLessThan(foe2.maxHealth)
    expect(after.entities.find((e) => e.id === 'ally')!.health).toBe(94)
  })

  it('potions-master piercing-hex ignores shield block while heavy-knight autoBlock mitigates normal blows', () => {
    const snape = makeUnit('potions-master', 'snape', 'red', 0, 0, {
      activeCommand: { type: 'attack', target: { kind: 'entity', id: 'shielded' } },
    })
    const shielded = makeUnit('heavy-knight', 'shielded', 'blue', 0, 6, {
      controller: 'player',
      transform: { x: 0, y: 0, z: 6, rotationRadians: Math.PI },
      combat: { cooldownRemainingSeconds: 0, isBlocking: true },
    })
    const afterHex = advanceSteps({
      ...createEmptyWorldState('pierce-block'),
      entities: [snape, shielded],
    }, 11)
    const hexDamage = afterHex.events.find((e) => e.type === 'damage' && e.actorId === 'snape')
    expect(hexDamage?.amount).toBe(19)
    expect(hexDamage?.blocked).toBeFalsy()

    // Heavy knight autoBlock reduces frontal melee hit by 40% (takes 60% = 8 dmg from 14)
    const attacker = makeUnit('knight', 'atk', 'red', 0, 0, {
      activeCommand: { type: 'attack', target: { kind: 'entity', id: 'hk' } },
    })
    const hk = makeUnit('heavy-knight', 'hk', 'blue', 0, 2.2, {
      controller: 'player',
      transform: { x: 0, y: 0, z: 2.2, rotationRadians: Math.PI },
    })
    const afterMelee = advanceSteps({
      ...createEmptyWorldState('heavy-autoblock'),
      entities: [attacker, hk],
    }, 8)
    const blockedHit = afterMelee.events.find((e) => e.type === 'damage' && e.actorId === 'atk')
    expect(blockedHit?.amount).toBe(Math.round(14 * 0.6))
    expect(blockedHit?.blocked).toBe(true)

    // Heavy knight chargeRangeStuds (6) accelerates closing speed when cooldown is ready
    const charger = makeUnit('heavy-knight', 'charger', 'blue', 0, 0, {
      activeCommand: { type: 'attack', target: { kind: 'entity', id: 'dummy' } },
    })
    const dummy = makeUnit('knight', 'dummy', 'red', 0, 5.5, { controller: 'player' })
    const afterCharge = advanceSteps({
      ...createEmptyWorldState('heavy-charge'),
      entities: [charger, dummy],
    }, 3)
    expect(afterCharge.entities.find((e) => e.id === 'charger')!.transform.z).toBeGreaterThan(0.85)
  })

  it('dark-wizard and enchantress lifesteal on ranged splash hits; court-wizard replaces every 3rd cast with AoE heal', () => {
    const dark = makeUnit('dark-wizard', 'dw', 'red', 0, 0, {
      health: 150,
      activeCommand: { type: 'attack', target: { kind: 'entity', id: 't1' } },
    })
    const t1 = makeUnit('knight', 't1', 'blue', 0, 6, { controller: 'player' })
    const t2 = makeUnit('knight', 't2', 'blue', 1.8, 6, { controller: 'player' })
    const afterDark = advanceSteps({
      ...createEmptyWorldState('dark-curse'),
      entities: [dark, t1, t2],
    }, 14)
    expect(afterDark.entities.find((e) => e.id === 'dw')!.health).toBe(156)
    expect(afterDark.entities.find((e) => e.id === 't2')!.health).toBeLessThan(t2.maxHealth)

    // Court wizard 3rd cast replaces attack with +10 HP AoE heal to allies within 4 studs
    const merlin = makeUnit('court-wizard', 'merlin', 'blue', 0, 0, {
      combat: { cooldownRemainingSeconds: 0, attackTargetId: 'foe', castCount: 2 },
      activeCommand: { type: 'attack', target: { kind: 'entity', id: 'foe' } },
    })
    const ally = makeUnit('knight', 'ally', 'blue', 2.5, 0, { health: 80, controller: 'player' })
    const foe = makeUnit('knight', 'foe', 'red', 0, 6, { controller: 'player' })
    const afterMerlin = advanceSteps({
      ...createEmptyWorldState('merlin-3rd'),
      entities: [merlin, ally, foe],
    }, 2)
    expect(afterMerlin.entities.find((e) => e.id === 'merlin')!.combat.castCount).toBe(3)
    expect(afterMerlin.entities.find((e) => e.id === 'ally')!.health).toBe(90)
    expect(afterMerlin.entities.find((e) => e.id === 'foe')!.health).toBe(foe.maxHealth)
    expect(afterMerlin.pendingImpacts).toHaveLength(0)
  })

  it('grail-knight mends nearby allies on strike (excluding self); scholar-witch & lake-spirit heal at long range', () => {
    const galahad = makeUnit('grail-knight', 'gal', 'blue', 0, 0, {
      health: 100,
      activeCommand: { type: 'attack', target: { kind: 'entity', id: 'foe' } },
    })
    const foe = makeUnit('knight', 'foe', 'red', 0, 2.2, { controller: 'player' })
    const ally = makeUnit('knight', 'ally', 'blue', 2.5, 0, { health: 80, controller: 'player' })
    const afterGrail = advanceSteps({
      ...createEmptyWorldState('grail-heal'),
      entities: [galahad, foe, ally],
    }, 8)
    expect(afterGrail.entities.find((e) => e.id === 'ally')!.health).toBe(88)
    expect(afterGrail.entities.find((e) => e.id === 'gal')!.health).toBe(100)

    const hermione = makeUnit('scholar-witch', 'sw', 'blue', 0, 0)
    const hurt1 = makeUnit('knight', 'h1', 'blue', 8, 0, { health: 60, controller: 'player' })
    const afterWitch = advanceSteps({
      ...createEmptyWorldState('witch-heal'),
      entities: [hermione, hurt1],
    }, 4)
    expect(afterWitch.entities.find((e) => e.id === 'h1')!.health).toBe(78)

    const spirit = makeUnit('lake-spirit', 'ls', 'blue', 0, 0)
    const hurt2 = makeUnit('knight', 'h2', 'blue', 8, 0, { health: 60, controller: 'player' })
    const afterSpirit = advanceSteps({
      ...createEmptyWorldState('spirit-heal'),
      entities: [spirit, hurt2],
    }, 4)
    expect(afterSpirit.entities.find((e) => e.id === 'h2')!.health).toBe(80)
  })

  it('wanderer-hero pierces a second target at range and switches to sword up close; cyclops throws boulders from afar', () => {
    const odysseus = makeUnit('wanderer-hero', 'od', 'blue', 0, 0, {
      activeCommand: { type: 'attack', target: { kind: 'entity', id: 'front' } },
    })
    const front = makeUnit('knight', 'front', 'red', 0, 6, { controller: 'player' })
    const back = makeUnit('knight', 'back', 'red', 0, 9.5, { controller: 'player' })
    const afterArrow = advanceSteps({
      ...createEmptyWorldState('great-arrow'),
      entities: [odysseus, front, back],
    }, 12)
    expect(afterArrow.entities.find((e) => e.id === 'front')!.health).toBeLessThan(front.maxHealth)
    expect(afterArrow.entities.find((e) => e.id === 'back')!.health).toBe(back.maxHealth - 9)

    const odClose = makeUnit('wanderer-hero', 'odc', 'blue', 0, 0, {
      activeCommand: { type: 'attack', target: { kind: 'entity', id: 'close' } },
    })
    const close = makeUnit('knight', 'close', 'red', 0, 1.8, { controller: 'player' })
    const afterSword = advanceSteps({
      ...createEmptyWorldState('od-sword'),
      entities: [odClose, close],
    }, 8)
    const swordAttack = afterSword.events.find((e) => e.type === 'attack' && e.actorId === 'odc')
    expect(swordAttack?.projectileKind).toBeUndefined()
    const hero = def('wanderer-hero')
    expect(getWorldAttackVisualProfile(swordAttack!, hero)?.vfx?.kind).toBe('cleave')
    expect(getWorldProjectileVisuals([swordAttack!], afterSword.entities, swordAttack!.timeSeconds)).toEqual([])
    const realShot = afterArrow.events.find(e => e.type === 'attack' && e.actorId === odysseus.id)!
    expect(getWorldProjectileVisuals([realShot], afterArrow.entities, realShot.timeSeconds)[0]?.kind).toBe('great-arrow')
    expect(getWorldAttackVisualProfile({ ...swordAttack!, projectileKind: 'great-arrow' }, hero)).toBe(hero.combat)
    expect(getWorldAttackVisualProfile({ ...swordAttack!, origin: undefined }, hero)).toBe(hero.combat)
    expect(getWorldAttackVisualProfile({ ...realShot, projectileKind: undefined }, hero)).toBe(hero.combat)
    expect(afterSword.entities.find((e) => e.id === 'close')!.health).toBe(close.maxHealth - 14)

    const cyclops = makeUnit('cyclops', 'cyc', 'red', 0, 0, {
      activeCommand: { type: 'attack', target: { kind: 'entity', id: 'far' } },
    })
    const far = makeUnit('knight', 'far', 'blue', 0, 9, { controller: 'player' })
    const afterRock = advanceSteps({
      ...createEmptyWorldState('cyc-rock'),
      entities: [cyclops, far],
    }, 12)
    const rockThrow = afterRock.events.find((e) => e.type === 'attack' && e.actorId === 'cyc')
    expect(rockThrow?.projectileKind).toBe('stone')
    expect(rockThrow?.amount).toBe(26)
  })

  it('six-headed-monster stays stationary while striking 6 targets; shade is untargetable; beggar has low threat; swine flees', () => {
    const scylla = makeUnit('six-headed-monster', 'scylla', 'red', 0, 0, {
      activeCommand: { type: 'attack', target: { kind: 'entity', id: 's1' } },
    })
    const sailors = [
      makeUnit('knight', 's1', 'blue', 0, 5, { controller: 'player' }),
      makeUnit('knight', 's2', 'blue', 3, 4, { controller: 'player' }),
      makeUnit('knight', 's3', 'blue', -3, 4, { controller: 'player' }),
      makeUnit('knight', 's4', 'blue', 4.5, 1.5, { controller: 'player' }),
      makeUnit('knight', 's5', 'blue', -4.5, 1.5, { controller: 'player' }),
      makeUnit('knight', 's6', 'blue', 1.5, 4.5, { controller: 'player' }),
    ]
    const afterScylla = advanceSteps({
      ...createEmptyWorldState('scylla-6'),
      entities: [scylla, ...sailors],
    }, 15)
    expect(afterScylla.entities.find((e) => e.id === 'scylla')!.transform).toMatchObject({ x: 0, z: 0 })
    for (const s of sailors) {
      expect(afterScylla.entities.find((e) => e.id === s.id)!.health).toBe(s.maxHealth - 22)
    }

    // Shade is skipped by enemy AI; beggar is deprioritized behind normal targets
    const hunter1 = makeUnit('knight', 'h1', 'red', 0, 0)
    const ghost = makeUnit('shade', 'ghost', 'blue', 0, 2, { controller: 'player' })
    const realTarget = makeUnit('knight', 'real', 'blue', 0, 6, { controller: 'player' })
    const afterShade = advanceSteps({
      ...createEmptyWorldState('shade-skip'),
      entities: [hunter1, ghost, realTarget],
    }, 2)
    const cmd1 = afterShade.entities.find((e) => e.id === 'h1')!.activeCommand
    expect(cmd1?.type === 'attack' && cmd1.target.id).toBe('real')

    const hunter2 = makeUnit('knight', 'h2', 'red', 0, 0)
    const beggar = makeUnit('wanderer-beggar', 'beggar', 'blue', 0, 3, { controller: 'player' })
    const fighter = makeUnit('knight', 'fighter', 'blue', 0, 6, { controller: 'player' })
    const afterBeggar = advanceSteps({
      ...createEmptyWorldState('beggar-low-threat'),
      entities: [hunter2, beggar, fighter],
    }, 2)
    const cmd2 = afterBeggar.entities.find((e) => e.id === 'h2')!.activeCommand
    expect(cmd2?.type === 'attack' && cmd2.target.id).toBe('fighter')

    // Swine flees away from recent attacker
    const pig = makeUnit('swine', 'pig', 'blue', 0, 0, {
      combat: { cooldownRemainingSeconds: 0, lastAttackerId: 'wolf', lastDamagedAtSeconds: 0 },
    })
    const wolf = makeUnit('knight', 'wolf', 'red', 0, 3, { controller: 'player' })
    const afterPig = advanceSteps({
      ...createEmptyWorldState('swine-flee'),
      elapsedSeconds: 1,
      entities: [pig, wolf],
    }, 10)
    expect(afterPig.entities.find((e) => e.id === 'pig')!.transform.z).toBeLessThan(-0.5)
  })
})

describe('Harry Potter 7 prototypes & declarative magical combat skills', () => {
  const hpIds = [
    'gryffindor-wizard',
    'scholar-witch',
    'archmage',
    'potions-master',
    'dark-wizard',
    'cerberus',
    'mountain-troll',
  ] as const

  it('registers all 7 Harry Potter prototypes with zh-CN/en-US metadata, valid roles, and visualScale storage round-trip', () => {
    for (const id of hpIds) {
      const zhDef = def(id)
      const enDef = localizeWorldEntityDefinition(zhDef, 'en-US')
      expect(zhDef.displayName).toBeTruthy()
      expect(enDef.displayName).not.toBe(zhDef.displayName)
      expect(['melee', 'ranged', 'siege', 'civilian', 'utility']).toContain(zhDef.role)
    }
    expect(def('scholar-witch').role).toBe('utility')
    expect(def('scholar-witch').support?.reviveRangeStuds).toBe(3)
    expect(def('cerberus').perception.detectionRangeStuds).toBe(6)

    // Verify Hagrid visualScale persists across storage round-trips
    const hagrid = makeUnit('knight', 'hp-hagrid', 'blue', 0, 0, { visualScale: 1.3 })
    const world = { ...createEmptyWorldState('hp-scale'), entities: [hagrid] }
    const restored = parseStoredWorldState(JSON.parse(JSON.stringify(world)), world.planId)!
    expect(restored.entities[0]?.visualScale).toBe(1.3)
  })

  it('gryffindor-wizard disarm-ray knocks back & extends cooldown; potions-master piercing-hex ignores frontal block', () => {
    const harry = makeUnit('gryffindor-wizard', 'harry', 'blue', 0, 0, {
      activeCommand: { type: 'attack', target: { kind: 'entity', id: 'foe' } },
    })
    const foe = makeUnit('knight', 'foe', 'red', 0, 6, {
      combat: { cooldownRemainingSeconds: 0 },
    })
    let afterDisarm = {
      ...createEmptyWorldState('hp-disarm'),
      entities: [harry, foe],
    }
    let peakKnockbackVz = 0
    for (let i = 0; i < 12; i += 1) {
      afterDisarm = stepWorldSimulation(afterDisarm, [], 0.1, [])
      const currentFoe = afterDisarm.entities.find((e) => e.id === 'foe')!
      peakKnockbackVz = Math.max(peakKnockbackVz, currentFoe.physics?.vz ?? 0)
    }
    const foeAfter = afterDisarm.entities.find((e) => e.id === 'foe')!
    expect(foeAfter.health).toBeLessThan(foe.maxHealth)
    expect(foeAfter.combat.cooldownRemainingSeconds).toBeGreaterThan(0.5)
    expect(peakKnockbackVz).toBeGreaterThan(0.8)

    // Potions Master piercing-hex deals full 19 damage directly through Heavy Knight auto-block
    const snape = makeUnit('potions-master', 'snape', 'blue', 0, 0, {
      activeCommand: { type: 'attack', target: { kind: 'entity', id: 'blocker' } },
    })
    const blocker = makeUnit('heavy-knight', 'blocker', 'red', 0, 7, {
      controller: 'player',
      transform: { x: 0, y: 0, z: 7, rotationRadians: Math.PI },
    })
    const afterHex = advanceSteps({
      ...createEmptyWorldState('hp-pierce-hex'),
      entities: [snape, blocker],
    }, 12)
    expect(afterHex.entities.find((e) => e.id === 'blocker')!.health).toBe(blocker.maxHealth - 19)
  })

  it('scholar-witch prioritizes healing wounded allies and petrify-bolt slows enemies; archmage phoenix-nova splashes foes and heals allies', () => {
    const hermione = makeUnit('scholar-witch', 'hermione', 'blue', 0, 0)
    const woundedHarry = makeUnit('gryffindor-wizard', 'w-harry', 'blue', 0, 4, { health: 60, controller: 'player' })
    const foe = makeUnit('knight', 'h-foe', 'red', 0, 7, { controller: 'player' })
    const afterHeal = advanceSteps({
      ...createEmptyWorldState('hp-witch-heal'),
      entities: [hermione, woundedHarry, foe],
    }, 10)
    expect(afterHeal.entities.find((e) => e.id === 'w-harry')!.health).toBeGreaterThan(60)

    const hermioneAtk = makeUnit('scholar-witch', 'hermione-a', 'blue', 0, 0, {
      activeCommand: { type: 'attack', target: { kind: 'entity', id: 'pet-foe' } },
    })
    const petFoe = makeUnit('knight', 'pet-foe', 'red', 0, 6, {
      controller: 'player',
      combat: { cooldownRemainingSeconds: 0 },
    })
    const afterPetrify = advanceSteps({
      ...createEmptyWorldState('hp-petrify'),
      entities: [hermioneAtk, petFoe],
    }, 12)
    expect(afterPetrify.entities.find((e) => e.id === 'pet-foe')!.combat.cooldownRemainingSeconds).toBeGreaterThan(0.8)

    // Archmage phoenix-nova blasts enemies in 3.8-stud radius AND heals nearby ally +14 HP
    const dumbledore = makeUnit('archmage', 'dumbledore', 'blue', 0, 0, {
      activeCommand: { type: 'attack', target: { kind: 'entity', id: 'dark1' } },
    })
    const dark1 = makeUnit('knight', 'dark1', 'red', 0, 8, { controller: 'player' })
    const dark2 = makeUnit('knight', 'dark2', 'red', 2.2, 8, { controller: 'player' })
    const ally = makeUnit('gryffindor-wizard', 'ally', 'blue', -2.0, 8, { health: 80, controller: 'player' })
    const afterNova = advanceSteps({
      ...createEmptyWorldState('hp-phoenix-nova'),
      entities: [dumbledore, dark1, dark2, ally],
    }, 16)
    expect(afterNova.entities.find((e) => e.id === 'dark1')!.health).toBeLessThan(dark1.maxHealth)
    expect(afterNova.entities.find((e) => e.id === 'dark2')!.health).toBeLessThan(dark2.maxHealth)
    expect(afterNova.entities.find((e) => e.id === 'ally')!.health).toBe(94)
  })

  it('dark-wizard dark-curse splashes & lifesteals; cerberus cone-barks; mountain-troll deals double brick damage & knockback-immune', () => {
    const quirrell = makeUnit('dark-wizard', 'quirrell', 'red', 0, 0, {
      health: 180,
      activeCommand: { type: 'attack', target: { kind: 'entity', id: 'v1' } },
    })
    const v1 = makeUnit('knight', 'v1', 'blue', 0, 7, { controller: 'player' })
    const v2 = makeUnit('knight', 'v2', 'blue', 1.6, 7, { controller: 'player' })
    const afterCurse = advanceSteps({
      ...createEmptyWorldState('hp-dark-curse'),
      entities: [quirrell, v1, v2],
    }, 14)
    expect(afterCurse.entities.find((e) => e.id === 'quirrell')!.health).toBe(186)
    expect(afterCurse.entities.find((e) => e.id === 'v2')!.health).toBeLessThan(v2.maxHealth)

    // Cerberus triple-bark hits forward cone & spares behind
    const fluffy = makeUnit('cerberus', 'fluffy', 'red', 0, 0, {
      activeCommand: { type: 'attack', target: { kind: 'entity', id: 'c1' } },
    })
    const c1 = makeUnit('knight', 'c1', 'blue', 0, 2.5, { controller: 'player' })
    const c2 = makeUnit('knight', 'c2', 'blue', 1.5, 2.2, { controller: 'player' })
    const behind = makeUnit('knight', 'c3', 'blue', 0, -2.5, { controller: 'player' })
    const afterBark = advanceSteps({
      ...createEmptyWorldState('hp-cerberus'),
      entities: [fluffy, c1, c2, behind],
    }, 10)
    expect(afterBark.entities.find((e) => e.id === 'c1')!.health).toBeLessThan(c1.maxHealth)
    expect(afterBark.entities.find((e) => e.id === 'c2')!.health).toBeLessThan(c2.maxHealth)
    expect(afterBark.entities.find((e) => e.id === 'c3')!.health).toBe(behind.maxHealth)

    // Mountain Troll deals double brick damage (28 * 2 = 56)
    const wallBrick = makeBrick('brick-2x2', 'gray', 0, 0, 2)
    const troll = makeUnit('mountain-troll', 'troll', 'red', 0, 0, {
      activeCommand: { type: 'attack', target: { kind: 'brick', id: wallBrick.id } },
    })
    const afterTroll = advanceSteps({
      ...createEmptyWorldState('hp-troll-brick'),
      entities: [troll],
    }, 14, [wallBrick])
    const brickHit = afterTroll.events.find((e) => e.type === 'brick-hit' && e.actorId === 'troll')
    expect(brickHit?.amount).toBe(def('mountain-troll').combat.damage * 2)
  })
})

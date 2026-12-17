import { describe, expect, it, vi } from 'vitest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { createEmptyWorldState, createWorldEntity, issueWorldEntityCommand, joinWorldParty } from './worldEntity'
import { findWorldPath, hasWorldLineOfSight, isWorldEntityGroundPointBlockedByBricks, stepWorldSimulation } from './worldSimulation'
import * as collision from './worldEntityCollision'
import { getWorldEntityCollisionRadius } from './worldEntityCollision'
import { makeBrick } from './planUtils'
import { graphActiveDialogue } from './worldScenarioGraph'
import { advanceWorldScenarios } from './worldScenarioRuntime'
import { resolveStructuralHitDestruction } from './worldDestruction'
import type { WorldState } from '../types/world'

describe('WorldEntity simulation', () => {
  it('casts lightning within its own range after charging', () => {
    const mageDefinition = worldEntityDefinitionById.get('mage')!
    const mage = createWorldEntity(mageDefinition, {
      id: 'mage', factionId: 'red', transform: { x: -5.85, z: 0, rotationRadians: Math.PI / 2 },
    })
    const target = createWorldEntity(worldEntityDefinitionById.get('knight')!, {
      id: 'target', factionId: 'blue', controller: 'player', transform: { x: 5.85, z: 0 },
    })
    let world = { ...createEmptyWorldState('ranged-spell'), entities: [mage, target] }
    for (let step = 0; step < 24 && world.entities[1].health === target.health; step += 1) world = stepWorldSimulation(world, [])
    const attack = world.events.find(event => event.type === 'attack' && event.actorId === mage.id)
    expect(attack?.projectileKind).toBe('spell')
    expect(world.pendingImpacts).toHaveLength(0)
    expect(world.events.find(event => event.type === 'damage')?.timeSeconds).toBe(attack?.timeSeconds)
    expect(attack!.timeSeconds).toBeGreaterThanOrEqual(mageDefinition.combat.windupSeconds)
    expect(world.entities[1].health).toBe(target.health - mageDefinition.combat.damage)
    expect(world.entities[0].transform.x).toBeCloseTo(mage.transform.x)
  })

  it('lets an archer shoot from outside a mage’s range', () => {
    const enemy = createWorldEntity(worldEntityDefinitionById.get('priest')!, {
      id: 'target', factionId: 'blue', controller: 'player', transform: { x: 7.5, z: 0 },
    })
    for (const role of ['archer', 'mage']) {
      const actor = createWorldEntity(worldEntityDefinitionById.get(role)!, {
        id: role, factionId: 'red', transform: { x: -7.5, z: 0, rotationRadians: Math.PI / 2 },
      })
      let world = { ...createEmptyWorldState('range-advantage'), entities: [actor, enemy] }
      for (let step = 0; step < 20; step += 1) world = stepWorldSimulation(world, [])
      const attack = world.events.find(event => event.type === 'attack' && event.actorId === actor.id)
      if (role === 'archer') {
        expect(attack?.projectileKind).toBe('arrow')
        expect(world.entities[1].health).toBeLessThan(enemy.health)
        expect(world.entities[0].transform.x).toBeCloseTo(actor.transform.x)
      } else {
        expect(world.entities[0].transform.x).toBeGreaterThan(actor.transform.x)
      }
    }
  })

  it.each(['archer', 'mage'])('moves a %s along a supported deck to gain a clear shot', (role) => {
    const actor = createWorldEntity(worldEntityDefinitionById.get(role)!, {
      id: 'defender', factionId: 'blue', transform: { x: 2, y: 2.4, z: 2 },
    })
    const enemy = createWorldEntity(worldEntityDefinitionById.get('knight')!, {
      id: 'target', factionId: 'red', controller: 'player', transform: { x: 12, z: 2 },
    })
    const bricks = [0, 4].flatMap(x => [0, 2, 4, 6].flatMap(z =>
      [0, 1.2].map(y => makeBrick('brick-2x4', 'gray', x, y, z))))
    bricks.push(...[2.4, 3.6, 4.8].map(y => makeBrick('brick-1x2', 'gray', 5, y, 1, 1)))
    expect(hasWorldLineOfSight(actor, enemy, bricks)).toBe(false)
    let world = { ...createEmptyWorldState('deck-shot'), entities: [actor, enemy] }
    for (let step = 0; step < 50; step += 1) {
      world = stepWorldSimulation(world, bricks)
      expect(world.entities[0].transform.y).toBeCloseTo(2.4)
    }
    expect(world.entities[0].transform).not.toMatchObject({ x: 2, z: 2 })
    expect(world.entities[1].health).toBeLessThan(enemy.health)
  })

  it('holds an isolated elevated platform and reevaluates when an enemy comes into range', () => {
    const actor = createWorldEntity(worldEntityDefinitionById.get('archer')!, {
      id: 'defender', factionId: 'blue', transform: { x: 2, y: 2.4, z: 1 },
    })
    const enemy = createWorldEntity(worldEntityDefinitionById.get('knight')!, {
      id: 'target', factionId: 'red', controller: 'player', transform: { x: 24, z: 1 },
    })
    const bricks = [
      ...[0, 5].flatMap(x => [0, 1.2].map(y => makeBrick('brick-2x4', 'gray', x, y, 0))),
      makeBrick('brick-2x4', 'gray', 28, 0, 4),
    ]
    let world = { ...createEmptyWorldState('gap'), entities: [actor, enemy] }
    for (let step = 0; step < 30; step += 1) world = stepWorldSimulation(world, bricks)
    expect(world.entities[0].transform).toMatchObject({ x: 2, y: 2.4, z: 1 })
    expect(world.entities[1].health).toBe(enemy.health)
    world.entities[1] = { ...enemy, transform: { ...enemy.transform, x: 19 } }
    for (let step = 0; step < 35; step += 1) world = stepWorldSimulation(world, bricks)
    expect(world.entities[0].transform.y).toBeCloseTo(2.4)
    expect(world.entities[1].health).toBeLessThan(enemy.health)
  })

  it('stops a firing reposition when part of the deck is destroyed ahead', () => {
    const actor = createWorldEntity(worldEntityDefinitionById.get('archer')!, {
      id: 'defender', factionId: 'blue', transform: { x: 2, y: 2.4, z: 1, rotationRadians: Math.PI / 2 },
    })
    const enemy = createWorldEntity(worldEntityDefinitionById.get('knight')!, {
      id: 'target', factionId: 'red', controller: 'player', transform: { x: 24, z: 1 },
    })
    const deck = [
      ...[0, 4, 8].flatMap(x => [0, 1.2].map(y => makeBrick('brick-2x4', 'gray', x, y, 0))),
      makeBrick('brick-2x4', 'gray', 28, 0, 4),
    ]
    let world = stepWorldSimulation({ ...createEmptyWorldState('broken-deck'), entities: [actor, enemy] }, deck)
    expect(world.entities[0].navigation.status).toBe('moving')
    expect(world.entities[0].transform.x).toBeGreaterThan(2)
    const brokenDeck = [...deck.slice(0, 2), ...deck.slice(4)]
    for (let step = 0; step < 35; step += 1) {
      world = stepWorldSimulation(world, brokenDeck)
      expect(world.entities[0].transform.y).toBeCloseTo(2.4)
      expect(world.entities[0].transform.x).toBeLessThanOrEqual(4 - getWorldEntityCollisionRadius(actor))
    }
    expect(world.entities[0].behaviorState).toBe('guarding')
    expect(world.entities[1].health).toBe(enemy.health)
  })

  it('walks up and down brick-height steps without jumping', () => {
    const walker = createWorldEntity(worldEntityDefinitionById.get('knight')!, {
      id: 'walker', transform: { x: -2, z: 1, rotationRadians: Math.PI / 2 },
    })
    const stairs = [0, 2, 4].flatMap((x, index) =>
      Array.from({ length: index + 1 }, (_, course) => makeBrick('brick-2x4', 'gray', x, course * 1.2, -1, 1)))
    let world = { ...createEmptyWorldState('stairs'), entities: [walker] }
    for (const [x, y] of [[5, 3.6], [-2, 0]]) {
      const direction = Math.sign(y - world.entities[0].transform.y)
      const command = issueWorldEntityCommand(world, walker.id, {
        type: 'move', target: { kind: 'waypoint', id: `point:${x},${y},1` },
      }, () => true, 'replace')
      expect(command.ok).toBe(true)
      world = command.world
      const levels = new Set<number>()
      for (let tick = 0; tick < 90; tick += 1) {
        const previousY = world.entities[0].transform.y
        world = stepWorldSimulation(world, stairs)
        expect(world.entities[0].physics?.combatJump).toBeUndefined()
        expect((world.entities[0].transform.y - previousY) * direction).toBeGreaterThanOrEqual(0)
        levels.add(Math.round(world.entities[0].transform.y * 10) / 10)
        if (!world.entities[0].activeCommand && world.entities[0].commandQueue.length === 0) break
      }
      expect(world.entities[0].transform.x).toBeCloseTo(x)
      expect(world.entities[0].transform.y).toBeCloseTo(y)
      expect(levels).toEqual(new Set([0, 1.2, 2.4, 3.6]))
      expect(world.entities[0].health).toBe(walker.health)
    }
  })

  it.each(['rule', 'player'] as const)('keeps a 200-stud %s walk cancellable and retries a newly opened destination', controller => {
    const walker = createWorldEntity(worldEntityDefinitionById.get('priest')!, {
      id: 'walker', controller, transform: { x: 219.56, z: 70, rotationRadians: -Math.PI / 2 },
    })
    const actor = { ...walker, autonomy: { ...walker.autonomy, longPlayerRoutes: true } }
    const open = [
      makeBrick('brick-2x4', 'gray', 222, 0, 75),
      ...[65, 67].map(z => makeBrick('plate-2x4', 'gray', 17, 0, z)),
    ]
    const closed = [...open, ...[0.4, 1.6, 2.8].map(y => makeBrick('brick-2x4', 'gray', 17, y, 66))]
    const target = 'point:19.1,0.4,67'
    const world = { ...createEmptyWorldState('walk'), entities: [actor] }
    const command = issueWorldEntityCommand(world, actor.id, {
      type: 'move', target: { kind: 'waypoint', id: target },
    }, () => true, 'replace')
    let state = stepWorldSimulation(command.world, closed)
    expect(state.entities[0].navigation.status).toBe('blocked')
    for (let i = 0; i < 6; i++) state = stepWorldSimulation(state, open)
    expect(state.entities[0].navigation.status).toBe('moving')
    expect(state.entities[0].activeCommand).toMatchObject({ target: { id: target } })
    expect(state.entities[0].commandQueue).toHaveLength(0)
    const stopped = issueWorldEntityCommand(state, actor.id, { type: 'stop' }, () => true, 'replace').world
    const cancelled = stepWorldSimulation(stopped, open).entities[0]
    expect(cancelled.transform).toEqual(state.entities[0].transform)
    expect(cancelled.navigation.path).toHaveLength(0)
    expect(cancelled.activeCommand).toBeUndefined()
    for (let i = 0; i < 1_400 && state.entities[0].activeCommand; i++) state = stepWorldSimulation(state, open)
    expect(state.entities[0].activeCommand).toBeUndefined()
    expect(state.entities[0].transform).toMatchObject({ x: 19, y: 0.4, z: 67 })
  })

  it('replans an escort from ground to an occupied plate floor without stepping through a closed gate', () => {
    const leader = createWorldEntity(worldEntityDefinitionById.get('knight')!, {
      id: 'leader', controller: 'player', transform: { x: 2, y: 0.4, z: 0 },
    })
    const escort = createWorldEntity(worldEntityDefinitionById.get('priest')!, {
      id: 'escort', controller: 'rule', transform: { x: -4, z: 0, rotationRadians: Math.PI / 2 },
    })
    const floor = [-2, 0].map(z => makeBrick('plate-2x4', 'gray', 0, 0, z))
    const room = { id: 'room', name: 'Room', description: '', brickIds: floor.map(b => b.id) }
    const walls = [
      ...floor, makeBrick('brick-1x4', 'red', 4, 0, -2, 1),
      ...[-3, 2].map(z => makeBrick('brick-1x4', 'red', 0, 0, z)),
    ]
    const closed = [...walls, makeBrick('brick-1x4', 'red', -1, 0, -2, 1)]
    const party = joinWorldParty({ ...createEmptyWorldState('entry'), entities: [leader, escort] }, escort.id, leader.id)
    let world = issueWorldEntityCommand(party, escort.id, {
      type: 'move', target: { kind: 'structure', id: room.id },
    }, () => true, 'replace').world
    for (let i = 0; i < 20; i++) world = stepWorldSimulation(world, closed, 0.1, [room])
    expect(world.entities[1].navigation.status).toBe('blocked')
    expect(world.entities[1].transform.x).toBeLessThan(-1)
    for (let i = 0; i < 60 && world.entities[1].activeCommand; i++) {
      world = stepWorldSimulation(world, walls, 0.1, [room])
    }
    const arrived = world.entities[1]
    expect(arrived.activeCommand).toBeUndefined()
    expect(arrived.transform.y).toBeCloseTo(0.4)
    expect(arrived.transform.x).toBeGreaterThan(0)
    expect(Math.hypot(arrived.transform.x - 2, arrived.transform.z)).toBeGreaterThanOrEqual(
      getWorldEntityCollisionRadius(leader) + getWorldEntityCollisionRadius(escort) - 0.02)
  })

  it('chains from the previous enemy, respects walls, and caps a cast at three targets', () => {
    const mageDef = worldEntityDefinitionById.get('mage')!
    const archerDef = worldEntityDefinitionById.get('archer')!
    const makeUnit = (id: string, x: number, z: number, factionId = 'blue') =>
      createWorldEntity(archerDef, { id, factionId, controller: 'player', transform: { x, z } })
    const targets = [
      makeUnit('direct', 0, 0),
      makeUnit('exposed', -2, 0),
      makeUnit('behind-wall', 2.6, 0),
      makeUnit('ally', 0, 2.3, 'red'),
      makeUnit('second-hop', -4.2, 0),
      makeUnit('beyond-cap', -6.3, 0),
    ]
    const wall = makeBrick('brick-2x4', 'gray', 1, 2.4, -1)
    const runImpact = (projectileKind: 'spell' | 'arrow') => {
      const definition = projectileKind === 'spell' ? mageDef : archerDef
      const actor = createWorldEntity(definition, {
        id: 'attacker', controller: 'player', factionId: 'red', transform: { x: 0, z: -8 },
      })
      return stepWorldSimulation({
        ...createEmptyWorldState('chain-lightning'),
        entities: [actor, ...targets],
        pendingImpacts: [{
          id: 'hit', actorId: actor.id, target: { kind: 'entity', id: 'direct' },
          damage: definition.combat.damage, projectileKind, impactAtSeconds: 0.1, impactPoint: { x: 0, y: 2.6, z: 0 },
        }],
      }, [wall])
    }

    const spell = runImpact('spell')
    expect(spell.entities.slice(1).map(entity => entity.health)).toEqual([98, 102, 110, 110, 104, 110])
    expect(spell.entities[0].combat.totals?.damage).toBe(26)
    const jumps = spell.events.filter(event => event.type === 'damage' && event.origin)
    expect(jumps.map(event => event.targetId)).toEqual(['exposed', 'second-hop'])
    expect(jumps[1].origin).toEqual(jumps[0].impactPoint)
    const arrow = runImpact('arrow')
    expect(arrow.entities.slice(1).map(entity => entity.health)).toEqual([100, 110, 110, 110, 110, 110])
  })

  it('aims mages at the end of a chain while archers favor the closer isolated target', () => {
    const enemy = (id: string, x: number, z: number) =>
      createWorldEntity(worldEntityDefinitionById.get('knight')!, {
        id, factionId: 'blue', controller: 'player', transform: { x, z },
      })
    const enemies = [enemy('isolated', -4, 4), enemy('center', 0, 8), enemy('left', -2, 8), enemy('right', 2, 8)]
    for (const [role, target] of [['mage', 'left'], ['archer', 'isolated']]) {
      const actor = createWorldEntity(worldEntityDefinitionById.get(role)!, { id: role, factionId: 'red' })
      const world = stepWorldSimulation({ ...createEmptyWorldState('choose-target'), entities: [actor, ...enemies] }, [])
      expect(world.entities[0].activeCommand).toMatchObject({ type: 'attack', target: { id: target } })
    }
  })

  it('backs off a blocked autonomous battery pursuit and shoots again when the enemy enters range', () => {
    const catapult = createWorldEntity(worldEntityDefinitionById.get('catapult')!, {
      id: 'trapped-battery', factionId: 'blue', transform: { x: -10, z: 0, rotationRadians: Math.PI / 2 },
    })
    const enemy = createWorldEntity(worldEntityDefinitionById.get('archer')!, {
      id: 'far-enemy', factionId: 'red', controller: 'player', transform: { x: 13, z: 0 },
    })
    const enclosure = [
      ...[-16, -6].flatMap(x => [-5, -1, 3].map(z => makeBrick('brick-2x4', 'gray', x, 0, z, 1))),
      ...[-6, 5].flatMap(z => [-14, -10, -6].map(x => makeBrick('brick-2x4', 'gray', x, 0, z))),
    ]
    const world = {
      ...createEmptyWorldState('blocked-battery'),
      entities: [{
        ...catapult, activeCommand: { type: 'attack' as const, autonomous: true, target: { kind: 'entity' as const, id: enemy.id } },
      }, enemy],
    }
    const ordered = stepWorldSimulation({
      ...world,
      entities: [{ ...world.entities[0], activeCommand: { type: 'attack', target: { kind: 'entity', id: enemy.id } } }, enemy],
    }, enclosure)
    expect(ordered.entities[0].activeCommand).toMatchObject({ type: 'attack', target: { id: enemy.id } })
    let blocked = stepWorldSimulation(world, enclosure)
    for (let step = 0; step < 12 && blocked.entities[0].activeCommand; step += 1) {
      blocked = stepWorldSimulation(blocked, enclosure)
    }
    expect(blocked.entities[0].activeCommand).toBeUndefined()
    expect(blocked.entities[0].autonomy.rangedRetryAfter?.[enemy.id]).toBeGreaterThan(blocked.elapsedSeconds)
    const waiting = stepWorldSimulation(blocked, enclosure)
    expect(waiting.entities[0].activeCommand).toBeUndefined()
    let openShot = stepWorldSimulation({
      ...waiting,
      entities: [waiting.entities[0], { ...enemy, transform: { ...enemy.transform, x: 4 } }],
    }, enclosure)
    expect(openShot.entities[0].activeCommand).toMatchObject({ type: 'attack', target: { id: enemy.id } })
    for (let step = 0; step < 18; step += 1) openShot = stepWorldSimulation(openShot, enclosure)
    expect(openShot.events).toContainEqual(expect.objectContaining({ type: 'attack', actorId: catapult.id, targetId: enemy.id }))
  })

  it('jumps onto a reachable platform to engage an elevated enemy', () => {
    const knight = worldEntityDefinitionById.get('knight')!
    const pursuer = createWorldEntity(knight, { id: 'pursuer', factionId: 'red', transform: { x: -1.25, z: 1, rotationRadians: Math.PI / 2 } })
    const enemy = createWorldEntity(knight, { id: 'higher-enemy', factionId: 'blue', controller: 'player', transform: { x: 3, y: 2.4, z: 1 } })
    const bricks = [makeBrick('brick-2x4', 'gray', 0, 0, 0), makeBrick('brick-2x4', 'gray', 0, 1.2, 0)]
    let world = { ...createEmptyWorldState('climb'), entities: [pursuer, enemy] }
    let landed = false
    for (let step = 0; step < 50; step += 1) {
      world = stepWorldSimulation(world, bricks)
      const actor = world.entities[0]
      if (!actor.physics?.combatJump && actor.transform.x > 0 && Math.abs(actor.transform.y - 2.4) < 0.01) landed = true
    }
    expect(landed).toBe(true)
    expect(world.entities[1].health).toBeLessThan(enemy.health)
  })

  it('keeps pursuing while jumping to strike overhead masonry when it cannot climb', () => {
    const knight = worldEntityDefinitionById.get('knight')!
    const pursuer = createWorldEntity(knight, { id: 'breacher', factionId: 'red', transform: { x: -1.25, z: 1, rotationRadians: Math.PI / 2 } })
    const enemy = createWorldEntity(knight, { id: 'overhead-enemy', factionId: 'blue', controller: 'player', transform: { x: 2, y: 7.2, z: 1 } })
    const foundation = makeBrick('brick-2x4', 'gray', 0, 0, 0)
    const overhead = makeBrick('brick-2x4', 'gray', 0, 6, 0)
    let bricks = [foundation, overhead]
    let world = { ...createEmptyWorldState('overhead-breach'), entities: [pursuer, enemy] }
    const processed = new Set<string>()
    const damage = new WeakMap()
    for (let step = 0; step < 160 && bricks.includes(overhead); step += 1) {
      world = stepWorldSimulation(world, bricks)
      const { destroyedIds } = resolveStructuralHitDestruction(bricks, [], world.events, processed, world.elapsedSeconds, damage)
      if (destroyedIds.size) bricks = bricks.filter(brick => !destroyedIds.has(brick.id))
    }
    expect(bricks).toEqual([foundation])
    expect(world.events.filter(event => event.type === 'brick-hit' && event.targetId === overhead.id)).toHaveLength(3)
    expect(world.entities[0].activeCommand).toMatchObject({ type: 'attack', target: { id: enemy.id } })
  })

  it('publishes both damage numbers when arrows land on the same unit in one step', () => {
    const archer = worldEntityDefinitionById.get('archer')!
    const units = [
      createWorldEntity(archer, { id: 'left', factionId: 'red', controller: 'player', transform: { x: -5, z: 0 } }),
      createWorldEntity(archer, { id: 'right', factionId: 'red', controller: 'player', transform: { x: 5, z: 0 } }),
      createWorldEntity(archer, { id: 'victim', factionId: 'blue', controller: 'player', transform: { x: 0, z: 0 } }),
    ]
    const world = {
      ...createEmptyWorldState('simultaneous-hits'),
      entities: units,
      pendingImpacts: [7, 11].map((damage, index) => ({
        id: `arrow-${index}`,
        actorId: units[index].id,
        target: { kind: 'entity' as const, id: units[2].id },
        damage,
        projectileKind: 'arrow' as const,
        impactAtSeconds: 0.1,
        impactPoint: { x: 0, y: 0, z: 0 },
      })),
    }
    const result = stepWorldSimulation(world, [])
    expect(result.entities[2].health).toBe(units[2].health - 18)
    expect(result.entities.map((entity) => entity.combat.totals)).toEqual([
      { damage: 7, healing: 0, defeats: 0 },
      { damage: 11, healing: 0, defeats: 0 },
      undefined,
    ])
    const finish = stepWorldSimulation({
      ...result,
      entities: result.entities.map((entity) => entity.id === 'victim' ? { ...entity, health: 3 } : entity),
      pendingImpacts: world.pendingImpacts.map((impact) => ({ ...impact, impactAtSeconds: 0.2 })),
    }, [])
    expect(finish.entities.map((entity) => entity.combat.totals)).toEqual([
      { damage: 10, healing: 0, defeats: 1 },
      { damage: 11, healing: 0, defeats: 0 },
      undefined,
    ])
    expect(result.entities[2].combat.numbers).toEqual([
      { sequence: 0, kind: 'damage', amount: 7, timeSeconds: 0.1 },
      { sequence: 1, kind: 'damage', amount: 11, timeSeconds: 0.1 },
    ])
  })

  it('finds a firing position even when a catapult cannot drive to its target', () => {
    const actor = createWorldEntity(worldEntityDefinitionById.get('catapult')!, {
      id: 'blocked-battery', factionId: 'red', transform: { x: 0, z: 0, rotationRadians: Math.PI / 2 },
    })
    const target = makeBrick('brick-2x4', 'gray', 25, 0, 0)
    const obstacle = Array.from({ length: 22 }, (_, span) => makeBrick('brick-2x4', 'gray', 12, 0, -44 + span * 4, 1))
    const structure = { id: 'objective', name: 'Objective', description: '', brickIds: [target.id] }
    actor.commandQueue = [{ type: 'attack', target: { kind: 'structure', id: structure.id } }]
    let world = { ...createEmptyWorldState('firing-position'), entities: [actor] }
    const bricks = [...obstacle, target]
    for (let step = 0; step < 130; step += 1) world = stepWorldSimulation(world, bricks, 0.1, [structure])
    expect(world.entities[0].transform.x).toBeGreaterThanOrEqual(7)
    expect(world.entities[0].transform.x).toBeLessThan(9)
    expect(world.events).toContainEqual(expect.objectContaining({
      type: 'structure-hit', actorId: actor.id, targetId: structure.id, projectileKind: 'stone',
    }))
  })

  it('keeps driving toward a valid firing position while the enemy moves', () => {
    const actor = createWorldEntity(worldEntityDefinitionById.get('catapult')!, {
      id: 'battery', factionId: 'red', transform: { x: 8, z: 0, rotationRadians: Math.PI / 2 },
    })
    const enemy = createWorldEntity(worldEntityDefinitionById.get('knight')!, {
      id: 'target', controller: 'player', factionId: 'blue', transform: { x: 34, z: 6 },
    })
    const target = { kind: 'entity' as const, id: enemy.id }
    const path = [{ x: 12, y: 0, z: 0 }, { x: 18, y: 0, z: 0 }]
    actor.activeCommand = { type: 'attack', target, autonomous: true }
    actor.navigation = { status: 'moving', target, plannedTargetPoint: { x: 32, z: 0 }, path, pathIndex: 0 }
    const world = { ...createEmptyWorldState('stable-firing-position'), entities: [actor, enemy] }
    const bricks = [makeBrick('brick-2x4', 'gray', 36, 0, 12)]
    const moving = stepWorldSimulation(world, bricks).entities[0]
    expect(moving.navigation.path).toBe(path)
    expect(moving.transform.x).toBeGreaterThan(actor.transform.x)
    const retreated = { ...enemy, transform: { ...enemy.transform, x: 38 } }
    const replanned = stepWorldSimulation({ ...world, entities: [actor, retreated] }, bricks).entities[0]
    expect(replanned.navigation.path).not.toBe(path)
  })

  it.each([
    { x: 15.5, z: 6.5 },
    { x: 15.366, z: -3.255 },
  ])('routes a catapult around cover from ($x, $z)', ({ x, z }) => {
    const actor = createWorldEntity(worldEntityDefinitionById.get('catapult')!, {
      id: 'camp-battery', factionId: 'red', transform: { x, z, rotationRadians: -Math.PI / 2 },
    })
    const target = makeBrick('brick-2x4', 'gray', -21, 0, 6)
    const cover = [
      makeBrick('brick-2x4', 'gray', 10, 0, 0, 1),
      makeBrick('brick-2x4', 'gray', 10, 0, 8, 1),
      makeBrick('brick-1x1', 'gray', 14, 0, 2),
      makeBrick('brick-1x1', 'gray', 14, 0, 10),
    ]
    const structure = { id: 'target', name: 'Target', description: '', brickIds: [target.id] }
    actor.commandQueue = [{ type: 'attack', target: { kind: 'structure', id: structure.id } }]
    let world = { ...createEmptyWorldState('edge-clearance'), entities: [actor] }
    const bricks = [...cover, target]
    for (let step = 0; step < 410; step += 1) world = stepWorldSimulation(world, bricks, 0.1, [structure])
    expect(world.events).toContainEqual(expect.objectContaining({
      type: 'structure-hit', actorId: actor.id, targetId: structure.id, projectileKind: 'stone',
    }))
  })

  it('lets a catapult fire at an exposed wall face while its center is out of range', () => {
    const actor = createWorldEntity(worldEntityDefinitionById.get('catapult')!, {
      id: 'siege-battery', transform: { x: 21, z: 1, rotationRadians: -Math.PI / 2 },
    })
    const brick = makeBrick('brick-2x4', 'gray', 0, 0, 0)
    const structure = { id: 'curtain-wall', name: 'Curtain wall', description: '', brickIds: [brick.id] }
    actor.commandQueue = [{ type: 'attack', target: { kind: 'structure', id: structure.id } }]
    const bricks = [brick, makeBrick('brick-1x1', 'gray', 25, 0, 10)]
    let world = { ...createEmptyWorldState('siege-range'), entities: [actor] }
    for (let step = 0; step < 17; step += 1) world = stepWorldSimulation(world, bricks, 0.1, [structure])
    expect(world.entities[0].transform.x).toBeCloseTo(21)
    expect(world.pendingImpacts).toContainEqual(expect.objectContaining({
      target: { kind: 'structure', id: structure.id },
      impactPoint: { x: 4, y: 0, z: 1 },
    }))
  })

  it('chips the stone impact surface under a wall archer without targeting the bricks below it', () => {
    const definition = worldEntityDefinitionById.get('catapult')!
    const catapult = createWorldEntity(definition, { id: 'catapult', factionId: 'red', transform: { x: 8, z: 1 } })
    const archer = createWorldEntity(worldEntityDefinitionById.get('archer')!, {
      id: 'archer', factionId: 'blue', transform: { x: 1, y: 4.8, z: 1 },
    })
    const wall = Array.from({ length: 4 }, (_, course) => makeBrick('brick-2x2', 'gray', 0, course * 1.2, 0))
    const nearbyDeck = makeBrick('brick-2x2', 'gray', 2, 3.6, 0)
    const initial = {
      ...createEmptyWorldState('stone-on-deck'),
      entities: [catapult, archer],
      pendingImpacts: [{
        id: 'stone',
        actorId: catapult.id,
        target: { kind: 'entity' as const, id: archer.id },
        damage: 30,
        projectileKind: 'stone' as const,
        impactAtSeconds: 0.1,
        impactPoint: { x: 1, y: 4.8, z: 1 },
      }],
    }
    const step = stepWorldSimulation(initial, [...wall, nearbyDeck])
    expect(step.events.filter(({ type }) => type === 'brick-hit')).toEqual([
      expect.objectContaining({ targetId: wall[3].id, projectileKind: 'stone' }),
    ])
    const groundShot = { ...initial.pendingImpacts[0], impactPoint: { x: 3, y: 0, z: 1 } }
    const groundStep = stepWorldSimulation({ ...initial, pendingImpacts: [groundShot] }, [...wall, nearbyDeck])
    expect(groundStep.events.some(({ type }) => type === 'brick-hit')).toBe(false)
  })

  it('interrupts an assault move for a nearby defender, then resumes the route', () => {
    const knight = worldEntityDefinitionById.get('knight')!
    const attacker = createWorldEntity(knight, {
      id: 'assault', factionId: 'red', transform: { x: 0, z: 0 },
    })
    const defender = {
      ...createWorldEntity(knight, {
        id: 'defender', factionId: 'blue', controller: 'player', transform: { x: 0, z: 2.8 },
      }),
      health: 1,
    }
    const command = { type: 'move' as const, target: { kind: 'waypoint' as const, id: 'point:0,0,9' }, engage: true }
    let world = { ...createEmptyWorldState('assault-lane'), entities: [{ ...attacker, commandQueue: [command] }, defender] }
    for (let step = 0; step < 50; step += 1) world = stepWorldSimulation(world, [])
    expect(world.entities[1].health).toBe(0)
    expect(world.entities[0].transform.z).toBeGreaterThan(5)
  })

  it('finds a longer detour for a stalled staging move in a crowded world', () => {
    const knight = worldEntityDefinitionById.get('knight')!
    const target = { kind: 'waypoint' as const, id: 'point:4,0,3' }
    const actor = createWorldEntity(knight, {
      id: 'stalled-staging', transform: { x: -0.8, z: 0, rotationRadians: Math.PI / 2 },
    })
    actor.activeCommand = { type: 'move', target }
    actor.behaviorState = 'blocked'
    actor.navigation = { status: 'blocked', target, path: [], pathIndex: 0 }
    const wall = Array.from({ length: 11 }, (_, i) => makeBrick('brick-2x2', 'gray', 0, 0, i * 2 - 12))
    const spectators = Array.from({ length: 24 }, (_, i) => createWorldEntity(knight, {
      id: `spectator-${i}`, controller: 'player', transform: { x: -8 - i * 2, z: -16 },
    }))
    let world = { ...createEmptyWorldState('staging-detour'), entities: [actor, ...spectators] }
    for (let step = 0; step < 15 && world.entities[0].navigation.path.length === 0; step += 1) {
      world = stepWorldSimulation(world, wall, 0.1)
    }
    expect(world.entities[0].navigation.path.some(point => point.z > 10)).toBe(true)
    expect(world.entities[0].activeCommand).toEqual(actor.activeCommand)

    const stagingTarget = { kind: 'waypoint' as const, id: 'point:0.2,0,0' }
    const stagingCommand = { type: 'move' as const, target: stagingTarget }
    const staged = { ...actor, activeCommand: stagingCommand, transform: { ...actor.transform, x: -1.43 } }
    const ally = createWorldEntity(knight, { id: 'at-staging', controller: 'player', transform: { x: 0.2, z: 0 } })
    const atStaging = { ...world, entities: [staged, ally, ...spectators], events: [] }
    const complete = stepWorldSimulation(atStaging, [], 0.1)
    expect(complete.entities[0].activeCommand).toBeUndefined()
    const separated = stepWorldSimulation({ ...atStaging, entities: [staged, ...spectators] }, wall, 0.1)
    expect(separated.entities[0].activeCommand).toEqual(stagingCommand)
  })

  it.each(['player', 'rule'] as const)('opens a route through masonry for a %s-controlled advance', (controller) => {
    const knight = createWorldEntity(worldEntityDefinitionById.get('knight')!, {
      id: 'vanguard', factionId: 'red', controller, transform: { x: -1.2, z: 1, rotationRadians: Math.PI / 2 },
    })
    const target = { kind: 'waypoint' as const, id: 'point:7,0,1' }
    const walls = Array.from({ length: 18 }, (_, i) => makeBrick('brick-2x2', 'gray', 0, 0, i * 2 - 16))
    const damage = new WeakMap()
    const processed = new Set<string>()
    let bricks = walls
    let world: WorldState = {
      ...createEmptyWorldState('advance-through-masonry'),
      entities: [{ ...knight, commandQueue: [{ type: 'move' as const, target, engage: true }] }],
    }
    for (let step = 0; step < 90; step += 1) {
      world = stepWorldSimulation(world, bricks)
      const { destroyedIds } = resolveStructuralHitDestruction(bricks, [], world.events, processed, world.elapsedSeconds, damage)
      if (destroyedIds.size) bricks = bricks.filter(brick => !destroyedIds.has(brick.id))
      if (world.events.some(event => event.type === 'command-complete' && event.targetId === target.id)) break
    }
    expect(walls.length - bricks.length).toBe(1)
    expect(world.entities[0].transform.x).toBeGreaterThan(6)
    expect(world.events).toContainEqual(expect.objectContaining({ type: 'command-complete', targetId: target.id }))
  })

  it('resumes attacking a gate after fighting an enemy in reach', () => {
    const definition = worldEntityDefinitionById.get('knight')!
    const knight = createWorldEntity(definition, { id: 'vanguard', factionId: 'red', transform: { x: 0, z: 0 } })
    const defender = {
      ...createWorldEntity(definition, {
        id: 'gate-guard', factionId: 'blue', controller: 'player', transform: { x: 0, z: 2.6 },
      }),
      health: 1,
    }
    const gate = makeBrick('brick-1x1', 'brown', 3, 0, -0.5)
    const structure = { id: 'gate', name: 'Gate', description: '', brickIds: [gate.id] }
    const command = { type: 'attack' as const, target: { kind: 'structure' as const, id: structure.id } }
    let battle = { ...createEmptyWorldState('gate-contact'), entities: [{ ...knight, activeCommand: command }, defender] }
    for (let step = 0; step < 35; step += 1) battle = stepWorldSimulation(battle, [gate], 0.1, [structure])
    expect(battle.entities[1].health).toBe(0)
    expect(battle.events.some(({ type, targetId }) => type === 'structure-hit' && targetId === structure.id)).toBe(true)
    expect(battle.entities[0].activeCommand).toEqual(command)
  })

  it('prevents a ground knight from attacking an archer high above it', () => {
    const knight = createWorldEntity(worldEntityDefinitionById.get('knight')!, {
      id: 'knight', factionId: 'red', transform: { x: 2.8, z: 1 },
    })
    const archer = createWorldEntity(worldEntityDefinitionById.get('archer')!, {
      id: 'rampart', factionId: 'blue', controller: 'player', transform: { x: 1, y: 6, z: 1 },
    })
    const bricks = Array.from({ length: 5 }, (_, course) => makeBrick('brick-2x2', 'gray', 0, course * 1.2, 0))
    const attack = { type: 'attack' as const, target: { kind: 'entity' as const, id: archer.id } }
    let world = { ...createEmptyWorldState('rampart-reach'), entities: [{ ...knight, commandQueue: [attack] }, archer] }
    for (let step = 0; step < 20; step += 1) world = stepWorldSimulation(world, bricks)
    expect(world.entities[1].health).toBe(archer.maxHealth)
  })

  it('matches full-scan targeting through movement, attacks and revival', () => {
    const definitions = ['knight', 'archer', 'priest']
    const initial = {
      ...createEmptyWorldState('equivalence'),
      entities: Array.from({ length: 90 }, (_, index) => {
        const entity = createWorldEntity(worldEntityDefinitionById.get(definitions[index % 3])!, {
          id: `npc-${index}`, factionId: index % 2 ? 'red' : 'blue',
          transform: { x: index % 15 * 3 - 20, z: Math.floor(index / 15) * 3 - 8 },
        })
        return index % 17 === 0 ? { ...entity, health: 0 } : entity
      }),
    }
    const run = () => {
      let seed = 123
      const random = vi.spyOn(Math, 'random').mockImplementation(() => {
        seed = Math.imul(seed, 1664525) + 1013904223 | 0
        return (seed >>> 0) / 4294967296
      })
      let world = structuredClone(initial)
      for (let step = 0; step < 40; step++) world = stepWorldSimulation(world, [])
      random.mockRestore()
      return world
    }
    const indexed = run()
    const spy = vi.spyOn(collision, 'queryWorldEntityOccupantIds').mockImplementation(index => [...index.entitiesById.keys()])
    try { expect(run()).toEqual(indexed) } finally { spy.mockRestore() }
  })

  it('does not create autonomous orders while directed playback owns the scene', () => {
    const actor = createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'actor', controller: 'rule' })
    actor.autonomy.nextDecisionAtSeconds = 0
    const suspended = stepWorldSimulation(
      { ...createEmptyWorldState('plan'), entities: [actor] },
      [],
      0.1,
      [],
      { suspendAutomaticControllers: true },
    )

    expect(suspended.entities[0].activeCommand).toBeUndefined()
    expect(suspended.entities[0].commandQueue).toEqual([])
    expect(suspended.entities[0].behaviorState).toBe('idle')
  })

  it('keeps autonomous combat isolated between independent storylines', () => {
    const first = createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'first', factionId: 'blue', transform: { x: 0, z: 0 } })
    const second = createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'second', factionId: 'red', transform: { x: 3, z: 0 } })
    first.storylineId = 'story-a'
    second.storylineId = 'story-b'
    const world = stepWorldSimulation({ ...createEmptyWorldState('plan'), entities: [first, second] }, [], 0.1)

    expect(world.entities.every((entity) => entity.activeCommand?.type !== 'attack')).toBe(true)
    expect(world.events.some((event) => event.type === 'attack')).toBe(false)
  })

  it('lets active rule-controlled party members support the leader attack target', () => {
    const knight = createWorldEntity(worldEntityDefinitionById.get('knight')!, {
      id: 'party-leader',
      controller: 'player',
      factionId: 'blue',
      transform: { x: 0, z: 0 },
    })
    const archer = createWorldEntity(worldEntityDefinitionById.get('archer')!, {
      id: 'party-archer',
      controller: 'rule',
      factionId: 'blue',
      transform: { x: 0, z: 2 },
    })
    const enemy = createWorldEntity(worldEntityDefinitionById.get('knight')!, {
      id: 'party-enemy',
      controller: 'player',
      factionId: 'red',
      transform: { x: 8, z: 0 },
    })
    knight.activeCommand = { type: 'attack', target: { kind: 'entity', id: enemy.id } }
    let world = {
      ...createEmptyWorldState('party-combat'),
      entities: [knight, archer, enemy],
    }
    world = joinWorldParty(world, archer.id, knight.id)
    world = stepWorldSimulation(world, [], 0.1)

    expect(world.entities.find((entity) => entity.id === archer.id)?.activeCommand).toMatchObject({
      type: 'attack',
      target: { kind: 'entity', id: enemy.id },
    })
  })

  it('locks the full cast while scenario dialogue is playing', () => {
    const actor = createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'actor' })
    actor.autonomy.nextDecisionAtSeconds = 0
    actor.commandQueue = [{ type: 'wander' }]
    const lines = [{ id: 'line', speakerId: actor.id, text: 'Wait', durationSeconds: 5 }]
    const world = stepWorldSimulation({
      ...createEmptyWorldState('plan'),
      entities: [actor],
      scenarios: [{
        id: 'story', assetId: 'asset', title: 'Story', description: 'Story', castEntityIds: [actor.id], processedEventIds: [],
        graph: {
          nodes: [
            { id: 'start', kind: 'start' },
            { id: 'stage', kind: 'dialogue', title: 'Stage', description: 'Stage', lines },
          ],
          edges: [{ id: 'e1', from: { nodeId: 'start', port: 'out' }, to: 'stage' }],
        },
        graphState: {
          tokens: [{ id: 't1', nodeId: 'stage', status: 'dialogue', activatedAtSeconds: 0, triggerEventId: 'event', dialogue: { lineIndex: 0, lineEndsAtSeconds: 5 } }],
          nodeRunCounts: {}, nodeLastFiredAt: {}, joinArrivals: {}, consumedEventIds: [], nextTokenSeq: 1,
        },
      }],
    }, [], 0.1)

    expect(world.entities[0].activeCommand).toBeUndefined()
    expect(world.entities[0].commandQueue).toEqual([])
    expect(world.entities[0].behaviorState).toBe('idle')
  })

  it('locks cast behavior while an AI node is thinking or dialogue is playing', () => {
    const definition = worldEntityDefinitionById.get('knight')!
    for (const performance of ['ai', 'dialogue'] as const) {
      const actor = createWorldEntity(definition, { id: `actor-${performance}`, factionId: 'blue' })
      const enemy = createWorldEntity(definition, { id: `enemy-${performance}`, factionId: 'red', transform: { x: 2, z: 0 } })
      actor.activeCommand = { type: 'attack', target: { kind: 'entity', id: enemy.id } }
      enemy.activeCommand = { type: 'attack', target: { kind: 'entity', id: actor.id } }
      const lines = [{ id: 'line', speakerId: actor.id, text: 'Hold', durationSeconds: 5 }]
      const scenario = {
        id: `story-${performance}`, assetId: 'asset', title: 'Story', description: 'Story', castEntityIds: [actor.id], processedEventIds: [],
        graph: {
          nodes: [
            { id: 'start', kind: 'start' as const },
            { id: 'stage', kind: 'dialogue' as const, title: 'Stage', description: 'Stage', lines, ai: { mode: 'dialogue' as const, instruction: 'Talk', speakerIds: [actor.id] } },
          ],
          edges: [{ id: 'e1', from: { nodeId: 'start', port: 'out' }, to: 'stage' }],
        },
        graphState: {
          tokens: [performance === 'ai'
            ? { id: 't1', nodeId: 'stage', status: 'ai' as const, activatedAtSeconds: 0, triggerEventId: 'event', requestedAtSeconds: 0 }
            : { id: 't1', nodeId: 'stage', status: 'dialogue' as const, activatedAtSeconds: 0, triggerEventId: 'event', dialogue: { lineIndex: 0, lineEndsAtSeconds: 5 } }],
          nodeRunCounts: {}, nodeLastFiredAt: {}, joinArrivals: {}, consumedEventIds: [], nextTokenSeq: 1,
        },
      }
      const world = stepWorldSimulation({ ...createEmptyWorldState('plan'), entities: [actor, enemy], scenarios: [scenario] }, [], 0.1)
      expect(world.entities.every((entity) => entity.activeCommand === undefined)).toBe(true)
      expect(world.events.some((event) => event.type === 'attack')).toBe(false)
    }
  })

  it('locks choice speakers and prevents outsiders from interrupting active dialogue', () => {
    const knightDefinition = worldEntityDefinitionById.get('knight')!
    const actor = createWorldEntity(knightDefinition, { id: 'dialogue-actor', factionId: 'blue' })
    const branchSpeaker = createWorldEntity(knightDefinition, { id: 'branch-speaker', factionId: 'red', transform: { x: 2, z: 0 } })
    const outsider = createWorldEntity(knightDefinition, { id: 'dialogue-outsider', factionId: 'red', transform: { x: 3, z: 0 } })
    actor.activeCommand = { type: 'attack', target: { kind: 'entity', id: branchSpeaker.id } }
    branchSpeaker.commandQueue = [{ type: 'attack', target: { kind: 'entity', id: actor.id } }]
    outsider.activeCommand = { type: 'attack', target: { kind: 'entity', id: actor.id } }
    const branchLines = [{ id: 'branch-line', speakerId: branchSpeaker.id, text: 'Wait.', durationSeconds: 5 }]
    const world = stepWorldSimulation({
      ...createEmptyWorldState('plan'),
      entities: [actor, branchSpeaker, outsider],
      scenarios: [{
        id: 'branch-story',
        assetId: 'asset',
        title: 'Branch story',
        description: 'Branch story',
        castEntityIds: [actor.id],
        processedEventIds: [],
        graph: {
          nodes: [
            { id: 'start', kind: 'start' },
            {
              id: 'stage',
              kind: 'dialogue',
              title: 'Stage',
              description: 'Stage',
              lines: [],
              choices: [{ id: 'branch', label: 'Branch', lines: branchLines }],
            },
          ],
          edges: [{ id: 'e1', from: { nodeId: 'start', port: 'out' }, to: 'stage' }],
        },
        graphState: {
          tokens: [{
            id: 't1',
            nodeId: 'stage',
            status: 'dialogue',
            activatedAtSeconds: 0,
            triggerEventId: 'event',
            choiceId: 'branch',
            dialogue: { lineIndex: 0, lineEndsAtSeconds: 5 },
          }],
          nodeRunCounts: {}, nodeLastFiredAt: {}, joinArrivals: {}, consumedEventIds: [], nextTokenSeq: 1,
        },
      }],
    }, [], 0.1)

    expect(world.entities[0].activeCommand).toBeUndefined()
    expect(world.entities[1].commandQueue).toEqual([])
    expect(world.entities[1].behaviorState).toBe('idle')
    expect(world.entities[2].activeCommand).toBeUndefined()
    expect(world.entities[0].health).toBe(actor.health)
    expect(world.entities[1].health).toBe(branchSpeaker.health)
    expect(world.events.some((event) => event.type === 'attack')).toBe(false)
  })

  it('returns out-of-bounds units to the visible ground grid', () => {
    const actor = createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'actor', transform: { x: 100, z: -100 } })
    const world = stepWorldSimulation({ ...createEmptyWorldState('plan'), entities: [actor] }, [], 0.1)
    expect(world.entities[0].transform.x).toBeLessThan(15)
    expect(world.entities[0].transform.z).toBeGreaterThan(-15)
  })

  it('keeps hidden units dormant and out of autonomous combat', () => {
    const guard = createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'guard', factionId: 'blue', transform: { x: 0, z: 0 } })
    const ambusher = createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'ambusher', factionId: 'red', transform: { x: 2, z: 0 } })
    ambusher.commandQueue = [{ type: 'attack', target: { kind: 'entity', id: guard.id } }]
    const world = stepWorldSimulation({
      ...createEmptyWorldState('plan'), entities: [guard, ambusher], hiddenTargets: [{ kind: 'entity', id: ambusher.id }],
    }, [], 0.5)

    expect(world.entities.find((entity) => entity.id === ambusher.id)?.commandQueue).toHaveLength(1)
    expect(world.events.some((event) => event.actorId === ambusher.id)).toBe(false)
    expect(world.entities.find((entity) => entity.id === guard.id)?.health).toBe(guard.health)
  })

  it('finds a deterministic ground path around blocked cells', () => {
    const path = findWorldPath(
      { x: 0, y: 0, z: 0 },
      { x: 4, y: 0, z: 0 },
      (x, z) => x > 1 && x < 3 && Math.abs(z) < 0.6,
    )

    expect(path.length).toBeGreaterThan(0)
    expect(path.some((point) => Math.abs(point.z) >= 1)).toBe(true)
    expect(path.at(-1)).toMatchObject({ x: 4, z: 0 })
  })

  it('samples each dense half-grid cell once per search without reusing moving blockers', () => {
    const start = { x: -4.5, y: 0, z: -0.5 }
    const goal = { x: 3, y: 0, z: -0.5 }
    let occupied = true
    const obstacle = (x: number, z: number) => occupied && x === -0.5 && Math.abs(z) <= 1
    const sampled = new Set<string>()
    let queries = 0
    const fast = Object.assign((x: number, z: number) => obstacle(x, z), {
      denseCell(gx: number, gz: number) {
        sampled.add(`${gx}:${gz}`)
        queries++
        return obstacle(gx / 2, gz / 2)
      },
    })
    const detour = findWorldPath(start, goal, fast)
    expect(detour).toEqual(findWorldPath(start, goal, obstacle))
    expect(queries).toBeGreaterThan(0)
    expect(sampled.size).toBe(queries)
    occupied = false
    const direct = findWorldPath(start, goal, fast)
    expect(direct).toEqual(findWorldPath(start, goal, obstacle))
    expect(direct).not.toEqual(detour)
  })

  it('approaches the near edge of a large occupied target area', () => {
    const path = findWorldPath(
      { x: -20, y: 0, z: 0 },
      { x: 0, y: 0, z: 0 },
      (x, z) => Math.abs(x) <= 16 && Math.abs(z) <= 16,
    )

    expect(path.length).toBeGreaterThan(0)
    expect(path.at(-1)).toMatchObject({ x: -16.5, z: 0 })
  })

  it('uses the navigation body footprint when validating NPC placement against bricks', () => {
    const knight = createWorldEntity(worldEntityDefinitionById.get('knight')!)
    const brick = makeBrick('brick-1x1', 'gray', 0, 0, 0)

    expect(isWorldEntityGroundPointBlockedByBricks(knight, { x: 0.5, z: 0.5 }, [brick])).toBe(true)
    expect(isWorldEntityGroundPointBlockedByBricks(knight, { x: 4, z: 4 }, [brick])).toBe(false)
  })

  it('automatically acquires and damages a nearby hostile unit', () => {
    const knight = worldEntityDefinitionById.get('knight')!
    const red = createWorldEntity(knight, {
      id: 'red-knight',
      factionId: 'red',
      transform: { x: 0, z: 0 },
    })
    const blue = createWorldEntity(knight, {
      id: 'blue-knight',
      factionId: 'blue',
      transform: { x: 1, z: 0 },
    })
    const world = {
      ...createEmptyWorldState('plan-1'),
      entities: [red, blue],
    }

    let next = world
    for (let step = 0; step < 15 && next.entities[1].health === blue.health; step += 1) {
      next = stepWorldSimulation(next, [], 0.1)
    }

    expect(next.entities[1].health).toBeLessThan(blue.health)
    expect(next.events.some((event) => event.type === 'damage')).toBe(true)
  })

  it('paces a standard melee takedown so hits remain readable', () => {
    const knightDefinition = worldEntityDefinitionById.get('knight')!
    const archerDefinition = worldEntityDefinitionById.get('archer')!
    const attacker = createWorldEntity(knightDefinition, {
      id: 'paced-attacker', controller: 'player', factionId: 'blue', transform: { x: 0, z: 0 },
    })
    const victim = createWorldEntity(archerDefinition, {
      id: 'paced-victim', controller: 'player', factionId: 'red', transform: { x: 1, z: 0 },
    })
    attacker.activeCommand = { type: 'attack', target: { kind: 'entity', id: victim.id } }
    let world = { ...createEmptyWorldState('plan-1'), entities: [attacker, victim] }

    for (let step = 0; step < 5; step += 1) world = stepWorldSimulation(world, [], 0.1)
    expect(world.entities[1].health).toBe(victim.health)
    for (let step = 0; step < 200 && world.entities[1].health > 0; step += 1) {
      world = stepWorldSimulation(world, [], 0.1)
    }

    expect(world.entities[1].health).toBe(0)
    expect(world.elapsedSeconds).toBeGreaterThanOrEqual(10)
    expect(world.elapsedSeconds).toBeLessThan(16)
  })

  it('lets multiple allied units attack the same target concurrently', () => {
    const knightDefinition = worldEntityDefinitionById.get('knight')!
    const archerDefinition = worldEntityDefinitionById.get('archer')!
    const priestDefinition = worldEntityDefinitionById.get('priest')!
    const target = {
      ...createWorldEntity(knightDefinition, {
        id: 'shared-target',
        controller: 'player',
        factionId: 'red',
        transform: { x: 7, z: 0 },
      }),
      health: 1_000,
      maxHealth: 1_000,
    }
    const attackers = [
      createWorldEntity(knightDefinition, {
        id: 'allied-knight', controller: 'player', factionId: 'blue', transform: { x: 0, z: -1.6 },
      }),
      createWorldEntity(archerDefinition, {
        id: 'allied-archer', controller: 'player', factionId: 'blue', transform: { x: 0, z: 0 },
      }),
      createWorldEntity(priestDefinition, {
        id: 'allied-priest', controller: 'player', factionId: 'blue', transform: { x: 0, z: 1.6 },
      }),
    ]
    for (const attacker of attackers) {
      attacker.activeCommand = { type: 'attack', target: { kind: 'entity', id: target.id } }
    }
    let world = { ...createEmptyWorldState('plan-1'), entities: [...attackers, target] }

    for (let step = 0; step < 160; step += 1) world = stepWorldSimulation(world, [], 0.1)

    const attackingActorIds = new Set(
      world.events
        .filter((event) => event.type === 'attack' && event.targetId === target.id)
        .map((event) => event.actorId),
    )
    expect(attackingActorIds).toEqual(new Set(attackers.map((attacker) => attacker.id)))
  })

  it('fans contact attackers into distinct engagement positions around one target', () => {
    const knightDefinition = worldEntityDefinitionById.get('knight')!
    const target = {
      ...createWorldEntity(knightDefinition, {
        id: 'formation-target',
        controller: 'player',
        factionId: 'red',
        transform: { x: 8, z: 0 },
      }),
      health: 10_000,
      maxHealth: 10_000,
    }
    const attackers = [-1.6, 0, 1.6].map((z, index) => {
      const attacker = createWorldEntity(knightDefinition, {
        id: `formation-attacker-${index}`,
        controller: 'player',
        factionId: 'blue',
        transform: { x: 0, z },
      })
      attacker.activeCommand = { type: 'attack', target: { kind: 'entity', id: target.id } }
      return attacker
    })
    let world = { ...createEmptyWorldState('plan-1'), entities: [...attackers, target] }

    world = stepWorldSimulation(world, [], 0.1)
    const plannedPositions = world.entities.slice(0, attackers.length)
      .map((entity) => entity.navigation.plannedTargetPoint)
    expect(new Set(plannedPositions.map((point) => `${point?.x.toFixed(2)}:${point?.z.toFixed(2)}`)).size).toBe(3)

    for (let step = 0; step < 180; step += 1) world = stepWorldSimulation(world, [], 0.1)

    const attackEvents = world.events.filter((event) => event.type === 'attack' && event.targetId === target.id)
    expect(new Set(attackEvents.map((event) => event.actorId))).toEqual(new Set(attackers.map((attacker) => attacker.id)))
    const settledAttackers = world.entities.slice(0, attackers.length)
    for (let left = 0; left < settledAttackers.length; left += 1) {
      for (let right = left + 1; right < settledAttackers.length; right += 1) {
        expect(Math.hypot(
          settledAttackers[left].transform.x - settledAttackers[right].transform.x,
          settledAttackers[left].transform.z - settledAttackers[right].transform.z,
        )).toBeGreaterThanOrEqual(
          getWorldEntityCollisionRadius(settledAttackers[left])
          + getWorldEntityCollisionRadius(settledAttackers[right])
          - 0.021,
        )
      }
    }
  })

  it('fans ranged attackers into distinct firing positions at a safe distance', () => {
    const archerDefinition = worldEntityDefinitionById.get('archer')!
    const knightDefinition = worldEntityDefinitionById.get('knight')!
    const target = {
      ...createWorldEntity(knightDefinition, {
        id: 'ranged-formation-target',
        controller: 'player',
        factionId: 'red',
        transform: { x: 12, z: 0 },
      }),
      health: 10_000,
      maxHealth: 10_000,
    }
    const attackers = [-1.6, 0, 1.6].map((z, index) => {
      const attacker = createWorldEntity(archerDefinition, {
        id: `ranged-formation-attacker-${index}`,
        controller: 'player',
        factionId: 'blue',
        transform: { x: target.transform.x - archerDefinition.combat.attackRangeStuds - 1, z },
      })
      attacker.activeCommand = { type: 'attack', target: { kind: 'entity', id: target.id } }
      return attacker
    })
    let world = { ...createEmptyWorldState('plan-1'), entities: [...attackers, target] }

    world = stepWorldSimulation(world, [], 0.1)
    const plannedPositions = world.entities.slice(0, attackers.length)
      .map((entity) => entity.navigation.plannedTargetPoint)
    expect(new Set(plannedPositions.map((point) => `${point?.x.toFixed(2)}:${point?.z.toFixed(2)}`)).size).toBe(3)

    for (let step = 0; step < 180; step += 1) world = stepWorldSimulation(world, [], 0.1)

    const attackEvents = world.events.filter((event) => event.type === 'attack' && event.targetId === target.id)
    expect(new Set(attackEvents.map((event) => event.actorId))).toEqual(new Set(attackers.map((attacker) => attacker.id)))
    for (const attacker of world.entities.slice(0, attackers.length)) {
      const distance = Math.hypot(
        attacker.transform.x - target.transform.x,
        attacker.transform.z - target.transform.z,
      )
      expect(distance).toBeGreaterThanOrEqual(archerDefinition.combat.minimumRangeStuds!)
      expect(distance).toBeLessThanOrEqual(archerDefinition.combat.attackRangeStuds)
    }
  })

  it('retreats instead of firing when a ranged target is inside minimum range', () => {
    const archerDefinition = worldEntityDefinitionById.get('archer')!
    const knightDefinition = worldEntityDefinitionById.get('knight')!
    const archer = createWorldEntity(archerDefinition, {
      id: 'retreating-archer',
      controller: 'player',
      factionId: 'blue',
      transform: { x: 0, z: 0 },
    })
    const target = createWorldEntity(knightDefinition, {
      id: 'close-target',
      controller: 'player',
      factionId: 'red',
      transform: { x: 1.8, z: 0 },
    })
    archer.activeCommand = { type: 'attack', target: { kind: 'entity', id: target.id } }
    const startingDistance = Math.hypot(
      archer.transform.x - target.transform.x,
      archer.transform.z - target.transform.z,
    )
    let world = { ...createEmptyWorldState('plan-1'), entities: [archer, target] }

    for (let step = 0; step < 8; step += 1) world = stepWorldSimulation(world, [], 0.1)

    const distance = Math.hypot(
      world.entities[0].transform.x - world.entities[1].transform.x,
      world.entities[0].transform.z - world.entities[1].transform.z,
    )
    expect(distance).toBeGreaterThan(startingDistance)
    expect(world.events.some((event) => event.type === 'attack' && event.actorId === archer.id)).toBe(false)
  })

  it('lets a priest revive a defeated unit after a readable cast time', () => {
    const priestDefinition = worldEntityDefinitionById.get('priest')!
    const knightDefinition = worldEntityDefinitionById.get('knight')!
    const priest = createWorldEntity(priestDefinition, {
      id: 'reviving-priest', controller: 'player', factionId: 'blue', transform: { x: 0, z: 0 },
    })
    const fallen = {
      ...createWorldEntity(knightDefinition, {
        id: 'fallen-knight', controller: 'player', factionId: 'blue', transform: { x: 1.5, z: 0 },
      }),
      health: 0,
      behaviorState: 'dead' as const,
    }
    priest.activeCommand = { type: 'revive', target: { kind: 'entity', id: fallen.id } }
    let world = { ...createEmptyWorldState('plan-1'), entities: [priest, fallen] }

    world = stepWorldSimulation(world, [], 0.1)
    expect(world.entities[1].health).toBe(0)
    expect(world.entities[0].behaviorState).toBe('reviving')
    for (let step = 0; step < 30 && world.entities[1].health === 0; step += 1) {
      world = stepWorldSimulation(world, [], 0.1)
    }

    expect(world.elapsedSeconds).toBeGreaterThanOrEqual(priestDefinition.support!.reviveWindupSeconds)
    expect(world.entities[0].combat.totals?.healing).toBe(world.entities[1].health)
    expect(world.entities[1].health).toBe(Math.round(fallen.maxHealth * priestDefinition.support!.reviveHealthRatio))
    expect(world.entities[1].behaviorState).toBe('idle')
    expect(world.entities[0].activeCommand).toBeUndefined()
    expect(world.entities[0].combat.cooldownRemainingSeconds).toBe(priestDefinition.support!.reviveCooldownSeconds)
    expect(world.events.some((event) => event.type === 'revive' && event.targetId === fallen.id)).toBe(true)
  })

  it('makes an autonomous priest prioritize a defeated ally over a nearby enemy', () => {
    const priest = createWorldEntity(worldEntityDefinitionById.get('priest')!, {
      id: 'auto-priest', factionId: 'blue', transform: { x: 0, z: 0 },
    })
    const fallen = {
      ...createWorldEntity(worldEntityDefinitionById.get('knight')!, {
        id: 'fallen-ally', controller: 'player', factionId: 'blue', transform: { x: 5, z: 0 },
      }),
      health: 0,
      behaviorState: 'dead' as const,
    }
    const enemy = createWorldEntity(worldEntityDefinitionById.get('knight')!, {
      id: 'nearby-enemy', controller: 'player', factionId: 'red', transform: { x: 2, z: 0 },
    })

    const next = stepWorldSimulation({ ...createEmptyWorldState('plan-1'), entities: [priest, fallen, enemy] }, [], 0.1)

    expect(next.entities[0].activeCommand).toEqual({ type: 'revive', target: { kind: 'entity', id: fallen.id }, autonomous: true })
    expect(next.entities[0].behaviorState).toBe('moving')
  })

  it('assigns different fallen allies to priests that reach the same casualty first', () => {
    const healer = worldEntityDefinitionById.get('priest')!
    const knight = worldEntityDefinitionById.get('knight')!
    const priests = [0, 2].map((z) => createWorldEntity(healer, {
      id: `priest-${z}`, factionId: 'blue', transform: { x: 0, z },
    }))
    const casualties = [0, 6].map((z) => ({
      ...createWorldEntity(knight, {
        id: `fallen-${z}`, factionId: 'blue', controller: 'player', transform: { x: 4, z },
      }),
      health: 0,
    }))
    let world = { ...createEmptyWorldState('distributed-revival'), entities: [...priests, ...casualties] }
    world = stepWorldSimulation(world, [])
    expect(world.entities.slice(0, 2).map((entity) => (
      entity.activeCommand?.type === 'revive' ? entity.activeCommand.target.id : undefined
    ))).toEqual(casualties.map(({ id }) => id))
    for (let step = 0; step < 70; step += 1) world = stepWorldSimulation(world, [])
    expect(world.entities.slice(2).every(({ health }) => health > 0)).toBe(true)
  })

  it('leaves an unreachable casualty and revives a different ally', () => {
    const priest = createWorldEntity(worldEntityDefinitionById.get('priest')!, {
      id: 'priest', factionId: 'blue', transform: { x: 0, z: 0 },
    })
    const casualties = [5, -8].map((z) => ({
      ...createWorldEntity(worldEntityDefinitionById.get('knight')!, {
        id: `fallen-${z}`, factionId: 'blue', controller: 'player', transform: { x: 0, z },
      }),
      health: 0,
    }))
    const wall = Array.from({ length: 32 }, (_, column) => (
      [0, 1.2, 2.4].map(y => makeBrick('brick-2x2', 'gray', column * 2 - 32, y, 2))
    )).flat()
    let world = { ...createEmptyWorldState('blocked-revival'), entities: [priest, ...casualties] }
    for (let step = 0; step < 60; step += 1) world = stepWorldSimulation(world, wall)
    expect(world.entities[1].health).toBe(0)
    expect(world.entities[2].health).toBeGreaterThan(0)
    expect(world.events).toContainEqual(expect.objectContaining({
      type: 'revive', actorId: priest.id, targetId: casualties[1].id,
    }))
  })

  it('keeps Tang Sanzang with Bajie when the White Horse repeatedly becomes slightly nearer', () => {
    const tang = createWorldEntity(worldEntityDefinitionById.get('priest')!, {
      id: 'xy-tang', factionId: 'blue', transform: { x: 0, z: 0 },
    })
    const actor = (definitionId: string, id: string, x: number) => createWorldEntity(
      worldEntityDefinitionById.get(definitionId)!,
      { id, controller: 'player', factionId: 'blue', transform: { x, z: 0 } },
    )
    const bajie = actor('rake-warrior', 'xy-bajie', 8)
    const horse = actor('white-horse', 'xy-white-horse', -8)
    let world = joinWorldParty({ ...createEmptyWorldState('pilgrim-escort'), entities: [tang, bajie, horse] }, tang.id, bajie.id)
    world = joinWorldParty(world, horse.id, bajie.id)
    const targets = []
    for (let step = 0; step < 12; step += 1) {
      const currentX = world.entities[0].transform.x
      world = { ...world, entities: world.entities.map(entity => entity.id === horse.id
        ? { ...entity, transform: { ...entity.transform, x: currentX - (8 - currentX) + (step % 2 ? .18 : -.18) } }
        : entity) }
      world = stepWorldSimulation(world, [], .05)
      const command = world.entities[0].activeCommand
      targets.push(command?.type === 'follow' ? command.target.id : undefined)
    }
    expect(targets).toEqual(Array(12).fill(bajie.id))
    expect(world.entities[0].transform.x).toBeGreaterThan(tang.transform.x)
    const leaderUnavailable = stepWorldSimulation({
      ...world, hiddenTargets: [{ kind: 'entity', id: bajie.id }],
    }, [], .05)
    expect(leaderUnavailable.entities[0].activeCommand).toMatchObject({ type: 'follow', target: { id: horse.id } })
    const reducedHealth = world.entities.find(entity => entity.id === horse.id)!.maxHealth / 3
    world = { ...world, entities: world.entities.map(entity => entity.id === horse.id
      ? { ...entity, health: reducedHealth }
      : entity) }
    world = stepWorldSimulation(world, [], .05)
    expect(world.entities[0].activeCommand).toMatchObject({ type: 'follow', target: { id: horse.id } })
  })

  it('reassesses support after moving into heal range instead of crowding one wounded ally', () => {
    const priestDefinition = worldEntityDefinitionById.get('priest')!
    const catapultDefinition = worldEntityDefinitionById.get('catapult')!
    const healer = createWorldEntity(priestDefinition, { id: 'healer', factionId: 'red', transform: { x: -10, z: 0, rotationRadians: Math.PI / 2 } })
    const secondHealer = createWorldEntity(priestDefinition, { id: 'second-healer', factionId: 'red', transform: { x: -10, z: 3 } })
    const battery = createWorldEntity(catapultDefinition, { id: 'battery', factionId: 'red', controller: 'player', transform: { x: 0, z: 0 } })
    battery.health = 30
    let world = { ...createEmptyWorldState('support-approach'), entities: [healer, secondHealer, battery] }

    world = stepWorldSimulation(world, [], 0.1)
    expect(world.entities[0].activeCommand).toMatchObject({ type: 'follow', autonomous: true })
    expect(world.entities[1].activeCommand).toBeUndefined()
    for (let step = 0; step < 45 && world.entities[2].health === 30; step += 1) {
      world = stepWorldSimulation(world, [], 0.1)
    }
    expect(world.entities[2].health).toBe(40)
    expect(world.entities[0].activeCommand).toBeUndefined()
    expect(world.entities[0].behaviorState).toBe('reviving')
    expect(Math.hypot(world.entities[0].transform.x, world.entities[0].transform.z)).toBeGreaterThan(5.5)

    const nearbyHealer = { ...secondHealer, transform: { ...secondHealer.transform, x: -4 } }
    const next = stepWorldSimulation({
      ...createEmptyWorldState('support-already-in-range'), entities: [healer, nearbyHealer, battery],
    }, [], 0.1)
    expect(next.entities[2].health).toBe(40)
    expect(next.entities[1].behaviorState).toBe('reviving')
    expect(next.events).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'heal', actorId: nearbyHealer.id, targetId: battery.id, amount: 10 }),
    ]))
    expect(next.events.some(event => event.type === 'revive')).toBe(false)
  })

  it('leaves a stalled support position to heal in range and honors a manually assigned move', () => {
    const priest = createWorldEntity(worldEntityDefinitionById.get('priest')!, {
      id: 'stalled-priest', factionId: 'blue', transform: { x: 0, z: 0 },
    })
    const wounded = createWorldEntity(worldEntityDefinitionById.get('knight')!, {
      id: 'wounded', factionId: 'blue', controller: 'player', transform: { x: -3, z: 0 },
    })
    wounded.health = 40
    const target = { kind: 'waypoint' as const, id: 'point:12,0,0' }
    const actor = {
      ...priest,
      activeCommand: { type: 'move' as const, target, autonomous: true },
      behaviorState: 'blocked' as const,
      navigation: { status: 'blocked' as const, target, path: [], pathIndex: 0, blockedSinceSeconds: 0 },
    }
    const wall = Array.from({ length: 81 }, (_, i) => makeBrick('brick-2x2', 'gray', 2, 0, i * 2 - 80))
    const world = { ...createEmptyWorldState('stalled-support-retask'), entities: [actor, wounded] }
    expect(stepWorldSimulation(world, wall, .1).entities[0].activeCommand).toEqual(actor.activeCommand)
    const stopped = stepWorldSimulation({ ...world, elapsedSeconds: 2 }, wall, .1)
    expect(stopped.entities[0].activeCommand).toBeUndefined()
    const healed = stepWorldSimulation(stopped, wall, .1)
    expect(healed.entities[0].activeCommand).toBeUndefined()
    expect(healed.entities[1].health).toBe(50)
    expect(healed.events).toContainEqual(expect.objectContaining({ type: 'heal', actorId: priest.id, targetId: wounded.id }))

    const assignedMove = { type: 'move' as const, target }
    const assigned = stepWorldSimulation({
      ...world, entities: [{ ...actor, activeCommand: assignedMove }, wounded],
    }, wall, .1)
    expect(assigned.entities[0].activeCommand).toEqual(assignedMove)
    expect(assigned.entities[1].health).toBe(40)
  })

  it('does not acquire hostile units outside its perception radius', () => {
    const knight = worldEntityDefinitionById.get('knight')!
    const observer = createWorldEntity(knight, {
      id: 'observer',
      factionId: 'blue',
      transform: { x: 0, z: 0 },
    })
    const distantEnemy = createWorldEntity(knight, {
      id: 'distant-enemy',
      controller: 'player',
      factionId: 'red',
      transform: { x: knight.perception.detectionRangeStuds + 2, z: 0 },
    })
    const world = { ...createEmptyWorldState('plan-1'), entities: [observer, distantEnemy] }

    const next = stepWorldSimulation(world, [], 0.1)

    expect(next.entities[0].activeCommand).toBeUndefined()
    expect(next.entities[0].behaviorState).toBe('idle')
  })

  it('keeps AI-controlled units active with local decisions between LLM turns', () => {
    const knight = worldEntityDefinitionById.get('knight')!
    const aiUnit = createWorldEntity(knight, {
      id: 'local-ai', controller: 'ai', factionId: 'blue', transform: { x: 0, z: 0 },
    })
    const enemy = createWorldEntity(knight, {
      id: 'local-enemy', controller: 'player', factionId: 'red', transform: { x: 1.4, z: 0 },
    })
    let next = { ...createEmptyWorldState('plan-1'), entities: [aiUnit, enemy] }
    for (let step = 0; step < 15 && next.entities[1].health === enemy.health; step += 1) {
      next = stepWorldSimulation(next, [], 0.1)
    }
    expect(next.entities[1].health).toBeLessThan(enemy.health)
    expect(next.entities[0].behaviorState).toBe('attacking')
  })

  it('prioritizes an enemy threatening an ally over a slightly closer idle enemy', () => {
    const knight = worldEntityDefinitionById.get('knight')!
    const defender = createWorldEntity(knight, {
      id: 'smart-defender', factionId: 'blue', transform: { x: 0, z: 0 },
    })
    const ally = createWorldEntity(knight, {
      id: 'threatened-ally', controller: 'player', factionId: 'blue', transform: { x: 2, z: 0 },
    })
    const idleEnemy = createWorldEntity(knight, {
      id: 'idle-enemy', controller: 'player', factionId: 'red', transform: { x: 1.2, z: 0 },
    })
    const threat = createWorldEntity(knight, {
      id: 'active-threat', controller: 'player', factionId: 'red', transform: { x: 2.4, z: 0 },
    })
    threat.activeCommand = { type: 'attack', target: { kind: 'entity', id: ally.id } }
    const next = stepWorldSimulation({
      ...createEmptyWorldState('plan-1'), entities: [defender, ally, idleEnemy, threat],
    }, [], 0.1)
    expect(next.entities[0].activeCommand).toMatchObject({ type: 'attack', target: { kind: 'entity', id: threat.id } })
  })

  it('makes ranged units retreat before firing at a target that is too close', () => {
    const archer = worldEntityDefinitionById.get('archer')!
    const knight = worldEntityDefinitionById.get('knight')!
    const ranged = createWorldEntity(archer, {
      id: 'retreating-archer',
      controller: 'player',
      factionId: 'blue',
      transform: { x: 0, z: 0 },
    })
    const enemy = createWorldEntity(knight, {
      id: 'close-enemy',
      controller: 'player',
      factionId: 'red',
      transform: { x: 2, z: 0 },
    })
    ranged.activeCommand = { type: 'attack', target: { kind: 'entity', id: enemy.id } }
    const world = { ...createEmptyWorldState('plan-1'), entities: [ranged, enemy] }

    const next = stepWorldSimulation(world, [], 0.1)

    expect(next.entities[0].transform.x).toBeLessThan(ranged.transform.x)
    expect(next.entities[0].behaviorState).toBe('moving')
    expect(next.events.some((event) => event.type === 'attack')).toBe(false)
  })

  it('turns slow vehicles toward their target without snapping their heading', () => {
    const catapult = worldEntityDefinitionById.get('catapult')!
    const knight = worldEntityDefinitionById.get('knight')!
    const attacker = createWorldEntity(catapult, {
      id: 'turning-catapult',
      controller: 'player',
      factionId: 'blue',
      transform: { x: 0, z: 0, rotationRadians: 0 },
    })
    const target = createWorldEntity(knight, {
      id: 'rear-target',
      controller: 'player',
      factionId: 'red',
      transform: { x: 0, z: -10 },
    })
    attacker.activeCommand = { type: 'attack', target: { kind: 'entity', id: target.id } }
    const world = { ...createEmptyWorldState('plan-1'), entities: [attacker, target] }

    const next = stepWorldSimulation(world, [], 0.1)
    const maximumTurn = catapult.movement.turningRadiansPerSecond * 0.1

    expect(Math.abs(next.entities[0].transform.rotationRadians)).toBeGreaterThan(0)
    expect(Math.abs(next.entities[0].transform.rotationRadians)).toBeLessThanOrEqual(maximumTurn + 0.000001)
  })

  it('turns a vehicle around before translating toward a path behind it', () => {
    const catapult = worldEntityDefinitionById.get('catapult')!
    const vehicle = createWorldEntity(catapult, {
      id: 'turn-before-moving',
      controller: 'player',
      transform: { x: 0, z: 0, rotationRadians: 0 },
    })
    const target = createWorldEntity(catapult, {
      id: 'rear-move-target',
      controller: 'player',
      transform: { x: 0, z: -12, rotationRadians: 0 },
    })
    vehicle.activeCommand = { type: 'move', target: { kind: 'entity', id: target.id } }
    const world = { ...createEmptyWorldState('plan-1'), entities: [vehicle, target] }

    const first = stepWorldSimulation(world, [], 0.1)

    expect(first.entities[0].transform.x).toBeCloseTo(vehicle.transform.x)
    expect(first.entities[0].transform.z).toBeCloseTo(vehicle.transform.z)
    expect(Math.abs(first.entities[0].transform.rotationRadians)).toBeGreaterThan(0)

    let turned = first
    for (let step = 0; step < 12; step += 1) turned = stepWorldSimulation(turned, [], 0.1)
    expect(turned.entities[0].transform.z).toBeLessThan(vehicle.transform.z)
  })

  it('clears behavior and queued orders when a unit is defeated', () => {
    const knight = worldEntityDefinitionById.get('knight')!
    const attacker = createWorldEntity(knight, {
      id: 'finisher',
      controller: 'player',
      factionId: 'blue',
      transform: { x: 0, z: 0 },
    })
    const victim = {
      ...createWorldEntity(knight, {
        id: 'ordered-victim',
        controller: 'player',
        factionId: 'red',
        transform: { x: 1.5, z: 0 },
      }),
      health: 1,
      activeCommand: { type: 'follow', target: { kind: 'entity', id: attacker.id } } as const,
      commandQueue: [{ type: 'attack', target: { kind: 'entity', id: attacker.id } } as const],
    }
    attacker.activeCommand = { type: 'attack', target: { kind: 'entity', id: victim.id } }
    const world = { ...createEmptyWorldState('plan-1'), entities: [attacker, victim] }

    let next = world
    for (let step = 0; step < 15 && next.entities[1].health > 0; step += 1) {
      next = stepWorldSimulation(next, [], 0.1)
    }

    expect(next.entities[1]).toMatchObject({
      health: 0,
      behaviorState: 'dead',
      commandQueue: [],
      navigation: { status: 'idle', path: [] },
    })
    expect(next.entities[1].activeCommand).toBeUndefined()
  })

  it('emits brick hits without mutating the build bricks', () => {
    const knight = worldEntityDefinitionById.get('knight')!
    const brick = makeBrick('brick-1x1', 'gray', 0, 0, 0)
    const attacker = createWorldEntity(knight, {
      id: 'attacker',
      factionId: 'red',
      transform: { x: 0.5, z: 0.5 },
    })
    attacker.activeCommand = { type: 'attack', target: { kind: 'brick', id: brick.id } }
    const world = {
      ...createEmptyWorldState('plan-1'),
      entities: [attacker],
    }
    const before = JSON.stringify(brick)

    let next = world
    for (let step = 0; step < 10 && !next.events.some((event) => event.type === 'brick-hit'); step += 1) {
      next = stepWorldSimulation(next, [brick], 0.1)
    }

    expect(next.events.some((event) => event.type === 'brick-hit' && event.targetId === brick.id)).toBe(true)
    expect(JSON.stringify(brick)).toBe(before)
  })

  it('resolves solidified structures as stable command targets', () => {
    const knight = worldEntityDefinitionById.get('knight')!
    const brick = makeBrick('brick-1x1', 'gray', 0, 0, 0)
    const attacker = createWorldEntity(knight, {
      id: 'attacker',
      factionId: 'red',
      transform: { x: 0.5, z: 0.5 },
    })
    attacker.activeCommand = { type: 'attack', target: { kind: 'structure', id: 'gate-1' } }
    const world = { ...createEmptyWorldState('plan-1'), entities: [attacker] }

    const structures = [{
      id: 'gate-1',
      name: '城门',
      description: '',
      brickIds: [brick.id],
    }]
    let next = world
    for (let step = 0; step < 10 && !next.events.some((event) => event.type === 'structure-hit'); step += 1) {
      next = stepWorldSimulation(next, [brick], 0.1, structures)
    }

    expect(next.events.some((event) => event.type === 'structure-hit' && event.targetId === 'gate-1')).toBe(true)
  })

  it('ingests externally issued orders into character memory on the next fixed step', () => {
    const knight = worldEntityDefinitionById.get('knight')!
    const actor = createWorldEntity(knight, { id: 'actor', controller: 'player' })
    const world = { ...createEmptyWorldState('plan-1'), entities: [actor] }
    const issued = issueWorldEntityCommand(world, actor.id, { type: 'stop' }, undefined, 'replace')
    expect(issued.ok).toBe(true)
    if (!issued.ok) return

    const next = stepWorldSimulation(issued.world, [], 0.1)
    expect(next.narrative.memoriesByEntityId[actor.id]?.at(-1)).toMatchObject({ type: 'command-issued' })
  })

  it('shows a short self-talk bubble whenever the next queued command starts', () => {
    const knight = worldEntityDefinitionById.get('knight')!
    const actor = createWorldEntity(knight, { id: 'talking-actor', controller: 'player', transform: { x: 0, z: 0 } })
    const target = createWorldEntity(knight, { id: 'named-target', name: '城门守卫', controller: 'player', transform: { x: 1.5, z: 0 } })
    actor.commandQueue = [
      { type: 'move', target: { kind: 'entity', id: target.id } },
      { type: 'guard', target: { kind: 'entity', id: target.id } },
    ]
    let world = { ...createEmptyWorldState('plan-1'), entities: [actor, target] }

    world = stepWorldSimulation(world, [], 0.1)
    expect(world.entities[0].speech).toMatchObject({ message: 'move', targetName: target.name })
    expect(world.entities[0].speech!.expiresAtSeconds).toBeGreaterThan(world.elapsedSeconds)

    world = stepWorldSimulation(world, [], 0.1)
    expect(world.entities[0].speech).toMatchObject({ message: 'guard', targetName: target.name })

    world = stepWorldSimulation(world, [], 3.1)
    expect(world.entities[0].speech).toBeUndefined()
  })

  it('turns a completed interaction order into social memory and affinity', () => {
    const knight = worldEntityDefinitionById.get('knight')!
    const actor = createWorldEntity(knight, { id: 'actor', controller: 'player', transform: { x: 0, z: 0 } })
    const target = createWorldEntity(knight, { id: 'target', controller: 'player', transform: { x: 0.1, z: 0 } })
    actor.activeCommand = { type: 'interact', target: { kind: 'entity', id: target.id } }
    const world = { ...createEmptyWorldState('plan-1'), entities: [actor, target] }

    const next = stepWorldSimulation(world, [], 0.1)
    expect(next.events.at(-1)).toMatchObject({ type: 'interaction', actorId: actor.id, targetId: target.id })
    expect(next.narrative.relationshipsByEntityId[actor.id][target.id].affinity).toBe(5)
    expect(next.narrative.relationshipsByEntityId[target.id][actor.id].affinity).toBe(5)
    expect(next.entities[0].speech).toMatchObject({ targetName: target.name })
    expect(next.entities[1].speech).toMatchObject({ targetName: actor.name })
  })

  it('normalizes a distant director reply to the active story trigger direction', () => {
    const knight = worldEntityDefinitionById.get('knight')!
    const roland = createWorldEntity(knight, { id: 'roland', controller: 'player', transform: { x: 0, z: 0 } })
    const eileen = createWorldEntity(knight, { id: 'eileen', controller: 'player', transform: { x: 0.1, z: 0 } })
    eileen.activeCommand = {
      type: 'interact',
      target: { kind: 'entity', id: roland.id },
      speechText: '断箭上的石粉来自旧采石场。',
    }
    const world = {
      ...createEmptyWorldState('story-plan'),
      entities: [roland, eileen],
      scenarios: [{
        id: 'story',
        assetId: 'story',
        title: '断箭',
        description: '断箭',
        processedEventIds: [],
        graph: {
          nodes: [
            { id: 'start', kind: 'start' as const },
            { id: 'ask-eileen', kind: 'wait' as const, title: '询问艾琳', description: '询问艾琳', cases: [{ id: 'c1', trigger: { eventType: 'interaction' as const, actorId: roland.id, targetId: eileen.id } }] },
            { id: 'ask-eileen-say', kind: 'dialogue' as const, lines: [{ id: 'reply', speakerId: eileen.id, text: '旧采石场。', durationSeconds: 2 }] },
          ],
          edges: [
            { id: 'e1', from: { nodeId: 'start', port: 'out' }, to: 'ask-eileen' },
            { id: 'e2', from: { nodeId: 'ask-eileen', port: 'c1' }, to: 'ask-eileen-say' },
          ],
        },
        graphState: {
          tokens: [{ id: 't1', nodeId: 'ask-eileen', status: 'waiting' as const, activatedAtSeconds: 0 }],
          nodeRunCounts: {}, nodeLastFiredAt: {}, joinArrivals: {}, consumedEventIds: [], nextTokenSeq: 1,
        },
      }],
    }

    const interacted = stepWorldSimulation(world, [], 0.1)
    expect(interacted.events.at(-1)).toMatchObject({
      type: 'interaction',
      actorId: roland.id,
      targetId: eileen.id,
    })
    const advanced = advanceWorldScenarios(interacted, { enableAi: false })
    expect(graphActiveDialogue(advanced, advanced.scenarios[0])?.stageId).toBe('ask-eileen-say')
  })

  it('keeps follow orders active after reaching a safe following distance', () => {
    const knight = worldEntityDefinitionById.get('knight')!
    const follower = createWorldEntity(knight, { id: 'follower', controller: 'player', transform: { x: 0, z: 0 } })
    const leader = createWorldEntity(knight, { id: 'leader', controller: 'player', transform: { x: 1.5, z: 0 } })
    follower.activeCommand = { type: 'follow', target: { kind: 'entity', id: leader.id } }
    const world = { ...createEmptyWorldState('plan-1'), entities: [follower, leader] }

    const next = stepWorldSimulation(world, [], 0.1)

    expect(next.entities[0].activeCommand).toEqual(follower.activeCommand)
    expect(next.entities[0].behaviorState).toBe('following')
  })

  it('replans a completed follow path when the followed unit moves again', () => {
    const knight = worldEntityDefinitionById.get('knight')!
    const follower = createWorldEntity(knight, { id: 'dynamic-follower', controller: 'player', transform: { x: 0, z: 0 } })
    const leader = createWorldEntity(knight, { id: 'dynamic-leader', controller: 'player', transform: { x: 1.5, z: 0 } })
    follower.activeCommand = { type: 'follow', target: { kind: 'entity', id: leader.id } }
    let world = { ...createEmptyWorldState('plan-1'), entities: [follower, leader] }

    world = stepWorldSimulation(world, [], 0.1)
    expect(world.entities[0].behaviorState).toBe('following')

    world = {
      ...world,
      entities: [
        world.entities[0],
        { ...world.entities[1], transform: { ...world.entities[1].transform, x: 5 } },
      ],
    }
    const resumed = stepWorldSimulation(world, [], 0.1)

    expect(resumed.entities[0].behaviorState).toBe('moving')
    expect(resumed.entities[0].transform.x).toBeGreaterThan(world.entities[0].transform.x)
    expect(resumed.entities[0].activeCommand).toEqual(follower.activeCommand)
  })

  it('keeps guarding its post and intercepts hostile units inside the guard radius', () => {
    const knight = worldEntityDefinitionById.get('knight')!
    const guard = createWorldEntity(knight, {
      id: 'guard',
      controller: 'player',
      factionId: 'blue',
      transform: { x: 2, z: 0 },
    })
    const protectedUnit = createWorldEntity(knight, {
      id: 'protected',
      controller: 'player',
      factionId: 'blue',
      transform: { x: 0, z: 0 },
    })
    const intruder = createWorldEntity(knight, {
      id: 'intruder',
      controller: 'player',
      factionId: 'red',
      transform: { x: 3.5, z: 0 },
    })
    guard.activeCommand = { type: 'guard', target: { kind: 'entity', id: protectedUnit.id } }
    const world = { ...createEmptyWorldState('plan-1'), entities: [guard, protectedUnit, intruder] }

    let intercepting = world
    for (let step = 0; step < 15 && intercepting.entities[2].health === intruder.health; step += 1) {
      intercepting = stepWorldSimulation(intercepting, [], 0.1)
    }

    expect(intercepting.entities[2].health).toBeLessThan(intruder.health)
    expect(intercepting.entities[0].activeCommand).toEqual(guard.activeCommand)
    expect(intercepting.entities[0].behaviorState).toBe('attacking')

    const safeWorld = {
      ...world,
      entities: [
        { ...guard, transform: { ...guard.transform, x: 1.5 } },
        protectedUnit,
        { ...intruder, transform: { ...intruder.transform, x: 20 } },
      ],
    }
    const guarding = stepWorldSimulation(safeWorld, [], 0.1)
    expect(guarding.entities[0].activeCommand).toEqual(guard.activeCommand)
    expect(guarding.entities[0].behaviorState).toBe('guarding')
  })

  it('sends a reserve guard toward an open front instead of the nearest enemy behind a wall', () => {
    const knight = worldEntityDefinitionById.get('knight')!
    const guard = createWorldEntity(knight, {
      id: 'reserve', factionId: 'blue', transform: { x: 0, z: 0, rotationRadians: -Math.PI / 2 },
    })
    guard.activeCommand = { type: 'guard', target: { kind: 'waypoint', id: 'point:0,0,0' } }
    const ally = createWorldEntity(knight, {
      id: 'frontline', factionId: 'blue', controller: 'player', transform: { x: -7, z: 3 },
    })
    ally.combat.lastDamagedAtSeconds = 0
    const hiddenEnemy = createWorldEntity(knight, {
      id: 'behind-wall', factionId: 'red', controller: 'player', transform: { x: 7, z: 0 },
    })
    const openEnemy = createWorldEntity(knight, {
      id: 'open-front', factionId: 'red', controller: 'player', transform: { x: -11, z: 0 },
    })
    const wall = [0, 1.2, 2.4, 3.6].map(y => makeBrick('brick-2x2', 'gray', 3, y, -1))
    const world = { ...createEmptyWorldState('guard-reinforcement'), entities: [guard, ally, hiddenEnemy, openEnemy] }
    const next = stepWorldSimulation(world, wall, 0.1)

    expect(next.entities[0].navigation.target?.id).toBe(openEnemy.id)
    expect(next.entities[0].transform.x).toBeLessThan(guard.transform.x)
    expect(next.entities[0].activeCommand).toEqual(guard.activeCommand)

    const detour = stepWorldSimulation({ ...world, entities: [guard, ally, hiddenEnemy] }, wall, 0.1)
    const endpoint = detour.entities[0].navigation.path.at(-1)!
    expect(endpoint).toBeDefined()
    expect(hasWorldLineOfSight({ ...guard, transform: { ...guard.transform, ...endpoint } }, hiddenEnemy, wall)).toBe(true)
    expect(detour.entities[0].activeCommand).toEqual(guard.activeCommand)
  })

  it('keeps a guard order after a delayed projectile defeats an intruder', () => {
    const archerDefinition = worldEntityDefinitionById.get('archer')!
    const knightDefinition = worldEntityDefinitionById.get('knight')!
    const guard = createWorldEntity(archerDefinition, {
      id: 'archer-guard',
      controller: 'player',
      factionId: 'blue',
      transform: { x: 0, z: 0 },
    })
    const protectedUnit = createWorldEntity(knightDefinition, {
      id: 'protected-archer-post',
      controller: 'player',
      factionId: 'blue',
      transform: { x: -2, z: 0 },
    })
    const intruder = {
      ...createWorldEntity(knightDefinition, {
        id: 'fragile-intruder',
        controller: 'player',
        factionId: 'red',
        transform: { x: 5, z: 0 },
      }),
      health: 1,
    }
    guard.activeCommand = { type: 'guard', target: { kind: 'entity', id: protectedUnit.id } }
    const world = { ...createEmptyWorldState('plan-1'), entities: [guard, protectedUnit, intruder] }

    let launched = world
    for (let step = 0; step < 15 && launched.pendingImpacts.length === 0; step += 1) {
      launched = stepWorldSimulation(launched, [], 0.1)
    }
    expect(launched.pendingImpacts).toHaveLength(1)

    const impacted = stepWorldSimulation(launched, [], 1)
    expect(impacted.entities[2].health).toBe(0)
    expect(impacted.entities[0].activeCommand).toEqual(guard.activeCommand)
  })

  it('blocks arrows with tall brick cover while leaving an open shot valid', () => {
    const archerDefinition = worldEntityDefinitionById.get('archer')!
    const knightDefinition = worldEntityDefinitionById.get('knight')!
    const archer = createWorldEntity(archerDefinition, { id: 'archer', factionId: 'red', transform: { x: 0, z: 0 } })
    const knight = createWorldEntity(knightDefinition, { id: 'knight', factionId: 'blue', transform: { x: 7, z: 0 } })
    archer.activeCommand = { type: 'attack', target: { kind: 'entity', id: knight.id } }
    const wall = [0, 1.2, 2.4, 3.6].map((y) => makeBrick('brick-2x2', 'gray', 3, y, -1))
    expect(hasWorldLineOfSight(archer, knight, [])).toBe(true)
    expect(hasWorldLineOfSight(archer, knight, wall)).toBe(false)

    const blockedWorld = { ...createEmptyWorldState('plan-1'), entities: [archer, knight] }
    let blocked = blockedWorld
    for (let step = 0; step < 5; step += 1) blocked = stepWorldSimulation(blocked, wall, 0.1)
    expect(blocked.entities[1].health).toBe(knight.health)
    expect(blocked.events.some((event) => event.type === 'attack')).toBe(false)

    let flanking = blockedWorld
    for (let step = 0; step < 160 && !flanking.events.some((event) => event.type === 'attack'); step += 1) {
      flanking = stepWorldSimulation(flanking, wall, 0.1)
    }
    expect(flanking.events.some((event) => event.type === 'attack' && event.actorId === archer.id)).toBe(true)
    expect(Math.abs(flanking.entities[0].transform.z)).toBeGreaterThan(1)

    let launched = blockedWorld
    for (let step = 0; step < 15 && launched.pendingImpacts.length === 0; step += 1) {
      launched = stepWorldSimulation(launched, [], 0.1)
    }
    expect(launched.events.some((event) => event.type === 'attack')).toBe(true)
    expect(launched.entities[1].health).toBe(knight.health)
    expect(launched.pendingImpacts).toHaveLength(1)
    const impacted = stepWorldSimulation(launched, [], 0.8)
    expect(impacted.entities[1].health).toBeLessThan(knight.health)
    expect(impacted.pendingImpacts).toHaveLength(0)
  })

  it('lets melee units strike the near edge of a large target body', () => {
    const knightDefinition = worldEntityDefinitionById.get('knight')!
    const catapultDefinition = worldEntityDefinitionById.get('catapult')!
    const knight = createWorldEntity(knightDefinition, {
      id: 'large-target-attacker', controller: 'player', factionId: 'blue', transform: { x: 0, z: 0 },
    })
    const catapult = createWorldEntity(catapultDefinition, {
      id: 'large-target-victim', controller: 'player', factionId: 'red', transform: { x: 5, z: 0 },
    })
    knight.activeCommand = { type: 'attack', target: { kind: 'entity', id: catapult.id } }
    let world = { ...createEmptyWorldState('plan-1'), entities: [knight, catapult] }

    for (let step = 0; step < 15 && world.entities[1].health === catapult.health; step += 1) {
      world = stepWorldSimulation(world, [], 0.1)
    }

    expect(world.entities[1].health).toBeLessThan(catapult.health)
    expect(world.entities[1].combat.lastAttackerId).toBe(knight.id)
    expect(world.entities[1].combat.lastDamageAmount).toBe(knightDefinition.combat.damage)
  })

  it('lets a moving target dodge a projectile aimed at its launch position', () => {
    const archerDefinition = worldEntityDefinitionById.get('archer')!
    const knightDefinition = worldEntityDefinitionById.get('knight')!
    const archer = createWorldEntity(archerDefinition, {
      id: 'dodge-archer', controller: 'player', factionId: 'red', transform: { x: 0, z: 0 },
    })
    const knight = createWorldEntity(knightDefinition, {
      id: 'dodging-knight', controller: 'player', factionId: 'blue', transform: { x: 7, z: 0 },
    })
    archer.activeCommand = { type: 'attack', target: { kind: 'entity', id: knight.id } }
    let world = { ...createEmptyWorldState('plan-1'), entities: [archer, knight] }
    for (let step = 0; step < 15 && world.pendingImpacts.length === 0; step += 1) {
      world = stepWorldSimulation(world, [], 0.1)
    }
    expect(world.pendingImpacts).toHaveLength(1)
    world = {
      ...world,
      entities: [world.entities[0], {
        ...world.entities[1],
        transform: { ...world.entities[1].transform, x: 10 },
      }],
    }

    world = stepWorldSimulation(world, [], 1)

    expect(world.entities[1].health).toBe(knight.health)
    expect(world.events.some((event) => event.type === 'miss' && event.targetId === knight.id)).toBe(true)
  })

  it('makes a neutral autonomous unit retaliate against a recent attacker', () => {
    const knightDefinition = worldEntityDefinitionById.get('knight')!
    const aggressor = createWorldEntity(knightDefinition, {
      id: 'neutral-aggressor', controller: 'player', factionId: 'red', transform: { x: 0, z: 0 },
    })
    const neutral = createWorldEntity(knightDefinition, {
      id: 'retaliating-neutral', controller: 'rule', factionId: 'neutral', transform: { x: 1, z: 0 },
    })
    aggressor.activeCommand = { type: 'attack', target: { kind: 'entity', id: neutral.id } }
    let world = { ...createEmptyWorldState('plan-1'), entities: [aggressor, neutral] }
    for (let step = 0; step < 15 && world.entities[1].health === neutral.health; step += 1) {
      world = stepWorldSimulation(world, [], 0.1)
    }

    expect(world.entities[1].combat.lastAttackerId).toBe(aggressor.id)
    expect(world.entities[1].activeCommand).toMatchObject({ type: 'attack', target: { kind: 'entity', id: aggressor.id } })
    expect(world.entities[1].speech?.message).toBe('combat-hurt')
  })

  it('lets idle rule-controlled allies socialize at a throttled deterministic cadence', () => {
    const knight = worldEntityDefinitionById.get('knight')!
    const first = createWorldEntity(knight, { id: 'first', factionId: 'neutral', transform: { x: 0, z: 0 } })
    const second = createWorldEntity(knight, { id: 'second', factionId: 'neutral', transform: { x: 0.1, z: 0 } })
    first.autonomy.nextDecisionAtSeconds = 0
    second.autonomy.nextDecisionAtSeconds = 100
    const world = { ...createEmptyWorldState('plan-1'), entities: [first, second] }

    const interacted = stepWorldSimulation(world, [], 0.1)
    expect(interacted.events.some((event) => event.type === 'interaction' && event.actorId === first.id)).toBe(true)
    expect(interacted.narrative.relationshipsByEntityId[first.id][second.id].affinity).toBe(5)
    expect(interacted.entities[0].autonomy.nextDecisionAtSeconds).toBeGreaterThan(interacted.elapsedSeconds + 6)
    expect(interacted.entities[0].activeCommand?.type).toBe('wander')

    let next = stepWorldSimulation(interacted, [], 0.1)
    expect(next.events.filter((event) => event.type === 'interaction')).toHaveLength(1)
    for (let step = 0; step < 40; step += 1) next = stepWorldSimulation(next, [], 0.1)
    const separation = Math.hypot(
      next.entities[0].transform.x - next.entities[1].transform.x,
      next.entities[0].transform.z - next.entities[1].transform.z,
    )
    expect(separation).toBeGreaterThan(
      getWorldEntityCollisionRadius(next.entities[0]) + getWorldEntityCollisionRadius(next.entities[1]) + 1,
    )
  })

  it('keeps moving units outside each other body radius', () => {
    const knight = worldEntityDefinitionById.get('knight')!
    const red = createWorldEntity(knight, {
      id: 'red-moving',
      factionId: 'red',
      transform: { x: -5, z: 0 },
    })
    const blue = createWorldEntity(knight, {
      id: 'blue-moving',
      factionId: 'blue',
      transform: { x: 5, z: 0 },
    })
    let world = { ...createEmptyWorldState('plan-1'), entities: [red, blue] }

    for (let step = 0; step < 80; step += 1) world = stepWorldSimulation(world, [], 0.1)

    const distance = Math.hypot(
      world.entities[0].transform.x - world.entities[1].transform.x,
      world.entities[0].transform.z - world.entities[1].transform.z,
    )
    expect(distance).toBeGreaterThanOrEqual(
      getWorldEntityCollisionRadius(world.entities[0])
      + getWorldEntityCollisionRadius(world.entities[1])
      - 0.021,
    )
  })

  it('moves toward large occupied targets without getting stuck at their center', () => {
    const knightDefinition = worldEntityDefinitionById.get('knight')!
    const catapultDefinition = worldEntityDefinitionById.get('catapult')!
    const actor = createWorldEntity(knightDefinition, {
      id: 'commanded-knight',
      controller: 'player',
      transform: { x: 0, z: 0 },
    })
    const target = createWorldEntity(catapultDefinition, {
      id: 'large-target',
      controller: 'player',
      transform: { x: 12, z: 0 },
    })
    actor.activeCommand = { type: 'move', target: { kind: 'entity', id: target.id } }
    let world = { ...createEmptyWorldState('plan-1'), entities: [actor, target] }

    world = stepWorldSimulation(world, [], 0.1)
    expect(world.entities[0].behaviorState).toBe('moving')
    expect(world.entities[0].transform.x).toBeGreaterThan(actor.transform.x)

    for (let step = 0; step < 80; step += 1) world = stepWorldSimulation(world, [], 0.1)

    const movedActor = world.entities[0]
    const distance = Math.hypot(
      movedActor.transform.x - target.transform.x,
      movedActor.transform.z - target.transform.z,
    )
    expect(movedActor.activeCommand).toBeUndefined()
    expect(movedActor.behaviorState).toBe('idle')
    expect(distance).toBeGreaterThanOrEqual(
      getWorldEntityCollisionRadius(movedActor)
      + getWorldEntityCollisionRadius(target)
      - 0.021,
    )
  })

  it('repairs overlapping stored units before processing the next step', () => {
    const knight = worldEntityDefinitionById.get('knight')!
    const first = createWorldEntity(knight, { id: 'overlap-a', controller: 'player', transform: { x: 0, z: 0 } })
    const second = createWorldEntity(knight, { id: 'overlap-b', controller: 'player', transform: { x: 0, z: 0 } })
    const world = { ...createEmptyWorldState('plan-1'), entities: [first, second] }

    const next = stepWorldSimulation(world, [], 0.1)
    const distance = Math.hypot(
      next.entities[0].transform.x - next.entities[1].transform.x,
      next.entities[0].transform.z - next.entities[1].transform.z,
    )
    expect(distance).toBeGreaterThanOrEqual(
      getWorldEntityCollisionRadius(first) + getWorldEntityCollisionRadius(second) - 0.021,
    )
  })

  it('launches nearby minifigures into an airborne tumble when a catapult stone impacts', () => {
    const catapult = worldEntityDefinitionById.get('catapult')!
    const archer = worldEntityDefinitionById.get('archer')!
    const attacker = createWorldEntity(catapult, { id: 'red-cat', factionId: 'red', transform: { x: -12, z: 0 } })
    const target = createWorldEntity(archer, { id: 'blue-arch', factionId: 'blue', transform: { x: 0, z: 0 } })
    const bystander = createWorldEntity(archer, { id: 'blue-bystander', factionId: 'blue', transform: { x: 2, z: 0 } })
    const world = {
      ...createEmptyWorldState('plan-1'),
      entities: [attacker, target, bystander],
      pendingImpacts: [{
        id: 'stone-blast',
        actorId: attacker.id,
        target: { kind: 'entity' as const, id: target.id },
        damage: 25,
        projectileKind: 'stone' as const,
        impactAtSeconds: 0.25,
        impactPoint: { x: 0, y: 0, z: 0 },
      }],
    }

    const inFlight = stepWorldSimulation(world, [], 0.2)
    expect(inFlight.events.some((e) => e.type === 'projectile-impact')).toBe(false)
    expect(inFlight.entities.find((e) => e.id === bystander.id)?.health).toBe(bystander.health)
    const next = stepWorldSimulation(inFlight, [], 0.1)
    const blasts = next.events.filter((e) => e.type === 'projectile-impact')
    expect(blasts).toHaveLength(1)
    expect(blasts[0]).toMatchObject({ id: 'stone-impact:stone-blast', projectileKind: 'stone', timeSeconds: next.elapsedSeconds })
    expect(next.events.find((e) => e.type === 'damage' && e.targetId === bystander.id)?.timeSeconds).toBe(blasts[0].timeSeconds)
    const launchedBystander = next.entities.find((e) => e.id === bystander.id)!
    expect(launchedBystander.health).toBeLessThan(bystander.health)
    expect(launchedBystander.physics).toBeDefined()
    expect(launchedBystander.transform.y).toBeGreaterThan(0.2)
    expect(launchedBystander.transform.x).toBeGreaterThan(2)
    let recovered = next
    for (let step = 0; step < 6; step += 1) recovered = stepWorldSimulation(recovered, [], 0.1)
    expect(recovered.events.filter(e => e.type === 'projectile-impact')).toHaveLength(1)
    const landed = recovered.entities.find(e => e.id === bystander.id)!
    expect(landed.transform.y).toBe(0)
    expect(landed.combat.knockdown?.landedAtSeconds).toBeDefined()
    expect(landed.physics?.tumbleUntilSeconds).toBeGreaterThan(recovered.elapsedSeconds)
  })

  it('reduces frontal arrow damage for knights facing the shooter', () => {
    const archer = worldEntityDefinitionById.get('archer')!
    const knight = worldEntityDefinitionById.get('knight')!
    const shooter = createWorldEntity(archer, { id: 'red-archer', factionId: 'red', transform: { x: 0, z: 10 } })
    const facingKnight = createWorldEntity(knight, {
      id: 'blue-knight-front',
      factionId: 'blue',
      transform: { x: 0, z: 0, rotationRadians: 0 }, // facing +Z toward shooter
    })
    const backKnight = createWorldEntity(knight, {
      id: 'blue-knight-back',
      factionId: 'blue',
      transform: { x: 4, z: 0, rotationRadians: Math.PI }, // facing -Z away from shooter
    })
    const world = {
      ...createEmptyWorldState('plan-1'),
      entities: [shooter, facingKnight, backKnight],
      pendingImpacts: [
        {
          id: 'arrow-front',
          actorId: shooter.id,
          target: { kind: 'entity' as const, id: facingKnight.id },
          damage: 20,
          projectileKind: 'arrow' as const,
          impactAtSeconds: 0.1,
          impactPoint: { x: 0, y: 0, z: 0 },
        },
        {
          id: 'arrow-back',
          actorId: shooter.id,
          target: { kind: 'entity' as const, id: backKnight.id },
          damage: 20,
          projectileKind: 'arrow' as const,
          impactAtSeconds: 0.1,
          impactPoint: { x: 4, y: 0, z: 0 },
        },
      ],
    }

    const next = stepWorldSimulation(world, [], 0.1)
    const frontDmg = facingKnight.maxHealth - next.entities.find((e) => e.id === facingKnight.id)!.health
    const backDmg = backKnight.maxHealth - next.entities.find((e) => e.id === backKnight.id)!.health
    expect(frontDmg).toBeLessThan(backDmg)
    expect(frontDmg).toBe(9)
    expect(backDmg).toBe(20)
  })

  it('intercepts a catapult boulder on a tall intervening wall instead of phasing through it', () => {
    const catapult = worldEntityDefinitionById.get('catapult')!
    const knight = worldEntityDefinitionById.get('knight')!
    const shooter = createWorldEntity(catapult, {
      id: 'red-catapult',
      factionId: 'red',
      controller: 'player',
      transform: { x: 8, z: 0, rotationRadians: -Math.PI / 2 },
    })
    const target = createWorldEntity(knight, {
      id: 'blue-knight-behind-wall',
      factionId: 'blue',
      controller: 'player',
      transform: { x: -6, z: 0 },
    })
    shooter.activeCommand = { type: 'attack', target: { kind: 'entity', id: target.id } }
    // Tall 12-course stone wall standing at x = 0..2 directly across the boulder's parabolic arc
    const wallBricks = Array.from({ length: 12 }, (_, layer) => makeBrick('brick-2x4', 'gray', 0, layer * 1.2, -2, 1))
    let world = { ...createEmptyWorldState('wall-block-test'), entities: [shooter, target] }
    for (let step = 0; step < 30 && world.pendingImpacts.length === 0; step += 1) {
      world = stepWorldSimulation(world, wallBricks, 0.1)
    }

    expect(world.pendingImpacts.length).toBeGreaterThan(0)
    const stoneImpact = world.pendingImpacts[0]
    expect(stoneImpact.target.kind).toBe('brick')
    expect(wallBricks.some((brick) => brick.id === stoneImpact.target.id)).toBe(true)
    expect(stoneImpact.impactPoint.x).toBeGreaterThanOrEqual(-0.5)
  })
})

import { describe, expect, it } from 'vitest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import type { WorldState, WorldVoyage } from '../types/world'
import { makeBrick } from './planUtils'
import {
  confineToVoyageDeck, createThirdPersonCollider, rideVoyageFrame, stepThirdPersonPhysics,
  syncThirdPersonCollider, type ThirdPersonState,
} from './thirdPersonPhysics'
import { createEmptyWorldState, createWorldEntity } from './worldEntityCore'
import { isWorldEntityGroundPointBlockedByBricks, stepWorldSimulation } from './worldSimulation'
import { parseStoredWorldState } from './worldStateStorage'
import { getVoyageFrameParts, getWorldVoyageBricks, getWorldVoyageOffset, isVoyagePassengerAboard } from './worldVoyage'
import { stepVoyageWalk } from './worldVoyageWalk'
import { getWorldEntityCollisionRadius } from './worldEntityCollision'
import { advanceWorldVoyage } from './worldVoyageSimulation'
import { parseStoredVoyage, remapVoyage } from './worldVoyageStorage'
import { applyWorldSimulationWorldPatch, createWorldSimulationWorldPatch } from './worldSimulationWorkerProtocol'

const deck = makeBrick('plate-4x8', 'brown', 0, 0, 0)
const rail = makeBrick('brick-1x6', 'black', 0, .4, 3)
const shore = makeBrick('brick-2x8', 'tan', -10, 0, -4)
const bricks = [deck, rail, shore]
const voyage: WorldVoyage = {
  phase: 'boarding', elapsedSeconds: 0, durationSeconds: 2,
  deck: { minX: 0, maxX: 8, minZ: 0, maxZ: 3, y: .4 },
  via: [{ x: 0, z: 5 }], displacement: { x: 10, z: 5 },
  brickIds: [deck.id, rail.id], passengerIds: ['pilot', 'mate'],
}
const start = (): WorldState => ({
  ...createEmptyWorldState('port'),
  voyage: structuredClone(voyage),
  entities: ['pilot', 'mate', 'ashore'].map((id, i) => createWorldEntity(worldEntityDefinitionById.get('knight')!, {
    id, name: id, factionId: 'blue', controller: i === 1 ? 'rule' : 'player',
    transform: i === 2 ? { x: -4, y: 0, z: 5 } : { x: 2 + i * 4, y: .4, z: 1.5 },
  })),
})
const restore = (world: WorldState) => parseStoredWorldState(JSON.parse(JSON.stringify(world)), world.planId)!

describe('fixed-course voyage', () => {
  it('waits for a visible, healthy crew standing on a real deck, not a timer', () => {
    const world = start()
    const mate = world.entities[1]
    expect(advanceWorldVoyage(world, [shore], 60)).toBe(world)
    expect(advanceWorldVoyage({ ...world, hiddenTargets: [{ kind: 'entity', id: mate.id }] }, bricks, 60).voyage?.phase).toBe('boarding')
    mate.transform.y = 0
    expect(advanceWorldVoyage(world, bricks, 60)).toBe(world)
    mate.transform.y = .4
    mate.transform.z = -.2
    expect(advanceWorldVoyage(world, bricks, 60)).toBe(world)
    mate.transform.z = 1.5
    mate.combat.downedUntilSeconds = 8
    expect(advanceWorldVoyage(world, bricks, 60)).toBe(world)
    mate.combat.downedUntilSeconds = undefined
    expect(advanceWorldVoyage(world, bricks, .1).voyage?.phase).toBe('sailing')
    expect(world.voyage?.phase).toBe('boarding')
  })

  it('keeps a local rider offset through a turn, worker patch, pause and loaded save, docking once', () => {
    let world = stepWorldSimulation(start(), bricks)
    expect(world.voyage?.phase).toBe('sailing')
    const speeds: number[] = []
    for (let i = 1; i <= 20; i += 1) {
      const before = getWorldVoyageOffset(world.voyage)
      if (i === 7) {
        world.entities[0].transform.x += 1.25
        world = restore(world)
        const paused = { ...world, paused: true }
        expect(stepWorldSimulation(paused, bricks)).toBe(paused)
      }
      const next = stepWorldSimulation(world, bricks)
      const patch = createWorldSimulationWorldPatch(world, next)
      world = applyWorldSimulationWorldPatch(world, structuredClone(patch))
      const offset = getWorldVoyageOffset(world.voyage)
      speeds.push(Math.hypot(offset.x - before.x, offset.z - before.z))
      expect(world.entities[0].transform.x - offset.x).toBeCloseTo(i >= 7 ? 3.25 : 2, 9)
      expect(world.entities[1].transform.x - offset.x).toBeCloseTo(6, 9)
      expect(world.entities[1].transform.z - offset.z).toBeCloseTo(1.5, 9)
      expect(world.entities[2].transform).toMatchObject({ x: -4, z: 5 })
      expect(world.voyage?.phase).toBe(i === 20 ? 'docked' : 'sailing')
      if (i === 4) expect(offset.x).toBe(0)
    }
    expect(speeds[0]).toBeLessThan(speeds[6])
    expect(speeds[19]).toBeLessThan(speeds[17])
    expect(getWorldVoyageOffset(world.voyage)).toEqual({ x: 10, y: 0, z: 5 })
    const docked = restore(world)
    expect(advanceWorldVoyage(docked, bricks, 100)).toBe(docked)
    expect(deck.pose.xStud).toBe(0)
    expect(rail.pose.zStud).toBe(3)
  })

  it('retains in-flight crowd positions and pending guided waypoints without inventing route data', () => {
    const world = start()
    world.entities[1].transform.x = 2.1
    world.voyage = { ...voyage, walking: 'boarding', routes: [{ entityId: 'mate', points: [{ x: 5, y: .4, z: 1 }] }] }
    const saved = restore(world)
    expect(saved.entities[1].transform.x).toBe(2.1)
    expect(saved.voyage).toEqual(world.voyage)
    const ids = new Set(voyage.passengerIds)
    expect(parseStoredVoyage({ ...voyage, passengerIds: ['ghost'] }, ids)).toBeUndefined()
    expect(parseStoredVoyage({ ...voyage, durationSeconds: 0 }, ids)).toBeUndefined()
    expect(parseStoredVoyage({ ...voyage, via: [{ x: NaN, z: 2 }] }, ids)).toBeUndefined()
    expect(parseStoredVoyage({ ...voyage, walking: 'landing' }, ids)).toBeUndefined()
    expect(parseStoredVoyage({ ...voyage, displacement: { x: 100000, z: 50 } }, ids)).toBeUndefined()
    const legacy = restore({ ...world, voyage: undefined })
    expect(legacy).not.toHaveProperty('voyage')
    expect(advanceWorldVoyage(legacy, bricks, 1)).toBe(legacy)
    expect(getWorldVoyageBricks(bricks, undefined)).toBe(bricks)
  })

  it('remaps IDs and world-space walk points without applying the placement offset to course vectors', () => {
    const routes = [{ entityId: 'mate', points: [{ x: 6, y: .4, z: 1 }] }]
    const refs = {
      entity: { pilot: 'a', mate: 'b' }, brick: { [deck.id]: 'hull', [rail.id]: 'side' },
      scenario: {}, structure: {}, offset: { x: 50, y: 3, z: 9 },
    }
    const template: WorldVoyage = { ...voyage, phase: 'idle', holdAreaId: 'cave', routes, landing: routes }
    expect(remapVoyage(template, refs, new Set(['a', 'b']))).toMatchObject({
      brickIds: ['hull', 'side'], passengerIds: ['a', 'b'],
      deck: { minX: 50, maxX: 58, minZ: 9, maxZ: 12, y: 3.4 },
      routes: [{ entityId: 'b', points: [{ x: 56, y: 3.4, z: 10 }] }],
      landing: [{ entityId: 'b', points: [{ x: 56, y: 3.4, z: 10 }] }],
      displacement: voyage.displacement, via: voyage.via, holdAreaId: 'cave',
    })
    expect(remapVoyage(template, refs, new Set(['a']))).toBeUndefined()
  })

  it('keeps only the docked crew in their own hold area from seeking ambient visits', () => {
    const world = start()
    world.voyage = { ...voyage, phase: 'docked', elapsedSeconds: 2, holdAreaId: 'cave' }
    const [, mate, ashore] = world.entities
    mate.transform = { x: 5, y: 0, z: 2, rotationRadians: 0 }
    for (const actor of [mate, ashore]) {
      actor.controller = 'rule'
      actor.areaIds = ['cave']
      actor.autonomy.nextDecisionAtSeconds = 0
    }
    const saved = restore(world)
    expect(saved.voyage?.holdAreaId).toBe('cave')
    const held = stepWorldSimulation(saved, [])
    expect(held.entities[1].transform).toEqual(mate.transform)
    expect(held.entities[1].autonomy.nextDecisionAtSeconds).toBe(0)
    expect(held.entities[2].autonomy.nextDecisionAtSeconds).toBeGreaterThan(held.elapsedSeconds)

    mate.areaIds = ['elsewhere']
    const relocated = stepWorldSimulation(world, [])
    expect(relocated.entities[1].autonomy.nextDecisionAtSeconds).toBeGreaterThan(relocated.elapsedSeconds)

    mate.areaIds = ['cave']
    mate.commandQueue = [{ type: 'move', target: { kind: 'waypoint', id: 'point:5,0,20' } }]
    expect(stepWorldSimulation(world, []).entities[1].transform.z).toBeGreaterThan(mate.transform.z)
  })

  it('moves the only collidable hull, maintaining the stationary broad phase across structured clones', () => {
    const sailor = start().entities[0]
    const crossing: WorldVoyage = { ...voyage, phase: 'sailing', elapsedSeconds: 1 }
    const frame = getWorldVoyageBricks(bricks, crossing)
    const collider = createThirdPersonCollider(frame)
    const terrain = collider.entriesByBrickId!.get(shore.id)
    const docked: WorldVoyage = { ...structuredClone(voyage), phase: 'docked', elapsedSeconds: 2 }
    const end = getWorldVoyageBricks(bricks, docked)
    expect(getVoyageFrameParts(frame)!.stationary).toBe(getVoyageFrameParts(end)!.stationary)
    expect(getWorldVoyageBricks(bricks, structuredClone(docked))).toBe(end)
    expect(end[2]).toBe(shore)
    expect(isWorldEntityGroundPointBlockedByBricks(sailor, { x: 3, z: 3.5 }, end)).toBe(false)
    expect(isWorldEntityGroundPointBlockedByBricks(sailor, { x: 13, z: 8.5 }, end)).toBe(true)
    expect(isWorldEntityGroundPointBlockedByBricks(sailor, { x: -6, z: -3 }, end)).toBe(true)
    syncThirdPersonCollider(collider, end)
    expect(collider.entriesByBrickId!.get(shore.id)).toBe(terrain)
    expect(collider.entriesByBrickId!.get(rail.id)!.box.minZ).toBe(8)
    syncThirdPersonCollider(collider, bricks)
    expect(collider.entriesByBrickId!.get(rail.id)!.box.minZ).toBe(3)
  })

  it('allows disembarkation from both corners against a rail even after manual sprinting', () => {
    const actor = start().entities[0]
    const current: WorldVoyage = { ...voyage, phase: 'sailing', elapsedSeconds: 2 }
    const frame = getWorldVoyageBricks(bricks, current)
    for (const x of [10, 18]) {
      const pose = confineToVoyageDeck({
        ...actor.transform, x, z: 8, grounded: true, vy: 0, moving: true,
      }, current, actor)
      const world: WorldState = {
        ...start(), entities: [{ ...actor, transform: pose }],
        voyage: {
          ...current, phase: 'docked', walking: 'landing',
          routes: [{ entityId: actor.id, points: [{ x: 14, z: 6.5, y: .4 }] }],
        },
      }
      const next = stepVoyageWalk(world, frame, .1)
      expect(next.entities[0].behaviorState).toBe('moving')
      expect(next.entities[0].transform.z).toBeLessThan(pose.z)
    }
  })

  it('keeps 60 Hz first-person walking on deck across 10 Hz simulation steps, even at an open jetty', () => {
    const actor = start().entities[0]
    const collider = createThirdPersonCollider(bricks)
    let pose: ThirdPersonState = { ...actor.transform, grounded: true, vy: 0, moving: false }
    let previous: WorldVoyage = { ...voyage, phase: 'sailing' }
    for (let tick = 1; tick < 20; tick++) {
      const current = { ...previous, elapsedSeconds: tick / 10 }
      const frame = getWorldVoyageBricks(bricks, current)
      syncThirdPersonCollider(collider, frame)
      for (let i = 0; i < 6; i++) {
        pose = rideVoyageFrame(pose, actor, current, previous)
        previous = current
        pose = confineToVoyageDeck(stepThirdPersonPhysics(pose, {
          forward: true, backward: false, left: false, right: false, sprint: false, jump: false,
          cameraForwardX: tick <= 4 ? 1 : 0, cameraForwardZ: tick <= 4 ? 0 : -1,
        }, collider, 1 / 60), current, actor)
        expect(pose.grounded).toBe(true)
        expect(pose.y).toBeCloseTo(.4)
        expect(isVoyagePassengerAboard(current, { ...actor, transform: pose })).toBe(true)
      }
    }
    const offset = getWorldVoyageOffset(previous)
    expect(pose.x - offset.x).toBeCloseTo(5)
    expect(pose.z - offset.z).toBeCloseTo(getWorldEntityCollisionRadius(actor))
  })
})

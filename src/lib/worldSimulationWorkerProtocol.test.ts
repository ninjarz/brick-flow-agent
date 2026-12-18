import { describe, expect, it } from 'vitest'
import { makeBrick } from './planUtils'
import { createEmptyWorldState, createWorldEntity } from './worldEntity'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { stepWorldSimulation } from './worldSimulation'
import { ingestWorldEvents } from './worldNarrative'
import {
  appendWorldSimulationBacklog,
  applyWorldSimulationPlanDelta,
  applyWorldSimulationWorldPatch,
  createWorldSimulationPlanDelta,
  createWorldSimulationWorkerInput,
  createWorldSimulationWorldPatch,
  isExpectedWorldSimulationWorkerResponse,
  isWorldSimulationSnapshotCurrent,
  worldSimulationWorkerProtocolVersion,
  type WorldSimulationWorkerResponse,
} from './worldSimulationWorkerProtocol'

describe('world simulation worker protocol', () => {
  it('bounds accumulated simulation work when a worker falls behind', () => {
    expect(appendWorldSimulationBacklog(2, 5)).toBe(3)
    expect(appendWorldSimulationBacklog(-1, 2)).toBe(2)
  })

  it('accepts only the current request for the current world', () => {
    const world = createEmptyWorldState('worker-plan')
    const response = {
      protocolVersion: worldSimulationWorkerProtocolVersion,
      requestId: 7,
      planRevision: 1,
      worldId: world.id,
      worldPatch: createWorldSimulationWorldPatch(world, world),
    } satisfies WorldSimulationWorkerResponse
    expect(isExpectedWorldSimulationWorkerResponse(response, 7, world.id, 1)).toBe(true)
    expect(isExpectedWorldSimulationWorkerResponse(response, 6, world.id, 1)).toBe(false)
    expect(isExpectedWorldSimulationWorkerResponse(response, 7, 'another-world', 1)).toBe(false)
    expect(isExpectedWorldSimulationWorkerResponse(response, 7, world.id, 2)).toBe(false)
  })

  it('reuses the acknowledged world in story mode even when the cast assigns a player role', () => {
    const player = createWorldEntity(worldEntityDefinitionById.get('knight')!, { controller: 'player' })
    const world = { ...createEmptyWorldState('linked-story'), entities: [player] }
    const acknowledged = { requestId: 17, world }
    expect(createWorldSimulationWorkerInput(world, undefined, false)).toStrictEqual({ snapshot: world })
    expect(createWorldSimulationWorkerInput(world, acknowledged, false)).toStrictEqual({ previousRequestId: 17 })
    const newer = { ...world, elapsedSeconds: 2 }
    expect(createWorldSimulationWorkerInput(newer, acknowledged, false)).toStrictEqual({ snapshot: newer })
  })

  it('sends current transform and block state during local control even with an unchanged world reference', () => {
    const player = createWorldEntity(worldEntityDefinitionById.get('knight')!, { controller: 'player' })
    const world = { ...createEmptyWorldState('controlled-story'), entities: [player] }
    const acknowledged = { requestId: 41, world }
    player.transform.x = 4
    player.combat.isBlocking = true
    const input = structuredClone(createWorldSimulationWorkerInput(world, acknowledged, true))
    expect(input).toMatchObject({ snapshot: { entities: [{ transform: { x: 4 }, combat: { isBlocking: true } }] } })
  })

  it('sends only new world events and preserves the common suffix after history is trimmed', () => {
    const events = [0, 1, 2, 3].map(timeSeconds => ({
      id: `event-${timeSeconds}`, actorId: 'actor', timeSeconds, type: 'command-complete' as const,
    }))
    const base = { ...createEmptyWorldState('worker-plan'), events: events.slice(0, 3), scenarioAssetId: 'siege' }
    const next = { ...base, elapsedSeconds: 3, events: events.slice(1) }
    const patch = structuredClone(createWorldSimulationWorldPatch(base, next))
    expect(patch.events).toEqual({ retained: 2, appended: [events[3]] })
    const applied = applyWorldSimulationWorldPatch(base, patch)
    expect(applied).toEqual(next)
    expect(applied.events[0]).toBe(base.events[1])
    expect(applied.parties).toBe(base.parties)
    expect(applied.narrative).toBe(base.narrative)
    const reset = createEmptyWorldState('worker-plan')
    expect(applyWorldSimulationWorldPatch(base, createWorldSimulationWorldPatch(base, reset))).toStrictEqual(reset)
  })

  it('patches changed actors and falls back to a full roster when order or membership changes', () => {
    const definition = worldEntityDefinitionById.get('knight')!
    const first = {
      ...createWorldEntity(definition, { id: 'first' }),
      activeCommand: { type: 'stop' as const },
    }
    const second = createWorldEntity(definition, { id: 'second' })
    const base = { ...createEmptyWorldState('worker-plan'), entities: [first, second] }
    const { activeCommand, ...idle } = first
    expect(activeCommand.type).toBe('stop')
    const next = { ...base, entities: [{ ...idle, health: 30, partyId: undefined }, second] }
    const patch = structuredClone(createWorldSimulationWorldPatch(base, next))
    expect(patch.fields.entities).toBeUndefined()
    expect(patch.entities).toStrictEqual([{ index: 0, fields: { health: 30, partyId: undefined }, removed: ['activeCommand'] }])
    const applied = applyWorldSimulationWorldPatch(base, patch)
    expect(applied).toStrictEqual(next)
    expect(applied.entities[0].mind).toBe(first.mind)
    expect(applied.entities[1]).toBe(second)
    for (const entities of [[second, first], [first]]) {
      const altered = { ...base, entities }
      const fullPatch = createWorldSimulationWorldPatch(base, altered)
      expect(fullPatch.fields.entities).toBe(entities)
      expect(applyWorldSimulationWorldPatch(base, fullPatch)).toStrictEqual(altered)
    }
  })

  it('reconstructs successive combat ticks exactly from incrementally cloned patches', () => {
    const definition = worldEntityDefinitionById.get('knight')!
    let world = {
      ...createEmptyWorldState('worker-plan'),
      entities: [
        createWorldEntity(definition, { id: 'red', factionId: 'red', transform: { z: -1 } }),
        createWorldEntity(definition, { id: 'blue', factionId: 'blue', transform: { z: 1 } }),
      ],
    }
    let reconstructed = structuredClone(world)
    for (let tick = 0; tick < 30; tick += 1) {
      const stepped = stepWorldSimulation(world, [])
      const patch = structuredClone(createWorldSimulationWorldPatch(world, stepped))
      reconstructed = applyWorldSimulationWorldPatch(reconstructed, patch)
      expect(reconstructed).toStrictEqual(stepped)
      world = stepped
    }
    expect(world.events.some(event => event.type === 'damage')).toBe(true)
  })

  it('sends new memories without resending retained history or unaffected observers', () => {
    const ids = new Set(['red', 'blue', 'spectator'])
    const event = (timeSeconds: number, actorId = 'red') => ({
      id: `memory-test-${timeSeconds}`, actorId, targetId: 'blue', timeSeconds, type: 'damage' as const, amount: 10,
    })
    const empty = createEmptyWorldState('worker-plan')
    const base = {
      ...empty,
      narrative: ingestWorldEvents(empty.narrative, [
        event(0, 'spectator'),
        ...Array.from({ length: 40 }, (_, index) => event(index + 1)),
      ], ids),
    }
    const next = { ...base, narrative: ingestWorldEvents(base.narrative, [event(41)], ids) }
    const patch = structuredClone(createWorldSimulationWorldPatch(base, next))
    expect(patch.fields).not.toHaveProperty('narrative')
    expect(patch.narrative?.memories?.changed.map(([id, value]) => [id, value.retained, value.appended.length]))
      .toEqual([['blue', 39, 1], ['red', 39, 1]])
    expect(patch.narrative?.processed).toEqual({ retained: 41, appended: ['memory-test-41'] })
    const applied = applyWorldSimulationWorldPatch(base, patch)
    expect(applied).toStrictEqual(next)
    expect(applied.narrative.memoriesByEntityId.spectator).toBe(base.narrative.memoriesByEntityId.spectator)
    expect(applyWorldSimulationWorldPatch(next, structuredClone(createWorldSimulationWorldPatch(next, empty)))).toStrictEqual(empty)
  })

  it('patches deletion-only terrain and falls back for combined edits or reordering', () => {
    const bricks = [0, 1, 2, 3].map(x => makeBrick('brick-2x4', 'gray', x, 0, 0))
    const previous = { bricks, structures: [] }
    const current = {
      bricks: [bricks[0], bricks[2]],
      structures: [{ id: 'wall', name: 'Wall', description: '', brickIds: [bricks[2].id] }],
    }
    const delta = createWorldSimulationPlanDelta(previous, current)!
    expect(delta.removedBrickIndices).toEqual([1, 3])
    expect(applyWorldSimulationPlanDelta(structuredClone(previous), structuredClone(delta))).toEqual(current)
    expect(createWorldSimulationPlanDelta(previous, { ...current, bricks: [...current.bricks].reverse() })).toBeUndefined()
    expect(createWorldSimulationPlanDelta(previous, {
      ...current, bricks: [{ ...bricks[0], pose: { ...bricks[0].pose, xStud: 8 } }, bricks[2]],
    })).toBeUndefined()
    expect(createWorldSimulationPlanDelta(current, previous)).toBeUndefined()
    const renamed = { ...current, structures: [{ ...current.structures[0], name: 'Curtain wall' }] }
    const structureDelta = createWorldSimulationPlanDelta(current, renamed)!
    expect(structureDelta.removedBrickIndices).toEqual([])
    expect(applyWorldSimulationPlanDelta(current, structureDelta).bricks).toBe(current.bricks)
    expect(applyWorldSimulationPlanDelta(current, structureDelta)).toEqual(renamed)
  })

  it('rejects a delayed step after geometry or controller options change without a world edit', () => {
    const world = createEmptyWorldState('worker-plan')
    const sent = { world, plan: { bricks: [], structures: [] }, options: { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false } }
    expect(isWorldSimulationSnapshotCurrent(sent, { ...sent, plan: { ...sent.plan } })).toBe(true)
    expect(isWorldSimulationSnapshotCurrent(sent, { ...sent, plan: { ...sent.plan, bricks: [] } })).toBe(false)
    expect(isWorldSimulationSnapshotCurrent(sent, { ...sent, plan: { ...sent.plan, structures: [] } })).toBe(false)
    expect(isWorldSimulationSnapshotCurrent(sent, { ...sent, options: { ...sent.options, enableAi: true } })).toBe(false)
  })
})

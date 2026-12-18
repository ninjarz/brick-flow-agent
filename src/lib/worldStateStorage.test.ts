import { describe, expect, it } from 'vitest'
import { createEmptyWorldState, createWorldEntity, parseStoredWorldState } from './worldEntity'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { stepWorldSimulation } from './worldSimulation'
import { resolveWorldSettings } from './worldSettings'

describe('stored world health', () => {
  const entity = createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'actor' })
  const restore = (stats: Record<string, unknown>) => parseStoredWorldState({
    ...createEmptyWorldState('plan'), entities: [{ ...entity, ...stats }],
  }, 'plan')!.entities[0]

  it('keeps authored health and the boss threshold ratio through a JSON save and reload', () => {
    const world = { ...createEmptyWorldState('plan'), entities: [{ ...entity, health: 60, maxHealth: 300 }] }
    const restored = parseStoredWorldState(JSON.parse(JSON.stringify(world)), 'plan')!.entities[0]
    expect(restored).toMatchObject({ health: 60, maxHealth: 300 })
    expect(restored.health / restored.maxHealth).toBe(0.2)
  })

  it('bounds health against the saved maximum, falling back to the template for legacy or invalid maxima', () => {
    expect(restore({ maxHealth: 12, health: 100 })).toMatchObject({ health: 12, maxHealth: 12 })
    expect(restore({ maxHealth: 300, health: -10 })).toMatchObject({ health: 0, behaviorState: 'dead' })
    expect(restore({ maxHealth: 300, health: NaN }).health).toBe(300)
    for (const maxHealth of [undefined, null, 0, -1, 0.3, 100_001, Infinity, NaN, '300']) {
      expect(restore({ maxHealth, health: 200_000 })).toMatchObject({ health: entity.maxHealth, maxHealth: entity.maxHealth })
    }
  })
})

describe('stored world event validation', () => {
  it('cleans optional text, enums, numbers and vectors before simulation consumes them', () => {
    const entity = createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'actor' })
    const restored = parseStoredWorldState({ ...createEmptyWorldState('plan'), entities: [entity], events: [{
      id: 'event', type: 'interaction', timeSeconds: 0, actorId: entity.id,
      actorName: 17, targetName: {}, commandType: { toString: 'bad' }, objectAction: false,
      amount: Infinity, origin: { x: 1e18, y: 0, z: 0 }, projectileKind: 'other',
      dialogueText: 'valid', extra: { unwanted: true },
    }] }, 'plan')!
    expect(restored.events[0]).toEqual({ id: 'event', type: 'interaction', timeSeconds: 0, actorId: 'actor', dialogueText: 'valid' })
    expect(() => stepWorldSimulation(restored, [])).not.toThrow()
  })
})

it('restores the crowd override and keeps legacy show or hide settings', () => {
  const world = { ...createEmptyWorldState('nameplate-test'), scenarioAssetId: 'scenario-odyssey-nostos' }
  const restore = (settings: Record<string, unknown>) => resolveWorldSettings(
    parseStoredWorldState(JSON.parse(JSON.stringify({ ...world, settings })), world.planId)!,
  )
  expect(restore({ showNameplates: true, showAllNameplates: true })).toMatchObject({
    showNameplates: true, showAllNameplates: true,
  })
  expect(restore({ showNameplates: false }).showNameplates).toBe(false)
  expect(restore({ showNameplates: true }).showAllNameplates).toBe(true)
  expect(restore({ showNameplates: true, showAllNameplates: false }).showAllNameplates).toBe(false)
  expect(restore({ showNameplates: true, showAllNameplates: 'false' }).showAllNameplates).toBe(true)
})

it('restores hidden actors in place without letting offstage bodies push visible actors', () => {
  const actor = (id: string) => createWorldEntity(worldEntityDefinitionById.get('knight')!, { id, transform: { x: 5, z: 2 } })
  const entities = ['ghost-a', 'living-a', 'ghost-b', 'living-b'].map(actor)
  const world = { ...createEmptyWorldState('ghosts'), entities,
    hiddenTargets: [{ kind: 'entity', id: 'ghost-a' }, { kind: 'entity', id: 'ghost-b' }, { kind: 'brick', id: 'living-b' }] }
  const restored = parseStoredWorldState(JSON.parse(JSON.stringify(world)), world.planId)!.entities
  expect(restored.map(e => e.id)).toEqual(entities.map(e => e.id))
  for (const i of [0, 1, 2]) expect(restored[i].transform).toEqual(entities[i].transform)
  // Two genuinely visible actors still separate; a same-named hidden brick
  // must not make either of them non-solid.
  expect(restored[3].transform).not.toEqual(entities[3].transform)
  const noGhosts = parseStoredWorldState({ ...world, entities: [entities[1], entities[3]], hiddenTargets: [] }, world.planId)!
  expect(restored[3].transform).toEqual(noGhosts.entities[1].transform)
  // Old saves without hiddenTargets still repair the same overlap.
  expect(parseStoredWorldState({ ...world, entities: [entities[1], entities[3]], hiddenTargets: undefined }, world.planId)!.entities)
    .toEqual(noGhosts.entities)
})

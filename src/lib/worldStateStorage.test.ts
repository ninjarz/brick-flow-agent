import { describe, expect, it } from 'vitest'
import { createEmptyWorldState, createWorldEntity, parseStoredWorldState } from './worldEntity'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { stepWorldSimulation } from './worldSimulation'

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

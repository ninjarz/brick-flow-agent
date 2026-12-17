import { describe, expect, it } from 'vitest'
import { LONG_ROAD_ID } from '../data/journeyWestTrailGuide'
import { createJourneyWestScenario, JOURNEY_WEST_ENTITY_IDS as ids } from '../data/worldScenarioJourneyWest'
import type { WorldEntity, WorldState } from '../types/world'
import { createEmptyWorldState, joinWorldParty, parseStoredWorldState } from './worldEntity'
import { applyScenarioExtensionAction } from './worldScenarioExtensions'
import { startGraphAtNode } from './worldScenarioGraphAuthoring'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from './worldScenarioRuntime'
import { stepWorldSimulation } from './worldSimulation'

// Use the real cast and dialogue transitions on level ground, independent of map edits.
const story = createJourneyWestScenario()
const actor = (id: string, x: number): WorldEntity => {
  const source = story.world.entities.find(entity => entity.id === id)!
  return { ...source, combat: { ...source.combat }, transform: { ...source.transform, x, y: 0, z: 0 } }
}
const reload = (world: WorldState) => parseStoredWorldState(JSON.parse(JSON.stringify(world)), world.planId)!
const revive = (id: string) => ({ type: 'revive', target: { kind: 'entity', id } } as const)
const step = (world: WorldState, count = 1) => {
  for (let n = 0; n < count; n++) world = stepWorldSimulation(world, [], .1)
  return world
}

describe('autonomous support during story beats', () => {
  it.each([ids.maiden, ids.oldwoman])('does not attempt to revive a fallen neutral %s', id => {
    const fallen = { ...actor(id, 2), health: 0 }
    const world = step({ ...createEmptyWorldState('ridge'), entities: [actor(ids.tang, 0), fallen] })
    expect(world.entities[0].activeCommand?.type).not.toBe('revive')
    expect(world.entities[0].speech?.message).not.toBe('revive')
  })

  it.each(['active', 'queued'])('cancels a stale %s automatic revive on reload before speech or impact', source => {
    const tang = actor(ids.tang, 0)
    const fallen = { ...actor(ids.maiden, 2), health: 0 }
    const order = { ...revive(fallen.id), autonomous: true }
    if (source === 'active') {
      tang.activeCommand = order
      tang.speech = { message: 'revive', targetName: fallen.name, expiresAtSeconds: 3 }
    } else tang.commandQueue = [order]
    tang.combat.attackTargetId = fallen.id
    const world = step(reload({ ...createEmptyWorldState('ridge'), entities: [tang, fallen] }))
    expect(world.entities[1].health).toBe(0)
    expect(world.entities[0].activeCommand?.type).not.toBe('revive')
    expect(world.entities[0].speech?.message).not.toBe('revive')
  })

  it('keeps explicit revival of a neutral available', () => {
    const tang = actor(ids.tang, 0)
    tang.commandQueue = [revive(ids.maiden)]
    const world = step({ ...createEmptyWorldState('ridge'), entities: [tang, { ...actor(ids.maiden, 2), health: 0 }] }, 25)
    expect(world.entities[1].health).toBeGreaterThan(0)
  })

  it.each(['xy-m3', 'xy-m4'])('lets the %s penalty land, survive a reload, then expire', stage => {
    const base = { ...createEmptyWorldState('ridge'), entities: [actor(ids.tang, 0), actor(ids.wukong, 2), actor(ids.bajie, -2)] }
    const main = story.scenario!
    const script = startGraphAtNode(main, stage + '-strike-say', base)!
    // A save just before the dialogue can still carry a cancelled rescue call.
    base.entities[0].speech = { message: 'revive', targetName: '村姑', expiresAtSeconds: 3 }
    let world = step(advanceWorldScenarios({ ...base, scenarios: [script] }))
    expect(world.entities[0].speech?.message).not.toBe('revive')
    world = advanceWorldScenarioDialogue(world, main.id)
    world = advanceWorldScenarioDialogue(world, main.id)
    const expected = base.entities[1].health - 30
    expect(world.entities[1].health).toBe(expected)
    world = step(reload(world), 39)
    expect(world.entities[1].health).toBe(expected)
    world = step(world, 2)
    expect(world.entities[1].health).toBeGreaterThan(expected)
  })

  it('keeps automatic revival available for a neutral party member', () => {
    const fallen = { ...actor(ids.maiden, 2), health: 0 }
    const base = { ...createEmptyWorldState('ridge'), entities: [actor(ids.tang, 0), fallen] }
    const party = joinWorldParty(base, fallen.id, ids.tang)
    expect(step(party).entities[0].activeCommand).toEqual({ ...revive(fallen.id), autonomous: true })
  })

  it('does not interrupt combat or divert a healing pulse away from an eligible ally', () => {
    const tang = actor(ids.tang, 0)
    const wukong = actor(ids.wukong, 2)
    const bajie = { ...actor(ids.bajie, -2), controller: 'player' as const }
    const enemy = { ...actor(ids.wujing, 0), factionId: 'red', controller: 'player' as const }
    enemy.transform.z = 3
    tang.activeCommand = { type: 'attack', target: { kind: 'entity', id: enemy.id }, autonomous: true }
    wukong.health = 20
    wukong.combat.deferSupportUntilSeconds = 4
    bajie.health -= 10
    const world = step({ ...createEmptyWorldState('ridge'), entities: [tang, wukong, bajie, enemy] }, 10)
    expect(world.events.some(e => e.type === 'attack' && e.actorId === tang.id)).toBe(true)
    expect(world.entities[1].health).toBe(20)
    expect(world.entities[2].health).toBeGreaterThan(bajie.health)
  })

  it('blocks queued autonomous aid for a downed protected ally, but not a scripted heal', () => {
    const tang = actor(ids.tang, 0)
    const wukong = actor(ids.wukong, 2)
    wukong.health = 1
    wukong.combat.downedUntilSeconds = 9
    wukong.combat.deferSupportUntilSeconds = 4
    tang.commandQueue = [{ ...revive(wukong.id), autonomous: true }]
    const world = step(reload({ ...createEmptyWorldState('ridge'), entities: [tang, wukong] }), 25)
    expect(world.entities[0].activeCommand?.type).not.toBe('revive')
    expect(world.entities[1].health).toBe(1)
    const healed = applyScenarioExtensionAction(world, story.scenario!, {
      type: 'set-health', mode: 'heal', entityId: wukong.id, value: 20,
    }, { id: 'story', actorId: tang.id, timeSeconds: world.elapsedSeconds, type: 'interaction' }, undefined, [])
    expect(healed.entities[1].health).toBe(21)
  })

  it('upgrades a Long Road save mid-spell without reapplying damage or restarting the timer', () => {
    const main = structuredClone(story.scenario!)
    main.assetId = LONG_ROAD_ID
    const strike = main.graph.nodes.find(node => node.id === 'xy-m3-strike-act-3')!
    if (strike.kind !== 'action' || strike.action.type !== 'set-health') throw new Error('Missing spell')
    delete strike.action.deferSupportSeconds
    const base = { ...createEmptyWorldState('ridge'), entities: [actor(ids.tang, 0), actor(ids.wukong, 2)] }
    const script = startGraphAtNode(main, strike.id, base)!
    const old = advanceWorldScenarios({ ...base, scenarios: [script] })
    expect(old.entities[1].combat.deferSupportUntilSeconds).toBeUndefined()
    expect(reload({ ...old, scenarioSource: 'file' }).entities[1].combat.deferSupportUntilSeconds).toBeUndefined()
    const restored = reload({ ...old, elapsedSeconds: 2 })
    expect(restored.entities[1].combat.deferSupportUntilSeconds).toBe(4)
    expect(restored.entities[1].health).toBe(base.entities[1].health - 30)
    expect(reload(restored).entities[1].combat.deferSupportUntilSeconds).toBe(4)
    expect(reload({ ...old, elapsedSeconds: 5 }).entities[1].combat.deferSupportUntilSeconds).toBeUndefined()
    expect(strike.action.deferSupportSeconds).toBeUndefined()
  })
})

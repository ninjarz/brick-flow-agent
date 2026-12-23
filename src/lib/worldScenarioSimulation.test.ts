import { describe, expect, it } from 'vitest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import type { WorldEntity, WorldEvent, WorldScenarioRuntime } from '../types/world'
import { createEmptyWorldState, createWorldEntity, issueWorldEntityCommand, parseStoredWorldState } from './worldEntity'
import { applyScenarioSimulationPass, getDownedWorldEntityIds, recoverDownedWorldEntities } from './worldScenarioSimulation'
import { stepWorldSimulation } from './worldSimulation'

const knight = worldEntityDefinitionById.get('knight')!
const priest = worldEntityDefinitionById.get('priest')!
const plan = { bricks: [], structures: [] }

const entity = (id: string, overrides: Partial<WorldEntity> = {}): WorldEntity => ({
  ...createWorldEntity(knight, { id, factionId: 'blue' }),
  ...overrides,
})

const scenarioWith = (overrides: Partial<WorldScenarioRuntime>): WorldScenarioRuntime => ({
  id: 'scenario',
  assetId: 'test',
  title: 'Scenario',
  description: 'Scenario',
  processedEventIds: [],
  graph: {
    nodes: [
      { id: 'start', kind: 'start' },
      { id: 'stage', kind: 'wait', title: 'Stage', description: 'Stage', cases: [{ id: 'c1', trigger: { eventType: 'health-threshold', targetId: 'hero', threshold: 0.35 } }] },
    ],
    edges: [{ id: 'e1', from: { nodeId: 'start', port: 'out' }, to: 'stage' }],
  },
  graphState: { tokens: [{ id: 'token-1', nodeId: 'stage', status: 'waiting', activatedAtSeconds: 0 }], nodeRunCounts: {}, nodeLastFiredAt: {}, joinArrivals: {}, consumedEventIds: [], nextTokenSeq: 1 },
  ...overrides,
})

describe('scenario simulation pass', () => {
  it('downs an essential entity instead of defeating it (E1, T5)', () => {
    const previous = [entity('hero', { essential: true, health: 20 }), entity('foe')]
    const entities = [
      entity('hero', { essential: true, health: 0, behaviorState: 'dead', combat: { ...previous[0].combat, lastAttackerId: 'foe' } }),
      entity('foe'),
    ]
    const events: WorldEvent[] = [{ id: 'kill', timeSeconds: 5, type: 'defeated', actorId: 'foe', targetId: 'hero' }]
    applyScenarioSimulationPass(previous, entities, events, 5, [], plan)
    expect(entities[0]).toMatchObject({ health: 1, behaviorState: 'idle', combat: { downedUntilSeconds: 13 } })
    expect(events).toEqual([{ id: 'kill-downed', timeSeconds: 5, type: 'downed', actorId: 'foe', targetId: 'hero' }])
  })

  it('leaves non-essential deaths and already-dead essentials alone', () => {
    const previous = [entity('grunt', { health: 5 }), entity('old', { essential: true, health: 0 })]
    const entities = [entity('grunt', { health: 0 }), entity('old', { essential: true, health: 0 })]
    const events: WorldEvent[] = [{ id: 'kill', timeSeconds: 1, type: 'defeated', actorId: 'x', targetId: 'grunt' }]
    applyScenarioSimulationPass(previous, entities, events, 1, [], plan)
    expect(entities.map((candidate) => candidate.health)).toEqual([0, 0])
    expect(events[0].type).toBe('defeated')
  })

  it('emits a threshold event only when the ratio falls through it (T2, S4)', () => {
    const max = knight.combat.maxHealth
    const scenarios = [scenarioWith({})]
    const above = [entity('hero', { health: max * 0.5 })]
    const below = [entity('hero', { health: max * 0.3, combat: { ...above[0].combat, lastAttackerId: 'foe' } })]
    const events: WorldEvent[] = []
    applyScenarioSimulationPass(above, below, events, 2, scenarios, plan)
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: 'health-threshold', actorId: 'foe', targetId: 'hero', threshold: 0.35 })

    const stillBelow: WorldEvent[] = []
    applyScenarioSimulationPass(below, [entity('hero', { health: max * 0.2 })], stillBelow, 3, scenarios, plan)
    expect(stillBelow).toHaveLength(0)

    const inactive: WorldEvent[] = []
    applyScenarioSimulationPass(above, below, inactive, 2, [scenarioWith({ haltedAtSeconds: 1 })], plan)
    expect(inactive).toHaveLength(0)
  })

  it('initialises area membership silently, then reports enter and exit (T1, S1)', () => {
    const scenarios = [scenarioWith({
      graph: { nodes: [{ id: 'start', kind: 'start' }], edges: [] },
      graphState: { tokens: [], nodeRunCounts: {}, nodeLastFiredAt: {}, joinArrivals: {}, consumedEventIds: [], nextTokenSeq: 0 },
      areas: [
        { id: 'yard', name: 'Yard', shape: { kind: 'box', minX: 0, maxX: 10, minZ: 0, maxZ: 10 } },
        { id: 'well', name: 'Well', shape: { kind: 'circle', x: 20, z: 0, radius: 2 } },
      ],
    })]
    const start = entity('hero', { transform: { x: 5, y: 0, z: 5, rotationRadians: 0 } })
    const first = [start]
    const firstEvents: WorldEvent[] = []
    applyScenarioSimulationPass([start], first, firstEvents, 1, scenarios, plan)
    expect(first[0].areaIds).toEqual(['yard'])
    expect(firstEvents).toEqual([])

    const moved = [{ ...first[0], transform: { ...first[0].transform, x: 20, z: 1 } }]
    const movedEvents: WorldEvent[] = []
    applyScenarioSimulationPass(first, moved, movedEvents, 2, scenarios, plan)
    expect(moved[0].areaIds).toEqual(['well'])
    expect(movedEvents.map((event) => [event.type, event.targetId])).toEqual([['area-exit', 'yard'], ['area-enter', 'well']])
  })
})

describe('downed entities', () => {
  it('lists downed essentials and stands them up at 25% health', () => {
    const max = knight.combat.maxHealth
    const downed = entity('hero', { essential: true, health: 1, combat: { ...entity('hero').combat, downedUntilSeconds: 10 } })
    const world = { ...createEmptyWorldState('downed'), entities: [downed], elapsedSeconds: 9 }
    expect([...getDownedWorldEntityIds(world)]).toEqual(['hero'])
    expect(recoverDownedWorldEntities(world)).toBe(world)
    const recovered = recoverDownedWorldEntities({ ...world, elapsedSeconds: 10 })
    expect(recovered.entities[0].health).toBe(Math.round(max * 0.25))
    expect(recovered.entities[0].combat.downedUntilSeconds).toBeUndefined()
    expect(getDownedWorldEntityIds({ ...world, elapsedSeconds: 10 }).size).toBe(0)
  })

  it('keeps downed essentials untargetable by enemies and silent on area events, while letting priests revive them early (E1, S6)', () => {
    const downedAlly = entity('ally', {
      essential: true,
      health: 1,
      transform: { x: 0, y: 0, z: 0, rotationRadians: 0 },
      combat: { ...entity('ally').combat, downedUntilSeconds: 20 },
    })
    const healer: WorldEntity = {
      ...createWorldEntity(priest, { id: 'healer', factionId: 'blue' }),
      transform: { x: 2, y: 0, z: 0, rotationRadians: -Math.PI / 2 },
    }
    const enemy = entity('foe', {
      factionId: 'red',
      transform: { x: -1.5, y: 0, z: 0, rotationRadians: Math.PI / 2 },
      activeCommand: { type: 'attack', target: { kind: 'entity', id: 'ally' } },
    })
    const areaScenario = scenarioWith({
      graph: { nodes: [{ id: 'start', kind: 'start' }], edges: [] },
      graphState: { tokens: [], nodeRunCounts: {}, nodeLastFiredAt: {}, joinArrivals: {}, consumedEventIds: [], nextTokenSeq: 0 },
      areas: [{ id: 'zone', name: 'Zone', shape: { kind: 'circle', x: 0, z: 0, radius: 4 } }],
    })

    // Step 1: enemy drops its attack on the downed essential ally, and downed ally emits no area-enter event.
    let world = {
      ...createEmptyWorldState('downed-revive'),
      elapsedSeconds: 5,
      entities: [downedAlly, enemy],
      scenarios: [areaScenario],
    }
    const afterEnemyStep = stepWorldSimulation(world, [], 0.1, [])
    expect(afterEnemyStep.entities.find((item) => item.id === 'ally')?.health).toBe(1)
    expect(afterEnemyStep.entities.find((item) => item.id === 'foe')?.activeCommand).toBeUndefined()
    expect(afterEnemyStep.events.some((event) => event.type === 'damage' && event.targetId === 'ally')).toBe(false)
    expect(afterEnemyStep.events.some((event) => event.type === 'area-enter' && event.actorId === 'ally')).toBe(false)

    // Step 2: allied priest automatically targets the downed essential ally for revive and stands them up before timer expiry (t < 20).
    world = {
      ...createEmptyWorldState('downed-revive-priest'),
      elapsedSeconds: 5,
      entities: [downedAlly, healer],
    }
    for (let step = 0; step < 30; step += 1) {
      world = stepWorldSimulation(world, [], 0.1, [])
    }
    const revived = world.entities.find((item) => item.id === 'ally')!
    expect(world.elapsedSeconds).toBeLessThan(20)
    expect(revived.health).toBeGreaterThan(1)
    expect(revived.combat.downedUntilSeconds).toBeUndefined()
    expect(world.events.some((event) => event.type === 'revive' && event.targetId === 'ally')).toBe(true)
  })
})

describe('story duel recovery', () => {
  const snapshot = () => {
    const player = entity('player', { controller: 'player', essential: true, health: 1 })
    player.combat = { ...player.combat, downedUntilSeconds: 1.1,
      interruptedDuel: { actionId: 'scenario:stage:c1', targetId: 'hero' } }
    return { ...createEmptyWorldState('duel'), paused: false, elapsedSeconds: 1,
      entities: [player, entity('hero', { factionId: 'red' })], scenarios: [scenarioWith({castEntityIds: ["player", "hero"]})] }
  }
  it('restores a still-valid duel once after a mid-downed save, not while down', () => {
    const saved = snapshot()
    const parsed = parseStoredWorldState(JSON.parse(JSON.stringify(saved)), saved.planId)!
    const asleep = stepWorldSimulation(parsed, [], .05)
    expect(asleep.entities[0].commandQueue).toHaveLength(0)
    const awake = stepWorldSimulation(asleep, [], .1)
    expect(awake.entities[0].combat.interruptedDuel).toBeUndefined()
    expect(awake.entities[0].commandQueue).toEqual([{ type: 'attack', target: { kind: 'entity', id: 'hero' } }])
  })
  it.each(['stop', 'neutral', 'inactive', 'hidden', 'reserve'])('drops an invalidated duel (%s)', reason => {
    let saved = snapshot()
    if (reason === 'stop') saved = { ...saved, entities: issueWorldEntityCommand(saved, 'player', { type: 'stop' }).world.entities }
    if (reason === 'neutral') saved.entities[1].factionId = 'neutral'
    if (reason === 'inactive') saved.scenarios[0].enabled = false
    if (reason === 'hidden') saved.hiddenTargets.push({ kind: 'entity', id: 'hero' })
    if (reason === 'reserve') saved.parties.push({ id: 'party', name: 'team', leaderId: 'hero',
      members: [{ entityId: 'player', status: 'reserve', joinedAtSeconds: 0 }] })
    const awake = stepWorldSimulation(saved, [], .2)
    expect(awake.entities[0].combat.interruptedDuel).toBeUndefined()
    expect(awake.entities[0].commandQueue.filter(c => c.type === 'attack')).toHaveLength(0)
  })
})

import { describe, expect, it } from 'vitest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import type { BuildPlan } from '../types/bricks'
import type { WorldEvent, WorldScenarioAction, WorldScenarioGraph, WorldScenarioRuntime, WorldState } from '../types/world'
import { teleportAnimationPresets } from './teleportAnimation'
import { makeBrick } from './planUtils'
import { createEmptyWorldState, createWorldEntity, joinWorldParty } from './worldEntity'
import { scenarioGraph } from './worldScenarioGraphBuilder'
import { advanceWorldScenarios, evaluateWorldScenarioConditions } from './worldScenarioRuntime'
import { getWorldScenarioObjectives } from './worldScenarioObjectives'
import { applyWorldSimulationWorldPatch, createWorldSimulationWorldPatch } from './worldSimulationWorkerProtocol'
import { createWorkspaceSerializer } from './workspaceSerialization'
import { parseStoredWorldState } from './worldStateStorage'

const knightDefinition = worldEntityDefinitionById.get('knight')!
const priestDefinition = worldEntityDefinitionById.get('priest')!

const entity = (id: string, factionId = 'blue') => createWorldEntity(knightDefinition, { id, factionId })

const scenario = (id: string, graph: WorldScenarioGraph, overrides: Partial<WorldScenarioRuntime> = {}): WorldScenarioRuntime => ({
  id,
  assetId: 'test',
  title: id,
  description: id,
  processedEventIds: [],
  graph,
  ...overrides,
})

const interaction = (id: string, targetId: string, timeSeconds = 1, actorId = 'hero'): WorldEvent => ({
  id, timeSeconds, type: 'interaction', actorId, targetId,
})

const baseWorld = (overrides: Partial<WorldState> = {}): WorldState => ({
  ...createEmptyWorldState('extensions'),
  entities: [entity('hero'), entity('friend'), entity('rival', 'neutral')],
  ...overrides,
})

const simpleWait = (id: string, targetId = id, actions: WorldScenarioAction[] = []) => {
  const g = scenarioGraph()
  const wait = g.wait(id, { go: { eventType: 'interaction', actorId: 'hero', targetId } })
  g.chain(g.start(), wait)
  if (actions.length > 0) {
    const acts = g.acts(`${id}-act`, actions)
    g.chain(g.port(wait, 'go'), acts)
  } else {
    g.link(g.port(wait, 'go'), g.outcome(`${id}-end`, 'completed'))
  }
  return g.build()
}

describe('scenario extensions v2: outcomes and campaigns', () => {
  it('locks the outcome so later outcomes do not overwrite it (R3)', () => {
    const g = scenarioGraph()
    const finale = g.wait('finale', { go: { eventType: 'interaction', actorId: 'hero', targetId: 'finale' } })
    const lockWin = g.outcome('win', 'ending-victory', { lock: true, endStoryline: false })
    const epilogue = g.wait('epilogue', { go: { eventType: 'interaction', actorId: 'hero', targetId: 'epilogue' } })
    const done = g.outcome('done', 'completed')
    g.chain(g.start(), finale)
    g.chain(g.port(finale, 'go'), lockWin, epilogue)
    g.link(g.port(epilogue, 'go'), done)

    let world = baseWorld({
      events: [interaction('e1', 'finale')],
      scenarios: [scenario('main', g.build())],
    })
    world = advanceWorldScenarios(world)
    expect(world.scenarios[0].outcomeId).toBe('ending-victory')
    expect(world.scenarios[0].outcomeLocked).toBe(true)
    world = advanceWorldScenarios({ ...world, elapsedSeconds: 2, events: [...world.events, interaction('e2', 'epilogue', 2)] })
    expect(world.scenarios[0].graphState?.ended).toBe(true)
    expect(world.scenarios[0].outcomeId).toBe('ending-victory')
  })

  it('halts unlocked storylines of the same campaign only (R8)', () => {
    const mainGraph = simpleWait('end', 'end', [{ type: 'set-outcome', outcomeId: 'campaign-failed', haltCampaign: true }])
    const world = baseWorld({
      events: [interaction('e1', 'end')],
      scenarios: [
        scenario('main', mainGraph, { campaignId: 'camp' }),
        scenario('side-open', simpleWait('side'), { campaignId: 'camp' }),
        scenario('side-locked', simpleWait('done'), {
          campaignId: 'camp',
          outcomeId: 'side-ok',
          outcomeLocked: true,
          graphState: { tokens: [], nodeRunCounts: {}, nodeLastFiredAt: {}, joinArrivals: {}, consumedEventIds: [], nextTokenSeq: 0, ended: true },
        }),
        scenario('other-campaign', simpleWait('elsewhere'), { campaignId: 'other' }),
      ],
    })
    const advanced = advanceWorldScenarios(world)
    const byId = new Map(advanced.scenarios.map((candidate) => [candidate.id, candidate]))
    expect(byId.get('main')?.outcomeId).toBe('campaign-failed')
    expect(byId.get('side-open')?.haltedAtSeconds).toBe(world.elapsedSeconds)
    expect(byId.get('side-locked')?.haltedAtSeconds).toBeUndefined()
    expect(byId.get('other-campaign')?.haltedAtSeconds).toBeUndefined()
    expect(getWorldScenarioObjectives(advanced).map(({ scenario: active }) => active.id)).toEqual(['other-campaign'])

    const later = advanceWorldScenarios({ ...advanced, elapsedSeconds: 3, events: [...advanced.events, interaction('e3', 'side', 3)] })
    expect(later.scenarios.find((candidate) => candidate.id === 'side-open')?.graphState?.nodeRunCounts.side).toBeUndefined()
  })

  it('stops a storyline with set-scenario-state and keeps halted terminal (A8)', () => {
    let world = baseWorld({
      events: [interaction('e1', 'cancel')],
      scenarios: [
        scenario('main', simpleWait('cancel', 'cancel', [{ type: 'set-scenario-state', scenarioId: 'rebellion', state: 'halted', reason: 'main finished' }])),
        scenario('rebellion', simpleWait('rise')),
      ],
    })
    world = advanceWorldScenarios(world)
    const rebellion = world.scenarios.find((candidate) => candidate.id === 'rebellion')!
    expect(rebellion.haltReason).toBe('main finished')
    const reenabled = advanceWorldScenarios({
      ...world,
      scenarios: [
        scenario('main-2', simpleWait('again', 'again', [{ type: 'set-scenario-state', scenarioId: 'rebellion', state: 'enabled' }])),
        rebellion,
      ],
      events: [interaction('e2', 'again', 2)],
    })
    expect(reenabled.scenarios.find((candidate) => candidate.id === 'rebellion')?.haltedAtSeconds).toBeDefined()
  })
})

describe('scenario extensions v2: loops and triggers', () => {
  const guardGraph = (maxRuns: number, cooldownSeconds = 0): WorldScenarioGraph => {
    const g = scenarioGraph()
    const wait = g.wait('guard', { hit: { eventType: 'interaction', actorId: 'hero', targetId: 'guard' } }, { cooldownSeconds })
    const check = g.check('check', {
      spent: [{ type: 'stage-status', scenarioId: 'guard-line', stageId: 'guard', minRuns: maxRuns }],
    })
    const spent = g.outcome('spent', 'guard-spent', { lock: true })
    g.chain(g.start(), wait)
    g.link(g.port(wait, 'hit'), check)
    g.link(g.port(check, 'spent'), spent)
    g.link(g.port(check, 'else'), wait)
    return g.build()
  }

  it('re-enters a looping wait node and counts runs (R7, C3 minRuns)', () => {
    let world = advanceWorldScenarios(baseWorld({ scenarios: [scenario('guard-line', guardGraph(4))] }))
    for (let run = 1; run <= 3; run += 1) {
      world = advanceWorldScenarios({ ...world, elapsedSeconds: run * 10, events: [...world.events, interaction(`g${run}`, 'guard', run * 10)] })
      expect(world.scenarios[0].graphState?.tokens.map((token) => token.nodeId)).toEqual(['guard'])
      expect(world.scenarios[0].graphState?.nodeRunCounts.guard).toBe(run)
      expect(world.scenarios[0].graphState?.tokens[0].activatedAtSeconds).toBe(run * 10)
    }
    world = advanceWorldScenarios({ ...world, elapsedSeconds: 40, events: [...world.events, interaction('g4', 'guard', 40)] })
    expect(world.scenarios[0].graphState?.ended).toBe(true)
    expect(world.scenarios[0].outcomeId).toBe('guard-spent')
    expect(world.scenarios[0].outcomeLocked).toBe(true)
  })

  it('ignores events during a wait node cooldown, including later', () => {
    let world = advanceWorldScenarios(baseWorld({ scenarios: [scenario('guard-line', guardGraph(4, 20))] }))
    world = advanceWorldScenarios({ ...world, elapsedSeconds: 10, events: [interaction('g1', 'guard', 10)] })
    expect(world.scenarios[0].graphState?.nodeRunCounts.guard).toBe(1)
    world = advanceWorldScenarios({ ...world, elapsedSeconds: 15, events: [...world.events, interaction('g2', 'guard', 15)] })
    expect(world.scenarios[0].graphState?.nodeRunCounts.guard).toBe(1)
    world = advanceWorldScenarios({ ...world, elapsedSeconds: 31 })
    expect(world.scenarios[0].graphState?.nodeRunCounts.guard).toBe(1)
    world = advanceWorldScenarios({ ...world, elapsedSeconds: 32, events: [...world.events, interaction('g3', 'guard', 32)] })
    expect(world.scenarios[0].graphState?.nodeRunCounts.guard).toBe(2)
  })

  it('fires a stage-timer once per activation and scopes it to its wait node (T3)', () => {
    const g1 = scenarioGraph()
    const w1 = g1.wait('wait', { tick: { eventType: 'stage-timer', delaySeconds: 20 } })
    const after = g1.wait('after', { go: { eventType: 'interaction', actorId: 'hero', targetId: 'after' } })
    g1.chain(g1.start(), w1)
    g1.link(g1.port(w1, 'tick'), after)

    const g2 = scenarioGraph()
    const w2 = g2.wait('other-wait', { tick: { eventType: 'stage-timer', delaySeconds: 30 } })
    g2.chain(g2.start(), w2)

    let world = advanceWorldScenarios(baseWorld({ scenarios: [scenario('timed', g1.build()), scenario('other', g2.build())] }))
    world = advanceWorldScenarios({ ...world, elapsedSeconds: 19 })
    expect(world.scenarios[0].graphState?.tokens.map((token) => token.nodeId)).toEqual(['wait'])
    world = advanceWorldScenarios({ ...world, elapsedSeconds: 20 })
    expect(world.scenarios[0].graphState?.tokens.map((token) => token.nodeId)).toEqual(['after'])
    expect(world.scenarios[1].graphState?.tokens.map((token) => token.nodeId)).toEqual(['other-wait'])
    expect(world.events.filter((event) => event.type === 'stage-timer')).toHaveLength(1)
  })

  it('matches alternatives with their own conditions (T4)', () => {
    const g = scenarioGraph()
    const gate = g.wait('gate', {
      pass: {
        eventType: 'interaction',
        actorId: 'hero',
        targetId: 'gate',
        alternatives: [{
          eventType: 'defeated',
          targetId: 'rival',
          conditions: { mode: 'all', conditions: [{ type: 'entity-alive', entityId: 'friend', alive: true }] },
        }],
      },
    })
    g.chain(g.start(), gate)
    g.link(g.port(gate, 'pass'), g.outcome('end', 'completed'))
    const world = baseWorld({
      scenarios: [scenario('alt', g.build())],
      events: [{ id: 'kill', timeSeconds: 1, type: 'defeated', actorId: 'hero', targetId: 'rival' }],
    })
    expect(advanceWorldScenarios(world).scenarios[0].graphState?.ended).toBe(true)
  })

  it('matches health-threshold events by threshold value', () => {
    const g = scenarioGraph()
    const rescue = g.wait('rescue', { low: { eventType: 'health-threshold', targetId: 'hero', threshold: 0.35 } })
    g.chain(g.start(), rescue)
    g.link(g.port(rescue, 'low'), g.outcome('end', 'completed'))
    const wrong = baseWorld({
      scenarios: [scenario('threshold', g.build())],
      events: [{ id: 't1', timeSeconds: 1, type: 'health-threshold', actorId: 'rival', targetId: 'hero', threshold: 0.5 }],
    })
    expect(advanceWorldScenarios(wrong).scenarios[0].graphState?.tokens.map((token) => token.nodeId)).toEqual(['rescue'])
    const right = { ...wrong, events: [{ ...wrong.events[0], id: 't2', threshold: 0.35 }] }
    expect(advanceWorldScenarios(right).scenarios[0].graphState?.ended).toBe(true)
  })
})

describe('scenario extensions v2: actions', () => {
  const runActions = (
    world: WorldState,
    actions: WorldScenarioAction[],
    plan?: Pick<BuildPlan, 'bricks' | 'structures'>,
  ) => advanceWorldScenarios({
    ...world,
    events: [...world.events, interaction('act', 'act', world.elapsedSeconds)],
    scenarios: [scenario('actions', simpleWait('act', 'act', actions))],
  }, plan ? { plan } : {})

  it('keeps the authored flight visible through same-tick staging without delaying either landing', () => {
    const flight = {
      type: 'teleport', entityId: 'hero', target: { kind: 'waypoint', id: 'point:10,0,0' },
      animation: teleportAnimationPresets.cloud,
    } as const
    const staging = {
      type: 'teleport', entityId: 'friend', target: { kind: 'waypoint', id: 'point:20,0,0' },
    } as const
    const moved = runActions(baseWorld(), [flight, staging])
    expect(moved.entities[0].transform.x).toBe(10)
    expect(moved.entities[1].transform.x).toBe(20)
    expect(moved.teleportCue).toMatchObject({ entityId: 'hero', animation: flight.animation, to: { x: 10 } })

    const legacy = runActions(baseWorld(), [{ ...flight, animation: undefined }, staging])
    expect(legacy.teleportCue?.to.x).toBe(20)
    const later = runActions(baseWorld({ elapsedSeconds: 0.05, teleportCue: moved.teleportCue }), [staging])
    expect(later.teleportCue).toMatchObject({ atSeconds: 0.05, to: { x: 20 } })
  })

  it('teleports an entity and its party, optionally suppressing area events (A1, S1)', () => {
    let world = baseWorld()
    world = joinWorldParty(world, 'friend', 'hero')
    world = {
      ...world,
      entities: world.entities.map((candidate) => ({ ...candidate, areaIds: ['old-area'], commandQueue: [{ type: 'wander' }] })),
    }
    const moved = runActions(world, [{ type: 'teleport', entityId: 'hero', target: { kind: 'waypoint', id: 'point:10,0,-4' }, includeParty: true }])
    const hero = moved.entities.find((candidate) => candidate.id === 'hero')!
    const friend = moved.entities.find((candidate) => candidate.id === 'friend')!
    expect(hero.transform).toMatchObject({ x: 10, z: -4 })
    expect(moved.teleportCue).toMatchObject({
      from: { x: world.entities[0].transform.x, y: world.entities[0].transform.y, z: world.entities[0].transform.z },
      to: { x: 10, y: hero.transform.y, z: -4 },
    })
    expect(moved.events.map(event => [event.id, event.type])).toEqual([['act', 'interaction']])
    expect(applyWorldSimulationWorldPatch(world, createWorldSimulationWorldPatch(world, moved)).teleportCue).toEqual(moved.teleportCue)
    expect(parseStoredWorldState(JSON.parse(JSON.stringify(moved)), moved.planId)).not.toHaveProperty('teleportCue')
    const plan: BuildPlan = { id: moved.planId, title: 'Test', prompt: '', bricks: [], steps: [], source: 'template-local' }
    const storage = createWorkspaceSerializer()(plan, '', moved, 1e6)
    expect(storage.value.world).not.toHaveProperty('teleportCue')
    expect(JSON.parse(storage.serialized!).world).not.toHaveProperty('teleportCue')
    expect(hero.commandQueue).toEqual([])
    expect(hero.areaIds).toEqual(['old-area'])
    expect(Math.hypot(friend.transform.x - 10, friend.transform.z + 4)).toBeCloseTo(1.6, 3)
    const rival = moved.entities.find((candidate) => candidate.id === 'rival')!
    expect(rival.transform).toEqual(world.entities.find((candidate) => candidate.id === 'rival')!.transform)

    const suppressed = runActions(world, [{ type: 'teleport', entityId: 'hero', target: { kind: 'waypoint', id: 'point:1,0,1' }, suppressAreaEvents: true }])
    expect(suppressed.entities.find((candidate) => candidate.id === 'hero')!.areaIds).toBeUndefined()
  })

  it('requests one presentation-only focus for opted-in arrivals, without changing controllers', () => {
    const world = baseWorld()
    const action = { type: 'teleport', entityId: 'hero', target: { kind: 'waypoint', id: 'point:10,0,-4' } } as const
    const staged = runActions(world, [action])
    const reached = runActions(world, [{ ...action, focusCamera: true }])
    expect(staged.cameraFocusRequest).toBeUndefined()
    expect(reached.entities).toEqual(staged.entities)
    expect(reached.cameraFocusRequest).toMatchObject({ entityId: 'hero', kind: 'arrival' })
    const patch = createWorldSimulationWorldPatch(world, reached)
    expect(applyWorldSimulationWorldPatch(world, patch).cameraFocusRequest).toEqual(reached.cameraFocusRequest)
    expect(parseStoredWorldState(JSON.parse(JSON.stringify(reached)), reached.planId)).not.toHaveProperty('cameraFocusRequest')
  })

  it('searches outward up to 6 studs for a standable teleport point, ignores hidden doors, and logs on total blockage (A1)', () => {
    const pillar = makeBrick('brick-2x2', 'gray', 9, 0, -5)
    const pillarTop = makeBrick('brick-2x2', 'gray', 9, 1.2, -5)
    const plan = {
      bricks: [pillar, pillarTop],
      structures: [{ id: 'gate', name: 'Gate', description: 'Gate', brickIds: [pillar.id, pillarTop.id] }],
    }
    const world = baseWorld({
      entities: [{ ...entity('hero'), transform: { x: 0, y: 0, z: 0, rotationRadians: 0 } }],
    })

    // Blocked at (10, -4) -> spirals outward to nearest open point within 6 studs
    const nudged = runActions(world, [
      { type: 'teleport', entityId: 'hero', target: { kind: 'waypoint', id: 'point:10,0,-4' } },
    ], plan)
    const hero = nudged.entities[0]
    expect(Math.hypot(hero.transform.x - 10, hero.transform.z + 4)).toBeGreaterThan(0)
    expect(Math.hypot(hero.transform.x - 10, hero.transform.z + 4)).toBeLessThanOrEqual(6)

    // Hidden structure no longer blocks landing directly on (10, -4)
    const unblocked = runActions({
      ...world,
      hiddenTargets: [{ kind: 'structure', id: 'gate' }],
    }, [
      { type: 'teleport', entityId: 'hero', target: { kind: 'waypoint', id: 'point:10,0,-4' } },
    ], plan)
    expect(unblocked.entities[0].transform).toMatchObject({ x: 10, z: -4 })

    // Solid 16x16 block covering the entire 6-stud search radius around (0, 0)
    // brick-2x4 footprint is 4 studs along X and 2 studs along Z
    const solidBricks = []
    for (let x = -8; x < 8; x += 4) {
      for (let z = -8; z < 8; z += 2) {
        solidBricks.push(makeBrick('brick-2x4', 'gray', x, 0, z))
        solidBricks.push(makeBrick('brick-2x4', 'gray', x, 1.2, z))
      }
    }
    const trappedStart = baseWorld({
      entities: [{ ...entity('hero'), transform: { x: 14, y: 0, z: 14, rotationRadians: 0 } }],
    })
    const failed = runActions(trappedStart, [
      { type: 'teleport', entityId: 'hero', target: { kind: 'waypoint', id: 'point:0,0,0' } },
    ], { bricks: solidBricks, structures: [] })
    expect(failed.entities[0].transform).toMatchObject({ x: 14, z: 14 })
    expect(failed.teleportCue).toBeUndefined()
    expect(failed.narrative.stories.some((story) => story.body.includes('no standable point'))).toBe(true)
  })

  it('keeps party followers inside narrow dock walls during includeParty teleport (A1)', () => {
    // Narrow north-south dock: walkable interior X in [2, 5], Z in [-5, 5], with high walls at X in [0, 2) and X in [5, 7)
    const wallBricks = []
    for (let z = -6; z < 6; z += 2) {
      for (const y of [0, 1.2, 2.4, 3.6]) {
        wallBricks.push(makeBrick('brick-2x2', 'gray', 0, y, z))
        wallBricks.push(makeBrick('brick-2x2', 'gray', 5, y, z))
      }
    }
    const floor = makeBrick('plate-4x6', 'tan', 2, 0, -3)
    const plan = { bricks: [floor, ...wallBricks], structures: [] }
    let world = baseWorld({
      entities: [
        entity('hero'),
        entity('m1'),
        entity('m2'),
        entity('m3'),
        entity('m4'),
        entity('m5'),
      ],
    })
    for (const id of ['m1', 'm2', 'm3', 'm4', 'm5']) world = joinWorldParty(world, id, 'hero')

    const landed = runActions(world, [
      { type: 'teleport', entityId: 'hero', target: { kind: 'waypoint', id: 'point:3.5,0,0' }, includeParty: true },
    ], plan)
    for (const id of ['hero', 'm1', 'm2', 'm3', 'm4', 'm5']) {
      const member = landed.entities.find((candidate) => candidate.id === id)!
      expect(member.transform.x).toBeGreaterThanOrEqual(2)
      expect(member.transform.x).toBeLessThanOrEqual(5)
    }
  })

  it('adjusts relationships with clamping and mutual writes (A2, C2)', () => {
    const world = runActions(baseWorld(), [
      { type: 'adjust-relationship', fromId: 'friend', toId: 'hero', trustDelta: 140, affinityDelta: -30, mutual: true, reason: 'test' },
    ])
    expect(world.narrative.relationshipsByEntityId.friend.hero).toMatchObject({ trust: 100, affinity: -30 })
    expect(world.narrative.relationshipsByEntityId.hero.friend).toMatchObject({ trust: 100, affinity: -30 })
    expect(evaluateWorldScenarioConditions(world, {
      mode: 'all',
      conditions: [{ type: 'relationship', fromId: 'friend', toId: 'hero', metric: 'trust', comparison: 'gte', value: 100 }],
    })).toBe(true)
  })

  it('changes definition keeping the health ratio and identity (A4, C5)', () => {
    const world = baseWorld({
      entities: [{ ...entity('hero'), health: knightDefinition.combat.maxHealth / 2, essential: true }],
    })
    const changed = runActions(world, [{ type: 'set-definition', entityId: 'hero', definitionId: 'priest' }])
    const hero = changed.entities[0]
    expect(hero.definitionId).toBe('priest')
    expect(hero.maxHealth).toBe(priestDefinition.combat.maxHealth)
    expect(hero.health).toBe(Math.round(priestDefinition.combat.maxHealth / 2))
    expect(hero.essential).toBe(true)
    expect(evaluateWorldScenarioConditions(changed, {
      mode: 'all', conditions: [{ type: 'definition', entityId: 'hero', definitionId: 'priest' }],
    })).toBe(true)
  })

  it('sets health without killing and ends a downed state early (A5, C8)', () => {
    const downed = { ...entity('hero'), health: 1, essential: true, combat: { ...entity('hero').combat, downedUntilSeconds: 50 } }
    const world = baseWorld({ entities: [downed], elapsedSeconds: 45 })
    expect(evaluateWorldScenarioConditions(world, { mode: 'all', conditions: [{ type: 'entity-downed', entityId: 'hero', downed: true }] })).toBe(true)
    const damaged = runActions(world, [{ type: 'set-health', entityId: 'hero', mode: 'damage', value: 500 }])
    expect(damaged.entities[0].health).toBe(1)
    const healed = runActions(world, [{ type: 'set-health', entityId: 'hero', mode: 'set-ratio', value: 0.7 }])
    expect(healed.entities[0].health).toBe(Math.round(healed.entities[0].maxHealth * 0.7))
    expect(healed.entities[0].combat.downedUntilSeconds).toBeUndefined()
    expect(evaluateWorldScenarioConditions(healed, { mode: 'all', conditions: [{ type: 'entity-downed', entityId: 'hero', downed: false }] })).toBe(true)
  })

  it('revokes clues and treats missing clues as a no-op (A6, S2)', () => {
    const world = runActions(baseWorld(), [
      { type: 'grant-clue', entityId: 'hero', clue: { id: 'fan', text: 'A fan', kind: 'fact', confidence: 1, tags: [] } },
      { type: 'revoke-clue', entityId: 'hero', clueId: 'fan' },
      { type: 'revoke-clue', entityId: 'hero', clueId: 'missing' },
    ])
    expect(world.narrative.cluesByEntityId.hero ?? []).toEqual([])
  })

  it('switches the player controller, updates the party leader, and emits a transient camera focus request (A7)', () => {
    let world = baseWorld({
      entities: [{ ...entity('hero'), controller: 'player' }, entity('friend')],
    })
    world = joinWorldParty(world, 'friend', 'hero')
    const switched = runActions(world, [{ type: 'set-controller', entityId: 'friend', controller: 'player', focusCamera: true }])
    expect(switched.entities.find((candidate) => candidate.id === 'friend')?.controller).toBe('player')
    expect(switched.entities.find((candidate) => candidate.id === 'hero')?.controller).toBe('rule')
    expect(switched.parties[0].leaderId).toBe('friend')
    expect(switched.cameraFocusRequest).toMatchObject({ entityId: 'friend' })

    // Propagates across worker diff patches, but is omitted from persisted storage
    const patch = createWorldSimulationWorldPatch(world, switched)
    const patched = applyWorldSimulationWorldPatch(world, patch)
    expect(patched.cameraFocusRequest).toEqual(switched.cameraFocusRequest)
    const restored = parseStoredWorldState(JSON.parse(JSON.stringify(switched)), switched.planId)!
    expect('cameraFocusRequest' in restored).toBe(false)
  })

  it('skips actions on dead entities without reviving them (S10)', () => {
    const dead = { ...entity('hero'), health: 0, behaviorState: 'dead' as const }
    const world = runActions(baseWorld({ entities: [dead] }), [
      { type: 'set-health', entityId: 'hero', mode: 'heal', value: 50 },
      { type: 'set-essential', entityId: 'hero', essential: true },
    ])
    expect(world.entities[0].health).toBe(0)
    expect(world.entities[0].essential).toBeUndefined()
  })
})

describe('scenario extensions v2: conditions and storage', () => {
  it('counts party size and living entities (C4, C7)', () => {
    let world = baseWorld({
      entities: [entity('hero'), entity('friend'), { ...entity('rival', 'red'), health: 0 }, entity('ghost', 'red')],
      hiddenTargets: [{ kind: 'entity', id: 'ghost' }],
    })
    world = joinWorldParty(world, 'friend', 'hero')
    expect(evaluateWorldScenarioConditions(world, {
      mode: 'all', conditions: [{ type: 'party-size', leaderId: 'hero', comparison: 'gte', value: 2 }],
    })).toBe(true)
    expect(evaluateWorldScenarioConditions(world, {
      mode: 'all', conditions: [{ type: 'alive-count', entityIds: ['rival', 'ghost'], comparison: 'lte', value: 0 }],
    })).toBe(true)
    expect(evaluateWorldScenarioConditions(world, {
      mode: 'all', conditions: [{ type: 'alive-count', entityIds: ['rival', 'ghost'], comparison: 'gte', value: 1, includeHidden: true }],
    })).toBe(true)
  })

  it('round-trips the new scenario, graph, trigger and entity fields', () => {
    const g = scenarioGraph()
    const w = g.wait('s1', {
      low: {
        eventType: 'health-threshold',
        targetId: 'hero',
        threshold: 0.35,
        alternatives: [{ eventType: 'stage-timer', delaySeconds: 30 }],
      },
      fall: {
        eventType: 'downed',
        targetId: 'hero',
        conditions: { mode: 'all', conditions: [{ type: 'stage-status', scenarioId: 'stored', stageId: 's1', minRuns: 2 }] },
      },
    }, { cooldownSeconds: 5 })
    const tp = g.act('tp', { type: 'teleport', entityId: 'hero', target: { kind: 'waypoint', id: 'point:1,0,2' }, suppressAreaEvents: true, delaySeconds: 1 })
    const rel = g.act('rel', { type: 'adjust-relationship', fromId: 'friend', toId: 'hero', trustDelta: 5, reason: 'r' })
    const end = g.outcome('end', 'end', { haltCampaign: true })
    g.chain(g.start(), w)
    g.chain(g.port(w, 'low'), tp, end)
    g.chain(g.port(w, 'fall'), rel, end)

    const world = baseWorld({
      entities: [{ ...entity('hero'), essential: true, areaIds: ['a1'] }, entity('friend')],
      scenarios: [scenario('stored', g.build(), {
        campaignId: 'camp',
        outcomeLocked: true,
        outcomeId: 'end',
        haltedAtSeconds: 9,
        haltReason: 'stop',
        areas: [{ id: 'a1', name: 'Area', shape: { kind: 'circle', x: 1, z: 2, radius: 3 } }],
        graphState: {
          tokens: [{ id: 'token-1', nodeId: 's1', status: 'waiting', activatedAtSeconds: 4 }],
          nodeRunCounts: { s1: 2 },
          nodeLastFiredAt: { s1: 4 },
          joinArrivals: {},
          consumedEventIds: [],
          nextTokenSeq: 1,
        },
      })],
    })
    const restored = parseStoredWorldState(JSON.parse(JSON.stringify(world)), world.planId)!
    expect(restored.entities[0]).toMatchObject({ essential: true, areaIds: ['a1'] })
    const restoredScenario = restored.scenarios[0]
    expect(restoredScenario).toMatchObject({ campaignId: 'camp', outcomeLocked: true, haltedAtSeconds: 9, haltReason: 'stop' })
    expect(restoredScenario.areas).toEqual(world.scenarios[0].areas)
    expect(restoredScenario.graph).toEqual(world.scenarios[0].graph)
    expect(restoredScenario.graphState).toEqual(world.scenarios[0].graphState)
  })
})

import { describe, expect, it } from 'vitest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import type { WorldEvent, WorldScenarioGraph, WorldScenarioRuntime, WorldState } from '../types/world'
import { createEmptyWorldState, createWorldEntity, joinWorldParty, parseStoredWorldState } from './worldEntity'
import { graphActiveDialogue, graphHasDialogueToken, graphPendingAi } from './worldScenarioGraph'
import { scenarioGraph } from './worldScenarioGraphBuilder'
import { advanceWorldScenarios, evaluateWorldScenarioConditions, resolveWorldScenarioAi } from './worldScenarioRuntime'
import { getWorldScenarioObjectives } from './worldScenarioObjectives'

const commandEvent = (id: string, actorId: string, targetId: string): WorldEvent => ({
  id,
  timeSeconds: 1,
  type: 'command-issued',
  actorId,
  targetId,
  commandType: 'interact',
  commandSource: 'player',
})

const flow = (id: string, graph: WorldScenarioGraph, extra: Partial<WorldScenarioRuntime> = {}): WorldScenarioRuntime => ({
  id, assetId: 'authored', title: id, description: id, processedEventIds: [], graph, ...extra,
})

it('latches a rendezvous, cancels on exit, and rechecks readiness while the dialogue lane is busy', () => {
  const definition = worldEntityDefinitionById.get('knight')!
  const guide = createWorldEntity(definition, { id: 'guide', transform: { x: 20, z: 0 } })
  const player = createWorldEntity(definition, { id: 'player', transform: { x: 0, z: 0 } })
  const inside = { type: 'in-area', entityId: guide.id, areaId: 'ridge' } as const
  const g = scenarioGraph()
  const wait = g.wait('ridge', { entered: {
    eventType: 'area-enter', actorId: guide.id, targetId: 'ridge',
    readyWhen: { mode: 'all', conditions: [inside, { ...inside, entityId: player.id }, {
      type: 'near-entity', entityId: guide.id, targetId: player.id, maxDistanceStuds: 8,
    }] },
    cancelWhen: { mode: 'all', negate: true, conditions: [inside] },
  } })
  g.chain(g.start(), wait)
  g.chain(g.port(wait, 'entered'), g.say('meet', [[guide.id, 'Ready to go.', 5]]), g.outcome('done', 'done'))
  const busy = scenarioGraph()
  busy.chain(busy.start(), busy.say('busy', [[player.id, 'Other dialogue.', 10]]), busy.outcome('end', 'end'))
  let world = advanceWorldScenarios({
    ...createEmptyWorldState('plan'), entities: [guide, player],
    scenarios: [flow('rendezvous', g.build(), {
      areas: [{ id: 'ridge', name: 'Ridge', shape: { kind: 'box', minX: 10, maxX: 50, minZ: -10, maxZ: 10 } }],
    }), flow('busy', busy.build(), { priority: 10 })],
  })
  const entry = (id: string, timeSeconds: number): WorldEvent => ({ id, timeSeconds, type: 'area-enter', targetId: 'ridge', actorId: guide.id })
  const move = (elapsedSeconds: number, guideX: number, playerX: number, event?: WorldEvent) => {
    const xById: Record<string, number> = { [guide.id]: guideX, [player.id]: playerX }
    world = advanceWorldScenarios({
      ...world, elapsedSeconds, events: event ? [...world.events, event] : world.events,
      entities: world.entities.map(entity => {
        const x = xById[entity.id]
        return { ...entity, areaIds: x >= 10 && x <= 50 ? ['ridge'] : [], transform: { ...entity.transform, x } }
      }),
    })
  }
  const token = () => world.scenarios[0].graphState?.tokens[0]
  move(1, 20, 2, entry('first', 1))
  expect(token()).toMatchObject({ status: 'waiting', queuedCaseId: 'entered', triggerEventId: 'first' })
  world = parseStoredWorldState(JSON.parse(JSON.stringify(world)), world.planId)!
  move(2, 20, 24)
  expect(token()).toMatchObject({ status: 'queued', queuedCaseId: 'entered' })
  move(3, 0, 3)
  expect(token()?.queuedCaseId).toBeUndefined()
  move(4, 20, 24, entry('second', 4))
  expect(token()).toMatchObject({ status: 'queued', triggerEventId: 'second' })
  move(11, 20, 40)
  expect(graphHasDialogueToken(world.scenarios[0])).toBe(false)
  expect(token()).toMatchObject({ status: 'waiting', triggerEventId: 'second' })
  move(12, 20, 24)
  expect(token()?.triggerEventId).toBe('second')
  expect(graphActiveDialogue(world, world.scenarios[0])?.stageId).toBe('meet')
  expect(world.scenarios[0].graphState?.nodeRunCounts.ridge).toBe(1)
})

const talkAndSay = (id: string, targetId: string, lineText = id, durationSeconds = 2) => {
  const g = scenarioGraph()
  const w = g.wait('talk', { go: { eventType: 'interaction', actorId: 'hero', targetId } }, { title: 'Talk', description: 'Talk' })
  const s = g.say('say', [{ id: `${id}-line`, speakerId: targetId, text: lineText, durationSeconds }])
  g.chain(g.start(), w)
  g.chain(g.port(w, 'go'), s, g.outcome('done', 'completed'))
  return g.build()
}

describe('world scenario runtime', () => {
  it.each(['absent', 'missing', 'hidden', 'dead', 'self'] as const)(
    'faces the next visible speaker when an explicit listener is %s',
    (variant) => {
      const definition = worldEntityDefinitionById.get('knight')!
      const speaker = createWorldEntity(definition, { id: 'speaker', transform: { x: 0, z: 0 } })
      const next = createWorldEntity(definition, { id: 'next', transform: { x: 6, z: 0 } })
      const listener = {
        ...createWorldEntity(definition, { id: 'listener', transform: { x: 0, z: -6 } }),
        health: variant === 'dead' ? 0 : definition.combat.maxHealth,
      }
      const listenerId = variant === 'absent' ? undefined
        : variant === 'missing' ? 'missing' : variant === 'self' ? speaker.id : listener.id
      const g = scenarioGraph()
      g.chain(g.start(), g.say('line', [
        [speaker.id, 'First line.', { listenerId }],
        [next.id, 'The reply.'],
      ]))
      const world = advanceWorldScenarios({
        ...createEmptyWorldState('dialogue-address'),
        entities: [speaker, next, listener],
        scenarios: [flow('dialogue-address', g.build())],
        hiddenTargets: variant === 'hidden' ? [{ kind: 'entity', id: listener.id }] : [],
      })
      expect(world.entities.find(({ id }) => id === speaker.id)?.transform.rotationRadians).toBeCloseTo(Math.PI / 2)
      expect(world.entities.find(({ id }) => id === listener.id)).toBe(listener)
    },
  )

  it('evaluates composable world conditions with all, any, and negation', () => {
    const definition = worldEntityDefinitionById.get('knight')!
    const leader = createWorldEntity(definition, { id: 'condition-leader', factionId: 'blue' })
    const companion = {
      ...createWorldEntity(definition, { id: 'condition-companion', factionId: 'blue' }),
      health: 30,
    }
    let world: WorldState = {
      ...createEmptyWorldState('conditions'),
      entities: [leader, companion],
      hiddenTargets: [{ kind: 'structure' as const, id: 'secret-door' }],
      narrative: {
        ...createEmptyWorldState('conditions').narrative,
        relationshipsByEntityId: {
          [leader.id]: {
            [companion.id]: {
              targetEntityId: companion.id,
              affinity: 55,
              encounters: 3,
              lastEventType: 'interaction' as const,
              updatedAtSeconds: 1,
            },
          },
        },
      },
    }
    world = joinWorldParty(world, companion.id, leader.id)
    expect(evaluateWorldScenarioConditions(world, {
      mode: 'all',
      conditions: [
        { type: 'affinity', actorId: leader.id, targetId: companion.id, comparison: 'gte', value: 45 },
        { type: 'health-ratio', entityId: companion.id, comparison: 'lte', value: 0.5 },
        { type: 'party-member', entityId: companion.id, leaderId: leader.id, status: 'active' },
        { type: 'visibility', target: { kind: 'structure', id: 'secret-door' }, visible: false },
        { type: 'entity-alive', entityId: companion.id, alive: true },
      ],
    })).toBe(true)
    expect(evaluateWorldScenarioConditions(world, {
      mode: 'any',
      negate: true,
      conditions: [
        { type: 'faction', entityId: companion.id, factionId: 'red' },
        { type: 'entity-alive', entityId: companion.id, alive: false },
      ],
    })).toBe(true)
  })

  it('keeps multiple story flows active and advances them independently', () => {
    const makeWait = (nodeId: string, targetId: string) => {
      const g = scenarioGraph()
      const w = g.wait(nodeId, { go: { eventType: 'interaction', actorId: 'hero', targetId } }, { title: nodeId, description: nodeId })
      g.chain(g.start(), w)
      g.link(g.port(w, 'go'), g.outcome('done', 'completed'))
      return g.build()
    }
    const first = flow('first-flow', makeWait('first-node', 'first-target'))
    const second = flow('second-flow', makeWait('second-node', 'second-target'))
    const world = { ...createEmptyWorldState('parallel'), scenarios: [first, second] }
    expect(getWorldScenarioObjectives(world).map(({ scenario }) => scenario.id)).toEqual(['first-flow', 'second-flow'])

    const advanced = advanceWorldScenarios({
      ...world,
      events: [{ id: 'second-event', timeSeconds: 1, type: 'interaction', actorId: 'hero', targetId: 'second-target' }],
    })
    expect(advanced.scenarios[0].graphState?.ended).toBeUndefined()
    expect(advanced.scenarios[1].graphState?.ended).toBe(true)
  })

  it('keeps draft or paused flows from consuming world events', () => {
    const g = scenarioGraph()
    const w = g.wait('wait', { go: { eventType: 'interaction', actorId: 'hero', targetId: 'target' } })
    g.chain(g.start(), w)
    const scenario = flow('draft-flow', g.build(), { enabled: false })
    const world = {
      ...createEmptyWorldState('draft'),
      scenarios: [scenario],
      events: [{ id: 'event', timeSeconds: 1, type: 'interaction' as const, actorId: 'hero', targetId: 'target' }],
    }
    expect(advanceWorldScenarios(world)).toBe(world)
    expect(getWorldScenarioObjectives(world)).toEqual([])
  })

  it('advances one wait node once and applies its actions', () => {
    const knight = createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'knight', factionId: 'blue' })
    const stranger = createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'stranger', factionId: 'neutral' })
    const g = scenarioGraph()
    const confront = g.wait('confront', { go: { eventType: 'command-issued', actorId: knight.id, targetId: stranger.id, commandType: 'interact' } })
    const acts = g.acts('act', [
      { type: 'set-faction', entityId: stranger.id, factionId: 'red' },
      { type: 'issue-command', entityId: stranger.id, command: { type: 'attack', target: { kind: 'entity', id: knight.id } } },
      { type: 'add-story', title: 'A fight begins', body: 'The stranger draws a sword.', characterIds: [knight.id, stranger.id] },
    ])
    g.chain(g.start(), confront)
    g.chain(g.port(confront, 'go'), acts, g.outcome('done', 'completed'))
    const world = {
      ...createEmptyWorldState('plan'),
      entities: [knight, stranger],
      events: [commandEvent('event-1', knight.id, stranger.id)],
      scenarios: [flow('runtime', g.build())],
    }

    const advanced = advanceWorldScenarios(world)
    expect(advanced.scenarios[0].graphState?.ended).toBe(true)
    expect(advanced.scenarios[0].graphState?.consumedEventIds).toEqual(['event-1'])
    expect(advanced.entities.find((entity) => entity.id === stranger.id)?.factionId).toBe('red')
    expect(advanced.entities.find((entity) => entity.id === stranger.id)?.commandQueue[0]).toEqual({
      type: 'attack', target: { kind: 'entity', id: knight.id },
    })
    expect(advanced.narrative.stories.at(-1)?.title).toBe('A fight begins')
    expect(advanceWorldScenarios(advanced)).toBe(advanced)
  })

  it('does not reuse an event that happened before the next wait node unlocked', () => {
    const actor = createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'actor' })
    const firstTarget = createWorldEntity(worldEntityDefinitionById.get('archer')!, { id: 'first-target' })
    const secondTarget = createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'second-target' })
    const g = scenarioGraph()
    const first = g.wait('first', { go: { eventType: 'interaction', actorId: actor.id, targetId: firstTarget.id } })
    const second = g.wait('second', { go: { eventType: 'interaction', actorId: actor.id, targetId: secondTarget.id } })
    g.chain(g.start(), first)
    g.link(g.port(first, 'go'), second)
    g.link(g.port(second, 'go'), g.outcome('done', 'completed'))

    const world = {
      ...createEmptyWorldState('plan'),
      entities: [actor, firstTarget, secondTarget],
      events: [
        { id: 'too-early', timeSeconds: 1, type: 'interaction' as const, actorId: actor.id, targetId: secondTarget.id },
        { id: 'first-done', timeSeconds: 2, type: 'interaction' as const, actorId: actor.id, targetId: firstTarget.id },
      ],
      scenarios: [flow('ordered-runtime', g.build())],
    }

    const firstAdvance = advanceWorldScenarios(world)
    expect(firstAdvance.scenarios[0].graphState?.tokens.map((token) => token.nodeId)).toEqual(['second'])
    expect(advanceWorldScenarios(firstAdvance)).toBe(firstAdvance)

    const secondAdvance = advanceWorldScenarios({
      ...firstAdvance,
      events: [...firstAdvance.events, {
        id: 'second-done', timeSeconds: 3, type: 'interaction', actorId: actor.id, targetId: secondTarget.id,
      }],
    })
    expect(secondAdvance.scenarios[0].graphState?.ended).toBe(true)
  })

  it('plays readable dialogue before applying hostile actions', () => {
    const knight = createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'knight', factionId: 'blue' })
    const stranger = createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'stranger', factionId: 'neutral' })
    const g = scenarioGraph()
    const talk = g.wait('talk', { go: { eventType: 'interaction', actorId: knight.id, targetId: stranger.id } })
    const say = g.say('say', [
      { id: 'line-1', speakerId: knight.id, text: 'Explain yourself.', durationSeconds: 3 },
      { id: 'line-2', speakerId: stranger.id, text: 'Then fight me.', durationSeconds: 4 },
    ])
    const acts = g.acts('act', [
      { type: 'set-faction', entityId: stranger.id, factionId: 'red' },
      { type: 'issue-command', entityId: stranger.id, command: { type: 'attack', target: { kind: 'entity', id: knight.id } } },
    ])
    g.chain(g.start(), talk)
    g.chain(g.port(talk, 'go'), say, acts, g.outcome('done', 'completed'))

    let world = advanceWorldScenarios({
      ...createEmptyWorldState('plan'), elapsedSeconds: 10, entities: [knight, stranger], scenarios: [flow('dialogue-runtime', g.build())],
      events: [{ id: 'talk-event', timeSeconds: 10, type: 'interaction', actorId: knight.id, targetId: stranger.id }],
    })
    expect(graphHasDialogueToken(world.scenarios[0])).toBe(true)
    expect(world.entities[0].speech?.text).toBe('Explain yourself.')
    expect(world.entities[1].factionId).toBe('neutral')

    world = advanceWorldScenarios({ ...world, elapsedSeconds: 13 })
    expect(world.entities[1].speech?.text).toBe('Then fight me.')
    expect(world.entities[1].factionId).toBe('neutral')

    world = advanceWorldScenarios({ ...world, elapsedSeconds: 17 })
    expect(world.scenarios[0].graphState?.ended).toBe(true)
    expect(world.narrative.stories.at(-1)?.blocks).toEqual([
      { type: 'dialogue', speakerId: knight.id, text: 'Explain yourself.' },
      { type: 'dialogue', speakerId: stranger.id, text: 'Then fight me.' },
    ])
    expect(world.entities[1].factionId).toBe('red')
    expect(world.entities[1].commandQueue[0]?.type).toBe('attack')
  })

  it('plays delayed scene actions in order before completing the flow', () => {
    const actor = createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'actor', factionId: 'blue' })
    const envoy = createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'envoy', factionId: 'red' })
    const g = scenarioGraph()
    const retreat = g.wait('retreat', { fall: { eventType: 'defeated', targetId: actor.id } })
    const say = g.say('say', [{ id: 'truce', speakerId: envoy.id, text: 'We withdraw.', durationSeconds: 1 }])
    const acts = g.acts('act', [
      { type: 'set-faction', entityId: envoy.id, factionId: 'neutral' },
      { type: 'add-story', title: 'A brief truce', body: 'The envoy backs away.' },
      { type: 'set-visibility', target: { kind: 'entity', id: envoy.id }, visible: false, delaySeconds: 2.5 },
    ])
    g.chain(g.start(), retreat)
    g.chain(g.port(retreat, 'fall'), say, acts, g.outcome('done', 'completed'))

    let world = advanceWorldScenarios({
      ...createEmptyWorldState('timeline'),
      elapsedSeconds: 10,
      entities: [actor, envoy],
      scenarios: [flow('timeline-runtime', g.build())],
      events: [{ id: 'defeat', timeSeconds: 10, type: 'defeated', actorId: envoy.id, targetId: actor.id }],
    })
    expect(graphActiveDialogue(world, world.scenarios[0])?.stageId).toBe('say')

    world = advanceWorldScenarios({ ...world, elapsedSeconds: 11 })
    expect(world.scenarios[0].graphState?.tokens[0].status).toBe('delay')
    expect(world.entities[1].factionId).toBe('neutral')
    expect(world.narrative.stories.at(-1)?.title).toBe('A brief truce')
    expect(world.hiddenTargets).not.toContainEqual({ kind: 'entity', id: envoy.id })

    world = advanceWorldScenarios({ ...world, elapsedSeconds: 13.4 })
    expect(world.scenarios[0].graphState?.ended).toBeUndefined()
    expect(world.hiddenTargets).not.toContainEqual({ kind: 'entity', id: envoy.id })

    world = advanceWorldScenarios({ ...world, elapsedSeconds: 13.5 })
    expect(world.scenarios[0].graphState?.ended).toBe(true)
    expect(world.hiddenTargets).toContainEqual({ kind: 'entity', id: envoy.id })
  })

  it('defers a new scenario transition while another narrative lane is playing', () => {
    const pending = {
      ...createEmptyWorldState('deferred'),
      entities: [{ ...createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'guide' }) }],
      scenarios: [flow('deferred-runtime', talkAndSay('deferred', 'guide', 'Follow me.'))],
      events: [{ id: 'talk-event', timeSeconds: 1, type: 'interaction' as const, actorId: 'hero', targetId: 'guide' }],
    }

    const deferred = advanceWorldScenarios(pending, { allowNewStages: false })
    expect(graphHasDialogueToken(deferred.scenarios[0])).toBe(false)
    expect(deferred.scenarios[0].graphState?.consumedEventIds ?? []).toEqual([])

    const started = advanceWorldScenarios(deferred)
    expect(graphActiveDialogue(started, started.scenarios[0])?.eventId).toBe('talk-event')
  })

  it('lets only one flow claim a shared event and requires a fresh event for another flow', () => {
    const world = {
      ...createEmptyWorldState('serial-dialogue'),
      entities: [createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'guide' })],
      scenarios: [
        flow('first', talkAndSay('first', 'guide'), { mutexGroup: 'shared-conversation' }),
        flow('second', talkAndSay('second', 'guide'), { mutexGroup: 'shared-conversation' }),
      ],
      events: [{ id: 'shared-event', timeSeconds: 1, type: 'interaction' as const, actorId: 'hero', targetId: 'guide' }],
    }

    const started = advanceWorldScenarios(world)
    expect(started.scenarios.map((scenario) => graphHasDialogueToken(scenario))).toEqual([true, false])
    expect(started.scenarios[1].graphState?.consumedEventIds ?? []).toEqual([])

    const firstFinished = advanceWorldScenarios({ ...started, elapsedSeconds: 2 })
    expect(graphHasDialogueToken(firstFinished.scenarios[0])).toBe(false)
    expect(advanceWorldScenarios(firstFinished)).toBe(firstFinished)

    const secondStarted = advanceWorldScenarios({
      ...firstFinished,
      events: [...firstFinished.events, {
        id: 'fresh-event', timeSeconds: 3, type: 'interaction', actorId: 'hero', targetId: 'guide',
      }],
    })
    expect(graphActiveDialogue(secondStarted, secondStarted.scenarios[1])?.eventId).toBe('fresh-event')
    expect(secondStarted.scenarios[0].claimedEventIds).toEqual(['shared-event'])
    expect(secondStarted.scenarios[1].claimedEventIds).toEqual(['fresh-event'])
  })

  it('prioritizes independent flows and queues the lower priority dialogue without losing its event', () => {
    const world = {
      ...createEmptyWorldState('priority-dialogue'),
      entities: [createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'guide' })],
      scenarios: [
        flow('low', talkAndSay('low', 'guide'), { priority: 10, mutexGroup: 'optional' }),
        flow('high', talkAndSay('high', 'guide'), { priority: 90, mutexGroup: 'main' }),
      ],
      events: [{ id: 'shared-event', timeSeconds: 1, type: 'interaction' as const, actorId: 'hero', targetId: 'guide' }],
    }

    const started = advanceWorldScenarios(world)
    expect(graphActiveDialogue(started, started.scenarios[1])?.eventId).toBe('shared-event')
    expect(started.scenarios[0].graphState?.tokens[0]).toMatchObject({ status: 'queued', triggerEventId: 'shared-event' })

    const highFinished = advanceWorldScenarios({ ...started, elapsedSeconds: 2 })
    expect(highFinished.scenarios[1].outcomeId).toBe('completed')

    const lowStarted = advanceWorldScenarios(highFinished)
    expect(graphActiveDialogue(lowStarted, lowStarted.scenarios[0])?.eventId).toBe('shared-event')
  })

  it('plays an older queued flow before a newly triggered higher-priority flow', () => {
    const queued = flow('queued', talkAndSay('queued', 'guide'), {
      priority: 1,
      graphState: {
        tokens: [{ id: 't1', nodeId: 'say', status: 'queued', activatedAtSeconds: 2, queuedAtSeconds: 2, triggerEventId: 'queued-event' }],
        nodeRunCounts: { talk: 1 }, nodeLastFiredAt: { talk: 1 }, joinArrivals: {}, consumedEventIds: ['queued-event'], nextTokenSeq: 1,
      },
    })
    const fresh = flow('fresh-high', talkAndSay('fresh-high', 'envoy'), { priority: 100 })
    const world = {
      ...createEmptyWorldState('fair-dialogue'),
      elapsedSeconds: 5,
      entities: [
        createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'guide' }),
        createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'envoy' }),
      ],
      scenarios: [fresh, queued],
      events: [
        { id: 'queued-event', timeSeconds: 1, type: 'interaction' as const, actorId: 'hero', targetId: 'guide' },
        { id: 'fresh-event', timeSeconds: 5, type: 'interaction' as const, actorId: 'hero', targetId: 'envoy' },
      ],
    }

    const advanced = advanceWorldScenarios(world)
    expect(graphActiveDialogue(advanced, advanced.scenarios[1])?.eventId).toBe('queued-event')
    expect(advanced.scenarios[0].graphState?.tokens[0]).toMatchObject({ status: 'queued', triggerEventId: 'fresh-event' })
  })

  it('resolves a persisted pending AI node through its authored fallback when AI is disabled', () => {
    const g = scenarioGraph()
    const choice = g.say('choice', [], {
      ai: { mode: 'choice', instruction: 'Choose a branch.' },
      choices: [{ id: 'safe', label: 'Safe fallback' }],
      fallbackChoiceId: 'safe',
    })
    g.chain(g.start(), choice)
    g.link(g.port(choice, 'safe'), g.outcome('done', 'safe'))

    const scenario = flow('pending-offline', g.build(), {
      processedEventIds: ['event'],
      claimedEventIds: ['event'],
      graphState: {
        tokens: [{ id: 't1', nodeId: 'choice', status: 'ai', activatedAtSeconds: 1, triggerEventId: 'event', requestedAtSeconds: 1 }],
        nodeRunCounts: {}, nodeLastFiredAt: {}, joinArrivals: {}, consumedEventIds: ['event'], nextTokenSeq: 1,
      },
    })
    const world = {
      ...createEmptyWorldState('pending-offline'),
      scenarios: [scenario],
      events: [{ id: 'event', timeSeconds: 1, type: 'interaction' as const, actorId: 'hero' }],
    }

    const resolved = advanceWorldScenarios(world, { enableAi: false })
    expect(graphPendingAi(resolved.scenarios[0])).toBeUndefined()
    expect(resolved.scenarios[0].outcomeId).toBe('safe')
    expect(resolved.scenarios[0].graphState?.ended).toBe(true)
  })

  it('pauses an AI dialogue node until a validated resolution arrives', () => {
    const guide = createWorldEntity(worldEntityDefinitionById.get('archer')!, { id: 'guide', name: '艾琳' })
    const g = scenarioGraph()
    const w = g.wait('talk', { go: { eventType: 'interaction', actorId: 'hero', targetId: guide.id } })
    const say = g.say('say', [{ id: 'fallback', speakerId: guide.id, text: '先沿旧路调查。', durationSeconds: 2 }], {
      ai: { mode: 'dialogue', instruction: 'Reveal one clue without inventing a new location.', speakerIds: [guide.id], maxDialogueLines: 2 },
    })
    g.chain(g.start(), w)
    g.chain(g.port(w, 'go'), say, g.outcome('done', 'completed'))
    const scenario = flow('ai-dialogue', g.build(), { castEntityIds: [guide.id] })
    const world = {
      ...createEmptyWorldState('ai-dialogue'),
      entities: [guide],
      scenarios: [scenario],
      events: [{ id: 'talk-event', timeSeconds: 1, type: 'interaction' as const, actorId: 'hero', targetId: guide.id }],
    }

    const pending = advanceWorldScenarios(world, { enableAi: true })
    expect(graphPendingAi(pending.scenarios[0])?.stageId).toBe('say')
    expect(graphActiveDialogue(pending, pending.scenarios[0])).toBeUndefined()

    const resolved = resolveWorldScenarioAi(pending, scenario.id, {
      dialogue: [
        { speakerId: guide.id, text: '断箭上的灰白石粉来自旧采石场。' },
        { speakerId: 'invented', text: 'This speaker is not allowed.' },
      ],
    })
    expect(graphPendingAi(resolved.scenarios[0])).toBeUndefined()
    expect(graphActiveDialogue(resolved, resolved.scenarios[0])?.source).toBe('ai')
    expect(graphActiveDialogue(resolved, resolved.scenarios[0])?.generatedDialogue).toHaveLength(1)
    expect(resolved.entities[0].speech?.text).toContain('旧采石场')
  })

  it('lets AI choose only among authored choices and falls back deterministically', () => {
    const makeChoice = () => {
      const g = scenarioGraph()
      const w = g.wait('meet', { go: { eventType: 'interaction', actorId: 'hero', targetId: 'stranger' } })
      const choice = g.say('choice', [], {
        ai: { mode: 'choice', instruction: 'Choose whether the stranger cooperates.' },
        choices: [
          { id: 'cooperate', label: 'Cooperate', aiGuidance: 'Choose when trust is high.' },
          { id: 'refuse', label: 'Refuse', aiGuidance: 'Choose when trust is low.' },
        ],
        fallbackChoiceId: 'refuse',
      })
      const ending = g.wait('ending', { go: { eventType: 'interaction' } })
      g.chain(g.start(), w)
      g.link(g.port(w, 'go'), choice)
      g.link(g.port(choice, 'cooperate'), ending)
      g.link(g.port(choice, 'refuse'), g.outcome('refuse-end', 'refuse'))
      return g.build()
    }
    const scenario = flow('ai-choice', makeChoice())
    const pending = advanceWorldScenarios({
      ...createEmptyWorldState('ai-choice'),
      scenarios: [scenario],
      events: [{ id: 'choice-event', timeSeconds: 1, type: 'interaction' as const, actorId: 'hero', targetId: 'stranger' }],
    }, { enableAi: true })

    const resolved = resolveWorldScenarioAi(pending, scenario.id, { branchId: 'invented' })
    expect(resolved.scenarios[0].outcomeId).toBe('refuse')
    expect(resolved.scenarios[0].graphState?.ended).toBe(true)

    const offline = advanceWorldScenarios({
      ...createEmptyWorldState('offline-ai-choice'),
      scenarios: [flow('offline-ai-choice', makeChoice())],
      events: [{ id: 'choice-event', timeSeconds: 1, type: 'interaction', actorId: 'hero', targetId: 'stranger' }],
    })
    expect(offline.scenarios[0].outcomeId).toBe('refuse')
    expect(graphPendingAi(offline.scenarios[0])).toBeUndefined()
  })

  it('takes a matching failure case without reaching the victory wait node', () => {
    const hero = createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'hero', factionId: 'blue' })
    const enemy = createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'enemy', factionId: 'red' })
    const g = scenarioGraph()
    const battle = g.wait('battle', {
      win: { eventType: 'defeated', targetId: enemy.id },
      retreat: { eventType: 'defeated', targetId: hero.id },
    })
    const peace = g.act('peace', { type: 'set-faction', entityId: enemy.id, factionId: 'neutral' })
    const victory = g.wait('victory', { go: { eventType: 'interaction' } })
    g.chain(g.start(), battle)
    g.link(g.port(battle, 'win'), victory)
    g.chain(g.port(battle, 'retreat'), peace, g.outcome('retreat-end', 'retreat'))

    const advanced = advanceWorldScenarios({
      ...createEmptyWorldState('plan'), entities: [hero, enemy], scenarios: [flow('branching', g.build())],
      events: [{ id: 'hero-fell', timeSeconds: 3, type: 'defeated', actorId: enemy.id, targetId: hero.id }],
    })

    expect(advanced.scenarios[0].outcomeId).toBe('retreat')
    expect(advanced.scenarios[0].graphState?.ended).toBe(true)
    expect(advanced.entities[1].factionId).toBe('neutral')
  })

  it('ends retaliation only for a named ceasefire, not an ordinary neutral faction change', () => {
    const run = (ceasefire?: boolean) => {
      const entities = ['hero', 'enemy', 'bystander'].map((id, i) => {
        const actor = createWorldEntity(worldEntityDefinitionById.get('knight')!, { id })
        actor.combat.lastAttackerId = i === 0 ? 'enemy' : 'hero'
        actor.activeCommand = { type: 'guard', target: { kind: 'waypoint', id: 'point:2,0,5' } }
        return actor
      })
      const g = scenarioGraph()
      const peace = g.act('peace', { type: 'set-faction', entityId: 'enemy', factionId: 'neutral', ceasefire })
      g.chain(g.start(), peace, g.outcome('end', 'done'))
      return advanceWorldScenarios({
        ...createEmptyWorldState('plan'), entities, scenarios: [flow('truce', g.build())],
        events: [{ id: 'last-hit', timeSeconds: 0, type: 'damage', targetId: 'hero', actorId: 'enemy' }],
      })
    }
    expect(run().entities.map(e => e.combat.lastAttackerId)).toEqual(['enemy', 'hero', 'hero'])
    const peace = run(true)
    expect(peace.entities.map(e => e.combat.lastAttackerId)).toEqual([undefined, undefined, 'hero'])
    expect(peace.entities.every(e => e.activeCommand?.type === 'guard')).toBe(true)
    expect(peace.events.some(e => e.id === 'last-hit')).toBe(true)
  })

  it('reveals a hidden entity through a scenario action', () => {
    const actor = createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'actor' })
    const hidden = createWorldEntity(worldEntityDefinitionById.get('archer')!, { id: 'hidden' })
    const g = scenarioGraph()
    const w = g.wait('stage', { go: { eventType: 'interaction', actorId: actor.id } })
    const show = g.act('show', { type: 'set-visibility', target: { kind: 'entity', id: hidden.id }, visible: true })
    g.chain(g.start(), w)
    g.chain(g.port(w, 'go'), show, g.outcome('done', 'completed'))
    const world = advanceWorldScenarios({
      ...createEmptyWorldState('plan'), entities: [actor, hidden], scenarios: [flow('reveal', g.build())],
      hiddenTargets: [{ kind: 'entity', id: hidden.id }],
      events: [{ id: 'reveal-event', timeSeconds: 1, type: 'interaction', actorId: actor.id }],
    })

    expect(world.hiddenTargets).toEqual([])
    expect(world.scenarios[0].graphState?.ended).toBe(true)
  })

  it('rejects AI dialogue from hidden characters and falls back safely', () => {
    const actor = createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'actor' })
    const hidden = createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'hidden' })
    const g = scenarioGraph()
    const node = g.say('node', [], {
      ai: { mode: 'dialogue', instruction: 'Only the hidden guard may speak.', speakerIds: [hidden.id] },
    })
    g.chain(g.start(), node, g.outcome('done', 'completed'))
    const scenario = flow('hidden-ai', g.build(), {
      graphState: {
        tokens: [{ id: 't1', nodeId: 'node', status: 'ai', activatedAtSeconds: 1, triggerEventId: 'event', requestedAtSeconds: 1 }],
        nodeRunCounts: {}, nodeLastFiredAt: {}, joinArrivals: {}, consumedEventIds: [], nextTokenSeq: 1,
      },
    })
    const world = resolveWorldScenarioAi(
      {
        ...createEmptyWorldState('hidden-ai'),
        entities: [actor, hidden],
        scenarios: [scenario],
        hiddenTargets: [{ kind: 'entity', id: hidden.id }],
        events: [{ id: 'event', timeSeconds: 1, type: 'interaction', actorId: actor.id }],
      },
      scenario.id,
      { dialogue: [{ speakerId: hidden.id, text: 'I am hidden.' }] },
    )

    expect(graphPendingAi(world.scenarios[0])).toBeUndefined()
    expect(graphActiveDialogue(world, world.scenarios[0])).toBeUndefined()
    expect(world.entities.find((entity) => entity.id === hidden.id)?.speech).toBeUndefined()
  })
})

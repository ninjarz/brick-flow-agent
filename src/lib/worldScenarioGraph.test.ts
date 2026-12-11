import { describe, expect, it } from 'vitest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import type {
  WorldEvent,
  WorldScenarioGraph,
  WorldScenarioGraphEdge,
  WorldScenarioGraphNode,
  WorldScenarioRuntime,
  WorldState,
} from '../types/world'
import { createEmptyWorldState, createWorldEntity } from './worldEntity'
import { graphPendingAi, maxGraphTransitionsPerStep } from './worldScenarioGraph'
import { advanceWorldScenarioDialogue, advanceWorldScenarios, resolveWorldScenarioAi } from './worldScenarioRuntime'
import { buildWorldScenarioAiPrompt } from './worldScenarioAi'
import { getWorldScenarioPlaybackLane, getWorldScenarioRuntimeStatus } from './worldScenarioScheduler'

const knight = worldEntityDefinitionById.get('knight')!

const edge = (from: string, to: string, port = 'out'): WorldScenarioGraphEdge => ({ id: `${from}:${port}->${to}`, from: { nodeId: from, port }, to })

const graphScenario = (
  id: string,
  nodes: WorldScenarioGraphNode[],
  edges: WorldScenarioGraphEdge[],
  overrides: Partial<WorldScenarioRuntime> = {},
): WorldScenarioRuntime => ({
  id, assetId: 'graph', title: id, description: id, processedEventIds: [],
  graph: { nodes, edges } satisfies WorldScenarioGraph,
  ...overrides,
})

const talk = (id: string, targetId: string, timeSeconds: number, actorId = 'hero'): WorldEvent => ({ id, timeSeconds, type: 'interaction', actorId, targetId })

const baseWorld = (scenarios: WorldScenarioRuntime[], extra: Partial<WorldState> = {}): WorldState => ({
  ...createEmptyWorldState('graph'),
  entities: ['hero', 'envoy', 'eileen', 'tang'].map((id) => createWorldEntity(knight, { id, factionId: 'blue' })),
  scenarios,
  ...extra,
})

const step = (world: WorldState, timeSeconds: number, ...events: WorldEvent[]) => advanceWorldScenarios({
  ...world, elapsedSeconds: timeSeconds, events: [...world.events, ...events],
})

const waitTalk = (id: string, targetId: string, extra: Partial<Extract<WorldScenarioGraphNode, { kind: 'wait' }>> = {}): WorldScenarioGraphNode => ({
  id, kind: 'wait', cases: [{ id: 'talk', trigger: { eventType: 'interaction', actorId: 'hero', targetId } }], ...extra,
})

describe('scenario node graph runtime (G1)', () => {
  it('runs wait → dialogue → parallel actions → join → outcome', () => {
    const scenario = graphScenario('confront', [
      { id: 'start', kind: 'start' },
      waitTalk('meet', 'envoy'),
      { id: 'say', kind: 'dialogue', lines: [
        { id: 'l1', speakerId: 'hero', text: 'Where is the caravan?', durationSeconds: 1 },
        { id: 'l2', speakerId: 'envoy', text: 'You will never know.', durationSeconds: 1 },
      ] },
      { id: 'hostile', kind: 'action', action: { type: 'set-faction', entityId: 'envoy', factionId: 'red' } },
      { id: 'reveal', kind: 'action', action: { type: 'set-visibility', target: { kind: 'structure', id: 'outpost' }, visible: true } },
      { id: 'both', kind: 'join', mode: 'all' },
      { id: 'end', kind: 'outcome', outcomeId: 'confronted' },
    ], [
      edge('start', 'meet'), edge('meet', 'say', 'talk'),
      edge('say', 'hostile'), edge('say', 'reveal'),
      edge('hostile', 'both'), edge('reveal', 'both'), edge('both', 'end'),
    ])
    let world = baseWorld([scenario], { hiddenTargets: [{ kind: 'structure', id: 'outpost' }] })
    world = step(world, 0)
    expect(world.scenarios[0].graphState?.tokens.map((token) => [token.nodeId, token.status])).toEqual([['meet', 'waiting']])
    world = step(world, 1, talk('t1', 'envoy', 1))
    expect(world.scenarios[0].graphState?.tokens[0]).toMatchObject({ nodeId: 'say', status: 'dialogue', dialogue: { lineIndex: 0 } })
    expect(world.entities.find((entity) => entity.id === 'hero')?.speech?.text).toBe('Where is the caravan?')
    expect(getWorldScenarioPlaybackLane(world).owners.map((owner) => owner.scenarioId)).toEqual(['confront'])
    world = step(world, 2)
    expect(world.entities.find((entity) => entity.id === 'envoy')?.speech?.text).toBe('You will never know.')
    world = step(world, 3)
    expect(world.entities.find((entity) => entity.id === 'envoy')?.factionId).toBe('red')
    expect(world.hiddenTargets).toEqual([])
    expect(world.scenarios[0]).toMatchObject({ outcomeId: 'confronted', outcomeLocked: true, graphState: { ended: true, tokens: [] } })
    expect(world.narrative.stories.some((story) => story.body.includes('You will never know.'))).toBe(true)
    expect(getWorldScenarioRuntimeStatus(world.scenarios[0])).toBe('completed')
  })

  it('takes exactly one case of a wait node (mutually exclusive branches)', () => {
    const scenario = graphScenario('choice', [
      { id: 'start', kind: 'start' },
      { id: 'w', kind: 'wait', cases: [
        { id: 'fight', trigger: { eventType: 'defeated', targetId: 'envoy' } },
        { id: 'parley', trigger: { eventType: 'interaction', actorId: 'hero', targetId: 'eileen' } },
      ] },
      { id: 'fought', kind: 'outcome', outcomeId: 'fought' },
      { id: 'talked', kind: 'outcome', outcomeId: 'talked' },
    ], [edge('start', 'w'), edge('w', 'fought', 'fight'), edge('w', 'talked', 'parley')])
    let world = step(baseWorld([scenario]), 0)
    world = step(world, 1, talk('t', 'eileen', 1))
    world = step(world, 2, { id: 'k', timeSeconds: 2, type: 'defeated', actorId: 'hero', targetId: 'envoy' })
    expect(world.scenarios[0].outcomeId).toBe('talked')
  })

  it('runs parallel waits independently from one port', () => {
    const scenario = graphScenario('parallel', [
      { id: 'start', kind: 'start' },
      waitTalk('a', 'envoy'),
      waitTalk('b', 'eileen'),
      { id: 'set-a', kind: 'action', action: { type: 'set-faction', entityId: 'envoy', factionId: 'red' } },
      { id: 'set-b', kind: 'action', action: { type: 'set-faction', entityId: 'eileen', factionId: 'neutral' } },
    ], [edge('start', 'a'), edge('start', 'b'), edge('a', 'set-a', 'talk'), edge('b', 'set-b', 'talk')])
    let world = step(baseWorld([scenario]), 0)
    expect(world.scenarios[0].graphState?.tokens).toHaveLength(2)
    world = step(world, 1, talk('tb', 'eileen', 1))
    expect(world.entities.find((entity) => entity.id === 'eileen')?.factionId).toBe('neutral')
    expect(world.scenarios[0].graphState?.tokens.map((token) => token.nodeId)).toEqual(['a'])
    world = step(world, 2, talk('ta', 'envoy', 2))
    expect(world.entities.find((entity) => entity.id === 'envoy')?.factionId).toBe('red')
    expect(world.scenarios[0]).toMatchObject({ outcomeId: 'completed', graphState: { ended: true } })
  })

  it('loops back through a wait with cooldown and stops via a node-count check', () => {
    const scenario = graphScenario('guard', [
      { id: 'start', kind: 'start' },
      { id: 'down', kind: 'wait', cooldownSeconds: 20, cases: [{ id: 'hit', trigger: { eventType: 'interaction', actorId: 'hero', targetId: 'tang' } }] },
      { id: 'spent', kind: 'check', cases: [{
        id: 'yes',
        conditions: { mode: 'all', conditions: [{ type: 'stage-status', scenarioId: 'guard', stageId: 'down', minRuns: 4 }] },
      }] },
      { id: 'protect', kind: 'action', action: { type: 'set-health', entityId: 'tang', mode: 'set-ratio', value: 0.7 } },
      { id: 'halted', kind: 'outcome', outcomeId: 'halted' },
    ], [
      edge('start', 'down'), edge('down', 'spent', 'hit'),
      edge('spent', 'halted', 'yes'), edge('spent', 'protect', 'else'), edge('protect', 'down'),
    ])
    let world = step(baseWorld([scenario]), 0)
    world = step(world, 10, talk('h1', 'tang', 10))
    expect(world.scenarios[0].graphState?.nodeRunCounts.down).toBe(1)
    world = step(world, 15, talk('h-cool', 'tang', 15))
    world = step(world, 31)
    expect(world.scenarios[0].graphState?.nodeRunCounts.down).toBe(1)
    world = step(world, 40, talk('h2', 'tang', 40))
    world = step(world, 70, talk('h3', 'tang', 70))
    expect(world.scenarios[0].graphState?.nodeRunCounts).toMatchObject({ down: 3, protect: 3 })
    expect(world.scenarios[0].outcomeId).toBeUndefined()
    world = step(world, 100, talk('h4', 'tang', 100))
    expect(world.scenarios[0]).toMatchObject({ outcomeId: 'halted', outcomeLocked: true })
  })

  it('passes the first arrival of an any-join and cancels the other paths', () => {
    const scenario = graphScenario('race', [
      { id: 'start', kind: 'start' },
      waitTalk('a', 'envoy'),
      waitTalk('b', 'eileen'),
      { id: 'first', kind: 'join', mode: 'any', cancelOthers: true },
      { id: 'mark', kind: 'action', action: { type: 'set-faction', entityId: 'hero', factionId: 'red' } },
    ], [edge('start', 'a'), edge('start', 'b'), edge('a', 'first', 'talk'), edge('b', 'first', 'talk'), edge('first', 'mark')])
    let world = step(baseWorld([scenario]), 0)
    world = step(world, 1, talk('ta', 'envoy', 1))
    expect(world.entities.find((entity) => entity.id === 'hero')?.factionId).toBe('red')
    expect(world.scenarios[0].graphState).toMatchObject({ ended: true, tokens: [] })
  })

  it('leaves a wait through its timeout port', () => {
    const scenario = graphScenario('timeout', [
      { id: 'start', kind: 'start' },
      waitTalk('w', 'envoy', { timeoutSeconds: 10 }),
      { id: 'late', kind: 'outcome', outcomeId: 'late' },
    ], [edge('start', 'w'), edge('w', 'late', 'timeout')])
    let world = step(baseWorld([scenario]), 0)
    world = step(world, 9)
    expect(world.scenarios[0].outcomeId).toBeUndefined()
    world = step(world, 10)
    expect(world.scenarios[0].outcomeId).toBe('late')
  })

  it('waits on delay nodes and on action delays', () => {
    const scenario = graphScenario('delays', [
      { id: 'start', kind: 'start' },
      { id: 'pause', kind: 'delay', seconds: 5 },
      { id: 'late-act', kind: 'action', action: { type: 'set-faction', entityId: 'envoy', factionId: 'red', delaySeconds: 2 } },
    ], [edge('start', 'pause'), edge('pause', 'late-act')])
    let world = step(baseWorld([scenario]), 0)
    world = step(world, 4.9)
    expect(world.scenarios[0].graphState?.tokens[0].nodeId).toBe('pause')
    world = step(world, 5)
    expect(world.entities.find((entity) => entity.id === 'envoy')?.factionId).toBe('blue')
    world = step(world, 7)
    expect(world.entities.find((entity) => entity.id === 'envoy')?.factionId).toBe('red')
  })

  it('caps instant loops per step instead of hanging', () => {
    const scenario = graphScenario('spin', [
      { id: 'start', kind: 'start' },
      { id: 'a', kind: 'action', action: { type: 'set-faction', entityId: 'envoy', factionId: 'red' } },
      { id: 'b', kind: 'action', action: { type: 'set-faction', entityId: 'envoy', factionId: 'blue' } },
    ], [edge('start', 'a'), edge('a', 'b'), edge('b', 'a')])
    const world = step(baseWorld([scenario]), 0)
    const counts = world.scenarios[0].graphState!.nodeRunCounts
    expect((counts.start ?? 0) + (counts.a ?? 0) + (counts.b ?? 0)).toBe(maxGraphTransitionsPerStep)
    expect(world.scenarios[0].graphState?.tokens).toHaveLength(1)
  })

  it('queues dialogue behind the playback lane of another storyline', () => {
    const say = (id: string, speakerId: string): WorldScenarioGraphNode => ({ id, kind: 'dialogue', lines: [{ id: `${id}-1`, speakerId, text: id, durationSeconds: 1 }] })
    const first = graphScenario('first', [{ id: 'start', kind: 'start' }, say('one', 'hero')], [edge('start', 'one')])
    const second = graphScenario('second', [{ id: 'start', kind: 'start' }, say('two', 'eileen')], [edge('start', 'two')])
    let world = step(baseWorld([first, second]), 0)
    expect(world.scenarios[1].graphState?.tokens[0].status).toBe('queued')
    world = step(world, 1)
    expect(world.scenarios[0].graphState?.ended).toBe(true)
    world = step(world, 1.1)
    expect(world.scenarios[1].graphState?.tokens[0].status).toBe('dialogue')
    world = advanceWorldScenarioDialogue(world, 'second')
    expect(world.scenarios[1].graphState?.ended).toBe(true)
  })

  it('halts graph storylines of the same campaign', () => {
    const ender = graphScenario('ender', [{ id: 'start', kind: 'start' }, { id: 'end', kind: 'outcome', outcomeId: 'over', haltCampaign: true }], [edge('start', 'end')], { campaignId: 'c' })
    const other = graphScenario('other', [{ id: 'start', kind: 'start' }, waitTalk('w', 'envoy')], [edge('start', 'w')], { campaignId: 'c' })
    let world = step(baseWorld([other, ender]), 0)
    world = step(world, 1)
    const halted = world.scenarios.find((scenario) => scenario.id === 'other')!
    expect(halted.haltedAtSeconds).toBeDefined()
    expect(halted.graphState?.tokens ?? []).toEqual([])
    const later = step(world, 2, talk('t', 'envoy', 2))
    expect(later.scenarios.find((scenario) => scenario.id === 'other')?.graphState?.nodeRunCounts.w).toBeUndefined()
  })

  it('shares event claims between graph storylines of the same mutex group', () => {
    const high = graphScenario('graph-high', [{ id: 'start', kind: 'start' }, waitTalk('w', 'envoy'), { id: 'end', kind: 'outcome', outcomeId: 'graph-won' }], [edge('start', 'w'), edge('w', 'end', 'talk')], { mutexGroup: 'm', priority: 5 })
    const low = graphScenario('graph-low', [{ id: 'start', kind: 'start' }, waitTalk('w', 'envoy'), { id: 'end', kind: 'outcome', outcomeId: 'low-won' }], [edge('start', 'w'), edge('w', 'end', 'talk')], { mutexGroup: 'm', priority: 1 })
    let world = step(baseWorld([high, low]), 0)
    world = step(world, 1, talk('t', 'envoy', 1))
    expect(world.scenarios.find((scenario) => scenario.id === 'graph-high')?.outcomeId).toBe('graph-won')
    expect(world.scenarios.find((scenario) => scenario.id === 'graph-low')?.outcomeId).toBeUndefined()
  })
})

describe('scenario node graph AI dialogue nodes (G2)', () => {
  const aiGraph = (mode: 'dialogue' | 'choice') => graphScenario('ai', [
    { id: 'start', kind: 'start' },
    waitTalk('meet', 'envoy'),
    {
      id: 'say', kind: 'dialogue', title: 'Bargain',
      lines: [{ id: 'd', speakerId: 'envoy', text: 'authored', durationSeconds: 1 }],
      ai: { mode, instruction: 'Bargain with the hero', speakerIds: ['hero', 'envoy'], maxDialogueLines: 2 },
      ...(mode === 'choice' ? {
        choices: [
          { id: 'deal', label: 'Deal', aiGuidance: 'if the hero is polite' },
          { id: 'fight', label: 'Fight', lines: [{ id: 'f', speakerId: 'envoy', text: 'Then die.', durationSeconds: 1 }] },
        ],
        fallbackChoiceId: 'deal',
      } : {}),
    },
    { id: 'peace', kind: 'outcome', outcomeId: 'peace' },
    { id: 'war', kind: 'outcome', outcomeId: 'war' },
  ], mode === 'choice'
    ? [edge('start', 'meet'), edge('meet', 'say', 'talk'), edge('say', 'peace', 'deal'), edge('say', 'war', 'fight')]
    : [edge('start', 'meet'), edge('meet', 'say', 'talk'), edge('say', 'peace')],
  { castEntityIds: ['hero', 'envoy'] })

  const aiStep = (world: WorldState, timeSeconds: number, ...events: WorldEvent[]) => advanceWorldScenarios({
    ...world, elapsedSeconds: timeSeconds, events: [...world.events, ...events],
  }, { enableAi: true })

  it('requests the model, exposes the prompt, then plays the generated lines', () => {
    let world = aiStep(baseWorld([aiGraph('dialogue')]), 0)
    world = aiStep(world, 1, talk('t1', 'envoy', 1))
    expect(world.scenarios[0].graphState?.tokens[0]).toMatchObject({ nodeId: 'say', status: 'ai' })
    expect(graphPendingAi(world.scenarios[0])).toMatchObject({ stageId: 'say', eventId: 't1' })
    expect(getWorldScenarioPlaybackLane(world).owners).toHaveLength(1)
    const prompt = buildWorldScenarioAiPrompt(world, world.scenarios[0], 'en-US')
    expect(prompt).toContain('Bargain with the hero')
    // Still waiting for the answer: nothing moves.
    expect(aiStep(world, 2).scenarios).toBe(world.scenarios)

    world = resolveWorldScenarioAi(world, 'ai', { dialogue: [
      { speakerId: 'envoy', text: 'A fair price.', durationSeconds: 1 },
      { speakerId: 'tang', text: 'not a configured speaker' },
      { speakerId: 'hero', text: 'Agreed.', durationSeconds: 1 },
      { speakerId: 'envoy', text: 'over the line limit' },
    ] })
    expect(graphPendingAi(world.scenarios[0])).toBeUndefined()
    expect(world.scenarios[0].graphState?.tokens[0]).toMatchObject({ status: 'dialogue' })
    expect(world.entities.find((entity) => entity.id === 'envoy')?.speech?.text).toBe('A fair price.')
    world = aiStep(world, 3)
    expect(world.entities.find((entity) => entity.id === 'hero')?.speech?.text).toBe('Agreed.')
    // Generated lines last at least 1.5 seconds each.
    world = aiStep(world, 4)
    expect(world.scenarios[0].outcomeId).toBeUndefined()
    world = aiStep(world, 4.5)
    expect(world.scenarios[0].outcomeId).toBe('peace')
    expect(world.narrative.stories.at(-1)).toMatchObject({ source: 'ai', body: expect.stringContaining('A fair price.') })
  })

  it('takes the port the model chose and plays that choice\'s lines when the model wrote none', () => {
    let world = aiStep(baseWorld([aiGraph('choice')]), 0)
    world = aiStep(world, 1, talk('t1', 'envoy', 1))
    world = resolveWorldScenarioAi(world, 'ai', { branchId: 'fight' })
    expect(world.entities.find((entity) => entity.id === 'envoy')?.speech?.text).toBe('Then die.')
    world = aiStep(world, 3)
    expect(world.scenarios[0].outcomeId).toBe('war')
  })

  it('uses the fallback choice for an unknown answer and when AI is off', () => {
    let world = aiStep(baseWorld([aiGraph('choice')]), 0)
    world = aiStep(world, 1, talk('t1', 'envoy', 1))
    world = resolveWorldScenarioAi(world, 'ai', { branchId: 'invented' })
    world = aiStep(world, 3)
    expect(world.scenarios[0].outcomeId).toBe('peace')

    let offline = step(baseWorld([aiGraph('choice')]), 0)
    offline = step(offline, 1, talk('t1', 'envoy', 1))
    expect(graphPendingAi(offline.scenarios[0])).toBeUndefined()
    expect(offline.entities.find((entity) => entity.id === 'envoy')?.speech?.text).toBe('authored')
    offline = step(offline, 3)
    expect(offline.scenarios[0].outcomeId).toBe('peace')
  })

  it('resolves a pending request with the fallback when AI is turned off mid-request', () => {
    let world = aiStep(baseWorld([aiGraph('choice')]), 0)
    world = aiStep(world, 1, talk('t1', 'envoy', 1))
    expect(graphPendingAi(world.scenarios[0])).toBeDefined()
    world = advanceWorldScenarios({ ...world, elapsedSeconds: 2 }, { enableAi: false })
    expect(graphPendingAi(world.scenarios[0])).toBeUndefined()
    expect(world.scenarios[0].graphState?.tokens[0]).toMatchObject({ nodeId: 'say', status: 'dialogue', choiceId: 'deal' })
  })

  it('queues a second AI node until the first finishes', () => {
    const second = { ...aiGraph('dialogue'), id: 'ai2' }
    let world = aiStep(baseWorld([aiGraph('dialogue'), second]), 0)
    // No mutex group: both storylines see the click, the second one waits for the lane.
    world = aiStep(world, 1, talk('t1', 'envoy', 1))
    expect(world.scenarios.map((scenario) => scenario.graphState?.tokens[0]?.status)).toEqual(['ai', 'queued'])
    expect(graphPendingAi(world.scenarios[1])).toBeUndefined()
    world = resolveWorldScenarioAi(world, 'ai', { dialogue: [{ speakerId: 'envoy', text: 'Done.', durationSeconds: 1 }] })
    world = aiStep(world, 2.5)
    expect(world.scenarios[0].outcomeId).toBe('peace')
    world = aiStep(world, 3)
    expect(world.scenarios[1].graphState?.tokens[0]?.status).toBe('ai')
    expect(graphPendingAi(world.scenarios[1])).toMatchObject({ stageId: 'say', eventId: 't1' })
  })
})

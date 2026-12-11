import { describe, expect, it } from 'vitest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import type { WorldEvent, WorldScenarioGraph, WorldScenarioRuntime, WorldState } from '../types/world'
import { createEmptyWorldState, createWorldEntity } from './worldEntity'
import { graphHasDialogueToken } from './worldScenarioGraph'
import { scenarioGraph } from './worldScenarioGraphBuilder'
import { advanceWorldScenarios } from './worldScenarioRuntime'
import { parseStoredWorldState } from './worldStateStorage'

const knight = worldEntityDefinitionById.get('knight')!

const scenario = (id: string, graph: WorldScenarioGraph, overrides: Partial<WorldScenarioRuntime> = {}): WorldScenarioRuntime => ({
  id, assetId: 'edge', title: id, description: id, processedEventIds: [], graph, ...overrides,
})

const talk = (id: string, targetId: string, timeSeconds: number): WorldEvent => ({ id, timeSeconds, type: 'interaction', actorId: 'hero', targetId })

const world = (scenarios: WorldScenarioRuntime[]): WorldState => ({
  ...createEmptyWorldState('edge'),
  entities: [createWorldEntity(knight, { id: 'hero', factionId: 'blue' })],
  scenarios,
})

const step = (state: WorldState, timeSeconds: number, ...events: WorldEvent[]) => advanceWorldScenarios({
  ...state, elapsedSeconds: timeSeconds, events: [...state.events, ...events],
})

const waitGraph = (nodeId: string, targetId = nodeId, outcome?: { id: string; haltCampaign?: boolean }) => {
  const g = scenarioGraph()
  const w = g.wait(nodeId, { go: { eventType: 'interaction', actorId: 'hero', targetId } })
  g.chain(g.start(), w)
  if (outcome) g.link(g.port(w, 'go'), g.outcome(`${nodeId}-outcome`, outcome.id, { haltCampaign: outcome.haltCampaign }))
  return g.build()
}

describe('looping wait nodes: edge cases (R7)', () => {
  it('loops between two wait nodes until a check exits', () => {
    const g = scenarioGraph()
    const hub = g.wait('hub', { go: { eventType: 'interaction', actorId: 'hero', targetId: 'hub' } })
    const side = g.wait('side', { go: { eventType: 'interaction', actorId: 'hero', targetId: 'side' } })
    const check = g.check('limit', { done: [{ type: 'stage-status', scenarioId: 'loop', stageId: 'hub', minRuns: 2 }] })
    g.chain(g.start(), hub)
    g.link(g.port(hub, 'go'), side)
    g.link(g.port(side, 'go'), check)
    g.link(g.port(check, 'done'), g.outcome('end', 'completed'))
    g.link(g.port(check, 'else'), hub)

    let state = step(world([scenario('loop', g.build())]), 0)
    state = step(state, 1, talk('h1', 'hub', 1))
    expect(state.scenarios[0].graphState?.tokens.map((token) => token.nodeId)).toEqual(['side'])
    state = step(state, 2, talk('s1', 'side', 2))
    expect(state.scenarios[0].graphState?.tokens.map((token) => token.nodeId)).toEqual(['hub'])
    expect(state.scenarios[0].graphState?.nodeRunCounts.hub).toBe(1)
    state = step(state, 3, talk('h2', 'hub', 3))
    expect(state.scenarios[0].graphState?.nodeRunCounts.hub).toBe(2)
    state = step(state, 4, talk('s2', 'side', 4))
    expect(state.scenarios[0].graphState?.ended).toBe(true)
    expect(state.scenarios[0].outcomeId).toBe('completed')
  })

  it('fires a stage-timer again on every re-activation', () => {
    const g = scenarioGraph()
    const tick = g.wait('tick', { fire: { eventType: 'stage-timer', delaySeconds: 5 } })
    const check = g.check('limit', { done: [{ type: 'stage-status', scenarioId: 'timer', stageId: 'tick', minRuns: 3 }] })
    g.chain(g.start(), tick)
    g.link(g.port(tick, 'fire'), check)
    g.link(g.port(check, 'done'), g.outcome('end', 'completed'))
    g.link(g.port(check, 'else'), tick)

    let state = step(world([scenario('timer', g.build())]), 0)
    state = step(state, 5)
    expect(state.scenarios[0].graphState?.nodeRunCounts.tick).toBe(1)
    expect(state.scenarios[0].graphState?.tokens[0].activatedAtSeconds).toBe(5)
    state = step(state, 9)
    expect(state.scenarios[0].graphState?.nodeRunCounts.tick).toBe(1)
    state = step(state, 10)
    expect(state.scenarios[0].graphState?.nodeRunCounts.tick).toBe(2)
    expect(new Set(state.events.filter((event) => event.type === 'stage-timer').map((event) => event.id)).size).toBe(2)
  })

  it('does not count an event from before the cooldown ends even later', () => {
    const g = scenarioGraph()
    const cool = g.wait('c', { go: { eventType: 'interaction', actorId: 'hero', targetId: 'c' } }, { cooldownSeconds: 10 })
    g.chain(g.start(), cool)
    g.link(g.port(cool, 'go'), cool)

    let state = step(world([scenario('cool', g.build())]), 0)
    state = step(state, 1, talk('c1', 'c', 1))
    state = step(state, 5, talk('c2', 'c', 5))
    state = step(state, 20)
    expect(state.scenarios[0].graphState?.nodeRunCounts.c).toBe(1)
  })
})

describe('campaigns: edge cases (R8)', () => {
  it('clears in-progress dialogue of halted storylines', () => {
    const g = scenarioGraph()
    const say = g.say('talking', [['hero', 'Long line', 99]])
    g.chain(g.start(), say)
    const busy = scenario('busy', g.build(), {
      campaignId: 'c',
      graphState: {
        tokens: [{
          id: 't1', nodeId: 'talking', status: 'dialogue', activatedAtSeconds: 0, triggerEventId: 'x',
          dialogue: { lineIndex: 0, lineEndsAtSeconds: 99 },
        }],
        nodeRunCounts: {}, nodeLastFiredAt: {}, joinArrivals: {}, consumedEventIds: [], nextTokenSeq: 1,
      },
    })
    const ender = scenario('ender', waitGraph('end', 'end', { id: 'over', haltCampaign: true }), { campaignId: 'c' })
    const state = step(world([ender, busy]), 1, talk('e', 'end', 1))
    const halted = state.scenarios.find((candidate) => candidate.id === 'busy')!
    expect(halted.haltedAtSeconds).toBe(1)
    expect(graphHasDialogueToken(halted)).toBe(false)
    expect(halted.graphState?.tokens ?? []).toEqual([])
  })

  it('does not halt anything when the ending storyline has no campaign', () => {
    const ender = scenario('ender', waitGraph('end', 'end', { id: 'over', haltCampaign: true }))
    const other = scenario('other', waitGraph('o'))
    const state = step(world([ender, other]), 1, talk('e', 'end', 1))
    expect(state.scenarios.find((candidate) => candidate.id === 'other')?.haltedAtSeconds).toBeUndefined()
  })

  it('keeps the first locked outcome when two endings fire in one step', () => {
    const g = scenarioGraph()
    const w = g.wait('end', { go: { eventType: 'interaction', actorId: 'hero', targetId: 'end' } })
    const first = g.outcome('first', 'first', { lock: true, haltCampaign: true, endStoryline: false })
    const second = g.outcome('second', 'second', { lock: true, haltCampaign: true })
    g.chain(g.start(), w)
    g.chain(g.port(w, 'go'), first, second)
    const ender = scenario('ender', g.build(), { campaignId: 'c' })
    const state = step(world([ender]), 1, talk('e', 'end', 1))
    expect(state.scenarios[0]).toMatchObject({ outcomeId: 'first', outcomeLocked: true })
  })

  it('stops a later storyline in the same step once an earlier one halts the campaign', () => {
    const ender = scenario('ender', waitGraph('end', 'end', { id: 'over', haltCampaign: true }), { campaignId: 'c', priority: 10 })
    const late = scenario('late', waitGraph('same', 'end', { id: 'late-win' }), { campaignId: 'c' })
    const state = step(world([ender, late]), 1, talk('e', 'end', 1))
    const lateResult = state.scenarios.find((candidate) => candidate.id === 'late')!
    expect(lateResult.haltedAtSeconds).toBe(1)
    expect(lateResult.outcomeId).toBeUndefined()
  })

  it('stays halted across a save and reload', () => {
    const ender = scenario('ender', waitGraph('end', 'end', { id: 'over', haltCampaign: true }), { campaignId: 'c' })
    const other = scenario('other', waitGraph('o', 'o', { id: 'o-win' }), { campaignId: 'c' })
    const halted = step(world([ender, other]), 1, talk('e', 'end', 1))
    const restored = parseStoredWorldState(JSON.parse(JSON.stringify(halted)), halted.planId)!
    const after = step(restored, 2, talk('o1', 'o', 2))
    expect(after.scenarios.find((candidate) => candidate.id === 'other')?.outcomeId).toBeUndefined()
  })
})

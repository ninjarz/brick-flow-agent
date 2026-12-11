import { describe, expect, it } from 'vitest'
import { validateWorldScenario } from './worldScenarioValidation'
import { advanceWorldScenarios, resolveWorldScenarioAi } from './worldScenarioRuntime'
import { buildWorldNarrativeFeed } from './worldNarrativeFeed'
import { createEmptyWorldState, createWorldEntity } from './worldEntity'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { makeBrick } from './planUtils'
import { graphActiveDialogue, graphPendingAi } from './worldScenarioGraph'
import { scenarioGraph } from './worldScenarioGraphBuilder'
import type { BrickStructure, BuildPlan } from '../types/bricks'
import type { WorldScenarioGraph, WorldScenarioRuntime } from '../types/world'

const flowWith = (graph: WorldScenarioGraph, extra: Partial<WorldScenarioRuntime> = {}): WorldScenarioRuntime => ({
  id: 'flow', assetId: 'authored-flow', title: 'Flow', description: '', enabled: true,
  processedEventIds: [], graph, ...extra,
})
const speaker = () => createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'speaker' })

describe('scenario review regressions', () => {
  it('executes the AI fallback branch when the model gives no usable answer', () => {
    const g = scenarioGraph()
    const ask = g.say('ask', [], {
      ai: { mode: 'choice', instruction: 'Choose' },
      choices: [{ id: 'fallback', label: 'Fallback' }],
      fallbackChoiceId: 'fallback',
    })
    g.chain(g.start(), ask)
    g.link(g.port(ask, 'fallback'), g.outcome('done', 'fallback'))
    const original = flowWith(g.build())
    expect(validateWorldScenario(original, { entityIds: [], structureIds: [] })).toEqual([])
    const pending: WorldScenarioRuntime = {
      ...original,
      graphState: {
        tokens: [{ id: 't1', nodeId: 'ask', status: 'ai', activatedAtSeconds: 0, triggerEventId: 'trigger', requestedAtSeconds: 0 }],
        nodeRunCounts: {}, nodeLastFiredAt: {}, joinArrivals: {}, consumedEventIds: [], nextTokenSeq: 1,
      },
    }
    const resolved = resolveWorldScenarioAi({ ...createEmptyWorldState('plan'), scenarios: [pending] }, pending.id, {})
    expect(resolved.scenarios[0].outcomeId).toBe('fallback')
    expect(graphPendingAi(resolved.scenarios[0])).toBeUndefined()
  })

  it('shows AI dialogue instead of authored defaults and filters hidden speakers consistently', () => {
    const g = scenarioGraph()
    const say = g.say('say', [{ id: 'authored', speakerId: 'speaker', text: 'Different fallback', durationSeconds: 5 }])
    g.chain(g.start(), say)
    const flow = flowWith(g.build(), {
      graphState: {
        tokens: [{
          id: 't1', nodeId: 'say', status: 'dialogue', activatedAtSeconds: 0, triggerEventId: 'trigger',
          aiResolved: true,
          aiLines: [{ id: 'ai-line', speakerId: 'speaker', text: 'Generated line', durationSeconds: 5 }],
          dialogue: { lineIndex: 0, lineEndsAtSeconds: 5 },
        }],
        nodeRunCounts: {}, nodeLastFiredAt: {}, joinArrivals: {}, consumedEventIds: [], nextTokenSeq: 1,
      },
    })
    const world = { ...createEmptyWorldState('plan'), entities: [speaker()], scenarios: [flow] }
    expect(buildWorldNarrativeFeed(world)[0].blocks).toMatchObject([{ text: 'Generated line' }])
    world.hiddenTargets = [{ kind: 'entity', id: 'speaker' }]
    expect(buildWorldNarrativeFeed(world)).toEqual([])
    const advanced = advanceWorldScenarios(world)
    expect(graphActiveDialogue(advanced, advanced.scenarios[0])).toBeUndefined()
  })

  it.each([{ kind: 'brick', delay: 0 }, { kind: 'structure', delay: 0 }, { kind: 'brick', delay: 1 }, { kind: 'structure', delay: 1 }] as const)('issues a validated $kind attack with delay $delay', ({ kind, delay }) => {
    const entity = speaker()
    const brick = makeBrick('brick-1x1', 'gray', 5, 0, 0)
    const structure: BrickStructure = { id: 'fort', name: 'Fort', description: '', brickIds: [brick.id] }
    const plan: Pick<BuildPlan, 'bricks' | 'structures'> = { bricks: [brick], structures: [structure] }
    const target = { kind, id: kind === 'brick' ? brick.id : structure.id }
    const g = scenarioGraph()
    const wait = g.wait('wait', { go: { eventType: 'interaction' } })
    const attack = g.act('attack', { type: 'issue-command', delaySeconds: delay, entityId: entity.id, command: { type: 'attack', target } })
    g.chain(g.start(), wait)
    g.chain(g.port(wait, 'go'), attack)
    const flow = flowWith(g.build())
    let next = advanceWorldScenarios({ ...createEmptyWorldState('plan'), entities: [entity], scenarios: [flow], events: [{ id: 'trigger', type: 'interaction', actorId: entity.id, timeSeconds: 0 }] }, { plan })
    if (delay) next = advanceWorldScenarios({ ...next, elapsedSeconds: delay + 1 }, { plan })
    expect(next.entities[0].commandQueue).toContainEqual({ type: 'attack', target })
    expect(next.events.some((event) => event.type === 'command-issued')).toBe(true)
  })

  it('keeps a diagnostic when the scenario command target is unavailable', () => {
    const g = scenarioGraph()
    const wait = g.wait('wait', { go: { eventType: 'interaction' } })
    const attack = g.act('attack', { type: 'issue-command', entityId: 'speaker', command: { type: 'attack', target: { kind: 'structure', id: 'missing' } } })
    g.chain(g.start(), wait)
    g.chain(g.port(wait, 'go'), attack)
    const flow = flowWith(g.build())
    const next = advanceWorldScenarios({ ...createEmptyWorldState('plan'), entities: [speaker()], scenarios: [flow], events: [{ id: 'trigger', type: 'interaction', actorId: 'speaker', timeSeconds: 0 }] })
    expect(next.narrative.stories.at(-1)?.body).toContain('TARGET_NOT_FOUND')
  })

  it('retains the plan target context when an AI fallback issues a structure command', () => {
    const entity = speaker()
    const brick = makeBrick('brick-1x1', 'gray', 5, 0, 0)
    const g = scenarioGraph()
    const ask = g.say('ask', [], {
      ai: { mode: 'choice', instruction: 'Choose' },
      choices: [{ id: 'fallback', label: 'Fallback' }],
      fallbackChoiceId: 'fallback',
    })
    const attack = g.act('attack', { type: 'issue-command', entityId: entity.id, command: { type: 'attack', target: { kind: 'structure', id: 'fort' } } })
    g.chain(g.start(), ask)
    g.chain(g.port(ask, 'fallback'), attack)
    const flow = flowWith(g.build(), {
      graphState: {
        tokens: [{ id: 't1', nodeId: 'ask', status: 'ai', activatedAtSeconds: 0, triggerEventId: 'trigger', requestedAtSeconds: 0 }],
        nodeRunCounts: {}, nodeLastFiredAt: {}, joinArrivals: {}, consumedEventIds: [], nextTokenSeq: 1,
      },
    })
    const next = resolveWorldScenarioAi({ ...createEmptyWorldState('plan'), entities: [entity], scenarios: [flow] }, flow.id, {}, { bricks: [brick], structures: [{ id: 'fort', name: 'Fort', description: '', brickIds: [brick.id] }] })
    expect(next.entities[0].commandQueue).toContainEqual({ type: 'attack', target: { kind: 'structure', id: 'fort' } })
  })
})

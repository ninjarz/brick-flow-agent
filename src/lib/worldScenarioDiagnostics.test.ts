import { describe, expect, it } from 'vitest'
import { createDefaultWorldScenarios } from '../data/worldScenarios'
import type { WorldScenarioRuntime } from '../types/world'
import { createEmptyWorldState, joinWorldParty } from './worldEntity'
import { startWorldScenario } from './worldScenarioImport'
import {
  analyzeWorldEncounterBalance,
  inspectWorldScenarioRuntime,
  runWorldScenarioScript,
} from './worldScenarioDiagnostics'
import { findScenarioTrigger, isScenarioFinished } from './worldScenarioObjectives'

const deterministicIds = () => {
  let index = 0
  return (prefix: string) => `${prefix}-diagnostic-${index++}`
}

describe('world scenario diagnostics', () => {
  it('runs the authored Gray Raven main flow without a browser or manual timing', () => {
    const loaded = startWorldScenario(createDefaultWorldScenarios('zh-CN')[0], deterministicIds())!
    const [, rolandId, eileenId, envoyId] = loaded.importedEntityIds
    const quarry = { trigger: findScenarioTrigger(loaded.world.scenarios[0], 'search-quarry')! }
    const rescue = { trigger: findScenarioTrigger(loaded.world.scenarios[0], 'rescue')! }
    const result = runWorldScenarioScript(loaded.world, [
      { id: 'investigate', timeSeconds: 1, type: 'interaction', actorId: rolandId, targetId: eileenId },
      { id: 'search-quarry', timeSeconds: 20, type: 'command-complete', commandType: 'move', actorId: rolandId, targetId: quarry.trigger.targetId },
      { id: 'confront', timeSeconds: 21, type: 'interaction', actorId: rolandId, targetId: envoyId },
      { id: 'fight', timeSeconds: 50, type: 'command-issued', commandType: 'attack', actorId: rolandId, targetId: envoyId },
      { id: 'victory', timeSeconds: 90, type: 'defeated', actorId: rolandId, targetId: envoyId },
      // The authored flow ends with the quarry survivor rescue after the envoy falls.
      { id: 'rescue', timeSeconds: 100, type: 'interaction', actorId: rolandId, targetId: rescue.trigger.targetId },
    ])

    expect(result.stalled).toBe(false)
    expect(result.issues).toEqual([])
    expect(result.world.scenarios[0].outcomeId).toBe('completed')
    expect(isScenarioFinished(result.world.scenarios[0])).toBe(true)
  })

  it('rates the envoy as hard alone and favorable after recruiting Eileen', () => {
    const loaded = startWorldScenario(createDefaultWorldScenarios('zh-CN')[0], deterministicIds())!
    const [, rolandId, eileenId, envoyId] = loaded.importedEntityIds
    const solo = analyzeWorldEncounterBalance(loaded.world, rolandId, envoyId)
    expect(solo?.rating).toBe('hard')

    const partyWorld = joinWorldParty(loaded.world, eileenId, rolandId)
    const party = analyzeWorldEncounterBalance(partyWorld, rolandId, envoyId)
    expect(party?.partyEntityIds).toEqual([rolandId, eileenId])
    expect(party?.rating).toBe('favorable')
    expect(party!.advantageRatio).toBeGreaterThan(solo!.advantageRatio)
  })

  it('reports broken persisted token node references', () => {
    const scenario: WorldScenarioRuntime = {
      id: 'broken',
      assetId: 'authored',
      title: 'Broken',
      description: 'Broken',
      processedEventIds: [],
      graph: {
        nodes: [
          { id: 'start', kind: 'start' },
          { id: 'stage', kind: 'wait', title: 'Stage', description: 'Stage', cases: [{ id: 'c1', trigger: { eventType: 'interaction' } }] },
        ],
        edges: [{ id: 'e1', from: { nodeId: 'start', port: 'out' }, to: 'stage' }],
      },
      graphState: {
        tokens: [{
          id: 'token-1',
          nodeId: 'missing-stage',
          status: 'dialogue',
          activatedAtSeconds: 0,
          triggerEventId: 'event',
          dialogue: { lineIndex: 0, lineEndsAtSeconds: 1 },
        }],
        nodeRunCounts: {},
        nodeLastFiredAt: {},
        joinArrivals: {},
        consumedEventIds: [],
        nextTokenSeq: 1,
      },
    }
    const issues = inspectWorldScenarioRuntime({
      ...createEmptyWorldState('diagnostics'),
      scenarios: [scenario],
    })
    expect(issues.map((issue) => issue.code)).toEqual(['TOKEN_NODE_MISSING'])
  })

  it('reports corrupted saves with more than one performance-lane owner', () => {
    const makeScenario = (id: string): WorldScenarioRuntime => ({
      id,
      assetId: 'authored',
      title: id,
      description: id,
      processedEventIds: [],
      graph: {
        nodes: [
          { id: 'start', kind: 'start' },
          { id: 'stage', kind: 'dialogue', title: 'Stage', description: 'Stage', lines: [], ai: { mode: 'dialogue', instruction: 'Talk' } },
        ],
        edges: [{ id: 'e1', from: { nodeId: 'start', port: 'out' }, to: 'stage' }],
      },
      graphState: {
        tokens: [{ id: 'token-1', nodeId: 'stage', status: 'ai', activatedAtSeconds: 0, triggerEventId: `${id}-event`, requestedAtSeconds: 0 }],
        nodeRunCounts: {},
        nodeLastFiredAt: {},
        joinArrivals: {},
        consumedEventIds: [],
        nextTokenSeq: 1,
      },
    })
    const issues = inspectWorldScenarioRuntime({
      ...createEmptyWorldState('multiple-owners'),
      scenarios: [makeScenario('first'), makeScenario('second')],
    })

    expect(issues).toContainEqual(expect.objectContaining({
      code: 'MULTIPLE_PERFORMANCE_OWNERS',
    }))
  })

  it('advances the maximum supported flow count against a full event history quickly', () => {
    const scenarios: WorldScenarioRuntime[] = Array.from({ length: 20 }, (_, index) => ({
      id: `flow-${index}`,
      assetId: 'authored',
      title: `Flow ${index}`,
      description: `Flow ${index}`,
      processedEventIds: [],
      graph: {
        nodes: [
          { id: 'start', kind: 'start' },
          { id: 'wait', kind: 'wait', title: 'Start', description: 'Start', cases: [{ id: 'c1', trigger: { eventType: 'interaction', actorId: 'hero', targetId: `target-${index}` } }] },
          { id: 'end', kind: 'outcome', outcomeId: 'completed' },
        ],
        edges: [
          { id: 'e1', from: { nodeId: 'start', port: 'out' }, to: 'wait' },
          { id: 'e2', from: { nodeId: 'wait', port: 'c1' }, to: 'end' },
        ],
      },
    }))
    const events = Array.from({ length: 500 }, (_, index) => ({
      id: `event-${index}`,
      timeSeconds: index,
      type: 'interaction' as const,
      actorId: 'hero',
      targetId: `target-${index % scenarios.length}`,
    }))
    const startedAt = performance.now()
    const result = runWorldScenarioScript({
      ...createEmptyWorldState('performance'),
      scenarios,
      events: events.slice(0, -20),
    }, events.slice(-20))
    const elapsedMs = performance.now() - startedAt

    expect(result.stalled).toBe(false)
    expect(result.world.scenarios.every((scenario) => scenario.outcomeId === 'completed')).toBe(true)
    expect(result.world.events).toHaveLength(500)
    expect(elapsedMs).toBeLessThan(250)
  })
})

import { describe, expect, it } from 'vitest'
import type { WorldScenarioGraphToken, WorldScenarioRuntime } from '../types/world'
import { getWorldScenarioPlaybackLane, getWorldScenarioRuntimeStatus, orderWorldScenariosForEvaluation } from './worldScenarioScheduler'

const scenario = (
  id: string,
  priority = 0,
  token?: WorldScenarioGraphToken,
  ended = false,
): WorldScenarioRuntime => ({
  id,
  assetId: 'test',
  title: id,
  description: id,
  priority,
  processedEventIds: [],
  graph: {
    nodes: [
      { id: 'start', kind: 'start' },
      { id: 'stage', kind: 'dialogue', title: 'Stage', description: 'Stage', lines: [{ id: 'l1', speakerId: 'hero', text: 'Hi', durationSeconds: 2 }] },
    ],
    edges: [{ id: 'e1', from: { nodeId: 'start', port: 'out' }, to: 'stage' }],
  },
  graphState: {
    tokens: token ? [token] : [],
    nodeRunCounts: {},
    nodeLastFiredAt: {},
    joinArrivals: {},
    consumedEventIds: [],
    nextTokenSeq: token ? 1 : 0,
    ...(ended ? { ended: true } : {}),
  },
})

describe('world scenario scheduler', () => {
  it('reports a single performance owner and a fair queued order', () => {
    const owner = scenario('owner', 20, { id: 't1', nodeId: 'stage', status: 'ai', activatedAtSeconds: 4, triggerEventId: 'owner-event', requestedAtSeconds: 4 })
    const older = scenario('older', 1, { id: 't1', nodeId: 'stage', status: 'queued', activatedAtSeconds: 5, triggerEventId: 'older-event', queuedAtSeconds: 5 })
    const newer = scenario('newer', 100, { id: 't1', nodeId: 'stage', status: 'queued', activatedAtSeconds: 8, triggerEventId: 'newer-event', queuedAtSeconds: 8 })
    const lane = getWorldScenarioPlaybackLane({ scenarios: [newer, owner, older] })

    expect(lane.owner).toMatchObject({ scenarioId: 'owner', kind: 'ai' })
    expect(lane.queued.map((item) => item.scenarioId)).toEqual(['older', 'newer'])
    expect(orderWorldScenariosForEvaluation([newer, owner, older]).map((item) => item.scenario.id))
      .toEqual(['owner', 'older', 'newer'])
  })

  it('distinguishes queued, performing, paused, and completed flows', () => {
    expect(getWorldScenarioRuntimeStatus(
      scenario('queued', 0, { id: 't1', nodeId: 'stage', status: 'queued', activatedAtSeconds: 1, triggerEventId: 'event', queuedAtSeconds: 1 }),
    )).toBe('queued')
    expect(getWorldScenarioRuntimeStatus(
      scenario('dialogue', 0, { id: 't1', nodeId: 'stage', status: 'dialogue', activatedAtSeconds: 0, triggerEventId: 'event', dialogue: { lineIndex: 0, lineEndsAtSeconds: 2 } }),
    )).toBe('dialogue')
    expect(getWorldScenarioRuntimeStatus({ ...scenario('paused'), enabled: false })).toBe('paused')
    expect(getWorldScenarioRuntimeStatus(scenario('done', 0, undefined, true))).toBe('completed')
  })
})

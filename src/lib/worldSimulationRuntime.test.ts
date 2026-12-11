import { describe, expect, it } from 'vitest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { createEmptyWorldState, createWorldEntity } from './worldEntity'
import { worldSimulationStepSeconds } from './worldSimulation'
import { advanceWorldSimulationSteps } from './worldSimulationRuntime'
import type { WorldScenarioRuntime } from '../types/world'

describe('world simulation runtime', () => {
  it('advances exactly the requested number of fixed world steps', () => {
    const actor = createWorldEntity(worldEntityDefinitionById.get('knight')!, {
      id: 'runtime-actor',
      controller: 'player',
    })
    const world = { ...createEmptyWorldState('plan'), entities: [actor] }
    const next = advanceWorldSimulationSteps(world, { bricks: [], structures: [] }, 3, {
      enableAi: false,
      directorPlaybackActive: false,
      directorSimulationStarted: false,
    })

    expect(next.elapsedSeconds).toBeCloseTo(worldSimulationStepSeconds * 3, 10)
    expect(next.entities).toHaveLength(1)
  })

  it('does not mutate world state when no fixed step is due', () => {
    const world = createEmptyWorldState('plan')
    expect(advanceWorldSimulationSteps(world, { bricks: [] }, 0, {
      enableAi: false,
      directorPlaybackActive: false,
      directorSimulationStarted: false,
    })).toBe(world)
  })

  it('suspends rule decisions while continuous direction owns autonomous behavior', () => {
    const actor = createWorldEntity(worldEntityDefinitionById.get('knight')!, {
      id: 'runtime-rule-actor',
      controller: 'rule',
    })
    actor.autonomy.nextDecisionAtSeconds = 0
    const world = {
      ...createEmptyWorldState('continuous-director-plan'),
      paused: false,
      entities: [actor],
    }
    const suspended = advanceWorldSimulationSteps(world, { bricks: [], structures: [] }, 1, {
      enableAi: true,
      directorPlaybackActive: false,
      directorSimulationStarted: false,
      suspendAutomaticControllers: true,
    })
    const localRules = advanceWorldSimulationSteps(world, { bricks: [], structures: [] }, 1, {
      enableAi: true,
      directorPlaybackActive: false,
      directorSimulationStarted: false,
      suspendAutomaticControllers: false,
    })

    expect(suspended.elapsedSeconds).toBeGreaterThan(world.elapsedSeconds)
    expect(suspended.entities[0]?.activeCommand).toBeUndefined()
    expect(suspended.entities[0]?.commandQueue).toHaveLength(0)
    expect(localRules.entities[0]?.activeCommand?.type).toBe('wander')
  })

  it('keeps an authored scene frozen while director playback owns the performance lane', () => {
    const actor = createWorldEntity(worldEntityDefinitionById.get('knight')!, {
      id: 'scene-actor',
      controller: 'rule',
    })
    const dialogue = [
      { id: 'line-1', speakerId: actor.id, text: '第一句', durationSeconds: 0.05 },
      { id: 'line-2', speakerId: actor.id, text: '第二句', durationSeconds: 2 },
    ]
    const scenario: WorldScenarioRuntime = {
      id: 'frozen-scene',
      assetId: 'test',
      title: 'Frozen scene',
      description: 'Frozen scene',
      processedEventIds: [],
      castEntityIds: [actor.id],
      graph: {
        nodes: [
          { id: 'start', kind: 'start' },
          { id: 'scene-stage', kind: 'dialogue', title: 'Scene stage', description: 'Scene stage', lines: dialogue },
        ],
        edges: [{ id: 'e1', from: { nodeId: 'start', port: 'out' }, to: 'scene-stage' }],
      },
      graphState: {
        tokens: [{
          id: 'token-1',
          nodeId: 'scene-stage',
          status: 'dialogue',
          activatedAtSeconds: 0,
          triggerEventId: 'scene-event',
          dialogue: { lineIndex: 0, lineEndsAtSeconds: 0.05 },
        }],
        nodeRunCounts: {},
        nodeLastFiredAt: {},
        joinArrivals: {},
        consumedEventIds: [],
        nextTokenSeq: 1,
      },
    }
    const world = {
      ...createEmptyWorldState('frozen-scene-plan'),
      paused: false,
      entities: [actor],
      scenarios: [scenario],
    }
    const next = advanceWorldSimulationSteps(world, { bricks: [], structures: [] }, 2, {
      enableAi: false,
      directorPlaybackActive: true,
      directorSimulationStarted: true,
    })

    expect(next.elapsedSeconds).toBeCloseTo(0.2, 10)
    expect(next.scenarios[0].graphState?.tokens[0].dialogue?.lineIndex).toBe(0)
    expect(next.scenarios[0].graphState?.tokens[0].dialogue?.lineEndsAtSeconds).toBe(0.05)
  })
})

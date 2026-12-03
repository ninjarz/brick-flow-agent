import { describe, expect, it } from 'vitest'
import { makeBrick } from './planUtils'
import { createEmptyWorldState } from './worldEntity'
import {
  appendWorldSimulationBacklog,
  applyWorldSimulationPlanDelta,
  createWorldSimulationPlanDelta,
  isExpectedWorldSimulationWorkerResponse,
  isWorldSimulationSnapshotCurrent,
  worldSimulationWorkerProtocolVersion,
  type WorldSimulationWorkerResponse,
} from './worldSimulationWorkerProtocol'

describe('world simulation worker protocol', () => {
  it('bounds accumulated simulation work when a worker falls behind', () => {
    expect(appendWorldSimulationBacklog(2, 5)).toBe(3)
    expect(appendWorldSimulationBacklog(-1, 2)).toBe(2)
  })

  it('accepts only the current request for the current world', () => {
    const world = createEmptyWorldState('worker-plan')
    const response = {
      protocolVersion: worldSimulationWorkerProtocolVersion,
      requestId: 7,
      planRevision: 1,
      worldId: world.id,
      world,
    } satisfies WorldSimulationWorkerResponse
    expect(isExpectedWorldSimulationWorkerResponse(response, 7, world.id, 1)).toBe(true)
    expect(isExpectedWorldSimulationWorkerResponse(response, 6, world.id, 1)).toBe(false)
    expect(isExpectedWorldSimulationWorkerResponse(response, 7, 'another-world', 1)).toBe(false)
    expect(isExpectedWorldSimulationWorkerResponse(response, 7, world.id, 2)).toBe(false)
  })

  it('patches deletion-only terrain and falls back for combined edits or reordering', () => {
    const bricks = [0, 1, 2, 3].map(x => makeBrick('brick-2x4', 'gray', x, 0, 0))
    const previous = { bricks, structures: [] }
    const current = {
      bricks: [bricks[0], bricks[2]],
      structures: [{ id: 'wall', name: 'Wall', description: '', brickIds: [bricks[2].id] }],
    }
    const delta = createWorldSimulationPlanDelta(previous, current)!
    expect(delta.removedBrickIndices).toEqual([1, 3])
    expect(applyWorldSimulationPlanDelta(structuredClone(previous), structuredClone(delta))).toEqual(current)
    expect(createWorldSimulationPlanDelta(previous, { ...current, bricks: [...current.bricks].reverse() })).toBeUndefined()
    expect(createWorldSimulationPlanDelta(previous, {
      ...current, bricks: [{ ...bricks[0], pose: { ...bricks[0].pose, xStud: 8 } }, bricks[2]],
    })).toBeUndefined()
    expect(createWorldSimulationPlanDelta(current, previous)).toBeUndefined()
    const renamed = { ...current, structures: [{ ...current.structures[0], name: 'Curtain wall' }] }
    const structureDelta = createWorldSimulationPlanDelta(current, renamed)!
    expect(structureDelta.removedBrickIndices).toEqual([])
    expect(applyWorldSimulationPlanDelta(current, structureDelta).bricks).toBe(current.bricks)
    expect(applyWorldSimulationPlanDelta(current, structureDelta)).toEqual(renamed)
  })

  it('rejects a delayed step after geometry or controller options change without a world edit', () => {
    const world = createEmptyWorldState('worker-plan')
    const sent = { world, plan: { bricks: [], structures: [] }, options: { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false } }
    expect(isWorldSimulationSnapshotCurrent(sent, { ...sent, plan: { ...sent.plan } })).toBe(true)
    expect(isWorldSimulationSnapshotCurrent(sent, { ...sent, plan: { ...sent.plan, bricks: [] } })).toBe(false)
    expect(isWorldSimulationSnapshotCurrent(sent, { ...sent, plan: { ...sent.plan, structures: [] } })).toBe(false)
    expect(isWorldSimulationSnapshotCurrent(sent, { ...sent, options: { ...sent.options, enableAi: true } })).toBe(false)
  })
})

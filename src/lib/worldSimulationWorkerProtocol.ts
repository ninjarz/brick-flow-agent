import type { BuildPlan } from '../types/bricks'
import type { WorldState } from '../types/world'
import type { WorldSimulationRuntimeOptions } from './worldSimulationRuntime'

export const worldSimulationWorkerProtocolVersion = 3
export const maxWorldSimulationBacklogSteps = 3

type WorldSimulationPlan = Pick<BuildPlan, 'bricks' | 'structures'>
type WorldSimulationPlanDelta = {
  removedBrickIndices: number[]
  structures?: BuildPlan['structures']
}

export type WorldSimulationWorkerRequest = {
  protocolVersion: typeof worldSimulationWorkerProtocolVersion
  requestId: number
  world: WorldState
  planRevision: number
  plan?: WorldSimulationPlan
  planDelta?: WorldSimulationPlanDelta
  stepCount: number
  options: WorldSimulationRuntimeOptions
}

export type WorldSimulationWorkerResponse = {
  protocolVersion: typeof worldSimulationWorkerProtocolVersion
  requestId: number
  worldId: string
  planRevision: number
  world: WorldState
}

/** Terrain destruction keeps surviving bricks in order, so it can send only the removed positions. */
export const createWorldSimulationPlanDelta = (
  previous: WorldSimulationPlan,
  current: WorldSimulationPlan,
): WorldSimulationPlanDelta | undefined => {
  if (current.bricks === previous.bricks) return { removedBrickIndices: [], structures: current.structures }
  if (current.bricks.length >= previous.bricks.length) return undefined
  const removedBrickIndices: number[] = []
  let retained = 0
  for (let index = 0; index < previous.bricks.length; index += 1) {
    if (previous.bricks[index] === current.bricks[retained]) retained += 1
    else removedBrickIndices.push(index)
  }
  return retained === current.bricks.length
    ? { removedBrickIndices, ...(previous.structures !== current.structures ? { structures: current.structures } : {}) }
    : undefined
}

export const applyWorldSimulationPlanDelta = (
  previous: WorldSimulationPlan,
  delta: WorldSimulationPlanDelta,
): WorldSimulationPlan => {
  let removed = 0
  const bricks = delta.removedBrickIndices.length === 0 ? previous.bricks : previous.bricks.filter((_, index) => {
    if (delta.removedBrickIndices[removed] !== index) return true
    removed += 1
    return false
  })
  return { bricks, structures: 'structures' in delta ? delta.structures : previous.structures }
}

export const appendWorldSimulationBacklog = (
  currentSteps: number,
  incomingSteps: number,
  maximumSteps = maxWorldSimulationBacklogSteps,
) => Math.min(
  Math.max(0, Math.floor(maximumSteps)),
  Math.max(0, Math.floor(currentSteps)) + Math.max(0, Math.floor(incomingSteps)),
)

export const isExpectedWorldSimulationWorkerResponse = (
  response: WorldSimulationWorkerResponse,
  requestId: number,
  worldId: string,
  planRevision: number,
) => response.protocolVersion === worldSimulationWorkerProtocolVersion
  && response.requestId === requestId
  && response.worldId === worldId
  && response.planRevision === planRevision
  && response.world.id === worldId

export const isWorldSimulationSnapshotCurrent = (
  sent: { world: WorldState; plan: Pick<BuildPlan, 'bricks' | 'structures'>; options: WorldSimulationRuntimeOptions },
  current: { world: WorldState; plan: Pick<BuildPlan, 'bricks' | 'structures'>; options: WorldSimulationRuntimeOptions },
) => sent.world === current.world && sent.plan.bricks === current.plan.bricks && sent.plan.structures === current.plan.structures
  && sent.options.enableAi === current.options.enableAi
  && sent.options.directorPlaybackActive === current.options.directorPlaybackActive
  && sent.options.directorSimulationStarted === current.options.directorSimulationStarted
  && Boolean(sent.options.suspendAutomaticControllers) === Boolean(current.options.suspendAutomaticControllers)

/// <reference lib="webworker" />

import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import {
  applyWorldSimulationPlanDelta,
  createWorldSimulationWorldPatch,
  worldSimulationWorkerProtocolVersion,
  type WorldSimulationWorkerRequest,
  type WorldSimulationWorkerResponse,
} from '../lib/worldSimulationWorkerProtocol'

const workerScope = self as unknown as DedicatedWorkerGlobalScope
let cachedPlan: WorldSimulationWorkerRequest['plan']
let cachedRevision = -1
let cachedWorld: { requestId: number; world: import('../types/world').WorldState } | undefined

workerScope.onmessage = (event: MessageEvent<WorldSimulationWorkerRequest>) => {
  if (event.data.protocolVersion !== worldSimulationWorkerProtocolVersion) return
  if (event.data.plan) { cachedPlan = event.data.plan; cachedRevision = event.data.planRevision }
  else if (event.data.planDelta && cachedPlan && cachedRevision + 1 === event.data.planRevision) {
    cachedPlan = applyWorldSimulationPlanDelta(cachedPlan, event.data.planDelta)
    cachedRevision = event.data.planRevision
  }
  if (!cachedPlan || cachedRevision !== event.data.planRevision) throw new Error('SIMULATION_PLAN_REVISION_MISSING')
  const input = event.data.world
  const world = 'snapshot' in input ? input.snapshot
    : cachedWorld?.requestId === input.previousRequestId ? cachedWorld.world : undefined
  if (!world) throw new Error('SIMULATION_WORLD_REVISION_MISSING')
  const next = advanceWorldSimulationSteps(world, cachedPlan, event.data.stepCount, event.data.options)
  cachedWorld = { requestId: event.data.requestId, world: next }
  workerScope.postMessage({
    protocolVersion: worldSimulationWorkerProtocolVersion,
    requestId: event.data.requestId,
    worldId: world.id,
    planRevision: cachedRevision,
    worldPatch: createWorldSimulationWorldPatch(world, next),
  } satisfies WorldSimulationWorkerResponse)
}

export {}

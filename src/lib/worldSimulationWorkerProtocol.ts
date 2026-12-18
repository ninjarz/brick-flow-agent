import type { BuildPlan } from '../types/bricks'
import type { WorldEntity, WorldState } from '../types/world'
import {
  applyWorldHistoryPatch, applyWorldNarrativePatch, createWorldHistoryPatch, createWorldNarrativePatch,
  type WorldHistoryPatch, type WorldNarrativePatch,
} from './worldNarrativePatch'
import type { WorldSimulationRuntimeOptions } from './worldSimulationRuntime'

export const worldSimulationWorkerProtocolVersion = 5
export const maxWorldSimulationBacklogSteps = 3

type WorldSimulationPlan = Pick<BuildPlan, 'bricks' | 'structures'>
type WorldSimulationPlanDelta = {
  removedBrickIndices: number[]
  structures?: BuildPlan['structures']
}

export type WorldSimulationWorkerRequest = {
  protocolVersion: typeof worldSimulationWorkerProtocolVersion
  requestId: number
  world: { snapshot: WorldState } | { previousRequestId: number }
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
  worldPatch: WorldSimulationWorldPatch
}

type WorldSimulationWorldPatch = {
  fields: Partial<Omit<WorldState, 'events' | 'narrative'>>
  removed?: Array<'voyage' | 'scenarioAssetId' | 'appliedObjectEventIds' | 'cameraFocusRequest' | 'teleportCue'>
  events?: WorldHistoryPatch<WorldState['events'][number]>
  narrative?: WorldNarrativePatch
  entities?: Array<{ index: number; fields: Partial<WorldEntity>; removed?: Array<keyof WorldEntity> }>
}

export const createWorldSimulationWorldPatch = (base: WorldState, next: WorldState): WorldSimulationWorldPatch => {
  const fields: WorldSimulationWorldPatch['fields'] = {}
  const sameRoster = base.entities !== next.entities && base.entities.length === next.entities.length
    && next.entities.every((entity, index) => entity.id === base.entities[index].id)
  const copyChangedField = <Key extends keyof typeof fields>(key: Key) => {
    if (base[key] !== next[key] || !(key in base)) fields[key] = next[key]
  }
  for (const key of Object.keys(next) as Array<keyof WorldState>) {
    if (key !== 'events' && key !== 'narrative' && !(key === 'entities' && sameRoster)) copyChangedField(key)
  }
  const removed = (['voyage', 'scenarioAssetId', 'appliedObjectEventIds', 'cameraFocusRequest', 'teleportCue'] as const).filter(key => key in base && !(key in next))
  const patch: WorldSimulationWorldPatch = { fields, ...(removed.length > 0 ? { removed } : {}) }
  if (sameRoster) {
    const changed: NonNullable<WorldSimulationWorldPatch['entities']> = []
    for (const [index, entity] of next.entities.entries()) {
      const previous = base.entities[index]
      if (entity === previous) continue
      const fields: Partial<WorldEntity> = {}
      const copyEntityField = <Key extends keyof WorldEntity>(key: Key) => {
        if (entity[key] !== previous[key] || !(key in previous)) fields[key] = entity[key]
      }
      for (const key of Object.keys(entity) as Array<keyof WorldEntity>) copyEntityField(key)
      const removed = (Object.keys(previous) as Array<keyof WorldEntity>).filter(key => !(key in entity))
      if (removed.length || Object.keys(fields).length) changed.push({ index, fields, ...(removed.length ? { removed } : {}) })
    }
    if (changed.length) patch.entities = changed
  }
  if (next.narrative !== base.narrative) patch.narrative = createWorldNarrativePatch(base.narrative, next.narrative)
  if (next.events !== base.events) patch.events = createWorldHistoryPatch(base.events, next.events)
  return patch
}

export const applyWorldSimulationWorldPatch = (base: WorldState, patch: WorldSimulationWorldPatch): WorldState => {
  const next = { ...base, ...patch.fields }
  for (const key of patch.removed ?? []) delete next[key]
  if (patch.entities) {
    next.entities = [...base.entities]
    for (const { index, fields, removed } of patch.entities) {
      const entity = { ...base.entities[index], ...fields }
      for (const key of removed ?? []) delete (entity as Partial<WorldEntity>)[key]
      next.entities[index] = entity
    }
  }
  if (patch.narrative) next.narrative = applyWorldNarrativePatch(base.narrative, patch.narrative)
  if (patch.events) next.events = applyWorldHistoryPatch(base.events, patch.events)
  return next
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

/** Reuse only an acknowledged snapshot. First-person control mutates the active
 * actor between simulation pulses, so reference equality alone isn't enough
 * while local movement owns the actor. Ordinary story commands and watching do
 * not mutate the world in place, even when its cast has a "player" role. */
export const createWorldSimulationWorkerInput = (
  world: WorldState,
  confirmed: { requestId: number; world: WorldState } | undefined,
  localControlActive: boolean,
): WorldSimulationWorkerRequest['world'] => (
  !localControlActive && confirmed?.world === world
    ? { previousRequestId: confirmed.requestId }
    : { snapshot: world }
)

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
  && (response.worldPatch.fields.id ?? worldId) === worldId

export const isWorldSimulationSnapshotCurrent = (
  sent: { world: WorldState; plan: Pick<BuildPlan, 'bricks' | 'structures'>; options: WorldSimulationRuntimeOptions },
  current: { world: WorldState; plan: Pick<BuildPlan, 'bricks' | 'structures'>; options: WorldSimulationRuntimeOptions },
) => sent.world === current.world && sent.plan.bricks === current.plan.bricks && sent.plan.structures === current.plan.structures
  && sent.options.enableAi === current.options.enableAi
  && sent.options.directorPlaybackActive === current.options.directorPlaybackActive
  && sent.options.directorSimulationStarted === current.options.directorSimulationStarted
  && Boolean(sent.options.suspendAutomaticControllers) === Boolean(current.options.suspendAutomaticControllers)

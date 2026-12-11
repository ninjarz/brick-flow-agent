/**
 * Simulation-side support for scenario extensions v2 (docs/world_scenario_engine_extensions_zh.md):
 *
 * - E1 / T5: essential entities are downed instead of defeated, stay out of the simulation
 *   while downed and stand up again at 25% health.
 * - T2: `health-threshold` events for thresholds declared by active stages (S4 re-arming is
 *   implicit: an event fires whenever the ratio falls through the threshold from above).
 * - T1: `area-enter` / `area-exit` events from scenario areas (S1, S5, S6).
 */
import type { BuildPlan, PlacedBrick } from '../types/bricks'
import type { WorldEntity, WorldEvent, WorldScenarioArea, WorldScenarioRuntime, WorldScenarioTrigger, WorldState } from '../types/world'
import { getScenarioStructureBounds, isWorldEntityDowned, isWorldScenarioHalted } from './worldScenarioExtensions'
import { activeGraphWaitTriggers } from './worldScenarioGraph'

type ScenarioPlan = Pick<BuildPlan, 'bricks' | 'structures'>

export const essentialDownedSeconds = 8
export const essentialRecoveryHealthRatio = 0.25

/** Event types that only drive scenarios and are not written to character memories. */
export const scenarioSignalEventTypes = new Set<WorldEvent['type']>(['area-enter', 'area-exit', 'health-threshold', 'stage-timer'])

export const getDownedWorldEntityIds = (world: WorldState) => new Set(world.entities
  .filter((entity) => entity.essential && entity.health > 0 && isWorldEntityDowned(entity, world.elapsedSeconds))
  .map((entity) => entity.id))

/** Stand downed entities up again once their downed time is over. */
export const recoverDownedWorldEntities = (world: WorldState): WorldState => {
  let changed = false
  const entities = world.entities.map((entity) => {
    const until = entity.combat.downedUntilSeconds
    if (until === undefined || until > world.elapsedSeconds) return entity
    changed = true
    const recovered = Math.max(entity.health, Math.round(Math.max(1, entity.maxHealth) * essentialRecoveryHealthRatio))
    return {
      ...entity,
      health: entity.health > 0 ? recovered : entity.health,
      behaviorState: entity.health > 0 ? 'idle' as const : entity.behaviorState,
      combat: { ...entity.combat, downedUntilSeconds: undefined },
    }
  })
  return changed ? { ...world, entities } : world
}

const collectThresholdTriggers = (scenarios: WorldScenarioRuntime[]) => {
  const thresholds = new Map<string, { targetId: string; threshold: number }>()
  const visit = (trigger: WorldScenarioTrigger) => {
    for (const candidate of [trigger, ...(trigger.alternatives ?? [])]) {
      if (candidate.eventType !== 'health-threshold' || !candidate.targetId || candidate.threshold === undefined) continue
      thresholds.set(`${candidate.targetId}|${candidate.threshold}`, { targetId: candidate.targetId, threshold: candidate.threshold })
    }
  }
  for (const scenario of scenarios) {
    if (scenario.enabled === false || isWorldScenarioHalted(scenario)) continue
    for (const trigger of activeGraphWaitTriggers(scenario)) visit(trigger)
  }
  return [...thresholds.values()]
}

type AreaBounds = { minX: number; maxX: number; minZ: number; maxZ: number; minY?: number; maxY?: number }

const structureBoundsCache = new WeakMap<PlacedBrick[], Map<string, ReturnType<typeof getScenarioStructureBounds>>>()

const getCachedStructureBounds = (plan: ScenarioPlan, structureId: string) => {
  let byStructure = structureBoundsCache.get(plan.bricks)
  if (!byStructure) {
    byStructure = new Map()
    structureBoundsCache.set(plan.bricks, byStructure)
  }
  if (!byStructure.has(structureId)) byStructure.set(structureId, getScenarioStructureBounds(plan, structureId))
  return byStructure.get(structureId)
}

const areaContains = (area: WorldScenarioArea, plan: ScenarioPlan, point: { x: number; y: number; z: number }) => {
  const { shape } = area
  if (shape.kind === 'circle') return Math.hypot(point.x - shape.x, point.z - shape.z) <= shape.radius
  let bounds: AreaBounds | undefined
  if (shape.kind === 'box') {
    bounds = shape
  } else {
    const structureBounds = getCachedStructureBounds(plan, shape.structureId)
    if (!structureBounds) return false
    const padding = shape.padding ?? 0
    bounds = {
      minX: structureBounds.minX - padding,
      maxX: structureBounds.maxX + padding,
      minZ: structureBounds.minZ - padding,
      maxZ: structureBounds.maxZ + padding,
    }
  }
  return point.x >= bounds.minX && point.x <= bounds.maxX
    && point.z >= bounds.minZ && point.z <= bounds.maxZ
    && (bounds.minY === undefined || point.y >= bounds.minY)
    && (bounds.maxY === undefined || point.y <= bounds.maxY)
}

const sameIds = (left: string[], right: string[]) => left.length === right.length && left.every((id, index) => id === right[index])

const eventId = (timeSeconds: number, ...parts: Array<string | number>) => `event-${Math.round(timeSeconds * 1000)}-${parts.join('-')}`

/**
 * Runs inside the simulation step, after combat and movement and before events reach the
 * narrative. `entities` (visible, simulated entities) and `events` are mutated in place.
 */
export const applyScenarioSimulationPass = (
  previousEntities: WorldEntity[],
  entities: WorldEntity[],
  events: WorldEvent[],
  timeSeconds: number,
  scenarios: WorldScenarioRuntime[],
  plan: ScenarioPlan,
) => {
  const previousById = new Map(previousEntities.map((entity) => [entity.id, entity]))

  // E1 / T5: lethal damage on an essential entity downs it instead.
  for (let index = 0; index < entities.length; index += 1) {
    const entity = entities[index]
    if (!entity.essential || entity.health > 0) continue
    const previous = previousById.get(entity.id)
    if (!previous || previous.health <= 0) continue
    entities[index] = {
      ...entity,
      health: 1,
      behaviorState: 'idle',
      activeCommand: undefined,
      commandQueue: [],
      speech: undefined,
      navigation: { status: 'idle', path: [], pathIndex: 0 },
      combat: { ...entity.combat, isBlocking: false, downedUntilSeconds: timeSeconds + essentialDownedSeconds },
    }
    let converted = false
    for (let eventIndex = 0; eventIndex < events.length; eventIndex += 1) {
      const event = events[eventIndex]
      if (event.type !== 'defeated' || event.targetId !== entity.id) continue
      events[eventIndex] = { ...event, id: `${event.id}-downed`, type: 'downed' }
      converted = true
    }
    if (!converted) {
      const actorId = entity.combat.lastAttackerId ?? entity.id
      events.push({ id: eventId(timeSeconds, actorId, 'downed', entity.id), timeSeconds, type: 'downed', actorId, targetId: entity.id })
    }
  }

  // T2: thresholds declared by the active stages.
  for (const { targetId, threshold } of collectThresholdTriggers(scenarios)) {
    const current = entities.find((entity) => entity.id === targetId)
    const previous = previousById.get(targetId)
    if (!current || !previous) continue
    const previousRatio = previous.health / Math.max(1, previous.maxHealth)
    const currentRatio = current.health / Math.max(1, current.maxHealth)
    if (!(previousRatio > threshold && currentRatio <= threshold)) continue
    const actorId = current.combat.lastAttackerId ?? targetId
    events.push({
      id: eventId(timeSeconds, actorId, 'health-threshold', targetId, threshold),
      timeSeconds,
      type: 'health-threshold',
      actorId,
      targetId,
      threshold,
    })
  }

  // T1: area membership of living, visible actors (hidden and downed entities do not raise area events, S5/S6).
  const areas = scenarios.flatMap((scenario) => scenario.areas ?? [])
  if (areas.length === 0) return
  for (let index = 0; index < entities.length; index += 1) {
    const entity = entities[index]
    if (entity.kind !== 'actor' || entity.health <= 0 || isWorldEntityDowned(entity, timeSeconds)) continue
    const currentIds = areas.filter((area) => areaContains(area, plan, entity.transform)).map((area) => area.id)
    const previousIds = entity.areaIds
    if (previousIds === undefined) {
      // S1 (`suppressAreaEvents`) and first observation: initialise silently.
      entities[index] = { ...entity, areaIds: currentIds }
      continue
    }
    if (sameIds(previousIds, currentIds)) continue
    for (const areaId of previousIds) {
      if (currentIds.includes(areaId)) continue
      events.push({ id: eventId(timeSeconds, entity.id, 'area-exit', areaId), timeSeconds, type: 'area-exit', actorId: entity.id, targetId: areaId })
    }
    for (const areaId of currentIds) {
      if (previousIds.includes(areaId)) continue
      events.push({ id: eventId(timeSeconds, entity.id, 'area-enter', areaId), timeSeconds, type: 'area-enter', actorId: entity.id, targetId: areaId })
    }
    entities[index] = { ...entity, areaIds: currentIds }
  }
}

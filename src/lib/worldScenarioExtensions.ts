/**
 * Scenario engine extensions v2 (docs/world_scenario_engine_extensions_zh.md).
 *
 * Runtime support for the new conditions (C1–C8), actions (A1–A9), branch action
 * inheritance (R1), outcome locking and campaign halting (R3 / R8), plus the storage
 * parsing and import remapping those new shapes need. The simulation-side pieces
 * (area enter/exit T1, health thresholds T2, essential downing E1 / T5) live in the
 * simulation layer and only read / write the fields declared in `types/world.ts`.
 */
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import type { BuildPlan } from '../types/bricks'
import type {
  WorldEntity,
  WorldEntityControllerKind,
  WorldEvent,
  WorldNarrativeState,
  WorldRelationship,
  WorldRelationshipMetric,
  WorldScenarioAction,
  WorldScenarioArea,
  WorldScenarioCondition,
  WorldScenarioRuntime,
  WorldState,
  WorldTargetRef,
} from '../types/world'
import { getBrickBounds } from './planUtils'
import { normalizeTeleportAnimation } from './teleportAnimation'
import {
  createWorldEntityOccupancyIndex,
  findNearestAvailablePointInIndex,
  getWorldEntityCollisionRadius,
  isWorldEntityPositionOccupied,
  updateWorldEntityOccupancy,
} from './worldEntityCollision'
import {
  createWorldObstacleIndex,
  forEachWorldObstacleBounds,
  getWorldGroundBounds,
  someWorldObstacleBounds,
  someWorldObstacleBoundsAlongSegment,
  type WorldGroundBounds,
  type WorldObstacleIndex,
} from './worldObstacleIndex'
import { graphStageProgress } from './worldScenarioGraph'
import { createWorldVisibilityIndex } from './worldVisibility'

type ScenarioPlan = Pick<BuildPlan, 'bricks' | 'structures'>

const teleportSearchRadiusStuds = 6
const teleportFloorStepStuds = 0.85
const teleportWallClearanceStuds = 0.45
const teleportObstacleIndexCache = new WeakMap<BuildPlan['bricks'], WorldObstacleIndex>()

const getCachedTeleportObstacleIndex = (bricks: BuildPlan['bricks']) => {
  const cached = teleportObstacleIndexCache.get(bricks)
  if (cached) return cached
  const index = createWorldObstacleIndex(bricks)
  teleportObstacleIndexCache.set(bricks, index)
  return index
}

const segmentIntersectsAabb2d = (
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
) => {
  let near = 0
  let far = 1
  const dx = x2 - x1
  if (Math.abs(dx) < 1e-8) {
    if (x1 < minX || x1 > maxX) return false
  } else {
    const invX = 1 / dx
    const t1 = (minX - x1) * invX
    const t2 = (maxX - x1) * invX
    near = Math.max(near, Math.min(t1, t2))
    far = Math.min(far, Math.max(t1, t2))
    if (near > far) return false
  }
  const dz = z2 - z1
  if (Math.abs(dz) < 1e-8) {
    if (z1 < minZ || z1 > maxZ) return false
  } else {
    const invZ = 1 / dz
    const t1 = (minZ - z1) * invZ
    const t2 = (maxZ - z1) * invZ
    near = Math.max(near, Math.min(t1, t2))
    far = Math.min(far, Math.max(t1, t2))
    if (near > far) return false
  }
  return far >= 0 && near <= 1
}

const resolveTeleportStandY = (
  obstacleIndex: WorldObstacleIndex | undefined,
  point: { x: number; z: number },
  baseY: number,
  radius: number,
) => {
  if (!obstacleIndex) return baseY
  const maxFloorY = baseY + teleportFloorStepStuds
  let standY = baseY
  forEachWorldObstacleBounds(obstacleIndex, point.x - radius, point.x + radius, point.z - radius, point.z + radius, (item) => {
    if (
      item.maxY <= maxFloorY
      && item.maxY > standY
      && point.x >= item.minX - 0.001
      && point.x <= item.maxX + 0.001
      && point.z >= item.minZ - 0.001
      && point.z <= item.maxZ + 0.001
    ) {
      standY = item.maxY
    }
  })
  return standY
}

const isTeleportPointBlocked = (
  entity: WorldEntity,
  point: { x: number; z: number },
  baseY: number,
  obstacleIndex: WorldObstacleIndex | undefined,
  groundBounds: WorldGroundBounds | undefined,
) => {
  const radius = getWorldEntityCollisionRadius(entity)
  if (groundBounds && (
    point.x < groundBounds.minX + radius - 1e-6
    || point.x > groundBounds.maxX - radius + 1e-6
    || point.z < groundBounds.minZ + radius - 1e-6
    || point.z > groundBounds.maxZ - radius + 1e-6
  )) {
    return true
  }
  if (!obstacleIndex) return false
  const bodyHeight = worldEntityDefinitionById.get(entity.definitionId)?.body.heightStuds ?? 5
  const standY = resolveTeleportStandY(obstacleIndex, point, baseY, radius)
  return someWorldObstacleBounds(obstacleIndex, {
    minX: point.x - radius,
    maxX: point.x + radius,
    minZ: point.z - radius,
    maxZ: point.z + radius,
  }, (item) => (
    item.minY < standY + bodyHeight - 0.01
    && item.maxY > standY + 0.05
    && point.x > item.minX - radius
    && point.x < item.maxX + radius
    && point.z > item.minZ - radius
    && point.z < item.maxZ + radius
  ))
}

const isTeleportSeparatedByWall = (
  obstacleIndex: WorldObstacleIndex | undefined,
  from: { x: number; y: number; z: number },
  to: { x: number; z: number },
  standY: number,
  bodyHeight: number,
) => {
  if (!obstacleIndex) return false
  if (Math.hypot(to.x - from.x, to.z - from.z) <= 1e-3) return false
  const minWallTop = Math.max(from.y, standY) + teleportWallClearanceStuds
  const maxWallBottom = Math.min(from.y, standY) + bodyHeight - 0.01
  return someWorldObstacleBoundsAlongSegment(
    obstacleIndex,
    from.x,
    from.z,
    to.x,
    to.z,
    0.05,
    (item) => (
      item.minY < maxWallBottom
      && item.maxY > minWallTop
      && segmentIntersectsAabb2d(from.x, from.z, to.x, to.z, item.minX, item.maxX, item.minZ, item.maxZ)
    ),
  )
}

// ---------------------------------------------------------------------------
// Type guards
// ---------------------------------------------------------------------------

export const scenarioExtensionConditionTypes = [
  'in-area', 'near-entity', 'relationship', 'stage-status', 'party-at-area', 'party-size', 'definition', 'stage-elapsed', 'alive-count', 'entity-downed', 'voyage-docked',
] as const

export type ScenarioExtensionCondition = Extract<WorldScenarioCondition, { type: typeof scenarioExtensionConditionTypes[number] }>

export const isScenarioExtensionCondition = (condition: WorldScenarioCondition): condition is ScenarioExtensionCondition => (
  (scenarioExtensionConditionTypes as readonly string[]).includes(condition.type)
)

export const scenarioExtensionActionTypes = [
  'teleport', 'adjust-relationship', 'set-outcome', 'set-definition', 'set-health', 'revoke-clue',
  'set-controller', 'set-scenario-state', 'set-essential', 'start-voyage',
] as const

export type ScenarioExtensionAction = Extract<WorldScenarioAction, { type: typeof scenarioExtensionActionTypes[number] }>

export const isScenarioExtensionAction = (action: WorldScenarioAction): action is ScenarioExtensionAction => (
  (scenarioExtensionActionTypes as readonly string[]).includes(action.type)
)

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

export const isWorldEntityDowned = (entity: Pick<WorldEntity, 'combat'>, nowSeconds: number) => (
  (entity.combat.downedUntilSeconds ?? Number.NEGATIVE_INFINITY) > nowSeconds
)

const isEntityHidden = (world: WorldState, entityId: string) => (
  world.hiddenTargets.some((target) => target.kind === 'entity' && target.id === entityId)
)

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

export const readWorldRelationshipMetric = (
  narrative: WorldNarrativeState,
  fromId: string,
  toId: string,
  metric: WorldRelationshipMetric,
) => {
  const relationship = narrative.relationshipsByEntityId[fromId]?.[toId]
  const affinity = relationship?.affinity ?? 0
  if (metric === 'affinity') return affinity
  if (metric === 'trust') return relationship?.trust ?? Math.max(0, affinity)
  if (metric === 'hostility') return relationship?.hostility ?? Math.max(0, -affinity)
  return relationship?.fear ?? 0
}

const compare = (actual: number, comparison: 'gte' | 'lte', value: number) => (
  comparison === 'gte' ? actual >= value : actual <= value
)

/** Entity ids an action refers to; used for cast inference and import checks. */
export const scenarioActionEntityIds = (action: WorldScenarioAction): string[] => {
  switch (action.type) {
    case 'add-story': return action.characterIds ?? []
    case 'world-object': return action.actorId ? [action.actorId] : []
    case 'set-visibility': return action.target.kind === 'entity' ? [action.target.id] : []
    case 'join-party': return [action.entityId, action.leaderId]
    case 'teleport': return [action.entityId, ...(action.target.kind === 'entity' ? [action.target.id] : [])]
    case 'adjust-relationship': return [action.fromId, action.toId]
    case 'set-outcome':
    case 'set-faction-relation':
    case 'set-scenario-state':
      return []
    default: return [action.entityId]
  }
}

// ---------------------------------------------------------------------------
// Conditions (C1–C8)
// ---------------------------------------------------------------------------

export type ScenarioConditionContext = {
  /** Node graph token activation time (`stage-elapsed`). */
  activatedAtSeconds?: number
}

export const evaluateScenarioExtensionCondition = (
  world: WorldState,
  condition: ScenarioExtensionCondition,
  context: ScenarioConditionContext = {},
): boolean => {
  const now = world.elapsedSeconds
  switch (condition.type) {
    case 'in-area': {
      const entity = world.entities.find((candidate) => candidate.id === condition.entityId)
      return Boolean(entity?.areaIds?.includes(condition.areaId))
    }
    case 'near-entity': {
      const actor = world.entities.find(entity => entity.id === condition.entityId)
      const target = world.entities.find(entity => entity.id === condition.targetId)
      if (!actor || !target || actor.id === target.id || actor.health <= 0 || target.health <= 0
        || isEntityHidden(world, actor.id) || isEntityHidden(world, target.id)) return false
      const { x, y, z } = actor.transform
      const { x: dx, y: dy, z: dz } = target.transform
      const max = condition.maxDistanceStuds
      return (x - dx) ** 2 + (y - dy) ** 2 + (z - dz) ** 2 <= max ** 2
    }
    case 'relationship':
      return compare(
        readWorldRelationshipMetric(world.narrative, condition.fromId, condition.toId, condition.metric),
        condition.comparison,
        condition.value,
      )
    case 'stage-status': {
      const scenario = world.scenarios.find((candidate) => candidate.id === condition.scenarioId)
      if (!scenario) return false
      const progress = graphStageProgress(scenario, condition.stageId)
      if (!progress) return false
      if (condition.status && progress.status !== condition.status) return false
      if (condition.minRuns !== undefined && progress.runs < condition.minRuns) return false
      return true
    }
    case 'party-at-area': {
      const byId = new Map(world.entities.map(e => [e.id, e]))
      const party = world.parties.find(p => p.leaderId === condition.leaderId)
      // No party in a standalone playtest: still wait for the real leader.
      const active = party?.members.filter(m => m.status === 'active').map(m => m.entityId) ?? [condition.leaderId]
      return active.every(id => {
        const actor = byId.get(id)
        return !actor || actor.health <= 0 || isWorldEntityDowned(actor, now) || isEntityHidden(world, id)
          || actor.areaIds?.includes(condition.areaId)
      })
    }
    case 'party-size': {
      const party = world.parties.find((candidate) => candidate.leaderId === condition.leaderId)
      if (!party) return compare(0, condition.comparison, condition.value)
      const aliveOnly = condition.aliveOnly ?? true
      const count = party.members.filter((member) => {
        if (condition.status && member.status !== condition.status) return false
        if (!aliveOnly) return true
        const entity = world.entities.find((candidate) => candidate.id === member.entityId)
        // S6: a downed essential entity keeps 1 health, so it still counts as alive.
        return Boolean(entity && entity.health > 0)
      }).length
      return compare(count, condition.comparison, condition.value)
    }
    case 'definition':
      return world.entities.some((entity) => entity.id === condition.entityId && entity.definitionId === condition.definitionId)
    case 'voyage-docked':
      return world.voyage?.phase === 'docked' && !world.voyage.walking
        && world.voyage.passengerIds.includes(condition.entityId)
    case 'stage-elapsed': {
      const activatedAt = context.activatedAtSeconds ?? 0
      return compare(now - activatedAt, condition.comparison, condition.seconds)
    }
    case 'alive-count': {
      const count = condition.entityIds.filter((entityId) => {
        const entity = world.entities.find((candidate) => candidate.id === entityId)
        if (!entity || entity.health <= 0) return false
        return condition.includeHidden || !isEntityHidden(world, entityId)
      }).length
      return compare(count, condition.comparison, condition.value)
    }
    case 'entity-downed': {
      const entity = world.entities.find((candidate) => candidate.id === condition.entityId)
      return Boolean(entity && isWorldEntityDowned(entity, now)) === condition.downed
    }
  }
}

// ---------------------------------------------------------------------------
// Scenario effects (set-outcome / set-scenario-state) applied after evaluation
// ---------------------------------------------------------------------------

export type ScenarioEffect =
  | { kind: 'outcome'; scenarioId: string; outcomeId: string; lock: boolean; haltCampaign: boolean }
  | { kind: 'state'; scenarioId: string; state: 'enabled' | 'disabled' | 'halted'; reason?: string }

const haltScenario = (scenario: WorldScenarioRuntime, nowSeconds: number, reason: string): WorldScenarioRuntime => ({
  ...scenario,
  haltedAtSeconds: nowSeconds,
  haltReason: reason.slice(0, 180),
  ...(scenario.graphState ? { graphState: { ...scenario.graphState, tokens: [] } } : {}),
})

export const isWorldScenarioHalted = (scenario: Pick<WorldScenarioRuntime, 'haltedAtSeconds'>) => (
  scenario.haltedAtSeconds !== undefined
)

// Compare the full persisted reason rather than splitting it: imported ids may contain ':'.
export const campaignHaltReason = (scenarioId: string, outcomeId: string) => (
  `campaign:${scenarioId}:${outcomeId}`.slice(0, 180)
)

/**
 * R3 / R8: the first locked outcome wins; `haltCampaign` stops every other storyline in the
 * same campaign that has not locked its own outcome. Halting is terminal.
 */
export const applyScenarioEffects = (
  scenarios: WorldScenarioRuntime[],
  effects: ScenarioEffect[],
  nowSeconds: number,
): WorldScenarioRuntime[] => {
  let next = scenarios
  for (const effect of effects) {
    if (effect.kind === 'outcome') {
      next = next.map((scenario) => scenario.id === effect.scenarioId && !scenario.outcomeLocked
        ? { ...scenario, outcomeId: effect.outcomeId, ...(effect.lock ? { outcomeLocked: true } : {}) }
        : scenario)
      if (effect.haltCampaign) {
        const source = next.find((scenario) => scenario.id === effect.scenarioId)
        const campaignId = source?.campaignId
        if (campaignId) {
          next = next.map((scenario) => (
            scenario.id !== effect.scenarioId
            && scenario.campaignId === campaignId
            && !scenario.outcomeLocked
            && !isWorldScenarioHalted(scenario)
          ) ? haltScenario(scenario, nowSeconds, campaignHaltReason(effect.scenarioId, effect.outcomeId)) : scenario)
        }
      }
      continue
    }
    next = next.map((scenario) => {
      if (scenario.id !== effect.scenarioId || isWorldScenarioHalted(scenario)) return scenario
      if (effect.state === 'enabled') return scenario.enabled === false ? { ...scenario, enabled: true } : scenario
      if (effect.state === 'disabled') return scenario.enabled === false ? scenario : { ...scenario, enabled: false }
      return haltScenario(scenario, nowSeconds, effect.reason ?? 'set-scenario-state')
    })
  }
  return next
}

// ---------------------------------------------------------------------------
// Actions (A1–A9)
// ---------------------------------------------------------------------------

const appendScenarioLog = (world: WorldState, scenarioId: string, event: WorldEvent, title: string, body: string): WorldState => ({
  ...world,
  narrative: {
    ...world.narrative,
    stories: [...world.narrative.stories, {
      id: `scenario-action-log-${scenarioId}-${event.id}-${world.narrative.stories.length}`,
      title,
      body,
      createdAtSeconds: world.elapsedSeconds,
      eventIds: [event.id],
      source: 'local' as const,
    }].slice(-40),
  },
})

const parsePointId = (id: string) => {
  if (!id.startsWith('point:')) return undefined
  const coordinates = id.slice('point:'.length).split(',').map(Number)
  if (coordinates.length !== 3 || !coordinates.every(Number.isFinite)) return undefined
  const [x, y, z] = coordinates
  return { x, y, z }
}

export const getScenarioStructureBounds = (plan: ScenarioPlan | undefined, structureId: string) => {
  const structure = plan?.structures?.find((candidate) => candidate.id === structureId)
  if (!structure || !plan) return undefined
  const brickIds = new Set(structure.brickIds)
  let bounds: { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number } | undefined
  for (const brick of plan.bricks) {
    if (!brickIds.has(brick.id)) continue
    const brickBounds = getBrickBounds(brick)
    if (!brickBounds) continue
    bounds = bounds
      ? {
          minX: Math.min(bounds.minX, brickBounds.minX), maxX: Math.max(bounds.maxX, brickBounds.maxX),
          minY: Math.min(bounds.minY, brickBounds.minY), maxY: Math.max(bounds.maxY, brickBounds.maxY),
          minZ: Math.min(bounds.minZ, brickBounds.minZ), maxZ: Math.max(bounds.maxZ, brickBounds.maxZ),
        }
      : { ...brickBounds }
  }
  return bounds
}

const resolveTeleportPoint = (
  world: WorldState,
  plan: ScenarioPlan | undefined,
  entity: WorldEntity,
  target: WorldTargetRef,
) => {
  if (target.kind === 'waypoint') return parsePointId(target.id)
  if (target.kind === 'entity') {
    const anchor = world.entities.find((candidate) => candidate.id === target.id)
    if (!anchor) return undefined
    const dx = entity.transform.x - anchor.transform.x
    const dz = entity.transform.z - anchor.transform.z
    const length = Math.hypot(dx, dz)
    const [ux, uz] = length > 1e-3 ? [dx / length, dz / length] : [1, 0]
    return { x: anchor.transform.x + ux * 1.6, y: anchor.transform.y, z: anchor.transform.z + uz * 1.6 }
  }
  if (target.kind === 'structure') {
    const bounds = getScenarioStructureBounds(plan, target.id)
    if (!bounds) return undefined
    return { x: (bounds.minX + bounds.maxX) / 2, y: Math.max(0, bounds.minY), z: (bounds.minZ + bounds.maxZ) / 2 }
  }
  return undefined
}

const placeEntity = (
  entity: WorldEntity,
  point: { x: number; y: number; z: number },
  rotationRadians: number | undefined,
  suppressAreaEvents: boolean,
): WorldEntity => ({
  ...entity,
  transform: {
    x: point.x,
    y: point.y,
    z: point.z,
    rotationRadians: rotationRadians ?? entity.transform.rotationRadians,
  },
  activeCommand: undefined,
  commandQueue: [],
  navigation: { status: 'idle', path: [], pathIndex: 0 },
  behaviorState: entity.behaviorState === 'dead' ? 'dead' : 'idle',
  ...(entity.physics ? { physics: { ...entity.physics, vx: 0, vy: 0, vz: 0, combatJump: undefined } } : {}),
  // S1: `areaIds: undefined` makes the next simulation step re-initialise area membership silently.
  ...(suppressAreaEvents ? { areaIds: undefined } : {}),
})

const writeRelationship = (
  narrative: WorldNarrativeState,
  fromId: string,
  toId: string,
  deltas: { affinity?: number; trust?: number; hostility?: number; fear?: number },
  nowSeconds: number,
): WorldNarrativeState => {
  const current = narrative.relationshipsByEntityId[fromId]?.[toId]
  const next: WorldRelationship = {
    ...current,
    targetEntityId: toId,
    affinity: clamp((current?.affinity ?? 0) + (deltas.affinity ?? 0), -100, 100),
    trust: clamp(readWorldRelationshipMetric(narrative, fromId, toId, 'trust') + (deltas.trust ?? 0), 0, 100),
    hostility: clamp(readWorldRelationshipMetric(narrative, fromId, toId, 'hostility') + (deltas.hostility ?? 0), 0, 100),
    fear: clamp(readWorldRelationshipMetric(narrative, fromId, toId, 'fear') + (deltas.fear ?? 0), 0, 100),
    encounters: current?.encounters ?? 0,
    lastEventType: current?.lastEventType ?? 'interaction',
    updatedAtSeconds: nowSeconds,
  }
  return {
    ...narrative,
    relationshipsByEntityId: {
      ...narrative.relationshipsByEntityId,
      [fromId]: { ...narrative.relationshipsByEntityId[fromId], [toId]: next },
    },
  }
}

const updateEntity = (world: WorldState, entityId: string, update: (entity: WorldEntity) => WorldEntity): WorldState => ({
  ...world,
  entities: world.entities.map((entity) => entity.id === entityId ? update(entity) : entity),
})

export const applyScenarioExtensionAction = (
  world: WorldState,
  scenario: WorldScenarioRuntime,
  action: ScenarioExtensionAction,
  event: WorldEvent,
  plan: ScenarioPlan | undefined,
  effects: ScenarioEffect[],
): WorldState => {
  const now = world.elapsedSeconds
  const findEntity = (entityId: string) => world.entities.find((candidate) => candidate.id === entityId)

  if (action.type === 'set-outcome') {
    effects.push({
      kind: 'outcome',
      scenarioId: scenario.id,
      outcomeId: action.outcomeId,
      lock: action.lock ?? true,
      haltCampaign: action.haltCampaign ?? false,
    })
    return world
  }
  if (action.type === 'set-scenario-state') {
    effects.push({ kind: 'state', scenarioId: action.scenarioId, state: action.state, reason: action.reason })
    return world
  }
  if (action.type === 'adjust-relationship') {
    if (!findEntity(action.fromId) || !findEntity(action.toId)) {
      return appendScenarioLog(world, scenario.id, event, 'Scenario action skipped', `adjust-relationship: ${action.fromId} → ${action.toId}`)
    }
    const deltas = {
      affinity: action.affinityDelta,
      trust: action.trustDelta,
      hostility: action.hostilityDelta,
      fear: action.fearDelta,
    }
    let narrative = writeRelationship(world.narrative, action.fromId, action.toId, deltas, now)
    if (action.mutual) narrative = writeRelationship(narrative, action.toId, action.fromId, deltas, now)
    return { ...world, narrative }
  }
  if (action.type === 'revoke-clue') {
    const clues = world.narrative.cluesByEntityId[action.entityId]
    if (!clues?.some((clue) => clue.id === action.clueId)) return world
    return {
      ...world,
      narrative: {
        ...world.narrative,
        cluesByEntityId: {
          ...world.narrative.cluesByEntityId,
          [action.entityId]: clues.filter((clue) => clue.id !== action.clueId),
        },
      },
    }
  }

  const entity = findEntity(action.entityId)
  if (!entity) return appendScenarioLog(world, scenario.id, event, 'Scenario action skipped', `${action.type}: ${action.entityId} not found`)
  // S10: actions never touch a dead entity (and never revive it).
  if (entity.health <= 0) return appendScenarioLog(world, scenario.id, event, 'Scenario action skipped', `${action.type}: ${action.entityId} is dead`)

  if (action.type === 'start-voyage') {
    const voyage = world.voyage
    if (!voyage || !voyage.passengerIds.includes(entity.id)) {
      return appendScenarioLog(world, scenario.id, event, 'Scenario action skipped', `start-voyage: no route for ${entity.id}`)
    }
    if (action.landing) {
      // Consume the shore route once. Re-evaluating a token after reload
      // must never move a party already inland back to the gangway.
      if (voyage.phase !== 'docked' || !voyage.landing?.length || voyage.walking) return world
      return { ...world, voyage: { ...voyage, walking: 'landing', routes: voyage.landing, landing: undefined } }
    }
    if (voyage.phase !== 'idle') return world
    return {
      ...world,
      voyage: { ...voyage, phase: 'boarding', walking: voyage.routes?.length ? 'boarding' : undefined },
      cameraFocusRequest: { id: `${event.id}:${entity.id}:${now}`, entityId: entity.id, requestedAtSeconds: now },
    }
  }
  if (action.type === 'set-essential') {
    if (Boolean(entity.essential) === action.essential) return world
    return updateEntity(world, entity.id, (current) => ({ ...current, essential: action.essential }))
  }
  if (action.type === 'set-health') {
    const maxHealth = Math.max(1, entity.maxHealth)
    const nextHealth = action.mode === 'set-ratio'
      ? clamp(Math.round(maxHealth * action.value), 1, maxHealth)
      : action.mode === 'heal'
        ? clamp(entity.health + Math.max(0, action.value), 1, maxHealth)
        : clamp(entity.health - Math.max(0, action.value), 1, maxHealth)
    if (nextHealth === entity.health) return world
    const deferSeconds = action.mode === 'damage' && nextHealth < entity.health
      ? clamp(action.deferSupportSeconds ?? 0, 0, 30) : 0
    return updateEntity(world, entity.id, (current) => ({
      ...current,
      health: nextHealth,
      combat: {
        ...current.combat,
        // E1: scenario healing above 1 ends a downed state early.
        ...(nextHealth > 1 && current.combat.downedUntilSeconds !== undefined ? { downedUntilSeconds: undefined } : {}),
        ...(deferSeconds > 0 ? {
          deferSupportUntilSeconds: Math.max(current.combat.deferSupportUntilSeconds ?? 0, now + deferSeconds),
        } : {}),
      },
    }))
  }
  if (action.type === 'set-definition') {
    const name = action.identity?.name?.trim()
    const description = action.identity?.description?.trim()
    const identity = { ...(name ? { name } : {}), ...(description ? { description } : {}) }
    if (entity.definitionId === action.definitionId) {
      return name || description ? updateEntity(world, entity.id, (current) => ({ ...current, ...identity })) : world
    }
    const definition = worldEntityDefinitionById.get(action.definitionId)
    if (!definition) return appendScenarioLog(world, scenario.id, event, 'Scenario action skipped', `set-definition: unknown ${action.definitionId}`)
    const nextMax = Math.max(1, definition.combat.maxHealth)
    const mode = action.healthMode ?? 'keep-ratio'
    const nextHealth = mode === 'full'
      ? nextMax
      : mode === 'keep-value'
        ? clamp(entity.health, 1, nextMax)
        : clamp(Math.round((entity.health / Math.max(1, entity.maxHealth)) * nextMax), 1, nextMax)
    return updateEntity(world, entity.id, (current) => ({
      ...current,
      ...identity,
      definitionId: definition.id,
      kind: definition.kind,
      maxHealth: nextMax,
      health: nextHealth,
    }))
  }
  if (action.type === 'set-controller') {
    // S9: hidden, dead or downed targets keep the current controller.
    if (isEntityHidden(world, entity.id) || isWorldEntityDowned(entity, now)) {
      return appendScenarioLog(world, scenario.id, event, 'Scenario action skipped', `set-controller: ${entity.id} unavailable`)
    }
    const cameraFocusRequest = action.focusCamera === true
      ? { id: `${event.id}:${entity.id}:${now}`, entityId: entity.id, requestedAtSeconds: now }
      : world.cameraFocusRequest
    if (entity.controller === action.controller) {
      return action.focusCamera === true ? { ...world, cameraFocusRequest } : world
    }
    const demoted: WorldEntityControllerKind = 'rule'
    const entities = world.entities.map((candidate) => {
      if (candidate.id === entity.id) return { ...candidate, controller: action.controller }
      if (action.controller === 'player' && candidate.controller === 'player') return { ...candidate, controller: demoted }
      return candidate
    })
    const parties = action.controller === 'player' && entity.partyId
      ? world.parties.map((party) => party.id === entity.partyId && party.members.some((member) => member.entityId === entity.id)
        ? { ...party, leaderId: entity.id }
        : party)
      : world.parties
    return { ...world, entities, parties, ...(cameraFocusRequest ? { cameraFocusRequest } : {}) }
  }
  // teleport
  const point = resolveTeleportPoint(world, plan, entity, action.target)
  if (!point) return appendScenarioLog(world, scenario.id, event, 'Scenario action skipped', `teleport: ${entity.id} → ${action.target.kind}:${action.target.id}`)
  const suppress = action.suppressAreaEvents ?? false
  const party = action.includeParty && entity.partyId
    ? world.parties.find((candidate) => candidate.id === entity.partyId)
    : undefined
  const followerIds = (party?.members ?? [])
    .map((member) => member.entityId)
    .filter((id) => id !== entity.id)
  const movingIds = new Set<string>([entity.id, ...followerIds])
  const visibility = plan && plan.bricks.length > 0
    ? createWorldVisibilityIndex(world, plan.bricks, plan.structures ?? [])
    : undefined
  const visibleBricks = visibility?.visibleBricks ?? []
  const obstacleIndex = visibleBricks.length > 0 ? getCachedTeleportObstacleIndex(visibleBricks) : undefined
  const groundBounds = visibleBricks.length > 0 ? getWorldGroundBounds(visibleBricks) : undefined
  const staticOccupants = world.entities.filter((candidate) => (
    !movingIds.has(candidate.id) && !isEntityHidden(world, candidate.id)
  ))
  const occupancy = createWorldEntityOccupancyIndex(staticOccupants, now)

  const primaryProbe: WorldEntity = { ...entity, transform: { ...entity.transform, y: point.y } }
  const safePrimaryGround = findNearestAvailablePointInIndex(
    primaryProbe,
    { x: point.x, z: point.z },
    occupancy,
    (candidate) => isTeleportPointBlocked(primaryProbe, candidate, point.y, obstacleIndex, groundBounds),
    teleportSearchRadiusStuds,
  )
  if (!safePrimaryGround) {
    return appendScenarioLog(world, scenario.id, event, 'Scenario action skipped', `teleport: ${entity.id} no standable point near ${action.target.kind}:${action.target.id}`)
  }
  const primaryRadius = getWorldEntityCollisionRadius(primaryProbe)
  const primaryPoint = {
    x: safePrimaryGround.x,
    y: resolveTeleportStandY(obstacleIndex, safePrimaryGround, point.y, primaryRadius),
    z: safePrimaryGround.z,
  }
  const placedPrimary = placeEntity(entity, primaryPoint, action.rotationRadians, suppress)
  updateWorldEntityOccupancy(occupancy, placedPrimary, now)

  const placedById = new Map<string, WorldEntity>([[entity.id, placedPrimary]])
  const emptyOccupancy = createWorldEntityOccupancyIndex([])
  followerIds.forEach((followerId, followerIndex) => {
    const candidate = world.entities.find((item) => item.id === followerId)
    if (!candidate || candidate.health <= 0) return
    const angle = (followerIndex / Math.max(1, followerIds.length)) * Math.PI * 2
    const ringPoint = { x: primaryPoint.x + Math.cos(angle) * 1.6, z: primaryPoint.z + Math.sin(angle) * 1.6 }
    const followerProbe: WorldEntity = { ...candidate, transform: { ...candidate.transform, y: primaryPoint.y } }
    const followerRadius = getWorldEntityCollisionRadius(followerProbe)
    const followerHeight = worldEntityDefinitionById.get(candidate.definitionId)?.body.heightStuds ?? 5
    const isFollowerBlocked = (pt: { x: number; z: number }) => {
      if (isTeleportPointBlocked(followerProbe, pt, primaryPoint.y, obstacleIndex, groundBounds)) return true
      const standY = resolveTeleportStandY(obstacleIndex, pt, primaryPoint.y, followerRadius)
      return isTeleportSeparatedByWall(obstacleIndex, primaryPoint, pt, standY, followerHeight)
    }
    let safeGround: { x: number; z: number } | undefined
    if (!isFollowerBlocked(ringPoint) && !isWorldEntityPositionOccupied(occupancy, followerProbe, ringPoint)) {
      safeGround = ringPoint
    } else {
      safeGround = findNearestAvailablePointInIndex(
        followerProbe,
        { x: primaryPoint.x, z: primaryPoint.z },
        occupancy,
        isFollowerBlocked,
        teleportSearchRadiusStuds,
      ) ?? findNearestAvailablePointInIndex(
        followerProbe,
        { x: primaryPoint.x, z: primaryPoint.z },
        emptyOccupancy,
        isFollowerBlocked,
        teleportSearchRadiusStuds,
      ) ?? { x: primaryPoint.x, z: primaryPoint.z }
    }
    const followerPoint = {
      x: safeGround.x,
      y: resolveTeleportStandY(obstacleIndex, safeGround, primaryPoint.y, followerRadius),
      z: safeGround.z,
    }
    const placedFollower = placeEntity(candidate, followerPoint, action.rotationRadians, suppress)
    placedById.set(candidate.id, placedFollower)
    updateWorldEntityOccupancy(occupancy, placedFollower, now)
  })

  const { x, y, z } = entity.transform
  const animation = normalizeTeleportAnimation(action.animation)
  const distance = Math.hypot(x - primaryPoint.x, y - primaryPoint.y, z - primaryPoint.z)
  // Only authored effects opt into short moves. The landing and graph are immediate.
  const movedFarEnough = animation ? distance > 0 : distance >= 1.5
  // Background staging must not replace the featured move in this tick’s single cue slot.
  const keepAuthoredCue = !animation && world.teleportCue?.atSeconds === now && world.teleportCue.animation !== undefined
  return {
    ...world,
    entities: world.entities.map((candidate) => placedById.get(candidate.id) ?? candidate),
    // Only the lead actor seeds a burst; a whole party never multiplies the effects.
    ...(movedFarEnough && !keepAuthoredCue && !isEntityHidden(world, entity.id) ? { teleportCue: {
      id: `${scenario.id}:${event.id}:${entity.id}:${now}:${primaryPoint.x},${primaryPoint.y},${primaryPoint.z}`,
      atSeconds: now, from: { x, y, z }, to: primaryPoint,
      ...(animation ? { entityId: entity.id, animation } : {}),
    } } : {}),
    ...(action.focusCamera === true ? { cameraFocusRequest: {
      id: `${event.id}:${entity.id}:${now}:arrival`,
      entityId: entity.id,
      requestedAtSeconds: now,
      kind: 'arrival' as const,
    } } : {}),
  }
}

// ---------------------------------------------------------------------------
// Storage parsing
// ---------------------------------------------------------------------------

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const isComparison = (value: unknown): value is 'gte' | 'lte' => value === 'gte' || value === 'lte'
const isMetric = (value: unknown): value is WorldRelationshipMetric => (
  value === 'affinity' || value === 'trust' || value === 'hostility' || value === 'fear'
)
const isController = (value: unknown): value is WorldEntityControllerKind => value === 'rule' || value === 'player' || value === 'ai'
const shortString = (value: unknown, max = 180) => typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined

const parseTarget = (value: unknown): WorldTargetRef | undefined => {
  if (!isRecord(value) || typeof value.id !== 'string' || !value.id.trim()) return undefined
  if (!['entity', 'brick', 'structure', 'waypoint'].includes(String(value.kind))) return undefined
  return { kind: value.kind as WorldTargetRef['kind'], id: value.id.trim() } as WorldTargetRef
}

export const parseStoredScenarioExtensionCondition = (value: Record<string, unknown>): ScenarioExtensionCondition | undefined => {
  if (value.type === 'in-area') {
    const entityId = shortString(value.entityId)
    const areaId = shortString(value.areaId)
    return entityId && areaId ? { type: 'in-area', entityId, areaId } : undefined
  }
  if (value.type === 'near-entity') {
    const entityId = shortString(value.entityId)
    const targetId = shortString(value.targetId)
    if (!entityId || !targetId || !isFiniteNumber(value.maxDistanceStuds)) return undefined
    return { type: 'near-entity', entityId, targetId, maxDistanceStuds: clamp(value.maxDistanceStuds, 0.5, 128) }
  }
  if (value.type === 'relationship') {
    const fromId = shortString(value.fromId)
    const toId = shortString(value.toId)
    if (!fromId || !toId || !isMetric(value.metric) || !isComparison(value.comparison) || !isFiniteNumber(value.value)) return undefined
    return { type: 'relationship', fromId, toId, metric: value.metric, comparison: value.comparison, value: clamp(value.value, -100, 100) }
  }
  if (value.type === 'stage-status') {
    const scenarioId = shortString(value.scenarioId)
    const stageId = shortString(value.stageId)
    if (!scenarioId || !stageId) return undefined
    return {
      type: 'stage-status',
      scenarioId,
      stageId,
      ...(value.status === 'locked' || value.status === 'active' || value.status === 'completed' ? { status: value.status } : {}),
      ...(isFiniteNumber(value.minRuns) ? { minRuns: Math.max(0, Math.floor(value.minRuns)) } : {}),
    }
  }
  if (value.type === 'party-at-area') {
    const leaderId = shortString(value.leaderId), areaId = shortString(value.areaId)
    return leaderId && areaId ? { type: 'party-at-area', leaderId, areaId } : undefined
  }
  if (value.type === 'party-size') {
    const leaderId = shortString(value.leaderId)
    if (!leaderId || !isComparison(value.comparison) || !isFiniteNumber(value.value)) return undefined
    return {
      type: 'party-size',
      leaderId,
      comparison: value.comparison,
      value: Math.max(0, Math.floor(value.value)),
      ...(value.aliveOnly === false ? { aliveOnly: false } : {}),
      ...(value.status === 'active' || value.status === 'reserve' ? { status: value.status } : {}),
    }
  }
  if (value.type === 'definition') {
    const entityId = shortString(value.entityId)
    const definitionId = shortString(value.definitionId)
    return entityId && definitionId ? { type: 'definition', entityId, definitionId } : undefined
  }
  if (value.type === 'stage-elapsed') {
    if (!isComparison(value.comparison) || !isFiniteNumber(value.seconds)) return undefined
    return { type: 'stage-elapsed', comparison: value.comparison, seconds: clamp(value.seconds, 0, 3_600) }
  }
  if (value.type === 'alive-count') {
    if (!Array.isArray(value.entityIds) || !isComparison(value.comparison) || !isFiniteNumber(value.value)) return undefined
    const entityIds = value.entityIds.flatMap((id) => {
      const parsed = shortString(id)
      return parsed ? [parsed] : []
    }).slice(0, 40)
    if (entityIds.length === 0) return undefined
    return {
      type: 'alive-count',
      entityIds,
      comparison: value.comparison,
      value: Math.max(0, Math.floor(value.value)),
      ...(value.includeHidden === true ? { includeHidden: true } : {}),
    }
  }
  if (value.type === 'voyage-docked') {
    const entityId = shortString(value.entityId)
    return entityId ? { type: 'voyage-docked', entityId } : undefined
  }
  if (value.type === 'entity-downed') {
    const entityId = shortString(value.entityId)
    return entityId && typeof value.downed === 'boolean' ? { type: 'entity-downed', entityId, downed: value.downed } : undefined
  }
  return undefined
}

const optionalNumber = (value: unknown, min: number, max: number) => isFiniteNumber(value) ? clamp(value, min, max) : undefined

/** Parses an extension action without its `delaySeconds` timing (the caller adds it). */
export const parseStoredScenarioExtensionAction = (value: Record<string, unknown>): ScenarioExtensionAction | undefined => {
  if (value.type === 'teleport') {
    const entityId = shortString(value.entityId)
    const target = parseTarget(value.target)
    if (!entityId || !target) return undefined
    const animation = normalizeTeleportAnimation(value.animation)
    return {
      type: 'teleport',
      entityId,
      target,
      ...(animation ? { animation } : {}),
      ...(isFiniteNumber(value.rotationRadians) ? { rotationRadians: value.rotationRadians } : {}),
      ...(value.includeParty === true ? { includeParty: true } : {}),
      ...(value.suppressAreaEvents === true ? { suppressAreaEvents: true } : {}),
      ...(value.focusCamera === true ? { focusCamera: true } : {}),
    }
  }
  if (value.type === 'adjust-relationship') {
    const fromId = shortString(value.fromId)
    const toId = shortString(value.toId)
    if (!fromId || !toId) return undefined
    const affinityDelta = optionalNumber(value.affinityDelta, -200, 200)
    const trustDelta = optionalNumber(value.trustDelta, -100, 100)
    const hostilityDelta = optionalNumber(value.hostilityDelta, -100, 100)
    const fearDelta = optionalNumber(value.fearDelta, -100, 100)
    return {
      type: 'adjust-relationship',
      fromId,
      toId,
      ...(affinityDelta !== undefined ? { affinityDelta } : {}),
      ...(trustDelta !== undefined ? { trustDelta } : {}),
      ...(hostilityDelta !== undefined ? { hostilityDelta } : {}),
      ...(fearDelta !== undefined ? { fearDelta } : {}),
      ...(value.mutual === true ? { mutual: true } : {}),
      reason: typeof value.reason === 'string' ? value.reason.slice(0, 300) : '',
    }
  }
  if (value.type === 'set-outcome') {
    const outcomeId = shortString(value.outcomeId)
    if (!outcomeId) return undefined
    return {
      type: 'set-outcome',
      outcomeId,
      ...(value.lock === false ? { lock: false } : {}),
      ...(value.haltCampaign === true ? { haltCampaign: true } : {}),
    }
  }
  if (value.type === 'set-definition') {
    const entityId = shortString(value.entityId)
    const definitionId = shortString(value.definitionId)
    if (!entityId || !definitionId) return undefined
    const identity = isRecord(value.identity) ? value.identity : {}
    const name = shortString(identity.name, 120)
    const description = shortString(identity.description, 500)
    return {
      type: 'set-definition',
      ...(name || description ? { identity: { ...(name ? { name } : {}), ...(description ? { description } : {}) } } : {}),
      entityId,
      definitionId,
      ...(value.healthMode === 'full' || value.healthMode === 'keep-value' || value.healthMode === 'keep-ratio'
        ? { healthMode: value.healthMode }
        : {}),
    }
  }
  if (value.type === 'set-health') {
    const entityId = shortString(value.entityId)
    if (!entityId || !isFiniteNumber(value.value)) return undefined
    if (value.mode !== 'set-ratio' && value.mode !== 'heal' && value.mode !== 'damage') return undefined
    return {
      type: 'set-health',
      entityId,
      mode: value.mode,
      value: value.mode === 'set-ratio' ? clamp(value.value, 0, 1) : clamp(value.value, 0, 100_000),
      ...(value.mode === 'damage' && isFiniteNumber(value.deferSupportSeconds)
        ? { deferSupportSeconds: clamp(value.deferSupportSeconds, 0, 30) } : {}),
    }
  }
  if (value.type === 'revoke-clue') {
    const entityId = shortString(value.entityId)
    const clueId = shortString(value.clueId, 160)
    return entityId && clueId ? { type: 'revoke-clue', entityId, clueId } : undefined
  }
  if (value.type === 'set-controller') {
    const entityId = shortString(value.entityId)
    if (!entityId || !isController(value.controller)) return undefined
    return {
      type: 'set-controller',
      entityId,
      controller: value.controller,
      ...(value.focusCamera === true ? { focusCamera: true } : {}),
    }
  }
  if (value.type === 'set-scenario-state') {
    const scenarioId = shortString(value.scenarioId)
    if (!scenarioId || (value.state !== 'enabled' && value.state !== 'disabled' && value.state !== 'halted')) return undefined
    return {
      type: 'set-scenario-state',
      scenarioId,
      state: value.state,
      ...(typeof value.reason === 'string' ? { reason: value.reason.slice(0, 180) } : {}),
    }
  }
  if (value.type === 'start-voyage') {
    const entityId = shortString(value.entityId)
    return entityId ? { type: 'start-voyage', entityId, ...(value.landing === true ? { landing: true } : {}) } : undefined
  }
  if (value.type === 'set-essential') {
    const entityId = shortString(value.entityId)
    return entityId && typeof value.essential === 'boolean' ? { type: 'set-essential', entityId, essential: value.essential } : undefined
  }
  return undefined
}

export const parseStoredScenarioAreas = (value: unknown): WorldScenarioArea[] => !Array.isArray(value) ? [] : value.flatMap((area): WorldScenarioArea[] => {
  if (!isRecord(area) || !isRecord(area.shape)) return []
  const id = shortString(area.id)
  if (!id) return []
  const name = typeof area.name === 'string' ? area.name.slice(0, 120) : id
  const shape = area.shape
  const offset = area.waypointOffset
  const landing = {
    ...(isFiniteNumber(area.waypointY) ? { waypointY: area.waypointY } : {}),
    ...(isRecord(offset) && isFiniteNumber(offset.x) && isFiniteNumber(offset.z)
      ? { waypointOffset: { x: offset.x, z: offset.z } } : {}),
  }
  if (shape.kind === 'structure') {
    const structureId = shortString(shape.structureId)
    if (!structureId) return []
    return [{ id, name, shape: { kind: 'structure', structureId, ...(isFiniteNumber(shape.padding) ? { padding: clamp(shape.padding, 0, 20) } : {}) } }]
  }
  if (shape.kind === 'box') {
    if (![shape.minX, shape.maxX, shape.minZ, shape.maxZ].every(isFiniteNumber)) return []
    const minX = Math.min(shape.minX as number, shape.maxX as number)
    const maxX = Math.max(shape.minX as number, shape.maxX as number)
    const minZ = Math.min(shape.minZ as number, shape.maxZ as number)
    const maxZ = Math.max(shape.minZ as number, shape.maxZ as number)
    return [{
      id,
      name,
      ...landing,
      shape: {
        kind: 'box', minX, maxX, minZ, maxZ,
        ...(isFiniteNumber(shape.minY) ? { minY: shape.minY } : {}),
        ...(isFiniteNumber(shape.maxY) ? { maxY: shape.maxY } : {}),
      },
    }]
  }
  if (shape.kind === 'circle') {
    if (!isFiniteNumber(shape.x) || !isFiniteNumber(shape.z) || !isFiniteNumber(shape.radius) || shape.radius <= 0) return []
    return [{ id, name, ...landing, shape: { kind: 'circle', x: shape.x, z: shape.z, radius: Math.min(200, shape.radius) } }]
  }
  return []
}).slice(0, 64)

// ---------------------------------------------------------------------------
// Import remapping
// ---------------------------------------------------------------------------

export type ScenarioImportRefs = {
  entity: Record<string, string>
  brick: Record<string, string>
  structure: Record<string, string>
  scenario: Record<string, string>
  offset: { x: number; y: number; z: number }
}

const remapImportTarget = (target: WorldTargetRef, refs: ScenarioImportRefs): WorldTargetRef | undefined => {
  if (target.kind === 'waypoint') {
    const point = parsePointId(target.id)
    if (!point) return undefined
    return { kind: 'waypoint', id: `point:${point.x + refs.offset.x},${point.y + refs.offset.y},${point.z + refs.offset.z}` }
  }
  const map = target.kind === 'entity' ? refs.entity : target.kind === 'brick' ? refs.brick : refs.structure
  const id = map[target.id]
  return id ? { ...target, id } : undefined
}

export const remapScenarioExtensionCondition = (
  condition: ScenarioExtensionCondition,
  refs: ScenarioImportRefs,
): ScenarioExtensionCondition | undefined => {
  switch (condition.type) {
    case 'in-area':
    case 'definition':
    case 'voyage-docked':
    case 'entity-downed': {
      const entityId = refs.entity[condition.entityId]
      return entityId ? { ...condition, entityId } : undefined
    }
    case 'near-entity': {
      const entityId = refs.entity[condition.entityId]
      const targetId = refs.entity[condition.targetId]
      return entityId && targetId ? { ...condition, entityId, targetId } : undefined
    }
    case 'relationship': {
      const fromId = refs.entity[condition.fromId]
      const toId = refs.entity[condition.toId]
      return fromId && toId ? { ...condition, fromId, toId } : undefined
    }
    case 'stage-status': {
      const scenarioId = refs.scenario[condition.scenarioId]
      return scenarioId ? { ...condition, scenarioId } : undefined
    }
    case 'party-at-area':
    case 'party-size': {
      const leaderId = refs.entity[condition.leaderId]
      return leaderId ? { ...condition, leaderId } : undefined
    }
    case 'alive-count': {
      const entityIds = condition.entityIds.flatMap((id) => refs.entity[id] ? [refs.entity[id]] : [])
      return entityIds.length ? { ...condition, entityIds } : undefined
    }
    case 'stage-elapsed':
      return { ...condition }
  }
}

export const remapScenarioExtensionAction = (
  action: ScenarioExtensionAction,
  refs: ScenarioImportRefs,
): ScenarioExtensionAction | undefined => {
  switch (action.type) {
    case 'teleport': {
      const entityId = refs.entity[action.entityId]
      const target = remapImportTarget(action.target, refs)
      if (!entityId || !target) return
      const { animation: source, ...rest } = action
      const animation = normalizeTeleportAnimation(source)
      return { ...rest, entityId, target, ...(animation ? { animation } : {}) }
    }
    case 'adjust-relationship': {
      const fromId = refs.entity[action.fromId]
      const toId = refs.entity[action.toId]
      return fromId && toId ? { ...action, fromId, toId } : undefined
    }
    case 'set-outcome':
      return { ...action }
    case 'set-scenario-state': {
      const scenarioId = refs.scenario[action.scenarioId]
      return scenarioId ? { ...action, scenarioId } : undefined
    }
    default: {
      const entityId = refs.entity[action.entityId]
      return entityId ? { ...action, entityId } : undefined
    }
  }
}

export const remapScenarioAreas = (areas: WorldScenarioArea[], refs: ScenarioImportRefs): WorldScenarioArea[] => areas.flatMap((area): WorldScenarioArea[] => {
  const { shape } = area
  if (shape.kind === 'structure') {
    const structureId = refs.structure[shape.structureId]
    return structureId ? [{ ...area, shape: { ...shape, structureId } }] : []
  }
  const landing = area.waypointY === undefined ? {} : { waypointY: area.waypointY + refs.offset.y }
  if (shape.kind === 'box') {
    return [{
      ...area,
      ...landing,
      shape: {
        ...shape,
        minX: shape.minX + refs.offset.x,
        maxX: shape.maxX + refs.offset.x,
        minZ: shape.minZ + refs.offset.z,
        maxZ: shape.maxZ + refs.offset.z,
        ...(shape.minY !== undefined ? { minY: shape.minY + refs.offset.y } : {}),
        ...(shape.maxY !== undefined ? { maxY: shape.maxY + refs.offset.y } : {}),
      },
    }]
  }
  return [{ ...area, ...landing, shape: { ...shape, x: shape.x + refs.offset.x, z: shape.z + refs.offset.z } }]
})

import { advanceStamina, runSpeedFactor, wantsTacticalRun } from './worldStamina'
import { projectileLead } from './battleProjectile'
import { findBestEnemy } from './battleTarget'
import { absorb, enchant, friendly, selectTechnique, techniques, isTechnique, type Technique } from './battleEffects'
import { skillLoadout } from './firstPersonSkills'
import { chooseAutoAttack, chooseAutoHeal, spendAutoSkill } from './worldSkillPolicy'
import { restoreRevivedUnit, reviveVerticalReach, withinReviveReach } from './worldRevival'
import { allied, hostile, protectedAlly, type Diplomacy } from './worldCombatDiplomacy'
import { getWorldStoryActions } from './worldStoryActions'
import { addWorldCombatTotals } from './worldCombatTotals'
import { getWorldKnockdownRecoveryAt, recordWorldCombatCallout, recordWorldCombatNumber } from './worldCombatPresentation'
import { stableEntityNumber } from './worldEntityCore'
import { worldWalkingStepStuds } from './worldCoordinates'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { getWorldProjectileProfile } from '../data/worldProjectileProfiles'
import { brickById } from '../data/basicBricks'
import type { BrickStructure, PlacedBrick } from '../types/bricks'
import type { WorldCombatSkillEffect, WorldCombatTotals, WorldEntity, WorldEntityCommand, WorldEvent, WorldPendingImpact, WorldProjectileKind, WorldState, WorldTargetRef } from '../types/world'
import { getBrickBounds } from './planUtils'
import { propagateWorldClueFromDialogue } from './worldClues'
import { reconcileWorldEntityGoals } from './worldCharacter'
import { ingestWorldEvents } from './worldNarrative'
import { getWorldProjectileArcHeight, getWorldProjectileFlightSeconds, sampleWorldProjectileArc, worldLightningDamageFactors, worldLightningJumpRangeStuds } from './worldProjectiles'
import { createWorldObstacleIndex, forEachWorldObstacleBounds, getWorldBrickBodyBounds, getWorldGroundBounds, queryWorldObstacleBounds, someWorldObstacleBounds, someWorldObstacleBoundsAlongSegment, type WorldGroundBounds, type WorldObstacleBounds, type WorldObstacleIndex } from './worldObstacleIndex'
import { getStructureTargetCenter } from './worldStructureTargetCenter'
export { getWorldGroundBounds, type WorldGroundBounds }
import { getVoyageFrameParts, getWorldVoyageBricks } from './worldVoyage'
import { advanceWorldVoyage } from './worldVoyageSimulation'
import { stepVoyageWalk } from './worldVoyageWalk'
import { createWorldVisibilityIndex } from './worldVisibility'
import {
  createWorldEntityOccupancyIndex,
  queryWorldEntityOccupantIds,
  getWorldEntityCollisionRadius,
  isWorldEntityPositionOccupied,
  resolveOverlappingWorldEntities,
  updateWorldEntityOccupancy,
  type WorldEntityOccupancyIndex,
} from './worldEntityCollision'
import { applyScenarioSimulationPass, recoverDownedWorldEntities } from './worldScenarioSimulation'
import { activeGraphWaitTriggers } from './worldScenarioGraph'
import {
  getCommandLocks, getLockedActorState, getNextCommandSource, isDownedAt, sharesAutonomousStoryline, yieldsToFactionCombat,
} from './worldCommandPolicy'
import { canAutoRevive, chooseSupportIntent, hasUrgentHealingNeed, isSupportDeferred, type HealingAssignment } from './worldSupportPolicy'

const decisionKey = (entity: WorldEntity) => entity.autonomy.decisionKey ?? entity.id
const compareByDecisionKey = (left: WorldEntity, right: WorldEntity) =>
  decisionKey(left).localeCompare(decisionKey(right)) || left.id.localeCompare(right.id)

export const worldSimulationStepSeconds = 0.1
const navigationGridStuds = 0.5
const navigationMarginStuds = 8
const minimumNavigationGoalSearchRadiusStuds = 16
const maximumNavigationGoalSearchRadiusStuds = 64
const maxNavigationNodes = 3_000
const maxEventHistory = 500
const arrivalDistanceStuds = 0.35
const blockedRangedRetrySeconds = 1.25
const elevatedFiringSearchRadiusStuds = 7
const elevatedFiringSearchNodes = 640
const elevatedFiringRetrySeconds = 0.65
const elevatedFiringTarget = { kind: 'waypoint', id: 'elevated-firing-position' } as const
const maxWalkingStepStuds = worldWalkingStepStuds + 0.01
const maximumStairSearchNodes = 1_600
const maximumPlayerStairSearchNodes = 4_096
const maximumStairSearchStuds = 40
// At half-stud resolution a breadth-first flood consumes 1,600 visits
// within ~14 studs of open ground. Aim longer walks at the authored goal.
const directedWalkThresholdStuds = 12
const supportRepositionStallSeconds = 1.5
const supportRepositionRetrySeconds = 3
const guardDetectionRadiusStuds = 8
const advanceEngagementRadiusStuds = 3.6
const commandSpeechDurationSeconds = 3
const conversationSpeechDurationSeconds = 4
const minimumWanderRadiusStuds = 3
const wanderRadiusStepStuds = 0.75
const wanderDestinationAttempts = 16

type Point = { x: number; y: number; z: number }
type CombatJump = NonNullable<NonNullable<WorldEntity['physics']>['combatJump']>
type GridNode = { x: number; z: number }
type BrickBounds = WorldObstacleBounds
type WorldTargetLookup = {
  entityIndexById: Map<string, number>
  entityById: Map<string, WorldEntity>
  brickById: Pick<Map<string, PlacedBrick>, 'get' | 'has'>
  structureById: Map<string, BrickStructure>
  structurePointById: Map<string, Point | undefined>
}
const obstacleIndexCache = new WeakMap<PlacedBrick[], WorldObstacleIndex>()
const brickLookupCache = new WeakMap<PlacedBrick[], WorldTargetLookup['brickById']>()

const getCachedObstacleIndex = (bricks: PlacedBrick[]): WorldObstacleIndex => {
  const cached = obstacleIndexCache.get(bricks)
  if (cached) return cached
  const parts = getVoyageFrameParts(bricks)
  const index = parts ? {
    ...getCachedObstacleIndex(parts.stationary),
    moving: createWorldObstacleIndex(parts.moving),
  } : createWorldObstacleIndex(bricks)
  obstacleIndexCache.set(bricks, index)
  return index
}

const distance2d = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z)
const gridKey = (node: GridNode) => `${node.x}:${node.z}`
const toGrid = (value: number) => Math.round(value / navigationGridStuds)
const fromGrid = (value: number) => value * navigationGridStuds

const getCachedBrickLookup = (bricks: PlacedBrick[]): WorldTargetLookup['brickById'] => {
  const cached = brickLookupCache.get(bricks)
  if (cached) return cached
  const parts = getVoyageFrameParts(bricks)
  if (parts) {
    const base = getCachedBrickLookup(parts.stationary)
    const ship = getCachedBrickLookup(parts.moving)
    const combined = {
      get: (id: string) => ship.get(id) ?? base.get(id),
      has: (id: string) => ship.has(id) || base.has(id),
    }
    brickLookupCache.set(bricks, combined)
    return combined
  }
  const lookup = new Map(bricks.map((brick) => [brick.id, brick]))
  brickLookupCache.set(bricks, lookup)
  return lookup
}

const clampEntityPointToGround = (entity: WorldEntity, point: { x: number; z: number }, bounds: WorldGroundBounds) => {
  const radius = getWorldEntityCollisionRadius(entity)
  return {
    x: Math.max(bounds.minX + radius, Math.min(bounds.maxX - radius, point.x)),
    z: Math.max(bounds.minZ + radius, Math.min(bounds.maxZ - radius, point.z)),
  }
}

const isEntityPointInsideGround = (entity: WorldEntity, point: { x: number; z: number }, bounds: WorldGroundBounds) => {
  const clamped = clampEntityPointToGround(entity, point, bounds)
  return Math.abs(clamped.x - point.x) < 1e-6 && Math.abs(clamped.z - point.z) < 1e-6
}

export const isWorldEntityGroundPointBlockedByBricks = (
  entity: { definitionId: string; transform: Pick<WorldEntity['transform'], 'y'> },
  point: { x: number; z: number },
  bricks: PlacedBrick[],
) => {
  const definition = worldEntityDefinitionById.get(entity.definitionId)
  const bodyHeight = definition?.body.heightStuds ?? 5
  const baseY = entity.transform.y
  const body = definition?.body
  const radius = body?.shape === 'capsule'
    ? body.radiusStuds
    : body ? Math.hypot(body.widthStuds, body.depthStuds) / 2 : 0.7
  const obstacleIndex = getCachedObstacleIndex(bricks)
  return someWorldObstacleBounds(obstacleIndex, {
    minX: point.x - radius,
    maxX: point.x + radius,
    minZ: point.z - radius,
    maxZ: point.z + radius,
  }, (item) => (
    item.minY < baseY + bodyHeight - 0.01
    && item.maxY > baseY + 0.05
    && point.x > item.minX - radius
    && point.x < item.maxX + radius
    && point.z > item.minZ - radius
    && point.z < item.maxZ + radius
  ))
}

const brickBlockedGridCache = new WeakMap<PlacedBrick[], Map<string, Map<number, boolean>>>()

const getCachedBrickBlockedGrid = (bricks: PlacedBrick[], baseY: number, radius: number, bodyHeight: number) => {
  let byProfile = brickBlockedGridCache.get(bricks)
  if (!byProfile) {
    byProfile = new Map()
    brickBlockedGridCache.set(bricks, byProfile)
  }
  const profileKey = `${baseY}:${radius}:${bodyHeight}`
  let grid = byProfile.get(profileKey)
  if (!grid) {
    grid = new Map()
    byProfile.set(profileKey, grid)
  }
  return grid
}

// Keep ordinary half-stud coordinates in the small-integer range. The
// 2^19 stride still separates rows across the full ±100,000 stud world.
const obstacleCellKey = (gx: number, gz: number) => gx * 524288 + gz

type ObstacleTest = {
  (x: number, z: number): boolean
  denseCell?: (gx: number, gz: number) => boolean
}

const createObstacleTest = (
  bricks: PlacedBrick[],
  entity: WorldEntity,
  entityOccupancy: WorldEntityOccupancyIndex | undefined,
  groundBounds: WorldGroundBounds,
) => {
  const definition = worldEntityDefinitionById.get(entity.definitionId)
  const bodyHeight = definition?.body.heightStuds ?? 5
  const baseY = entity.transform.y
  const body = definition?.body
  const radius = body?.shape === 'capsule'
    ? body.radiusStuds
    : body ? Math.hypot(body.widthStuds, body.depthStuds) / 2 : 0.7
  const minGroundX = groundBounds.minX + radius - 1e-6
  const maxGroundX = groundBounds.maxX - radius + 1e-6
  const minGroundZ = groundBounds.minZ + radius - 1e-6
  const maxGroundZ = groundBounds.maxZ - radius + 1e-6
  const obstacleIndex = getCachedObstacleIndex(bricks)
  const brickGrid = getCachedBrickBlockedGrid(bricks, baseY, radius, bodyHeight)
  const resultCache = new Map<number, boolean>()
  const testPoint = { x: 0, z: 0 }
  const maxBrickY = baseY + bodyHeight - 0.01
  const minBrickY = baseY + 0.05

  const check = (x: number, z: number, key: number | undefined) => {
    let blockedByBrick = x < minGroundX || x > maxGroundX || z < minGroundZ || z > maxGroundZ
    if (!blockedByBrick) {
      const brickCached = key !== undefined ? brickGrid.get(key) : undefined
      if (brickCached !== undefined) {
        blockedByBrick = brickCached
      } else {
        blockedByBrick = someWorldObstacleBounds(obstacleIndex, {
          minX: x - radius,
          maxX: x + radius,
          minZ: z - radius,
          maxZ: z + radius,
        }, (item) => (
          item.minY < maxBrickY
          && item.maxY > minBrickY
          && x > item.minX - radius
          && x < item.maxX + radius
          && z > item.minZ - radius
          && z < item.maxZ + radius
        ))
        if (key !== undefined) brickGrid.set(key, blockedByBrick)
      }
    }
    let blocked = blockedByBrick
    if (!blocked && entityOccupancy !== undefined) {
      testPoint.x = x
      testPoint.z = z
      blocked = isWorldEntityPositionOccupied(
        entityOccupancy,
        entity,
        testPoint,
        { allowSeparatingFromCurrent: true },
      )
    }
    return blocked
  }
  const test: ObstacleTest = (x: number, z: number) => {
    const gx2 = x * 2
    const gz2 = z * 2
    const gx = Math.round(gx2)
    const gz = Math.round(gz2)
    const onHalfGrid = Math.abs(gx2 - gx) < 1e-6 && Math.abs(gz2 - gz) < 1e-6
    const key = onHalfGrid ? obstacleCellKey(gx, gz) : undefined
    if (key !== undefined) {
      const cached = resultCache.get(key)
      if (cached !== undefined) return cached
    }
    const blocked = check(x, z, key)
    if (key !== undefined) resultCache.set(key, blocked)
    return blocked
  }
  // Dense A* already memoizes every tested cell in blockedStamp / blockedVal.
  // Avoid a second Map per search entry; keep the terrain cache across ticks.
  test.denseCell = (gx, gz) => check(fromGrid(gx), fromGrid(gz), obstacleCellKey(gx, gz))
  return test
}

const segmentHitFraction = (start: Point, end: Point, bounds: BrickBounds, margin = 0) => {
  let near = 0
  let far = 1

  const dx = end.x - start.x
  const minX = bounds.minX - margin
  const maxX = bounds.maxX + margin
  if (Math.abs(dx) < 1e-8) {
    if (start.x < minX || start.x > maxX) return undefined
  } else {
    const invX = 1 / dx
    const t1 = (minX - start.x) * invX
    const t2 = (maxX - start.x) * invX
    const lo = t1 < t2 ? t1 : t2
    const hi = t1 < t2 ? t2 : t1
    if (lo > near) near = lo
    if (hi < far) far = hi
    if (near > far) return undefined
  }

  const dy = end.y - start.y
  const minY = bounds.minY - margin
  const maxY = bounds.maxY + margin
  if (Math.abs(dy) < 1e-8) {
    if (start.y < minY || start.y > maxY) return undefined
  } else {
    const invY = 1 / dy
    const t1 = (minY - start.y) * invY
    const t2 = (maxY - start.y) * invY
    const lo = t1 < t2 ? t1 : t2
    const hi = t1 < t2 ? t2 : t1
    if (lo > near) near = lo
    if (hi < far) far = hi
    if (near > far) return undefined
  }

  const dz = end.z - start.z
  const minZ = bounds.minZ - margin
  const maxZ = bounds.maxZ + margin
  if (Math.abs(dz) < 1e-8) {
    if (start.z < minZ || start.z > maxZ) return undefined
  } else {
    const invZ = 1 / dz
    const t1 = (minZ - start.z) * invZ
    const t2 = (maxZ - start.z) * invZ
    const lo = t1 < t2 ? t1 : t2
    const hi = t1 < t2 ? t2 : t1
    if (lo > near) near = lo
    if (hi < far) far = hi
    if (near > far) return undefined
  }

  return far > 0.015 && near < 0.985 ? (near > 0 ? near : 0) : undefined
}

const findProjectileArcBrickImpact = (
  start: Point,
  end: Point,
  arcHeightStuds: number,
  bricks: PlacedBrick[],
): { brickId: string; point: Point } | undefined => {
  if (bricks.length === 0) return undefined
  const obstacleIndex = getCachedObstacleIndex(bricks)
  const candidates = queryWorldObstacleBounds(obstacleIndex, {
    minX: Math.min(start.x, end.x) - 0.5,
    maxX: Math.max(start.x, end.x) + 0.5,
    minZ: Math.min(start.z, end.z) - 0.5,
    maxZ: Math.max(start.z, end.z) + 0.5,
  })
  if (candidates.length === 0) return undefined
  const steps = 24
  const startProgress = 0.08
  const endProgress = 0.96
  let prev = sampleWorldProjectileArc(start, end, arcHeightStuds, startProgress)
  for (let i = 1; i <= steps; i += 1) {
    const progress = startProgress + ((endProgress - startProgress) * i) / steps
    const next = sampleWorldProjectileArc(start, end, arcHeightStuds, progress)
    let bestT = Infinity
    let bestBrickId: string | undefined
    for (let c = 0; c < candidates.length; c += 1) {
      const candidate = candidates[c]
      if (!candidate.brickId) continue
      const hitT = segmentHitFraction(prev, next, candidate, 0.18)
      if (hitT !== undefined && hitT < bestT) {
        bestT = hitT
        bestBrickId = candidate.brickId
      }
    }
    if (bestBrickId) {
      return {
        brickId: bestBrickId,
        point: {
          x: prev.x + (next.x - prev.x) * bestT,
          y: prev.y + (next.y - prev.y) * bestT,
          z: prev.z + (next.z - prev.z) * bestT,
        },
      }
    }
    prev = next
  }
  return undefined
}

export const createWorldClearSegmentTest = (bricks: PlacedBrick[], margin = 0) => {
  const obstacleIndex = getCachedObstacleIndex(bricks)
  return (start: Point, end: Point) => !someWorldObstacleBoundsAlongSegment(
    obstacleIndex,
    start.x,
    start.z,
    end.x,
    end.z,
    margin,
    (item) => segmentHitFraction(start, end, item, margin) !== undefined,
  )
}

export const getWorldLightningPoint = (entity: WorldEntity): Point => {
  const height = worldEntityDefinitionById.get(entity.definitionId)?.body.heightStuds ?? 4.8
  return { x: entity.transform.x, y: entity.transform.y + height * 0.55, z: entity.transform.z }
}

export const canWorldLightningHit = (actor: WorldEntity, target: WorldEntity, world: Diplomacy = {}) => (
  target.health > 0 && actor.id !== target.id
  && !allied(world, actor, target)
)

export const getWorldLightningChain = (
  actor: WorldEntity,
  first: WorldEntity,
  baseDamage: number,
  nearby: (point: Point, range: number) => WorldEntity[],
  isClear: (from: Point, to: Point) => boolean,
  jumpRangeStuds = worldLightningJumpRangeStuds,
  damageFactors: readonly number[] = worldLightningDamageFactors,
  world: Diplomacy = {},
) => {
  if (!canWorldLightningHit(actor, first, world)) return []
  const chain = [{ targetId: first.id, point: getWorldLightningPoint(first), damage: baseDamage }]
  const hit = new Set([first.id])
  for (let hop = 1; hop < damageFactors.length; hop += 1) {
    const factor = damageFactors[hop]
    const from = chain[chain.length - 1].point
    let next: WorldEntity | undefined
    let nearest = jumpRangeStuds
    for (const candidate of nearby(from, jumpRangeStuds)) {
      if (Math.abs(candidate.transform.x - from.x) > nearest || Math.abs(candidate.transform.z - from.z) > nearest) continue
      if (hit.has(candidate.id) || !canWorldLightningHit(actor, candidate, world)) continue
      const to = getWorldLightningPoint(candidate)
      const distance = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z)
      if (distance > nearest || (distance === nearest && next && compareByDecisionKey(candidate, next) >= 0) || !isClear(from, to)) continue
      next = candidate
      nearest = distance
    }
    if (!next) break
    hit.add(next.id)
    chain.push({ targetId: next.id, point: getWorldLightningPoint(next), damage: Math.round(baseDamage * factor) })
  }
  return chain
}

const createWorldLineOfSightTest = (bricks: PlacedBrick[], margin = 0) => {
  const isClear = createWorldClearSegmentTest(bricks, margin)
  return (actor: WorldEntity, target: WorldEntity) => {
    const actorBody = worldEntityDefinitionById.get(actor.definitionId)?.body
    const targetBody = worldEntityDefinitionById.get(target.definitionId)?.body
    return isClear({
      x: actor.transform.x,
      y: actor.transform.y + (actorBody?.attackOriginHeightStuds ?? 2),
      z: actor.transform.z,
    }, {
      x: target.transform.x,
      y: target.transform.y + (targetBody?.heightStuds ?? 4) * 0.55,
      z: target.transform.z,
    })
  }
}

export const hasWorldLineOfSight = (actor: WorldEntity, target: WorldEntity, bricks: PlacedBrick[]) =>
  createWorldLineOfSightTest(bricks)(actor, target)

const reconstructPath = (cameFrom: Map<string, string>, nodes: Map<string, GridNode>, endKey: string) => {
  const path: Point[] = []
  let currentKey: string | undefined = endKey
  while (currentKey) {
    const node = nodes.get(currentKey)
    if (node) path.push({ x: fromGrid(node.x), y: 0, z: fromGrid(node.z) })
    currentKey = cameFrom.get(currentKey)
  }
  path.reverse()
  return path.slice(1)
}

const navigationRingNodes = (center: GridNode, radius: number) => {
  const nodes: GridNode[] = []
  for (let offset = -radius; offset <= radius; offset += 1) {
    nodes.push(
      { x: center.x + offset, z: center.z - radius },
      { x: center.x + offset, z: center.z + radius },
    )
  }
  for (let offset = -radius + 1; offset < radius; offset += 1) {
    nodes.push(
      { x: center.x - radius, z: center.z + offset },
      { x: center.x + radius, z: center.z + offset },
    )
  }
  return nodes
}

const findNearestOpenGoalNode = (
  start: GridNode,
  blockedGoal: GridNode,
  isBlocked: (x: number, z: number) => boolean,
) => {
  const distanceFromGoal = Math.hypot(start.x - blockedGoal.x, start.z - blockedGoal.z) * navigationGridStuds
  const searchRadiusStuds = Math.min(
    maximumNavigationGoalSearchRadiusStuds,
    Math.max(minimumNavigationGoalSearchRadiusStuds, distanceFromGoal + navigationMarginStuds),
  )
  const maxRadius = Math.ceil(searchRadiusStuds / navigationGridStuds)
  for (let radius = 1; radius <= maxRadius; radius += 1) {
    const candidates = navigationRingNodes(blockedGoal, radius)
      .filter((node) => !isBlocked(fromGrid(node.x), fromGrid(node.z)))
      .sort((left, right) => (
        Math.hypot(left.x - start.x, left.z - start.z)
        - Math.hypot(right.x - start.x, right.z - start.z)
      ))
    if (candidates.length > 0) return candidates[0]
  }
  return undefined
}

type NavigationRange = { min: number; max: number; accepts?: (x: number, z: number) => boolean; searchNodes?: number }

type DenseAStarScratch = {
  capacity: number
  stamp: Uint32Array
  blockedStamp: Uint32Array
  blockedVal: Int8Array
  cost: Float64Array
  cameFrom: Int32Array
  openOrder: Int32Array
  openVersion: Int32Array
  closed: Uint8Array
  heapCapacity: number
  heapIdx: Int32Array
  heapScore: Float64Array
  heapOrder: Int32Array
  heapVersion: Int32Array
  generation: number
}

const denseDirX = [1, -1, 0, 0, 1, 1, -1, -1]
const denseDirZ = [0, 0, 1, -1, 1, -1, 1, -1]

let denseAStarScratch: DenseAStarScratch | undefined

const acquireDenseAStarScratch = (totalCells: number): DenseAStarScratch => {
  if (!denseAStarScratch || denseAStarScratch.capacity < totalCells) {
    const capacity = Math.max(4096, 1 << Math.ceil(Math.log2(totalCells)))
    const heapCapacity = denseAStarScratch?.heapCapacity ?? 8192
    denseAStarScratch = {
      capacity,
      stamp: new Uint32Array(capacity),
      blockedStamp: new Uint32Array(capacity),
      blockedVal: new Int8Array(capacity),
      cost: new Float64Array(capacity),
      cameFrom: new Int32Array(capacity),
      openOrder: new Int32Array(capacity),
      openVersion: new Int32Array(capacity),
      closed: new Uint8Array(capacity),
      heapCapacity,
      heapIdx: denseAStarScratch?.heapIdx ?? new Int32Array(heapCapacity),
      heapScore: denseAStarScratch?.heapScore ?? new Float64Array(heapCapacity),
      heapOrder: denseAStarScratch?.heapOrder ?? new Int32Array(heapCapacity),
      heapVersion: denseAStarScratch?.heapVersion ?? new Int32Array(heapCapacity),
      generation: 1,
    }
    return denseAStarScratch
  }
  denseAStarScratch.generation += 1
  if (denseAStarScratch.generation >= 0xffff_fffe) {
    denseAStarScratch.stamp.fill(0)
    denseAStarScratch.blockedStamp.fill(0)
    denseAStarScratch.generation = 1
  }
  return denseAStarScratch
}

const growDenseAStarHeap = (scratch: DenseAStarScratch) => {
  const nextCap = scratch.heapCapacity * 2
  const copyI32 = (src: Int32Array) => { const dst = new Int32Array(nextCap); dst.set(src); return dst }
  const copyF64 = (src: Float64Array) => { const dst = new Float64Array(nextCap); dst.set(src); return dst }
  scratch.heapCapacity = nextCap
  scratch.heapIdx = copyI32(scratch.heapIdx)
  scratch.heapScore = copyF64(scratch.heapScore)
  scratch.heapOrder = copyI32(scratch.heapOrder)
  scratch.heapVersion = copyI32(scratch.heapVersion)
}

const createNavigationFrontier = <Node>() => {
  type OpenNode = { key: string; node: Node; score: number; order: number }
  const open = new Map<string, OpenNode>()
  const heap: OpenNode[] = []
  let nextOrder = 0
  const precedes = (left: OpenNode, right: OpenNode) =>
    left.score < right.score || (left.score === right.score && left.order < right.order)
  const offer = (key: string, node: Node, score: number) => {
    // Keep Map insertion order as the tie breaker, including decrease-key updates.
    const entry = { key, node, score, order: open.get(key)?.order ?? nextOrder++ }
    open.set(key, entry)
    let index = heap.length
    heap.push(entry)
    while (index > 0) {
      const parent = (index - 1) >>> 1
      if (!precedes(entry, heap[parent])) break
      heap[index] = heap[parent]
      index = parent
    }
    heap[index] = entry
  }
  const takeNext = () => {
    while (heap.length > 0) {
      const entry = heap[0]
      const tail = heap.pop()!
      if (heap.length > 0) {
        let index = 0
        while (index * 2 + 1 < heap.length) {
          let child = index * 2 + 1
          if (child + 1 < heap.length && precedes(heap[child + 1], heap[child])) child += 1
          if (!precedes(heap[child], tail)) break
          heap[index] = heap[child]
          index = child
        }
        heap[index] = tail
      }
      // Improved scores leave stale entries in the heap, without consuming a visit.
      if (open.get(entry.key) === entry) {
        open.delete(entry.key)
        return entry
      }
    }
    return undefined
  }
  return { open, offer, takeNext }
}

export const findWorldPath = (
  start: Point,
  goal: Point,
  isBlocked: ObstacleTest,
  maxNodes = maxNavigationNodes,
  goalRange?: NavigationRange,
) => {
  const startNode = { x: toGrid(start.x), z: toGrid(start.z) }
  let goalNode = { x: toGrid(goal.x), z: toGrid(goal.z) }
  if (!goalRange && isBlocked(fromGrid(goalNode.x), fromGrid(goalNode.z))) {
    const openGoal = findNearestOpenGoalNode(startNode, goalNode, isBlocked)
    if (!openGoal) return []
    goalNode = openGoal
  }

  const margin = Math.ceil(Math.max(navigationMarginStuds, goalRange?.max ?? 0) / navigationGridStuds)
  const minX = Math.min(startNode.x, goalNode.x) - margin
  const maxX = Math.max(startNode.x, goalNode.x) + margin
  const minZ = Math.min(startNode.z, goalNode.z) - margin
  const maxZ = Math.max(startNode.z, goalNode.z) + margin
  const remainingDistance = (x: number, z: number) => {
    if (!goalRange) {
      const dx = goalNode.x - x
      const dz = goalNode.z - z
      return Math.sqrt(dx * dx + dz * dz)
    }
    const dx = goal.x - fromGrid(x)
    const dz = goal.z - fromGrid(z)
    const range = Math.sqrt(dx * dx + dz * dz)
    return Math.max(0, range - goalRange.max, goalRange.min - range) / navigationGridStuds
  }
  const isRangeGoal = (x: number, z: number) => remainingDistance(x, z) === 0
    && (goalRange?.accepts?.(fromGrid(x), fromGrid(z)) ?? true)
  if (!goalRange && startNode.x === goalNode.x && startNode.z === goalNode.z) {
    return [{ x: fromGrid(goalNode.x), y: 0, z: fromGrid(goalNode.z) }]
  }
  const width = maxX - minX + 1
  const height = maxZ - minZ + 1
  const totalCells = width * height
  const cellIndex = (x: number, z: number) => (x - minX) + (z - minZ) * width
  const startIdx = cellIndex(startNode.x, startNode.z)
  const goalIdx = cellIndex(goalNode.x, goalNode.z)

  if (totalCells <= 262_144) {
    const scratch = acquireDenseAStarScratch(totalCells)
    const gen = scratch.generation
    const { stamp, blockedStamp, blockedVal, cost, cameFrom, openOrder, openVersion, closed } = scratch
    const denseCell = isBlocked.denseCell
    const isCellBlocked = (x: number, z: number, idx: number) => {
      if (blockedStamp[idx] === gen) return blockedVal[idx] === 1
      const blocked = denseCell ? denseCell(x, z) : isBlocked(fromGrid(x), fromGrid(z))
      blockedStamp[idx] = gen
      blockedVal[idx] = blocked ? 1 : -1
      return blocked
    }
    let heapSize = 0
    let nextOrder = 0
    let versionCounter = 0
    // The heap needs only the flattened cell index. Reconstruct coordinates
    // once per accepted pop instead of copying them on every heap swap.
    const offer = (idx: number, parentIdx: number, pathCost: number, score: number) => {
      if (stamp[idx] !== gen) {
        stamp[idx] = gen
        closed[idx] = 0
        openOrder[idx] = nextOrder++
      }
      cost[idx] = pathCost
      cameFrom[idx] = parentIdx
      const order = openOrder[idx]
      const version = ++versionCounter
      openVersion[idx] = version
      if (heapSize >= scratch.heapCapacity) growDenseAStarHeap(scratch)
      const hIdx = scratch.heapIdx
      const hScore = scratch.heapScore
      const hOrder = scratch.heapOrder
      const hVer = scratch.heapVersion
      let index = heapSize++
      while (index > 0) {
        const parent = (index - 1) >>> 1
        const pScore = hScore[parent]
        if (score > pScore || (score === pScore && order >= hOrder[parent])) break
        hIdx[index] = hIdx[parent]
        hScore[index] = pScore
        hOrder[index] = hOrder[parent]
        hVer[index] = hVer[parent]
        index = parent
      }
      hIdx[index] = idx
      hScore[index] = score
      hOrder[index] = order
      hVer[index] = version
    }

    offer(startIdx, -1, 0, 0)

    for (let visited = 0; visited < maxNodes; visited += 1) {
      let currentIdx = -1
      let cx = 0
      let cz = 0
      while (heapSize > 0) {
        const hIdx = scratch.heapIdx
        const hScore = scratch.heapScore
        const hOrder = scratch.heapOrder
        const hVer = scratch.heapVersion
        const topIdx = hIdx[0]
        const topVer = hVer[0]
        heapSize -= 1
        if (heapSize > 0) {
          const tailIdx = hIdx[heapSize]
          const tailScore = hScore[heapSize]
          const tailOrder = hOrder[heapSize]
          const tailVer = hVer[heapSize]
          let index = 0
          while (index * 2 + 1 < heapSize) {
            let child = index * 2 + 1
            if (child + 1 < heapSize) {
              const rScore = hScore[child + 1]
              const lScore = hScore[child]
              if (rScore < lScore || (rScore === lScore && hOrder[child + 1] < hOrder[child])) {
                child += 1
              }
            }
            const cScore = hScore[child]
            if (tailScore < cScore || (tailScore === cScore && tailOrder <= hOrder[child])) break
            hIdx[index] = hIdx[child]
            hScore[index] = cScore
            hOrder[index] = hOrder[child]
            hVer[index] = hVer[child]
            index = child
          }
          hIdx[index] = tailIdx
          hScore[index] = tailScore
          hOrder[index] = tailOrder
          hVer[index] = tailVer
        }
        if (stamp[topIdx] === gen && !closed[topIdx] && openVersion[topIdx] === topVer) {
          currentIdx = topIdx
          cx = topIdx % width + minX
          cz = Math.floor(topIdx / width) + minZ
          break
        }
      }
      if (currentIdx < 0) break
      closed[currentIdx] = 1
      if (goalRange ? currentIdx !== startIdx && isRangeGoal(cx, cz) : currentIdx === goalIdx) {
        const path: Array<{ x: number; y: number; z: number }> = []
        let cursor = currentIdx
        while (cursor >= 0 && cursor !== startIdx) {
          const z = Math.floor(cursor / width) + minZ
          const x = (cursor % width) + minX
          path.push({ x: fromGrid(x), y: 0, z: fromGrid(z) })
          cursor = cameFrom[cursor]
        }
        return path.reverse()
      }

      const baseCost = cost[currentIdx]
      for (let d = 0; d < 8; d += 1) {
        const dx = denseDirX[d]
        const dz = denseDirZ[d]
        const nx = cx + dx
        const nz = cz + dz
        if (nx < minX || nx > maxX || nz < minZ || nz > maxZ) continue
        const nextIdx = currentIdx + dx + dz * width
        if (stamp[nextIdx] === gen && closed[nextIdx] === 1) continue
        const nextCost = baseCost + (dx !== 0 && dz !== 0 ? Math.SQRT2 : 1)
        const existingCost = stamp[nextIdx] === gen ? cost[nextIdx] : Infinity
        if (nextCost >= existingCost) continue
        if (isCellBlocked(nx, nz, nextIdx)) continue
        if (dx !== 0 && dz !== 0 && (
          isCellBlocked(cx + dx, cz, currentIdx + dx)
          || isCellBlocked(cx, cz + dz, currentIdx + dz * width)
        )) continue

        offer(nextIdx, currentIdx, nextCost, nextCost + remainingDistance(nx, nz))
      }
    }
    return []
  }

  const startKey = gridKey(startNode)
  const goalKey = gridKey(goalNode)
  const { open, offer, takeNext } = createNavigationFrontier<GridNode>()
  offer(startKey, startNode, 0)
  const nodes = new Map<string, GridNode>([[startKey, startNode]])
  const cameFrom = new Map<string, string>()
  const cost = new Map<string, number>([[startKey, 0]])
  const directions = [
    { x: 1, z: 0 }, { x: -1, z: 0 }, { x: 0, z: 1 }, { x: 0, z: -1 },
    { x: 1, z: 1 }, { x: 1, z: -1 }, { x: -1, z: 1 }, { x: -1, z: -1 },
  ]

  for (let visited = 0; open.size > 0 && visited < maxNodes; visited += 1) {
    const entry = takeNext()
    if (!entry) break
    const currentKey = entry.key
    const current = entry.node
    if (goalRange ? currentKey !== startKey && isRangeGoal(current.x, current.z) : currentKey === goalKey) {
      return reconstructPath(cameFrom, nodes, currentKey)
    }

    for (const direction of directions) {
      const next = { x: current.x + direction.x, z: current.z + direction.z }
      if (next.x < minX || next.x > maxX || next.z < minZ || next.z > maxZ) continue
      const worldX = fromGrid(next.x)
      const worldZ = fromGrid(next.z)
      if (isBlocked(worldX, worldZ)) continue
      if (direction.x !== 0 && direction.z !== 0 && (
        isBlocked(fromGrid(current.x + direction.x), fromGrid(current.z)) ||
        isBlocked(fromGrid(current.x), fromGrid(current.z + direction.z))
      )) continue

      const nextKey = gridKey(next)
      const nextCost = (cost.get(currentKey) ?? 0) + (direction.x !== 0 && direction.z !== 0 ? Math.SQRT2 : 1)
      if (nextCost >= (cost.get(nextKey) ?? Infinity)) continue
      cost.set(nextKey, nextCost)
      cameFrom.set(nextKey, currentKey)
      nodes.set(nextKey, next)
      const heuristic = remainingDistance(next.x, next.z)
      offer(nextKey, next, nextCost + heuristic)
    }
  }

  return []
}

const getTargetStructureBounds = (id: string, lookup: WorldTargetLookup) =>
  (lookup.structureById.get(id)?.brickIds ?? [])
    .map((brickId) => lookup.brickById.get(brickId))
    .filter((brick): brick is PlacedBrick => Boolean(brick))
    .map(getBrickBounds)
    .filter((bounds): bounds is BrickBounds => bounds !== undefined)

const getSiegeImpactPoint = (id: string, origin: Point, lookup: WorldTargetLookup) => {
  const bounds = getTargetStructureBounds(id, lookup)
  const baseY = Math.min(...bounds.map(brick => brick.minY))
  let nearest: Point | undefined
  let distance = Infinity
  for (const brick of bounds) {
    if (brick.minY > baseY + 0.4) continue
    const point = {
      x: Math.max(brick.minX, Math.min(origin.x, brick.maxX)),
      y: brick.minY,
      z: Math.max(brick.minZ, Math.min(origin.z, brick.maxZ)),
    }
    const gap = distance2d(origin, point)
    if (gap >= distance) continue
    nearest = point
    distance = gap
  }
  return nearest
}

const getTargetPoint = (
  target: WorldTargetRef,
  entities: WorldEntity[],
  lookup: WorldTargetLookup,
): Point | undefined => {
  if (target.kind === 'waypoint' && target.id.startsWith('point:')) {
    const parts = target.id.slice(6).split(',').map(Number)
    if (parts.length === 3 && parts.every(Number.isFinite)) {
      return { x: parts[0], y: parts[1], z: parts[2] }
    }
  }
  if (target.kind === 'entity') {
    const index = lookup.entityIndexById.get(target.id)
    const entity = index === undefined ? undefined : entities[index]
    return entity && entity.health > 0 ? entity.transform : undefined
  }
  if (target.kind === 'brick') {
    const brick = lookup.brickById.get(target.id)
    const bounds = brick ? getBrickBounds(brick) : undefined
    return bounds ? {
      x: (bounds.minX + bounds.maxX) / 2,
      y: bounds.minY,
      z: (bounds.minZ + bounds.maxZ) / 2,
    } : undefined
  }
  if (target.kind === 'structure') {
    if (lookup.structurePointById.has(target.id)) return lookup.structurePointById.get(target.id)
    const point = getStructureTargetCenter(target.id, lookup)
    lookup.structurePointById.set(target.id, point)
    return point
  }
  return undefined
}

const getEntitySupportSurfaceY = (
  x: number,
  z: number,
  currentY: number,
  bricks: PlacedBrick[],
  tolerance = 0.55,
) => {
  let highest = 0
  const maxAllowedY = currentY + 0.45
  forEachWorldObstacleBounds(
    getCachedObstacleIndex(bricks),
    x - tolerance,
    x + tolerance,
    z - tolerance,
    z + tolerance,
    (b) => {
      if (b.maxY <= maxAllowedY && b.maxY > highest
        && x >= b.minX - tolerance && x <= b.maxX + tolerance
        && z >= b.minZ - tolerance && z <= b.maxZ + tolerance) {
        highest = b.maxY
      }
    },
  )
  return highest
}

const hasLevelFooting = (entity: WorldEntity, point: { x: number; z: number }, bricks: PlacedBrick[]) => {
  const radius = getWorldEntityCollisionRadius(entity)
  const { x, z } = point
  const surface = queryWorldObstacleBounds(getCachedObstacleIndex(bricks), {
    minX: x - radius, maxX: x + radius, minZ: z - radius, maxZ: z + radius,
  }).filter((brick) => Math.abs(brick.maxY - entity.transform.y) < 0.05)
  const supported = (dx: number, dz: number) => surface.some((brick) =>
    x + dx >= brick.minX - 0.001 && x + dx <= brick.maxX + 0.001
    && z + dz >= brick.minZ - 0.001 && z + dz <= brick.maxZ + 0.001)
  const diagonal = radius * Math.SQRT1_2
  return supported(0, 0) && supported(radius, 0) && supported(-radius, 0)
    && supported(0, radius) && supported(0, -radius)
    && supported(diagonal, diagonal) && supported(diagonal, -diagonal)
    && supported(-diagonal, diagonal) && supported(-diagonal, -diagonal)
}

const walkingStepCache = new WeakMap<PlacedBrick[], Map<string, Map<number, number>>>()

const getCachedWalkingStepMap = (bricks: PlacedBrick[], fromYKey: number, radius: number, bodyHeight: number) => {
  let byProfile = walkingStepCache.get(bricks)
  if (!byProfile) {
    byProfile = new Map()
    walkingStepCache.set(bricks, byProfile)
  }
  const profileKey = `${fromYKey}:${radius}:${bodyHeight}`
  let grid = byProfile.get(profileKey)
  if (!grid) {
    grid = new Map()
    byProfile.set(profileKey, grid)
  }
  return grid
}

const getWalkingStep = (entity: WorldEntity, from: Point, point: GridNode, bricks: PlacedBrick[]) => {
  const definition = worldEntityDefinitionById.get(entity.definitionId)
  const bodyHeight = definition?.body.heightStuds ?? 5
  const radius = getWorldEntityCollisionRadius(entity)
  const px = point.x
  const pz = point.z
  const gx2 = px * 2
  const gz2 = pz * 2
  const gx = Math.round(gx2)
  const gz = Math.round(gz2)
  const onHalfGrid = Math.abs(gx2 - gx) < 1e-6 && Math.abs(gz2 - gz) < 1e-6
  const fromYKey = Math.round(from.y * 1000)
  const useCache = onHalfGrid && Math.abs(from.y * 1000 - fromYKey) < 1e-4
  let stepMap: Map<number, number> | undefined
  let cellId = 0
  if (useCache) {
    stepMap = getCachedWalkingStepMap(bricks, fromYKey, radius, bodyHeight)
    cellId = (gx + 262144) * 524288 + (gz + 262144)
    const cachedY = stepMap.get(cellId)
    if (cachedY !== undefined) {
      return cachedY < -0.5 ? undefined : { x: px, z: pz, y: cachedY }
    }
  }
  const maxStepY = from.y + maxWalkingStepStuds
  const obstacleIndex = getCachedObstacleIndex(bricks)
  const diagonal = radius * Math.SQRT1_2
  let y0 = 0
  let y1 = 0
  let y2 = 0
  let y3 = 0
  let y4 = 0
  let y5 = 0
  let y6 = 0
  let y7 = 0
  let y8 = 0
  forEachWorldObstacleBounds(obstacleIndex, px - radius, px + radius, pz - radius, pz + radius, (brick) => {
    const top = brick.maxY
    if (top > maxStepY) return
    const minX = brick.minX - 0.001
    const maxX = brick.maxX + 0.001
    const minZ = brick.minZ - 0.001
    const maxZ = brick.maxZ + 0.001
    if (top > y0 && px >= minX && px <= maxX && pz >= minZ && pz <= maxZ) y0 = top
    if (top > y1 && px + radius >= minX && px + radius <= maxX && pz >= minZ && pz <= maxZ) y1 = top
    if (top > y2 && px - radius >= minX && px - radius <= maxX && pz >= minZ && pz <= maxZ) y2 = top
    if (top > y3 && px >= minX && px <= maxX && pz + radius >= minZ && pz + radius <= maxZ) y3 = top
    if (top > y4 && px >= minX && px <= maxX && pz - radius >= minZ && pz - radius <= maxZ) y4 = top
    if (top > y5 && px + diagonal >= minX && px + diagonal <= maxX && pz + diagonal >= minZ && pz + diagonal <= maxZ) y5 = top
    if (top > y6 && px + diagonal >= minX && px + diagonal <= maxX && pz - diagonal >= minZ && pz - diagonal <= maxZ) y6 = top
    if (top > y7 && px - diagonal >= minX && px - diagonal <= maxX && pz + diagonal >= minZ && pz + diagonal <= maxZ) y7 = top
    if (top > y8 && px - diagonal >= minX && px - diagonal <= maxX && pz - diagonal >= minZ && pz - diagonal <= maxZ) y8 = top
  })
  if (Math.abs(y0 - from.y) > maxWalkingStepStuds) {
    stepMap?.set(cellId, -1)
    return undefined
  }
  const minFoot = Math.min(y1, y2, y3, y4, y5, y6, y7, y8)
  const maxFoot = Math.max(y0, y1, y2, y3, y4, y5, y6, y7, y8)
  if (minFoot < maxFoot - maxWalkingStepStuds) {
    stepMap?.set(cellId, -1)
    return undefined
  }
  if (isWorldEntityGroundPointBlockedByBricks({ definitionId: entity.definitionId, transform: { y: maxFoot } }, point, bricks)) {
    stepMap?.set(cellId, -1)
    return undefined
  }
  stepMap?.set(cellId, y0)
  return { x: px, z: pz, y: y0 }
}

const findWalkingStepPath = (
  entity: WorldEntity, bricks: PlacedBrick[], occupancy: WorldEntityOccupancyIndex,
  bounds: WorldGroundBounds, radius: number, accepts: (point: Point) => boolean,
  maxNodes = maximumStairSearchNodes,
  destination?: Point,
) => {
  const from = entity.transform
  const rounded = { x: fromGrid(toGrid(from.x)), z: fromGrid(toGrid(from.z)) }
  let start = getWalkingStep(entity, from, rounded, bricks)
  if (entity.activeCommand?.type === 'move' && entity.activeCommand.procession) {
    // At the shoulder of an occupied cell the nearest grid centre can be
    // inside an NPC even though the actor's current exact pose is legal.
    // Start from a reachable neighbouring centre or we'd retry the same
    // impossible first half step forever.
    const clearEntry = (p: Point) => isClearNavigationSegment(from, p, (x, z) => {
      const step = getWalkingStep(entity, from, { x, z }, bricks)
      return !step || isWorldEntityPositionOccupied(occupancy, {
        ...entity, transform: { ...entity.transform, y: step.y },
      }, step, { allowSeparatingFromCurrent: true })
    })
    if (!start || !clearEntry(start)) {
      start = [[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[1,-1],[-1,1],[1,1]]
        .map(([dx,dz]) => getWalkingStep(entity, from, { x: rounded.x+dx*navigationGridStuds, z: rounded.z+dz*navigationGridStuds }, bricks))
        .filter((p): p is Point => !!p && isEntityPointInsideGround(entity,p,bounds) && clearEntry(p))
        .sort((a,b) => distance2d(a,from)-distance2d(b,from))[0]
    }
  }
  if (!start) return []
  // The visit budget still limits distance: avoid an impossible search for
  // imported waypoints hundreds of steps beyond even a straight walk.
  if (destination && Math.abs(start.x - destination.x) + Math.abs(start.z - destination.z)
    > maxNodes * navigationGridStuds + 2 * arrivalDistanceStuds) return []
  const queue = [{ point: start, previous: -1, distance: 0 }]
  const key = (point: Point) => `${point.x}:${Math.round(point.y * 100)}:${point.z}`
  const seen = new Set([key(start)])
  const frontier = destination ? createNavigationFrontier<number>() : undefined
  frontier?.offer(key(start), 0, 0)
  const traversable = (point: Point) => !isWorldEntityPositionOccupied(occupancy, {
    ...entity, transform: { ...entity.transform, y: point.y },
  }, point, { allowSeparatingFromCurrent: true })
  for (let visit = 0; visit < Math.min(queue.length, maxNodes); visit += 1) {
    const index = frontier ? frontier.takeNext()?.node : visit
    if (index === undefined) break
    const { point, distance } = queue[index]
    if (index > 0 && accepts(point)) {
      const path: Point[] = []
      for (let cursor = index; cursor >= 0; cursor = queue[cursor].previous) path.push(queue[cursor].point)
      if (distance2d(from, start) < 0.001 && Math.abs(from.y - start.y) < 0.05) path.pop()
      return path.reverse()
    }
    for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
      const next = { x: point.x + dx * navigationGridStuds, z: point.z + dz * navigationGridStuds }
      if (Math.hypot(next.x - from.x, next.z - from.z) > radius || !isEntityPointInsideGround(entity, next, bounds)) continue
      const step = getWalkingStep(entity, point, next, bricks)
      if (!step || seen.has(key(step)) || !traversable(step)) continue
      // A narrow obstruction can lie between two valid half-stud centres.
      if (entity.activeCommand?.type === 'move' && entity.activeCommand.procession &&
          !getWalkingStep(entity, point, { x: (point.x + next.x) / 2, z: (point.z + next.z) / 2 }, bricks)) continue
      seen.add(key(step))
      const travelled = distance + navigationGridStuds
      queue.push({ point: step, previous: index, distance: travelled })
      if (frontier && destination) {
        // Prefer progress over filling the entire equal-cost rectangle on
        // diagonals. No intermediate cell can complete a story command.
        const remaining = Math.abs(step.x - destination.x) + Math.abs(step.z - destination.z)
        frontier.offer(key(step), queue.length - 1, travelled + remaining * 1.05)
      }
    }
  }
  return []
}

const combatJumpSeconds = 0.9
const combatJumpStrikeHeight = 2.2
const combatJumpClimbStuds = 2.8

const sampleCombatJump = (jump: CombatJump, progress: number): Point => {
  const slide = Math.max(0, Math.min(1, (progress - 0.33) / 0.38))
  const peak = jump.strike ? jump.from.y + combatJumpStrikeHeight : jump.landing.y + 0.9
  const edgeY = progress <= 0.5 ? jump.from.y : jump.landing.y
  return {
    x: jump.from.x + (jump.landing.x - jump.from.x) * slide,
    y: peak + (edgeY - peak) * (2 * progress - 1) ** 2,
    z: jump.from.z + (jump.landing.z - jump.from.z) * slide,
  }
}

const isCombatJumpClear = (
  entity: WorldEntity,
  jump: CombatJump,
  start: number,
  end: number,
  bricks: PlacedBrick[],
  occupancy: WorldEntityOccupancyIndex,
) => {
  const samples = Math.ceil((end - start) * 20)
  for (let sample = 1; sample <= samples; sample += 1) {
    const point = sampleCombatJump(jump, start + (end - start) * sample / samples)
    const airborne = { ...entity, transform: { ...entity.transform, y: point.y } }
    if (isWorldEntityGroundPointBlockedByBricks(airborne, point, bricks)
      || isWorldEntityPositionOccupied(occupancy, airborne, point, { allowSeparatingFromCurrent: true })) return false
  }
  return true
}

const findCombatJump = (
  entity: WorldEntity,
  target: Point,
  bricks: PlacedBrick[],
  occupancy: WorldEntityOccupancyIndex,
  groundBounds: WorldGroundBounds,
  timeSeconds: number,
): CombatJump | undefined => {
  const from = entity.transform
  const distance = distance2d(from, target)
  if (target.y <= from.y + 0.45 || distance > 6 || distance < 0.1) return undefined
  const direction = Math.atan2(target.x - from.x, target.z - from.z)
  const radius = getWorldEntityCollisionRadius(entity) * 0.55
  for (const length of [1.5, 2.25, 3, 3.6]) {
    for (const offset of [0, -0.48, 0.48]) {
      const x = from.x + Math.sin(direction + offset) * length
      const z = from.z + Math.cos(direction + offset) * length
      if (!isEntityPointInsideGround(entity, { x, z }, groundBounds)
        || Math.hypot(target.x - x, target.z - z) > distance) continue
      const y = getEntitySupportSurfaceY(x, z, from.y + combatJumpClimbStuds - 0.45, bricks, 0.02)
      if (y <= from.y + 0.45) continue
      const supported = [[-radius, 0], [radius, 0], [0, -radius], [0, radius]].every(([dx, dz]) =>
        Math.abs(getEntitySupportSurfaceY(x + dx, z + dz, y, bricks, 0.02) - y) < 0.05)
      if (!supported) continue
      const jump = { startedAtSeconds: timeSeconds, from, landing: { x, y, z } }
      if (isCombatJumpClear(entity, jump, 0, 1, bricks, occupancy)) return jump
    }
  }
  return undefined
}

const findCombatObstruction = (origin: Point, direction: Point, range: number, bricks: PlacedBrick[]) => {
  const distance = Math.hypot(direction.x, direction.y, direction.z)
  if (distance <= 0.05) return undefined
  const length = Math.min(range, distance)
  const end = {
    x: origin.x + direction.x * length / distance,
    y: origin.y + direction.y * length / distance,
    z: origin.z + direction.z * length / distance,
  }
  let fraction = Infinity
  let brickId: string | undefined
  for (const bounds of queryWorldObstacleBounds(getCachedObstacleIndex(bricks), {
    minX: Math.min(origin.x, end.x), maxX: Math.max(origin.x, end.x),
    minZ: Math.min(origin.z, end.z), maxZ: Math.max(origin.z, end.z),
  })) {
    if (!bounds.brickId) continue
    const hit = segmentHitFraction(origin, end, bounds)
    if (hit === undefined || hit >= fraction) continue
    fraction = hit
    brickId = bounds.brickId
  }
  if (!brickId) return undefined
  return { brickId, point: {
    x: origin.x + (end.x - origin.x) * fraction,
    y: origin.y + (end.y - origin.y) * fraction,
    z: origin.z + (end.z - origin.z) * fraction,
  } }
}

const findMasonryUnderStoneImpact = (point: Point, bricks: PlacedBrick[]) => {
  if (point.y < 1.5) return undefined
  let struck: PlacedBrick | undefined
  let highest = point.y - 0.65
  for (const brick of bricks) {
    const bounds = getWorldBrickBodyBounds(brick)
    if (!bounds || bounds.maxY < highest || bounds.maxY > point.y + 0.25
      || point.x < bounds.minX || point.x > bounds.maxX || point.z < bounds.minZ || point.z > bounds.maxZ) continue
    highest = bounds.maxY
    struck = brick
  }
  return struck
}

const findNearestEntity = (
  entity: WorldEntity,
  entities: WorldEntity[],
  predicate: (candidate: WorldEntity) => boolean,
) => {
  let nearest: WorldEntity | undefined
  let nearestDistance = Infinity
  for (const candidate of entities) {
    const dx = entity.transform.x - candidate.transform.x
    const dz = entity.transform.z - candidate.transform.z
    if (Math.abs(dx) >= nearestDistance || Math.abs(dz) >= nearestDistance) continue
    // In crowded formations most candidates fail the faction or height test.
    // Until there is a match, there is no distance bound to check.
    const distance = nearest ? Math.hypot(dx, dz) : undefined
    if ((distance !== undefined && distance >= nearestDistance) || !predicate(candidate)) continue
    nearest = candidate
    nearestDistance = distance ?? Math.hypot(dx, dz)
  }
  return nearest
}

const findPartyCombatTarget = (
  world: Diplomacy,
  entity: WorldEntity,
  entities: WorldEntity[],
  indexById: ReadonlyMap<string, number>,
  parties: WorldState['parties'],
  timeSeconds: number,
  downedAtSeconds = Number.POSITIVE_INFINITY,
) => {
  if (!entity.partyId) return undefined
  const party = parties.find((candidate) => candidate.id === entity.partyId)
  if (!party || !party.members.some((member) => member.entityId === entity.id && member.status === 'active')) return undefined
  const orderedMemberIds = [
    party.leaderId,
    ...party.members.filter((member) => member.status === 'active' && member.entityId !== party.leaderId)
      .map((member) => member.entityId),
  ]
  let targetId: string | undefined
  for (const id of orderedMemberIds) {
    const index = indexById.get(id)
    if (index === undefined) continue
    const member = entities[index]
    if (!member || member.health <= 0 || isDownedAt(member, downedAtSeconds)) continue
    if (member.activeCommand?.type === 'attack' && member.activeCommand.target.kind === 'entity') {
      targetId = member.activeCommand.target.id
      break
    }
    if (member.combat.lastAttackerId && (member.combat.lastDamagedAtSeconds ?? -Infinity) + 8 >= timeSeconds) {
      targetId = member.combat.lastAttackerId
      break
    }
  }
  if (!targetId) return undefined
  const target = entities[indexById.get(targetId) ?? -1]
  const detectionRange = worldEntityDefinitionById.get(entity.definitionId)?.perception.detectionRangeStuds ?? 0
  return target
    && target.health > 0
    && !isDownedAt(target, downedAtSeconds)
    && !worldEntityDefinitionById.get(target.definitionId)?.combat.behavior?.untargetable
    && hostile(world, entity, target)
    && sharesAutonomousStoryline(entity, target)
    && distance2d(entity.transform, target.transform) <= detectionRange * 1.5
    ? target
    : undefined
}

const findNearestGuardEnemy = (
  world: Diplomacy,
  entity: WorldEntity,
  entities: WorldEntity[],
  guardPoint: Point,
  hasLineOfSight: (actor: WorldEntity, target: WorldEntity) => boolean,
  radius: number,
  downedAtSeconds = Number.POSITIVE_INFINITY,
) => {

  const canEngage = (candidate: WorldEntity) => (
    candidate.id !== entity.id
    && candidate.health > 0
    && !isDownedAt(candidate, downedAtSeconds)
    && !worldEntityDefinitionById.get(candidate.definitionId)?.combat.behavior?.untargetable
    && sharesAutonomousStoryline(entity, candidate)
    && hostile(world, entity, candidate)
    && distance2d(candidate.transform, guardPoint) <= radius
    && Math.abs(candidate.transform.y - guardPoint.y) < 3.2
    && hasLineOfSight(entity, candidate)
  )
  const previous = entities.find(candidate => candidate.id === entity.combat.attackTargetId)
  return previous && canEngage(previous) ? previous : findNearestEntity(entity, entities, canEngage)
}

const findNearestSocialTarget = (
  world: Diplomacy,
  entity: WorldEntity,
  entities: WorldEntity[],
  downedAtSeconds = Number.POSITIVE_INFINITY,
) => findNearestEntity(
  entity,
  entities,
  (candidate) => (
    candidate.id !== entity.id &&
    candidate.health > 0 &&
    !isDownedAt(candidate, downedAtSeconds) &&
    sharesAutonomousStoryline(entity, candidate) &&
    !hostile(world, entity, candidate)
  ),
)

const reviveRetrySeconds = 2.5

const findNearestReviveTarget = (
  entity: WorldEntity,
  entities: WorldEntity[],
  available: (candidate: WorldEntity) => boolean,
  downedAtSeconds = Number.POSITIVE_INFINITY,
) => {
  const detectionRange = worldEntityDefinitionById.get(entity.definitionId)?.perception.detectionRangeStuds ?? 0
  return findNearestEntity(entity, entities, (candidate) => (
    candidate.id !== entity.id
    && (candidate.health <= 0 || isDownedAt(candidate, downedAtSeconds))
    && Math.abs(candidate.transform.y - entity.transform.y) <= reviveVerticalReach
    && distance2d(entity.transform, candidate.transform) <= detectionRange
    && available(candidate)
  ))
}

const nextSocialDecisionDelay = (entity: WorldEntity, elapsedSeconds: number) => {
  const key = `${decisionKey(entity)}:${Math.floor(elapsedSeconds)}`
  const hash = stableEntityNumber(key)
  return 7 + (hash % 6) + (1 - entity.mind.spark.initiative) * 8
}

const deterministicChoice = <T,>(values: readonly T[], key: string) => {
  const hash = stableEntityNumber(key)
  return values[hash % values.length]
}

const createConversationSpeech = (
  speaker: WorldEntity,
  listener: WorldEntity,
  timeSeconds: number,
  reply = false,
): WorldEntity['speech'] => ({
  message: deterministicChoice(
    reply ? ['chat-reply', 'chat-agree'] as const : ['chat-greeting', 'chat-question', 'chat-support'] as const,
    `${decisionKey(speaker)}:${decisionKey(listener)}:${Math.floor(timeSeconds / 5)}`,
  ),
  targetName: listener.name,
  expiresAtSeconds: timeSeconds + conversationSpeechDurationSeconds,
})

const computeFacingRadians = (
  from: { x: number; z: number },
  to: { x: number; z: number },
  fallback: number,
): number => {
  const dx = to.x - from.x
  const dz = to.z - from.z
  return dx * dx + dz * dz > 1e-4 ? Math.atan2(dx, dz) : fallback
}

const canTurnForConversation = (entity: WorldEntity): boolean => {
  if (entity.health <= 0) return false
  if (entity.behaviorState === 'attacking' || Boolean(entity.combat.attackTargetId)) return false
  const cmdType = entity.activeCommand?.type
  if (cmdType === 'attack' || cmdType === 'move' || cmdType === 'follow' || cmdType === 'patrol' || cmdType === 'revive') {
    return false
  }
  if (entity.navigation.status === 'moving' && cmdType !== 'wander' && cmdType !== undefined) {
    return false
  }
  return true
}

const normalizeAngleRadians = (value: number) => Math.atan2(Math.sin(value), Math.cos(value))

const turnEntityToward = (
  entity: WorldEntity,
  targetPoint: Point,
  turningRadiansPerSecond: number,
  deltaSeconds: number,
) => {
  if (distance2d(entity.transform, targetPoint) < 0.001) return entity.transform.rotationRadians
  const desiredRotation = Math.atan2(
    targetPoint.x - entity.transform.x,
    targetPoint.z - entity.transform.z,
  )
  const rotationDelta = normalizeAngleRadians(desiredRotation - entity.transform.rotationRadians)
  const maximumTurn = Math.max(0, turningRadiansPerSecond * deltaSeconds)
  const appliedTurn = Math.max(-maximumTurn, Math.min(maximumTurn, rotationDelta))
  return normalizeAngleRadians(entity.transform.rotationRadians + appliedTurn)
}

const stableDirectionRadians = (key: string) => stableEntityNumber(key) / 0xffffffff * Math.PI * 2

const getContactAttackApproachPoint = (
  entity: WorldEntity,
  targetEntity: WorldEntity,
  entities: WorldEntity[],
  attackRangeStuds: number,
): Point => {
  const spread = entity.controller === 'rule' && !entity.storylineId
    && entity.activeCommand?.type === 'attack' && entity.activeCommand.autonomous
  const contactAttackers = entities
    .filter((candidate) => {
      const definition = worldEntityDefinitionById.get(candidate.definitionId)
      return candidate.health > 0
        && !definition?.combat.projectileKind
        && (
          candidate.id === entity.id
          || (
            candidate.activeCommand?.type === 'attack'
            && candidate.activeCommand.target.kind === 'entity'
            && candidate.activeCommand.target.id === targetEntity.id
          )
        )
    })
  if (!spread) contactAttackers.sort(compareByDecisionKey)
  const averageApproachPoint = contactAttackers.reduce(
    (point, candidate) => ({
      x: point.x + candidate.transform.x / contactAttackers.length,
      z: point.z + candidate.transform.z / contactAttackers.length,
    }),
    { x: 0, z: 0 },
  )
  const approachDx = averageApproachPoint.x - targetEntity.transform.x
  const approachDz = averageApproachPoint.z - targetEntity.transform.z
  const baseAngle = Math.hypot(approachDx, approachDz) > 0.001
    ? Math.atan2(approachDx, approachDz)
    : stableDirectionRadians(decisionKey(targetEntity))
  // Allocate slots in approach order. ID ordering alone made opposite wings
  // swap sides, particularly when several units reached a gate together.
  let actorIndex: number
  if (spread && contactAttackers.length > 1) {
    const tx = Math.cos(baseAngle), tz = -Math.sin(baseAngle)
    const side = entity.transform.x * tx + entity.transform.z * tz
    actorIndex = 0
    for (const other of contactAttackers) {
      if (other.id === entity.id) continue
      const lateral = other.transform.x * tx + other.transform.z * tz
      if (lateral < side || (lateral === side && compareByDecisionKey(other, entity) < 0)) actorIndex++
    }
  } else {
    actorIndex = Math.max(0, contactAttackers.findIndex(candidate => candidate.id === entity.id))
  }
  const angleSpacing = contactAttackers.length > 1
    ? Math.min(Math.PI / 3, Math.PI * 2 / contactAttackers.length)
    : 0
  const angle = baseAngle + (actorIndex - (contactAttackers.length - 1) / 2) * angleSpacing
  const approachRadius = getWorldEntityCollisionRadius(entity)
    + getWorldEntityCollisionRadius(targetEntity)
    + Math.max(arrivalDistanceStuds, attackRangeStuds * 0.65)
  return {
    x: targetEntity.transform.x + Math.sin(angle) * approachRadius,
    y: targetEntity.transform.y,
    z: targetEntity.transform.z + Math.cos(angle) * approachRadius,
  }
}

const getRangedAttackApproachPoint = (
  entity: WorldEntity,
  targetEntity: WorldEntity,
  entities: WorldEntity[],
  minimumRangeStuds: number,
  maximumRangeStuds: number,
  bricks: PlacedBrick[],
  entityOccupancy: WorldEntityOccupancyIndex,
  groundBounds: WorldGroundBounds,
  requiresLineOfSight: boolean,
  hasLineOfSight: (actor: WorldEntity, target: WorldEntity) => boolean,
): Point => {
  const canStandAndShoot = (point: Point) => {
    if (!isEntityPointInsideGround(entity, point, groundBounds)
      || isWorldEntityGroundPointBlockedByBricks(entity, point, bricks)
      || isWorldEntityPositionOccupied(entityOccupancy, entity, point)) return false
    return !requiresLineOfSight || hasLineOfSight({
      ...entity, transform: { ...entity.transform, x: point.x, z: point.z },
    }, targetEntity)
  }
  const planned = entity.navigation.plannedTargetPoint
  if (planned && entity.navigation.status !== 'blocked' && entity.navigation.target?.kind === 'entity'
    && entity.navigation.target.id === targetEntity.id) {
    const point = { ...planned, y: entity.transform.y }
    const range = distance2d(point, targetEntity.transform)
    if (range >= minimumRangeStuds && range <= maximumRangeStuds && canStandAndShoot(point)) return point
  }
  const rangedAttackers = entities
    .filter((candidate) => {
      const definition = worldEntityDefinitionById.get(candidate.definitionId)
      return candidate.health > 0
        && Boolean(definition?.combat.projectileKind)
        && (
          candidate.id === entity.id
          || (
            candidate.activeCommand?.type === 'attack'
            && candidate.activeCommand.target.kind === 'entity'
            && candidate.activeCommand.target.id === targetEntity.id
          )
        )
    })
    .sort(compareByDecisionKey)
  const actorIndex = Math.max(0, rangedAttackers.findIndex((candidate) => candidate.id === entity.id))
  const averageApproachPoint = rangedAttackers.reduce(
    (point, candidate) => ({
      x: point.x + candidate.transform.x / rangedAttackers.length,
      z: point.z + candidate.transform.z / rangedAttackers.length,
    }),
    { x: 0, z: 0 },
  )
  const approachDx = averageApproachPoint.x - targetEntity.transform.x
  const approachDz = averageApproachPoint.z - targetEntity.transform.z
  const baseAngle = Math.hypot(approachDx, approachDz) > 0.001
    ? Math.atan2(approachDx, approachDz)
    : stableDirectionRadians(decisionKey(targetEntity))
  const angleSpacing = rangedAttackers.length > 1
    ? Math.min(Math.PI / 8, Math.PI * 2 / rangedAttackers.length)
    : 0
  const assignedAngle = baseAngle + (actorIndex - (rangedAttackers.length - 1) / 2) * angleSpacing
  const preferredRange = minimumRangeStuds + (maximumRangeStuds - minimumRangeStuds) * 0.68
  const candidateAngles = [assignedAngle]
  for (let offset = 1; offset <= 8; offset += 1) {
    candidateAngles.push(assignedAngle + offset * Math.PI / 8, assignedAngle - offset * Math.PI / 8)
  }
  for (const angle of candidateAngles) {
    const point = {
      x: targetEntity.transform.x + Math.sin(angle) * preferredRange,
      y: targetEntity.transform.y,
      z: targetEntity.transform.z + Math.cos(angle) * preferredRange,
    }
    if (canStandAndShoot(point)) return point
  }
  return getRetreatPoint(entity, targetEntity.transform, preferredRange)
}

const getWanderDestination = (
  entity: WorldEntity,
  seed: number,
  bricks: PlacedBrick[],
  entityOccupancy: WorldEntityOccupancyIndex,
  groundBounds: WorldGroundBounds,
): Point | undefined => {
  const center = entity.controller === 'player'
    ? entity.transform
    : { ...entity.transform, ...(entity.autonomy.home ?? entity.transform) }
  const startingDirection = stableDirectionRadians(`${decisionKey(entity)}:${seed}`)
  for (let attempt = 0; attempt < wanderDestinationAttempts; attempt += 1) {
    const direction = startingDirection + attempt * Math.PI * (3 - Math.sqrt(5))
    const radius = minimumWanderRadiusStuds
      + ((Math.abs(seed) + attempt * 7) % 6) * wanderRadiusStepStuds
    const point = {
      x: center.x + Math.sin(direction) * radius,
      y: entity.transform.y,
      z: center.z + Math.cos(direction) * radius,
    }
    if (!isEntityPointInsideGround(entity, point, groundBounds)) continue
    if (Math.hypot(point.x - entity.transform.x, point.z - entity.transform.z) < minimumWanderRadiusStuds * 0.5) continue
    if (isWorldEntityGroundPointBlockedByBricks(entity, point, bricks)) continue
    if (isWorldEntityPositionOccupied(entityOccupancy, entity, point)) continue
    return point
  }
  return undefined
}

const getRetreatPoint = (entity: WorldEntity, targetPoint: Point, minimumRangeStuds: number): Point => {
  let dx = entity.transform.x - targetPoint.x
  let dz = entity.transform.z - targetPoint.z
  let distance = Math.hypot(dx, dz)
  if (distance < 0.001) {
    const direction = stableDirectionRadians(decisionKey(entity))
    dx = Math.sin(direction)
    dz = Math.cos(direction)
    distance = 1
  }
  const retreatDistance = Math.max(navigationGridStuds, minimumRangeStuds - distance + navigationGridStuds)
  return {
    x: entity.transform.x + dx / distance * retreatDistance,
    y: entity.transform.y,
    z: entity.transform.z + dz / distance * retreatDistance,
  }
}

const computeLeadAimPoint = (
  actor: WorldEntity,
  targetEntity: WorldEntity | undefined,
  targetPoint: Point,
  projectileKind: WorldProjectileKind,
  groundBounds: WorldGroundBounds,
): Point => {
  if (!targetEntity) return targetPoint
  const point = projectileLead(actor, targetEntity, targetPoint, projectileKind)
  if (point === targetPoint) return point
  return { ...point, ...clampEntityPointToGround(targetEntity, point, groundBounds) }
}

const applyKnockbackImpulse = (
  entity: WorldEntity,
  dvx: number,
  dvy: number,
  dvz: number,
  knockdown?: { timeSeconds: number; duration: number; directionX: number; directionZ: number },
): WorldEntity => {
  if (
    entity.combat.buffs?.armor || entity.definitionId === 'catapult'
    || worldEntityDefinitionById.get(entity.definitionId)?.combat.knockbackImmune
    || entity.controller === 'player'
  ) return entity
  const prev = entity.physics
  const previousReaction = entity.combat.knockdown
  const ongoing = knockdown && (prev?.tumbleUntilSeconds ?? 0) > knockdown.timeSeconds ? previousReaction : undefined
  const reaction = knockdown ? {
    startedAtSeconds: ongoing?.startedAtSeconds ?? knockdown.timeSeconds,
    directionX: ongoing?.directionX ?? knockdown.directionX,
    directionZ: ongoing?.directionZ ?? knockdown.directionZ,
  } : previousReaction
  return {
    ...entity,
    combat: reaction ? { ...entity.combat, knockdown: reaction } : entity.combat,
    physics: {
      vx: Math.max(-14, Math.min(14, (prev?.vx ?? 0) + dvx)),
      vy: Math.max(prev?.vy ?? 0, dvy),
      vz: Math.max(-14, Math.min(14, (prev?.vz ?? 0) + dvz)),
      tumbleUntilSeconds: knockdown
        ? Math.max(prev?.tumbleUntilSeconds ?? 0, knockdown.timeSeconds + knockdown.duration)
        : prev?.tumbleUntilSeconds,
    },
  }
}

const tabsSteeringProbeAnglesLeft = [0, 0.55, 1.05, -0.55, -1.05] as const
const tabsSteeringProbeAnglesRight = [0, -0.55, -1.05, 0.55, 1.05] as const

const tryTabsSteeringMove = (
  entity: WorldEntity,
  target: WorldTargetRef,
  boundedTargetPoint: Point,
  bricks: PlacedBrick[],
  entityOccupancy: WorldEntityOccupancyIndex,
  entityById: ReadonlyMap<string, WorldEntity>,
  deltaSeconds: number,
  groundBounds: WorldGroundBounds,
  allowWallSlide: boolean,
  speedFactor: number,
) => {
  // Slow-turning vehicles (catapults) use clean pathing instead of Boids steering so they never spin in place
  if (entity.definitionId === 'catapult') return undefined
  const definition = worldEntityDefinitionById.get(entity.definitionId)
  if (!definition) return undefined
  const rawDx = boundedTargetPoint.x - entity.transform.x
  const rawDz = boundedTargetPoint.z - entity.transform.z
  const distToGoal = Math.hypot(rawDx, rawDz)
  if (distToGoal <= arrivalDistanceStuds) return undefined

  const seekX = rawDx / distToGoal
  const seekZ = rawDz / distToGoal
  const maxStep = Math.min(distToGoal, definition.movement.speedStudsPerSecond * speedFactor * deltaSeconds)
  const lookahead = Math.min(distToGoal, Math.max(maxStep, 1.35))
  const directLookaheadPoint = clampEntityPointToGround(entity, {
    x: entity.transform.x + seekX * lookahead,
    z: entity.transform.z + seekZ * lookahead,
  }, groundBounds)
  // A following actor can leave a one-plate shoulder and approach it
  // again at y=0. Only when the flat probe hits something, try the actual
  // walking support/headroom test, and accept at most a single plate step.
  const partyFollow = entity.autonomy.raisedRoadRoutes && entity.kind === 'actor' && !!entity.partyId && entity.activeCommand?.type === 'follow'
  const groundY = (point: GridNode) => {
    if (!isWorldEntityGroundPointBlockedByBricks(entity, point, bricks)) return entity.transform.y
    if (!partyFollow) return undefined
    const step = getWalkingStep(entity, entity.transform, point, bricks)
    return step && Math.abs(step.y - entity.transform.y) <= 0.401 ? step.y : undefined
  }
  const directBrickBlocked = groundY(directLookaheadPoint) === undefined
  if (directBrickBlocked && !allowWallSlide) return undefined

  // Boids separation from nearby living entities, clamped so seek ALWAYS dominates forward progress (never walks outward)
  const myRadius = getWorldEntityCollisionRadius(entity)
  const neighborIds = queryWorldEntityOccupantIds(entityOccupancy, entity.transform, myRadius * 2 + 1.5)
  const separationPrecision = 1_000_000_000
  let separationX = 0
  let separationZ = 0
  for (let i = 0; i < neighborIds.length; i += 1) {
    const otherId = neighborIds[i]
    if (otherId === entity.id) continue
    const other = entityById.get(otherId)
    if (!other || other.health <= 0) continue
    if (Math.abs(other.transform.y - entity.transform.y) > 2.2) continue
    const ox = entity.transform.x - other.transform.x
    const oz = entity.transform.z - other.transform.z
    const d = Math.hypot(ox, oz)
    const desiredGap = myRadius + getWorldEntityCollisionRadius(other) + 0.55
    if (d > 0.0001 && d < desiredGap) {
      const weight = (desiredGap - d) / desiredGap
      // Accumulate fixed-point weights so spatial bucket order cannot change steering.
      separationX += Math.round(ox / d * weight * separationPrecision)
      separationZ += Math.round(oz / d * weight * separationPrecision)
    }
  }
  let sepX = separationX / separationPrecision
  let sepZ = separationZ / separationPrecision
  const sepMag = Math.hypot(sepX, sepZ)
  if (sepMag > 0.45) {
    const clampScale = 0.45 / sepMag
    sepX *= clampScale
    sepZ *= clampScale
  }
  const blendX = seekX + sepX
  const blendZ = seekZ + sepZ
  const blendLen = Math.hypot(blendX, blendZ)
  const baseDirX = blendLen > 0.05 ? blendX / blendLen : seekX
  const baseDirZ = blendLen > 0.05 ? blendZ / blendLen : seekZ
  const probeAngles = stableDirectionRadians(decisionKey(entity)) >= Math.PI
    ? tabsSteeringProbeAnglesLeft
    : tabsSteeringProbeAnglesRight

  for (let i = 0; i < probeAngles.length; i += 1) {
    const angle = probeAngles[i]
    const cosA = Math.cos(angle)
    const sinA = Math.sin(angle)
    const dirX = baseDirX * cosA - baseDirZ * sinA
    const dirZ = baseDirX * sinA + baseDirZ * cosA
    // Never steer backward/outward away from the goal
    if (dirX * seekX + dirZ * seekZ < 0.2) continue
    const desiredRotation = Math.atan2(dirX, dirZ)
    const nextRotation = turnEntityToward(
      entity,
      { x: entity.transform.x + dirX, y: entity.transform.y, z: entity.transform.z + dirZ },
      definition.movement.turningRadiansPerSecond,
      deltaSeconds,
    )
    const remainingTurn = Math.abs(normalizeAngleRadians(desiredRotation - nextRotation))
    const turnInPlace = entityById.size >= 100 && entity.controller === 'rule' && !entity.storylineId
    const alignment = Math.max(turnInPlace ? 0 : 0.25, Math.cos(remainingTurn))
    const step = Math.min(distToGoal, definition.movement.speedStudsPerSecond * speedFactor * deltaSeconds * alignment)
    const nextPoint = clampEntityPointToGround(entity, {
      x: entity.transform.x + dirX * step,
      z: entity.transform.z + dirZ * step,
    }, groundBounds)
    if (directBrickBlocked) {
      // Only accept a wall-slide step if it genuinely makes progress toward the goal
      const nextDist = Math.hypot(boundedTargetPoint.x - nextPoint.x, boundedTargetPoint.z - nextPoint.z)
      if (nextDist >= distToGoal - step * 0.15) continue
    }
    const y = groundY(nextPoint)
    if (y === undefined) continue
    const walker = y === entity.transform.y ? entity : { ...entity, transform: { ...entity.transform, y } }
    if (isWorldEntityPositionOccupied(entityOccupancy, walker, nextPoint, { allowSeparatingFromCurrent: true })) continue
    return {
      entity: {
        ...entity,
        behaviorState: 'moving' as const,
        transform: {
          ...entity.transform,
          y,
          x: nextPoint.x,
          z: nextPoint.z,
          rotationRadians: nextRotation,
        },
        navigation: {
          status: 'moving' as const,
          target,
          plannedTargetPoint: { x: boundedTargetPoint.x, z: boundedTargetPoint.z },
          path: [],
          pathIndex: 0,
        },
      },
      arrived: false,
    }
  }
  const sidestepAngles = directBrickBlocked && allowWallSlide
    ? (stableDirectionRadians(decisionKey(entity)) >= Math.PI ? [1.45, -1.45] : [-1.45, 1.45])
    : []
  for (let i = 0; i < sidestepAngles.length; i += 1) {
    const angle = sidestepAngles[i]
    const cosA = Math.cos(angle)
    const sinA = Math.sin(angle)
    const dirX = seekX * cosA - seekZ * sinA
    const dirZ = seekX * sinA + seekZ * cosA
    // Only sidestep around a standalone obstacle if clearing its corner opens a passable lane forward.
    const cornerProbe = clampEntityPointToGround(entity, {
      x: entity.transform.x + dirX * 1.9 + seekX * 1.8,
      z: entity.transform.z + dirZ * 1.9 + seekZ * 1.8,
    }, groundBounds)
    if (groundY(cornerProbe) === undefined) continue
    const nextRotation = turnEntityToward(
      entity,
      { x: entity.transform.x + dirX, y: entity.transform.y, z: entity.transform.z + dirZ },
      definition.movement.turningRadiansPerSecond,
      deltaSeconds,
    )
    const step = Math.min(distToGoal, definition.movement.speedStudsPerSecond * speedFactor * deltaSeconds * 0.85)
    const nextPoint = clampEntityPointToGround(entity, {
      x: entity.transform.x + dirX * step,
      z: entity.transform.z + dirZ * step,
    }, groundBounds)
    const y = groundY(nextPoint)
    if (y === undefined) continue
    const walker = y === entity.transform.y ? entity : { ...entity, transform: { ...entity.transform, y } }
    if (isWorldEntityPositionOccupied(entityOccupancy, walker, nextPoint, { allowSeparatingFromCurrent: true })) continue
    return {
      entity: {
        ...entity,
        behaviorState: 'moving' as const,
        transform: {
          ...entity.transform,
          y,
          x: nextPoint.x,
          z: nextPoint.z,
          rotationRadians: nextRotation,
        },
        navigation: {
          status: 'moving' as const,
          target,
          plannedTargetPoint: { x: boundedTargetPoint.x, z: boundedTargetPoint.z },
          path: [],
          pathIndex: 0,
        },
      },
      arrived: false,
    }
  }
  return undefined
}

const isClearNavigationSegment = (from: Point, to: Point, isBlocked: (x: number, z: number) => boolean) => {
  const dx = to.x - from.x
  const dz = to.z - from.z
  const samples = Math.ceil(Math.hypot(dx, dz) / 0.35)
  for (let sample = 1; sample <= samples; sample += 1) {
    if (isBlocked(from.x + dx * sample / samples, from.z + dz * sample / samples)) return false
  }
  return true
}

const findElevatedFiringPath = (
  entity: WorldEntity,
  isUnsafe: (x: number, z: number) => boolean,
  isObstructed: (x: number, z: number) => boolean,
  hasShotAt: (x: number, z: number) => boolean,
) => {
  const { x, y, z } = entity.transform
  const start = { x: fromGrid(toGrid(x)), y, z: fromGrid(toGrid(z)) }
  const isBlocked = (x: number, z: number) => Math.hypot(x - start.x, z - start.z) > elevatedFiringSearchRadiusStuds
    || isObstructed(x, z) || isUnsafe(x, z)
  if (!isClearNavigationSegment(entity.transform, start, isBlocked)) return []
  // Center the search on the shooter so all candidate positions are visited
  // in path-cost order, independently of which enemy they can hit.
  const path = findWorldPath(start, start, isBlocked, elevatedFiringSearchNodes, {
    min: 0, max: elevatedFiringSearchRadiusStuds, accepts: hasShotAt,
  }).map((point) => ({ ...point, y }))
  if (path.length && distance2d(entity.transform, start) > 0.001) path.unshift(start)
  return path
}

const moveEntityToward = (
  entity: WorldEntity,
  target: WorldTargetRef,
  targetPoint: Point,
  bricks: PlacedBrick[],
  entityOccupancy: WorldEntityOccupancyIndex,
  deltaSeconds: number,
  groundBounds: WorldGroundBounds,
  maxPathNodes = maxNavigationNodes,
  replanDistance = navigationGridStuds,
  steeringContext?: { entityById: ReadonlyMap<string, WorldEntity>; allowWallSlide: boolean },
  goalRange?: NavigationRange,
  isUnsafeStep?: (x: number, z: number) => boolean,
  playerGoalRadius?: number,
  speedFactor = 1,
) => {
  if (entity.combat.buffs?.slow) deltaSeconds *= .5
  const definition = worldEntityDefinitionById.get(entity.definitionId)
  if (!definition) return { entity: { ...entity, behaviorState: 'blocked' as const }, arrived: false }
  const boundedTargetPoint = goalRange ? targetPoint : { ...targetPoint, ...clampEntityPointToGround(entity, targetPoint, groundBounds) }
  const targetChanged = entity.navigation.target?.kind !== target.kind || entity.navigation.target?.id !== target.id
  const stagingMove = entity.controller === 'rule' && entity.activeCommand?.type === 'move'
    && target.kind === 'waypoint' && !entity.activeCommand.engage && steeringContext?.allowWallSlide
  const retryCrowdedWaypoint = stagingMove && !targetChanged && entity.navigation.status === 'blocked'
  // A flat route at the height of a raised dais cannot pass a low arch on
  // the floor below. Descend the step and stop within actual speaking range,
  // never inside the listener's occupied cell.
  const stepDownToTalk = playerGoalRadius !== undefined && playerGoalRadius > 0
    && entity.transform.y > targetPoint.y && entity.transform.y - targetPoint.y <= maxWalkingStepStuds
    && distance2d(entity.transform, boundedTargetPoint) < maximumStairSearchStuds
  const retryRaisedCrossing = entity.autonomy.raisedRoadRoutes && !targetChanged && entity.navigation.status === 'blocked'
    && playerGoalRadius !== undefined && entity.activeCommand?.type === 'move' && target.kind === 'waypoint'
    && distance2d(entity.transform, boundedTargetPoint) > directedWalkThresholdStuds
  const usesSteps = retryRaisedCrossing || (!targetChanged && entity.navigation.usesSteps) || (
    (stepDownToTalk || (entity.kind === 'actor' && entity.activeCommand?.type === 'move' && target.kind === 'waypoint'))
    && Math.abs(entity.transform.y - targetPoint.y) > 0.05
  )
  // A long escort route can drop off a paved path onto bare ground. Replan
  // against the destination deck in that case: at y=0 a flat A* probe sees
  // even a single plate as a wall and can finish *outside* the structure.
  // Only opt in for party walks to a supported, ground-level entrance.
  const partyFollow = entity.autonomy.raisedRoadRoutes && entity.kind === 'actor' && !!entity.partyId && entity.activeCommand?.type === 'follow'
  const approachingDeck = (partyFollow && Math.abs(targetPoint.y - 0.4) < 0.01)
    || (entity.kind === 'actor' && !!entity.partyId && target.kind === 'structure'
      && entity.activeCommand?.type === 'move' && !entity.activeCommand.engage)
  const entryDeckY = approachingDeck && entity.transform.y === 0
    ? getEntitySupportSurfaceY(boundedTargetPoint.x, boundedTargetPoint.z, 0, bricks, 0) : 0
  // Units can clear a staging point as a group, but only from its open side.
  if (stagingMove && !usesSteps && !goalRange
    && distance2d(entity.transform, boundedTargetPoint) <= 1.65
    && isClearNavigationSegment(entity.transform, boundedTargetPoint, createObstacleTest(bricks, entity, undefined, groundBounds))) {
    return {
      entity: {
        ...entity,
        behaviorState: 'idle' as const,
        navigation: { status: 'idle' as const, target, path: [], pathIndex: 0 },
      },
      arrived: true,
    }
  }
  if (!usesSteps && !goalRange && steeringContext && (entity.navigation.path.length === 0
    || (partyFollow && entity.navigation.pathIndex >= entity.navigation.path.length))) {
    const steered = tryTabsSteeringMove(
      entity,
      target,
      boundedTargetPoint,
      bricks,
      entityOccupancy,
      steeringContext.entityById,
      deltaSeconds,
      groundBounds,
      steeringContext.allowWallSlide, speedFactor,
    )
    if (steered) return steered
  }
  const plannedTargetPoint = entity.navigation.plannedTargetPoint
  const movingTargetChangedPosition = (target.kind === 'entity' || goalRange) && (
    !plannedTargetPoint
    || Math.hypot(boundedTargetPoint.x - plannedTargetPoint.x, boundedTargetPoint.z - plannedTargetPoint.z) >= replanDistance
  )
  const endpoint = !targetChanged && movingTargetChangedPosition && goalRange ? entity.navigation.path.at(-1) : undefined
  const endpointDistance = endpoint && goalRange ? distance2d(endpoint, boundedTargetPoint) : undefined
  const endpointStillUsable = goalRange && endpoint && endpointDistance !== undefined
    && endpointDistance >= goalRange.min && endpointDistance <= goalRange.max
    && (goalRange.accepts?.(endpoint.x, endpoint.z) ?? true)
  const shouldReplan = targetChanged || (movingTargetChangedPosition && !endpointStillUsable)
  let path = shouldReplan ? [] : entity.navigation.path
  let pathIndex = shouldReplan ? 0 : entity.navigation.pathIndex
  let nextPlannedTargetPoint = shouldReplan ? undefined : plannedTargetPoint
  if (usesSteps && (path.length === 0 || pathIndex >= path.length)) {
    const walkDistance = distance2d(entity.transform, boundedTargetPoint)
    const directed = target.kind === 'waypoint' && entity.activeCommand?.type === 'move'
      && !entity.activeCommand.engage && !entity.activeCommand.autonomous
      && walkDistance > directedWalkThresholdStuds
    // An accepted grid endpoint may be slightly offset from its waypoint.
    // Finish there instead of searching for it again from the same cell.
    if (target.kind === 'waypoint' && path.length && walkDistance <= arrivalDistanceStuds
      && Math.abs(entity.transform.y - targetPoint.y) < 0.05) {
      return {
        entity: {
          ...entity,
          behaviorState: 'idle' as const,
          navigation: { status: 'idle' as const, target, path: [], pathIndex: 0 },
        },
        arrived: true,
      }
    }
    path = findWalkingStepPath(
      entity, bricks, entityOccupancy, groundBounds,
      directed ? Math.max(maximumStairSearchStuds, walkDistance + navigationMarginStuds) : maximumStairSearchStuds,
      point => {
        const distance = distance2d(point, boundedTargetPoint)
        return Math.abs(point.y - targetPoint.y) < 0.05 && distance <= arrivalDistanceStuds + (playerGoalRadius ?? 0)
      },
      playerGoalRadius !== undefined ? maximumPlayerStairSearchNodes : maximumStairSearchNodes,
      directed ? boundedTargetPoint : undefined,
    )
    pathIndex = 0
    nextPlannedTargetPoint = { x: boundedTargetPoint.x, z: boundedTargetPoint.z }
  } else if (path.length === 0 || pathIndex >= path.length) {
    const planner = entryDeckY > 0 ? { ...entity, transform: { ...entity.transform, y: entryDeckY } } : entity
    const blocked = createObstacleTest(bricks, planner, entityOccupancy, groundBounds)
    path = findWorldPath(entity.transform, boundedTargetPoint, blocked,
      goalRange ? Math.max(maxPathNodes, goalRange.searchNodes ?? 1_200) : maxPathNodes, goalRange)
    if (path.length === 0 && (goalRange || steeringContext?.allowWallSlide)) {
      // Moving or attacking units can face a crowded gate/melee. Plan around permanent
      // geometry so units walk around standalone obstacles instead of breaching them.
      path = findWorldPath(entity.transform, boundedTargetPoint, createObstacleTest(bricks, entity, undefined, groundBounds),
        goalRange ? Math.max(maxPathNodes, (goalRange.searchNodes ?? 1_200) * 2)
          : Math.max(maxPathNodes, retryCrowdedWaypoint ? 1_200 : 480), goalRange)
    }
    if ((goalRange || retryCrowdedWaypoint) && path.length > 0) {
      // Avoid stepping backwards to a grid center when the first edge is clear.
      const { x, y, z } = entity.transform
      const start = { x: fromGrid(toGrid(x)), y, z: fromGrid(toGrid(z)) }
      const direct = steeringContext && steeringContext.entityById.size >= 100 && !entity.storylineId
        && entity.controller === 'rule' && isClearNavigationSegment(entity.transform, path[0], blocked)
      if (!direct && distance2d(entity.transform, start) > 0.01 && isClearNavigationSegment(entity.transform, start, blocked)) {
        path.unshift(start)
      }
    }
    pathIndex = 0
    nextPlannedTargetPoint = { x: boundedTargetPoint.x, z: boundedTargetPoint.z }
  }
  const lookAheadIndex = Math.min(path.length - 1, pathIndex + 3)
  if (!usesSteps && steeringContext && (!goalRange || pathIndex > 0) && lookAheadIndex > pathIndex) {
    const corner = path[lookAheadIndex]
    const distance = distance2d(entity.transform, corner)
    if (distance > 0 && distance <= 2.1
      && isClearNavigationSegment(entity.transform, corner, createObstacleTest(bricks, entity, entityOccupancy, groundBounds))) {
      pathIndex = lookAheadIndex
    }
  }
  // Don't lose the rest of a tick at each half-stud waypoint on a level,
  // straight walk. Never skip a turn, stair or the final stopping point.
  const here = path[pathIndex], next = path[pathIndex + 1]
  if (usesSteps && here && next && here.y === next.y && here.y === entity.transform.y &&
      definition.movement.speedStudsPerSecond * speedFactor * deltaSeconds <= navigationGridStuds &&
      distance2d(entity.transform, here) < definition.movement.speedStudsPerSecond * speedFactor * deltaSeconds) {
    const ax = here.x - entity.transform.x, az = here.z - entity.transform.z
    const bx = next.x - here.x, bz = next.z - here.z
    if (ax * bx + az * bz >= 0 && Math.abs(ax * bz - az * bx) < 1e-8) pathIndex++
  }
  const destination = path[pathIndex] ?? boundedTargetPoint
  const dx = destination.x - entity.transform.x
  const dz = destination.z - entity.transform.z
  const distance = Math.hypot(dx, dz)
  if (!goalRange && distance <= (isUnsafeStep || usesSteps ? 0.001 : arrivalDistanceStuds)
    && (!usesSteps || Math.abs(entity.transform.y - destination.y) < 0.05) && pathIndex >= path.length - 1) {
    return {
      entity: {
        ...entity,
        behaviorState: 'idle' as const,
        navigation: { status: 'idle' as const, target, plannedTargetPoint: nextPlannedTargetPoint, path, pathIndex },
      },
      arrived: true,
    }
  }
  if (path.length === 0) {
    return {
      entity: {
        ...entity,
        behaviorState: 'blocked' as const,
        navigation: { status: 'blocked' as const, target, plannedTargetPoint: nextPlannedTargetPoint, path: [], pathIndex: 0 },
      },
      arrived: false,
    }
  }

  const nextRotation = turnEntityToward(
    entity,
    destination,
    definition.movement.turningRadiansPerSecond,
    deltaSeconds,
  )
  const desiredRotation = Math.atan2(dx, dz)
  const remainingTurn = Math.abs(normalizeAngleRadians(desiredRotation - nextRotation))
  const movementAlignment = Math.max(0, Math.cos(remainingTurn))
  const step = Math.min(
    distance,
    definition.movement.speedStudsPerSecond * speedFactor * deltaSeconds * movementAlignment,
  )
  const nextPathIndex = distance <= step + 0.001 ? Math.min(path.length, pathIndex + 1) : pathIndex
  const unboundedNextPoint = {
    x: entity.transform.x + dx / Math.max(distance, 0.0001) * step,
    z: entity.transform.z + dz / Math.max(distance, 0.0001) * step,
  }
  const nextPoint = clampEntityPointToGround(entity, unboundedNextPoint, groundBounds)
  // Only a lip no higher than the entry plate can use the ordinary walking
  // step test. Keep walls, low ceilings, gates and unit occupancy solid.
  const blockedAtFeet = !usesSteps && isWorldEntityGroundPointBlockedByBricks(entity, nextPoint, bricks)
  const steppingOntoDeck = blockedAtFeet && entryDeckY > 0
    && !isWorldEntityGroundPointBlockedByBricks({ definitionId: entity.definitionId, transform: { y: entryDeckY } }, nextPoint, bricks)
  const walkingStep = usesSteps || steppingOntoDeck ? getWalkingStep(entity, entity.transform, nextPoint, bricks) : undefined
  const nextY = walkingStep?.y ?? entity.transform.y
  if ((isUnsafeStep && !isClearNavigationSegment(entity.transform, { ...nextPoint, y: entity.transform.y }, isUnsafeStep))
    || ((usesSteps || blockedAtFeet) && !walkingStep) || isWorldEntityPositionOccupied(
    entityOccupancy,
    walkingStep ? { ...entity, transform: { ...entity.transform, y: nextY } } : entity,
    nextPoint,
    { allowSeparatingFromCurrent: true },
  )) {
    const steeredAround = !usesSteps && steeringContext && tryTabsSteeringMove(entity, target, destination, bricks, entityOccupancy,
      steeringContext.entityById, deltaSeconds, groundBounds, steeringContext.allowWallSlide, speedFactor)
    if (steeredAround) {
      return {
        ...steeredAround,
        entity: { ...steeredAround.entity, navigation: {
          ...steeredAround.entity.navigation, plannedTargetPoint: nextPlannedTargetPoint, path, pathIndex,
        } },
      }
    }
    return {
      entity: {
        ...entity,
        behaviorState: 'blocked' as const,
        navigation: { status: 'blocked' as const, target, plannedTargetPoint: nextPlannedTargetPoint, path: [], pathIndex: 0 },
      },
      arrived: false,
    }
  }
  return {
    entity: {
      ...entity,
      behaviorState: 'moving' as const,
      transform: {
        ...entity.transform,
        x: nextPoint.x,
        y: nextY,
        z: nextPoint.z,
        rotationRadians: nextRotation,
      },
      navigation: {
        status: 'moving' as const,
        target,
        plannedTargetPoint: nextPlannedTargetPoint,
        ...(usesSteps ? { usesSteps } : {}),
        path,
        pathIndex: nextPathIndex,
      },
    },
    arrived: false,
  }
}

const makeEvent = (
  timeSeconds: number,
  type: WorldEvent['type'],
  actorId: string,
  targetId?: string,
  amount?: number,
  details: Pick<WorldEvent, 'projectileKind' | 'origin' | 'impactPoint'> = {},
): WorldEvent => ({
  id: `event-${Math.round(timeSeconds * 1000)}-${actorId}-${type}`,
  timeSeconds,
  type,
  actorId,
  targetId,
  amount,
  ...details,
})

const makeScenarioAwareInteractionEvent = (
  world: WorldState,
  timeSeconds: number,
  actorId: string,
  targetId: string,
  directedReply: boolean,
) => {
  const activeTriggers = world.scenarios.flatMap((scenario) => {
    if (scenario.enabled === false) return []
    return activeGraphWaitTriggers(scenario)
  }).filter((trigger) => (
    trigger.eventType === 'interaction'
    && trigger.actorId
    && trigger.targetId
  ))
  const trigger = activeTriggers.find((candidate) => (
    candidate.actorId === actorId && candidate.targetId === targetId
  )) ?? activeTriggers.find((candidate) => (
    candidate.actorId === targetId && candidate.targetId === actorId
    && (directedReply || world.entities.find(entity => entity.id === candidate.actorId)?.controller !== 'player')
  ))
  return makeEvent(
    timeSeconds,
    'interaction',
    trigger?.actorId ?? actorId,
    trigger?.targetId ?? targetId,
  )
}

const commandTarget = (command: WorldEntityCommand) => 'target' in command ? command.target : undefined

const getCommandTargetName = (
  command: WorldEntityCommand,
  entities: WorldEntity[],
  lookup: WorldTargetLookup,
) => {
  const target = commandTarget(command)
  if (!target) return undefined
  if (target.kind === 'entity') {
    const index = lookup.entityIndexById.get(target.id)
    return index === undefined ? target.id : entities[index]?.name ?? target.id
  }
  if (target.kind === 'structure') return lookup.structureById.get(target.id)?.name ?? target.id
  if (target.kind === 'brick') {
    const brick = lookup.brickById.get(target.id)
    return brick ? brickById.get(brick.brickId)?.name ?? target.id : target.id
  }
  return target.id
}

const createPendingImpact = (
  timeSeconds: number,
  actor: WorldEntity,
  target: Extract<WorldTargetRef, { kind: 'entity' | 'brick' | 'structure' }>,
  damage: number,
  projectileKind: WorldProjectileKind,
  targetPoint: Point,
): WorldPendingImpact => ({
  id: `impact-${Math.random().toString(36).slice(2, 9)}`,
  actorId: actor.id,
  target,
  damage,
  projectileKind,
  impactPoint: { ...targetPoint },
  impactAtSeconds: timeSeconds + getWorldProjectileFlightSeconds(
    projectileKind,
    distance2d(actor.transform, targetPoint),
  ),
})

/**
 * Scenario extensions E1: downed essential entities sit out movement/combat and cannot be
 * targeted by enemies, while remaining visible to ally revive/heal skills and standing up
 * automatically when their downed timer ends.
 */
export const stepWorldSimulation = (
  world: WorldState,
  allBricks: PlacedBrick[],
  deltaSeconds = worldSimulationStepSeconds,
  allStructures: BrickStructure[] = [],
  options: { suspendAutomaticControllers?: boolean } = {},
): WorldState => {
  const stepped = stepWorldSimulationCore(world, allBricks, deltaSeconds, allStructures, options)
  if (stepped === world) return world
  if (!stepped.entities.some(e => e.combat.downedUntilSeconds !== undefined || e.combat.interruptedDuel)) return stepped
  const recovered = recoverDownedWorldEntities(stepped)
  // The downed lock clears every physical order. On the *recovery edge* only,
  // honor a still-current explicit player goal for an ongoing authored duel.
  // Stop/replace clears or changes the goal. Ordinary fights never auto-resume.
  const player = recovered.entities.find(e => e.combat.interruptedDuel && e.combat.downedUntilSeconds === undefined)
  if (!player) return recovered
  const { actionId, targetId } = player.combat.interruptedDuel!
  const target = recovered.entities.find(e => e.id === targetId)
  const action = player.controller === 'player' && player.health > 0 && !player.activeCommand && !player.commandQueue.length
    && target && target.health > 0 && hostile(recovered, player, target)
    && !getCommandLocks(recovered).reservePartyMemberIds.has(player.id)
    ? getWorldStoryActions(recovered, allStructures).find(a => a.id === actionId && a.actorId === player.id
      && a.command.type === 'attack' && a.command.target.kind === 'entity' && a.command.target.id === targetId) : undefined
  return { ...recovered, entities: recovered.entities.map(e => e.id === player.id ? {
    ...e, combat: { ...e.combat, interruptedDuel: undefined }, commandQueue: action ? [action.command] : e.commandQueue,
  } : e) }
}

const stepWorldSimulationCore = (
  world: WorldState,
  allBricks: PlacedBrick[],
  deltaSeconds = worldSimulationStepSeconds,
  allStructures: BrickStructure[] = [],
  options: { suspendAutomaticControllers?: boolean } = {},
): WorldState => {
  if (world.entities.length === 0 || deltaSeconds <= 0) return world
  // The legacy neutral pool has no offensive or support mobilization. A scenario
  // can opt that faction into a relationship without changing old worlds.
  const neutralCombat = world.factionRelations?.some(r =>
    (r.a === 'neutral' || r.b === 'neutral') && r.relation === 'hostile') ?? false
  const neutralSupport = world.factionRelations?.some(r =>
    (r.a === 'neutral' || r.b === 'neutral') && r.relation === 'allied') ?? false
  // A passenger is owned by one mover per tick: scripted walk, rigid ride,
  // or normal world simulation. Never let crowd separation move a rider
  // through a rail during the transition from one owner to the next.
  const voyage = world.voyage
  const passengers = voyage && (voyage.walking || voyage.phase === 'boarding' || voyage.phase === 'sailing')
    ? new Set(voyage.passengerIds) : undefined
  let visibility = createWorldVisibilityIndex(world, allBricks, allStructures)
  if (passengers && !world.paused) {
    const previous = world
    const travelBricks = getWorldVoyageBricks(visibility.visibleBricks, voyage)
    if (voyage?.walking) world = stepVoyageWalk(world, travelBricks, deltaSeconds)
    world = advanceWorldVoyage(world, travelBricks, deltaSeconds)
    if (previous !== world) visibility = createWorldVisibilityIndex(world, allBricks, allStructures)
  }
  const { hiddenEntityIds, hiddenStructureIds, hiddenBrickIds } = visibility
  const bricks = getWorldVoyageBricks(visibility.visibleBricks, world.voyage)
  const structures = visibility.visibleStructures
  const groundBounds = getWorldGroundBounds(bricks)
  let correctedBoundary = false
  const visibleSourceEntities = visibility.visibleEntities
  const boundedEntities = visibleSourceEntities.map((entity) => {
    const point = clampEntityPointToGround(entity, entity.transform, groundBounds)
    if (point.x === entity.transform.x && point.z === entity.transform.z) return entity
    correctedBoundary = true
    return { ...entity, transform: { ...entity.transform, ...point }, autonomy: { ...entity.autonomy, home: clampEntityPointToGround(entity, entity.autonomy.home, groundBounds) } }
  })
  if (world.paused) {
    if (!correctedBoundary) return world
    const correctedById = new Map(boundedEntities.map((entity) => [entity.id, entity]))
    return { ...world, entities: world.entities.map((entity) => correctedById.get(entity.id) ?? entity) }
  }
  const downedAtSeconds = world.elapsedSeconds
  const timeSeconds = world.elapsedSeconds + deltaSeconds
  const entities: WorldEntity[] = resolveOverlappingWorldEntities(boundedEntities, (entity, point) => {
    const midpoint = { x: (entity.transform.x + point.x) / 2, z: (entity.transform.z + point.z) / 2 }
    return !isEntityPointInsideGround(entity, point, groundBounds)
      || isWorldEntityGroundPointBlockedByBricks(entity, point, bricks)
      || isWorldEntityGroundPointBlockedByBricks(entity, midpoint, bricks)
      || (entity.controller === 'rule' && entity.transform.y >= 1.5
        && Boolean(worldEntityDefinitionById.get(entity.definitionId)?.combat.projectileKind)
        && hasLevelFooting(entity, entity.transform, bricks)
        && (!hasLevelFooting(entity, midpoint, bricks) || !hasLevelFooting(entity, point, bricks)))
  }, downedAtSeconds, passengers).map((entity): WorldEntity => ({
    ...entity,
    // Reserve the field in every tick-local copy so the first sprint doesn't
    // give runners a different object shape in hot movement and targeting loops.
    stamina: entity.stamina,
    transform: { ...entity.transform, ...clampEntityPointToGround(entity, entity.transform, groundBounds) },
    speech: entity.speech && entity.speech.expiresAtSeconds > timeSeconds ? entity.speech : undefined,
    combat: {
      ...entity.combat,
      cooldownRemainingSeconds: Math.max(0, entity.combat.cooldownRemainingSeconds - deltaSeconds),
    },
  }))
  const commandLocks = getCommandLocks(world)
  const { narrativeLockedEntityIds, reservePartyMemberIds } = commandLocks
  const targetLookup: WorldTargetLookup = {
    entityIndexById: new Map(entities.map((entity, index) => [entity.id, index])),
    entityById: new Map(entities.map((entity) => [entity.id, entity])),
    brickById: getCachedBrickLookup(bricks),
    structureById: new Map(structures.map((structure) => [structure.id, structure])),
    structurePointById: new Map(),
  }
  const hasLineOfSight = createWorldLineOfSightTest(bricks)
  const hasClearSpellPath = createWorldLineOfSightTest(bricks, 0.18)
  // Decide before steering, charge only for a successful move after collision resolution.
  let runners: Set<string> | undefined
  const tacticalSpeed = (unit: WorldEntity, distance: number, intent: Parameters<typeof wantsTacticalRun>[2]) => {
    // Authored actors have timed rendezvous and narrow scripted routes.
    if (unit.storylineId || !wantsTacticalRun(unit, distance, intent)) return 1
    runners ??= new Set()
    runners.add(unit.id)
    return runSpeedFactor
  }
  const entityOccupancy = createWorldEntityOccupancyIndex(entities, downedAtSeconds)
  const indices: number[] = []
  const nearbyEntities = (point: Point, radius: number) => {
    const ids = queryWorldEntityOccupantIds(entityOccupancy, point, radius)
    const count = ids.length
    if (count === 0) return []
    indices.length = count
    let sorted = true
    let prev = -1
    for (let i = 0; i < count; i += 1) {
      const idx = targetLookup.entityIndexById.get(ids[i])!
      indices[i] = idx
      if (idx < prev) sorted = false
      prev = idx
    }
    if (!sorted) indices.sort((left, right) => left - right)
    // Read live state: earlier actors may have moved, attacked or revived others.
    const result: WorldEntity[] = new Array(count)
    for (let i = 0; i < count; i += 1) result[i] = entities[indices[i]]
    return result
  }

  const events: WorldEvent[] = []
  const combatTotals = new Map<string, WorldCombatTotals>()
  const recordCombatTotals = (actorId: string, change: Partial<WorldCombatTotals>) => {
    combatTotals.set(actorId, addWorldCombatTotals(combatTotals.get(actorId), change))
  }
  const impactIsVisible = (impact: WorldPendingImpact) => !hiddenEntityIds.has(impact.actorId)
    && !(impact.target.kind === 'entity' && hiddenEntityIds.has(impact.target.id))
    && !(impact.target.kind === 'brick' && hiddenBrickIds.has(impact.target.id))
    && !(impact.target.kind === 'structure' && hiddenStructureIds.has(impact.target.id))
  const impactInterruptsDialogue = (impact: WorldPendingImpact) => narrativeLockedEntityIds.has(impact.actorId)
    || (impact.target.kind === 'entity' && narrativeLockedEntityIds.has(impact.target.id))
  const pendingImpacts = world.pendingImpacts.filter((impact) => (
    impactIsVisible(impact) && !impactInterruptsDialogue(impact) && impact.impactAtSeconds > timeSeconds
  ))
  const dueImpacts = world.pendingImpacts.filter((impact) => (
    impactIsVisible(impact) && !impactInterruptsDialogue(impact) && impact.impactAtSeconds <= timeSeconds
  ))

  const applyEntityDamage = (
    actorIndex: number,
    targetIndex: number,
    damage: number,
    options?: Pick<WorldEvent, 'projectileKind' | 'origin' | 'impactPoint'> & { ignoreBlock?: boolean },
  ) => {
    const actor = entities[actorIndex]
    let victim = entities[targetIndex]
    if (!actor || !victim || protectedAlly(world, actor, victim) || victim.health <= 0 || isDownedAt(victim, downedAtSeconds)) return false
    const victimDef = worldEntityDefinitionById.get(victim.definitionId)
    const defense = victimDef?.combat.defense
    const isTumbling = (victim.physics?.tumbleUntilSeconds ?? 0) > timeSeconds
    let facingDot = -1
    if (!options?.ignoreBlock && !isTumbling && (defense?.frontalArrowDamageScale !== undefined || defense?.autoBlock)) {
      const toActorX = actor.transform.x - victim.transform.x
      const toActorZ = actor.transform.z - victim.transform.z
      const dist = Math.hypot(toActorX, toActorZ)
      if (dist > 0.001) {
        const facingX = Math.sin(victim.transform.rotationRadians)
        const facingZ = Math.cos(victim.transform.rotationRadians)
        facingDot = (toActorX / dist) * facingX + (toActorZ / dist) * facingZ
      }
    }
    const isArrowLike = Boolean(options?.projectileKind && getWorldProjectileProfile(options.projectileKind).blockableAsArrow)
    const frontalArrowBlocked = !options?.ignoreBlock && !isTumbling && defense?.frontalArrowDamageScale !== undefined
      && isArrowLike && facingDot >= 0.45
    const activeBlock = !options?.ignoreBlock && (
      Boolean(victim.combat.isBlocking)
      || (Boolean(defense?.autoBlock) && !isTumbling && victim.behaviorState !== 'attacking' && facingDot >= 0.35)
    )
    const isShieldBlocked = frontalArrowBlocked || activeBlock
    const rawDamage = frontalArrowBlocked
      ? Math.max(1, Math.round(damage * defense!.frontalArrowDamageScale!))
      : activeBlock
        ? Math.max(1, Math.round(damage * (defense?.blockDamageScale ?? 0.5)))
        : damage
    const hadWard = Boolean(victim.combat.buffs?.ward && victim.combat.buffs.ward.power > 0)
    const { unit, damage: effectiveDamage } = absorb(victim, rawDamage)
    victim = unit
    const wardBroken = hadWard && !victim.combat.buffs?.ward
    if (wardBroken) {
      victim = { ...victim, combat: recordWorldCombatCallout(victim.combat, '破盾!', timeSeconds) }
    }
    if (!effectiveDamage) { entities[targetIndex] = victim; return false }
    const nextHealth = Math.max(0, victim.health - effectiveDamage)
    const defeated = nextHealth <= 0
    recordCombatTotals(actor.id, { damage: victim.health - nextHealth, defeats: defeated ? 1 : 0 })
    const combat = recordWorldCombatNumber({ ...victim.combat, lastAttackerId: actor.id },
      'damage', effectiveDamage, timeSeconds)
    if (defeated && victim.essential && victim.controller === 'player'
      && victim.activeCommand?.type === 'attack' && !victim.activeCommand.autonomous && victim.activeCommand.target.kind === 'entity') {
      const targetId = victim.activeCommand.target.id
      const duel = getWorldStoryActions(world, allStructures).find(a => a.actorId === victim.id
        && a.command.type === 'attack' && a.command.target.kind === 'entity' && a.command.target.id === targetId)
      if (duel) combat.interruptedDuel = { actionId: duel.id, targetId }
    }
    entities[targetIndex] = defeated
      ? {
          ...victim,
          health: 0,
          activeCommand: undefined,
          commandQueue: [],
          speech: undefined,
          behaviorState: 'dead',
          navigation: { status: 'idle', path: [], pathIndex: 0 },
          combat: { ...combat, buffs: undefined, isBlocking: false },
        }
      : {
          ...victim,
          health: nextHealth,
          speech: {
            message: 'combat-hurt',
            targetName: actor.name,
            expiresAtSeconds: timeSeconds + 2.4,
          },
          combat,
        }
    const isLightningHop = options?.projectileKind === 'spell' && options.origin
    const event = makeEvent(timeSeconds, 'damage', actor.id, victim.id, effectiveDamage, isLightningHop ? options : undefined)
    if (isShieldBlocked) event.blocked = true
    if (isLightningHop) event.id += `-${victim.id}`
    events.push(event)
    if (defeated) {
      events.push(makeEvent(timeSeconds, 'defeated', actor.id, victim.id))
      entities[actorIndex] = {
        ...entities[actorIndex],
        speech: {
          message: 'combat-victory',
          targetName: victim.name,
          expiresAtSeconds: timeSeconds + 3,
        },
      }
    }
    return defeated
  }

  const applyStoneShockwave = (actorIndex: number, impactPoint: Point, baseDamage: number, primaryTargetIndex?: number) => {
    const actorEntity = entities[actorIndex]
    const splashDamage = Math.round(baseDamage * 0.6)
    const shockwaveRadius = 4.2
    const damageRadius = 3.4
    for (let otherIndex = 0; otherIndex < entities.length; otherIndex += 1) {
      if (otherIndex === actorIndex) continue
      const other = entities[otherIndex]
      if (hiddenEntityIds.has(other.id) || isDownedAt(other, downedAtSeconds)) continue
      const dx = other.transform.x - impactPoint.x
      const dz = other.transform.z - impactPoint.z
      const dist = Math.hypot(dx, other.transform.y - impactPoint.y, dz)
      if (dist > shockwaveRadius) continue
      const isHostile = !allied(world, actorEntity, other)
      if (other.health > 0 && otherIndex !== primaryTargetIndex && isHostile && dist <= damageRadius) {
        applyEntityDamage(actorIndex, otherIndex, splashDamage, { projectileKind: 'stone' })
      }
      // TABS shockwave launch: blast nearby minifigures (including wall archers!) into a tumbling arc
      const current = entities[otherIndex]
      if (
        current.definitionId !== 'catapult' && !protectedAlly(world, actorEntity, current)
        && !worldEntityDefinitionById.get(current.definitionId)?.combat.knockbackImmune
        && current.controller !== 'player'
        && (current.health > 0 || otherIndex === primaryTargetIndex || dist <= damageRadius)
      ) {
        const dirAngle = dist > 0.05 ? Math.atan2(dx, dz) : stableDirectionRadians(`${decisionKey(current)}:${Math.floor(timeSeconds * 10)}`)
        const dirX = Math.sin(dirAngle)
        const dirZ = Math.cos(dirAngle)
        const strength = Math.max(0.3, 1 - (dist / shockwaveRadius) * 0.65)
        entities[otherIndex] = applyKnockbackImpulse(
          current,
          dirX * 8.5 * strength,
          7.5 * strength,
          dirZ * 8.5 * strength,
          { timeSeconds, duration: 0.68 * strength, directionX: dirX, directionZ: dirZ },
        )
      }
    }
  }

  const healAllyEntity = (healerIndex: number, allyIndex: number, amount: number) => {
    const healer = entities[healerIndex]
    const ally = entities[allyIndex]
    if (!healer || !ally || ally.health <= 0 || ally.health >= ally.maxHealth || amount <= 0) return 0
    if (isSupportDeferred(ally, timeSeconds)) return 0
    const nextHealth = Math.min(ally.maxHealth, ally.health + amount)
    const healedAmount = Math.max(0, nextHealth - ally.health)
    if (healedAmount <= 0) return 0
    recordCombatTotals(healer.id, { healing: healedAmount })
    events.push(makeEvent(timeSeconds, 'heal', healer.id, ally.id, healedAmount, { impactPoint: ally.transform }))
    const nextCombat = recordWorldCombatNumber(ally.combat, 'heal', healedAmount, timeSeconds)
    entities[allyIndex] = {
      ...ally,
      health: nextHealth,
      combat: nextHealth > 1 && nextCombat.downedUntilSeconds !== undefined
        ? { ...nextCombat, downedUntilSeconds: undefined }
        : nextCombat,
    }
    updateWorldEntityOccupancy(entityOccupancy, entities[allyIndex], downedAtSeconds)
    return healedAmount
  }

  const applyAllyPulseHeal = (
    actorIndex: number,
    pulse: NonNullable<WorldCombatSkillEffect['allyPulseHeal']>,
  ) => {
    const actor = entities[actorIndex]
    if (!actor || (actor.factionId === 'neutral' && !neutralSupport)) return false
    if (pulse.mode === 'all-in-range') {
      let healedAny = false
      for (let allyIndex = 0; allyIndex < entities.length; allyIndex += 1) {
        if (pulse.excludeSelf && allyIndex === actorIndex) continue
        const ally = entities[allyIndex]
        if (ally.health <= 0 || ally.health >= ally.maxHealth || !allied(world, ally, actor) || hiddenEntityIds.has(ally.id)) continue
        if (distance2d(ally.transform, actor.transform) <= pulse.radiusStuds) {
          if (healAllyEntity(actorIndex, allyIndex, pulse.amount) > 0) healedAny = true
        }
      }
      return healedAny
    }
    let bestAllyIndex = -1
    let lowestRatio = 1
    for (let allyIndex = 0; allyIndex < entities.length; allyIndex += 1) {
      if (pulse.excludeSelf && allyIndex === actorIndex) continue
      const ally = entities[allyIndex]
      if (ally.health <= 0 || ally.health >= ally.maxHealth || !allied(world, ally, actor) || hiddenEntityIds.has(ally.id)) continue
      if (isSupportDeferred(ally, timeSeconds)) continue
      if (distance2d(ally.transform, actor.transform) <= pulse.radiusStuds) {
        const ratio = ally.health / Math.max(1, ally.maxHealth)
        if (ratio < lowestRatio) {
          lowestRatio = ratio
          bestAllyIndex = allyIndex
        }
      }
    }
    if (bestAllyIndex >= 0) return healAllyEntity(actorIndex, bestAllyIndex, pulse.amount) > 0
    return false
  }

  /**
   * Unified declarative combat skill resolver (splash, pierce, lifesteal, knockback/interrupt,
   * cooldown slow, ally pulse heal) shared by both melee strikes and projectile impacts.
   */
  const collateralTarget = (actor: WorldEntity, other: WorldEntity) =>
    actor.controller === 'rule'
      ? hostile(world, actor, other) && sharesAutonomousStoryline(actor, other)
        && !narrativeLockedEntityIds.has(other.id) && !reservePartyMemberIds.has(other.id)
      : !allied(world, actor, other)

  const applyCombatSkillEffects = (
    actorIndex: number,
    primaryTargetIndex: number | undefined,
    impactPoint: Point,
    baseDamage: number,
    effects: WorldCombatSkillEffect | undefined,
    projectileKind?: WorldProjectileKind,
    primaryHit = true,
  ) => {
    if (!effects) return
    const actor = entities[actorIndex]
    if (!actor) return

    const applyTargetOnHit = (victimIndex: number, pushOrigin: Point) => {
      let victim = entities[victimIndex]
      if (!victim || victim.health <= 0) return
      const victimDef = worldEntityDefinitionById.get(victim.definitionId)
      if (effects.cooldownSlowSeconds && effects.cooldownSlowSeconds > 0) {
        victim = {
          ...victim,
          combat: {
            ...victim.combat,
            cooldownRemainingSeconds: victim.combat.cooldownRemainingSeconds + effects.cooldownSlowSeconds,
          },
        }
        entities[victimIndex] = victim
      }
      if (effects.knockback && !victimDef?.combat.knockbackImmune) {
        const dx = victim.transform.x - pushOrigin.x
        const dz = victim.transform.z - pushOrigin.z
        const dist = Math.hypot(dx, dz)
        const dirX = dist > 0.01 ? dx / dist : Math.sin(actor.transform.rotationRadians)
        const dirZ = dist > 0.01 ? dz / dist : Math.cos(actor.transform.rotationRadians)
        if (effects.knockback.interruptMove && victim.activeCommand && (
          victim.activeCommand.type === 'move'
          || victim.activeCommand.type === 'follow'
          || victim.activeCommand.type === 'patrol'
          || victim.activeCommand.type === 'wander'
        )) {
          victim = {
            ...victim,
            activeCommand: undefined,
            behaviorState: 'idle',
            navigation: { status: 'idle', path: [], pathIndex: 0 },
          }
          entities[victimIndex] = victim
        }
        const pushed = applyKnockbackImpulse(
          victim,
          dirX * effects.knockback.horizontalSpeed,
          effects.knockback.verticalSpeed ?? 1.2,
          dirZ * effects.knockback.horizontalSpeed,
        )
        entities[victimIndex] = effects.knockback.knockdown && pushed !== victim
          ? {
              ...pushed,
              combat: {
                ...pushed.combat,
                knockdown: { startedAtSeconds: timeSeconds, directionX: dirX, directionZ: dirZ },
              },
            }
          : pushed
      }
    }

    if (primaryHit && primaryTargetIndex !== undefined) {
      applyTargetOnHit(primaryTargetIndex, actor.transform)
      if (effects.lifestealHp && effects.lifestealHp > 0 && entities[actorIndex].health > 0 && entities[actorIndex].health < entities[actorIndex].maxHealth) {
        entities[actorIndex] = {
          ...entities[actorIndex],
          health: Math.min(entities[actorIndex].maxHealth, entities[actorIndex].health + effects.lifestealHp),
        }
      }
    }

    if (effects.splash) {
      const { splash } = effects
      const splashDamage = Math.round(baseDamage * splash.damageRatio)
      const isCone = splash.shape === 'cone'
      const center = isCone ? actor.transform : impactPoint
      const fdx = impactPoint.x - actor.transform.x
      const fdz = impactPoint.z - actor.transform.z
      const flen = Math.hypot(fdx, fdz)
      const forwardX = flen > 0.01 ? fdx / flen : Math.sin(actor.transform.rotationRadians)
      const forwardZ = flen > 0.01 ? fdz / flen : Math.cos(actor.transform.rotationRadians)
      const minDot = Math.cos(((splash.coneDegrees ?? 120) * Math.PI) / 360)
      for (let otherIndex = 0; otherIndex < entities.length; otherIndex += 1) {
        if (otherIndex === actorIndex) continue
        const other = entities[otherIndex]
        if (other.health <= 0 || isDownedAt(other, downedAtSeconds) || hiddenEntityIds.has(other.id)) continue
        const dx = other.transform.x - center.x
        const dz = other.transform.z - center.z
        const dist3d = Math.hypot(dx, other.transform.y - center.y, dz)
        if (dist3d > splash.radiusStuds) continue
        const isHostile = otherIndex === primaryTargetIndex ? !allied(world, actor, other) : collateralTarget(actor, other)
        if (!isHostile) {
          if (splash.allyHealAmount && splash.allyHealAmount > 0 && allied(world, actor, other)) {
            healAllyEntity(actorIndex, otherIndex, splash.allyHealAmount)
          }
          continue
        }
        if (worldEntityDefinitionById.get(other.definitionId)?.combat.behavior?.untargetable) continue
        if (isCone) {
          const horiz = Math.hypot(dx, dz)
          if (horiz > 0.05 && (dx / horiz) * forwardX + (dz / horiz) * forwardZ < minDot) continue
        }
        if (otherIndex !== primaryTargetIndex) {
          applyEntityDamage(actorIndex, otherIndex, splashDamage, { projectileKind, ignoreBlock: effects.ignoreBlock })
        }
        if (splash.applyOnHitToSplash && otherIndex !== primaryTargetIndex) {
          applyTargetOnHit(otherIndex, center)
        }
      }
    }

    if (effects.pierce && primaryHit) {
      const { pierce } = effects
      const fdx = impactPoint.x - actor.transform.x
      const fdz = impactPoint.z - actor.transform.z
      const flen = Math.hypot(fdx, fdz)
      if (flen > 0.01) {
        const dirX = fdx / flen
        const dirZ = fdz / flen
        const candidates: Array<{ index: number; along: number }> = []
        for (let otherIndex = 0; otherIndex < entities.length; otherIndex += 1) {
          if (otherIndex === actorIndex || otherIndex === primaryTargetIndex) continue
          const other = entities[otherIndex]
          if (other.health <= 0 || isDownedAt(other, downedAtSeconds) || hiddenEntityIds.has(other.id)) continue
          if (!collateralTarget(actor, other)) continue
          if (worldEntityDefinitionById.get(other.definitionId)?.combat.behavior?.untargetable) continue
          if (Math.abs(other.transform.y - impactPoint.y) > 2.2) continue
          const relX = other.transform.x - impactPoint.x
          const relZ = other.transform.z - impactPoint.z
          const along = relX * dirX + relZ * dirZ
          const perp = Math.abs(relX * (-dirZ) + relZ * dirX)
          if (along > 0.1 && along < pierce.rangeBehindStuds && perp < pierce.widthStuds) {
            candidates.push({ index: otherIndex, along })
          }
        }
        candidates.sort((left, right) => left.along - right.along)
        const pierceDamage = Math.round(baseDamage * pierce.damageRatio)
        for (const candidate of candidates.slice(0, pierce.maxExtraTargets)) {
          applyEntityDamage(actorIndex, candidate.index, pierceDamage, { projectileKind, ignoreBlock: effects.ignoreBlock })
          applyTargetOnHit(candidate.index, actor.transform)
        }
      }
    }

    if (effects.allyPulseHeal && !effects.allyPulseHeal.replaceAttack && primaryHit) {
      const everyN = effects.allyPulseHeal.everyNCasts ?? 1
      if (everyN <= 1 || ((entities[actorIndex]?.combat.castCount ?? 0) % everyN === 0)) {
        applyAllyPulseHeal(actorIndex, effects.allyPulseHeal)
      }
    }
  }

  for (let i = 0; i < entities.length; i++) {
    const u = entities[i]
    if (!u.combat.buffs) continue
    const buffs = { ...u.combat.buffs }
    for (const key of Object.keys(buffs) as (keyof typeof buffs)[]) {
      const effect = buffs[key]!
      const source = targetLookup.entityIndexById.get(effect.source)
      if (source !== undefined && effect.tick <= timeSeconds + 1e-6 && effect.tick <= effect.until + 1e-6
        && !narrativeLockedEntityIds.has(u.id) && !isDownedAt(u, downedAtSeconds)) {
        if (key === 'regen' && allied(world, entities[source], u)) healAllyEntity(source, i, effect.power)
        if (key === 'burn' && hostile(world, entities[source], u)) applyEntityDamage(source, i, effect.power, { ignoreBlock: true })
        buffs[key] = { ...effect, tick: effect.tick + 1 }
      }
      if (effect.until <= timeSeconds + 1e-6) delete buffs[key]
    }
    const current = entities[i]
    if (current.combat.buffs?.ward !== u.combat.buffs.ward && buffs.ward) {
      if (current.combat.buffs?.ward) buffs.ward = current.combat.buffs.ward
      else delete buffs.ward
    }
    entities[i] = { ...current, combat: { ...current.combat,
      buffs: current.health > 0 && Object.keys(buffs).length ? buffs : undefined } }
  }

  const isLightningPathClear = createWorldClearSegmentTest(bricks)
  const nearbyLightningTargets = (point: Point, range: number) => nearbyEntities(point, range)
    .filter(target => !narrativeLockedEntityIds.has(target.id) && !isDownedAt(target, downedAtSeconds)
      && !worldEntityDefinitionById.get(target.definitionId)?.combat.behavior?.untargetable)
  const applyLightning = (actorIndex: number, primary: WorldEntity, damage: number) => {
    const actorDef = worldEntityDefinitionById.get(entities[actorIndex].definitionId)
    const chainSpec = actorDef?.combat.effects?.chain
    const chain = getWorldLightningChain(
      entities[actorIndex],
      primary,
      damage,
      (point, range) => nearbyLightningTargets(point, range).filter(u => collateralTarget(entities[actorIndex], u)),
      isLightningPathClear,
      chainSpec?.jumpRangeStuds,
      chainSpec?.damageFactors,
      world,
    )
    let primaryDefeated = false
    for (const [hop, strike] of chain.entries()) {
      const targetIndex = targetLookup.entityIndexById.get(strike.targetId)!
      const defeated = applyEntityDamage(actorIndex, targetIndex, strike.damage, hop === 0
        ? { projectileKind: 'spell', ignoreBlock: actorDef?.combat.effects?.ignoreBlock }
        : { projectileKind: 'spell', origin: chain[hop - 1].point, impactPoint: strike.point, ignoreBlock: actorDef?.combat.effects?.ignoreBlock })
      if (hop === 0) primaryDefeated = defeated
    }
    return primaryDefeated
  }

  for (const impact of dueImpacts) {
    const actorIndex = targetLookup.entityIndexById.get(impact.actorId)
    if (actorIndex === undefined) continue
    const aimedUnit = impact.target.kind === 'entity' ? targetLookup.entityById.get(impact.target.id) : undefined
    if (impact.hostileOnly && (!aimedUnit || !hostile(world, entities[actorIndex], aimedUnit))) continue
    if (aimedUnit && protectedAlly(world, entities[actorIndex], aimedUnit)) continue
    if (impact.projectileKind === 'stone') {
      events.push({
        ...makeEvent(timeSeconds, 'projectile-impact', impact.actorId, impact.target.id, undefined, {
          projectileKind: 'stone', impactPoint: impact.impactPoint,
        }),
        id: `stone-impact:${impact.id}`,
      })
    }
    const actorDef = worldEntityDefinitionById.get(entities[actorIndex].definitionId)
    const impactEffects = actorDef?.combat.alternateAttack?.projectileKind === impact.projectileKind
      ? actorDef.combat.alternateAttack.effects
      : actorDef?.combat.effects
    const impactProfile = getWorldProjectileProfile(impact.projectileKind)
    const structureMult = actorDef?.combat.structureDamageMultiplier ?? 1
    if (impact.projectileKind === 'spell' && impact.target.kind === 'entity') {
      const targetIndex = targetLookup.entityIndexById.get(impact.target.id)
      if (targetIndex === undefined) continue
      const victim = entities[targetIndex]
      if (victim.health <= 0 || isDownedAt(victim, downedAtSeconds)) continue
      const height = worldEntityDefinitionById.get(victim.definitionId)?.body.heightStuds ?? 4.8
      if (distance2d(victim.transform, impact.impactPoint) > getWorldEntityCollisionRadius(victim) + impactProfile.hitRadiusBonus
        || impact.impactPoint.y < victim.transform.y - 0.3 || impact.impactPoint.y > victim.transform.y + height + 0.3) {
        events.push(makeEvent(timeSeconds, 'miss', impact.actorId, victim.id))
      } else if (applyLightning(actorIndex, victim, impact.damage) && entities[actorIndex].activeCommand?.type === 'attack') {
        entities[actorIndex] = { ...entities[actorIndex], activeCommand: undefined }
      }
      continue
    }
    if (impact.target.kind === 'entity') {
      // A stone aimed at a unit on a roof still strikes the deck if the unit
      // moves away. Chip one surface brick, without blasting the wall below.
      if (impact.projectileKind === 'stone') {
        const struck = findMasonryUnderStoneImpact(impact.impactPoint, bricks)
        if (struck) events.push(makeEvent(timeSeconds, 'brick-hit', impact.actorId, struck.id, Math.round(impact.damage * structureMult), {
          impactPoint: impact.impactPoint, projectileKind: 'stone',
        }))
      }
      const targetIndex = targetLookup.entityIndexById.get(impact.target.id)
      if (targetIndex === undefined || entities[targetIndex].health <= 0 || isDownedAt(entities[targetIndex], downedAtSeconds)) continue
      const victim = entities[targetIndex]
      const hitRadius = getWorldEntityCollisionRadius(victim) + impactProfile.hitRadiusBonus
      const missed = distance2d(victim.transform, impact.impactPoint) > hitRadius
      if (missed) {
        events.push(makeEvent(timeSeconds, 'miss', impact.actorId, victim.id))
      } else if (applyEntityDamage(actorIndex, targetIndex, impact.damage, { projectileKind: impact.projectileKind, ignoreBlock: impactEffects?.ignoreBlock })) {
        if (entities[actorIndex].activeCommand?.type === 'attack') {
          entities[actorIndex] = { ...entities[actorIndex], activeCommand: undefined }
        }
      }
      if (impact.projectileKind === 'stone') {
        applyStoneShockwave(actorIndex, impact.impactPoint, impact.damage, targetIndex)
      } else if (impactEffects) {
        applyCombatSkillEffects(actorIndex, targetIndex, impact.impactPoint, impact.damage, impactEffects, impact.projectileKind, !missed)
      }
    } else if (impact.target.kind === 'brick') {
      if (targetLookup.brickById.has(impact.target.id)) {
        events.push(makeEvent(timeSeconds, 'brick-hit', impact.actorId, impact.target.id, Math.round(impact.damage * structureMult), {
          impactPoint: impact.impactPoint, projectileKind: impact.projectileKind,
        }))
      }
      if (impact.projectileKind === 'stone') {
        applyStoneShockwave(actorIndex, impact.impactPoint, impact.damage)
      }
    } else if (targetLookup.structureById.has(impact.target.id)) {
      events.push(makeEvent(timeSeconds, 'structure-hit', impact.actorId, impact.target.id, Math.round(impact.damage * structureMult), {
        impactPoint: impact.impactPoint, projectileKind: impact.projectileKind,
      }))
      if (impact.projectileKind === 'stone') {
        applyStoneShockwave(actorIndex, impact.impactPoint, impact.damage)
      }
    }
  }

  const stepMaxPathNodes = entities.length > 24 ? Math.max(160, Math.floor(6400 / entities.length)) : maxNavigationNodes
  const stepReplanDistance = entities.length > 24 ? 2.2 : navigationGridStuds
  const activeCombatFactions = new Set<string>()
  const meleeAttackersByTargetId = new Map<string, number>()
  const skillContext = { world, now: timeSeconds, hidden: hiddenEntityIds, locks: commandLocks,
    nearby: nearbyEntities, visible: hasLineOfSight }
  const healingAssignments = new Map<string, HealingAssignment>()
  const reviveAssignments = new Map<string, { id: string; explicit: boolean; distance: number }>()
  for (let i = 0; i < entities.length; i += 1) {
    const e = entities[i]
    if (e.health > 0 && !isDownedAt(e, downedAtSeconds) && e.activeCommand?.type === 'attack' && e.activeCommand.target.kind === 'entity') {
      const def = worldEntityDefinitionById.get(e.definitionId)
      if (!def?.combat.projectileKind) {
        meleeAttackersByTargetId.set(
          e.activeCommand.target.id,
          (meleeAttackersByTargetId.get(e.activeCommand.target.id) ?? 0) + 1,
        )
      }
    }
    if (e.health > 0 && !isDownedAt(e, downedAtSeconds) && e.activeCommand?.type === 'revive' && !hiddenEntityIds.has(e.id)
      && !narrativeLockedEntityIds.has(e.id) && !reservePartyMemberIds.has(e.id)) {
      const target = targetLookup.entityById.get(e.activeCommand.target.id)
      const assigned = reviveAssignments.get(e.activeCommand.target.id)
      const explicit = !e.activeCommand.autonomous
      if (target && (target.health <= 0 || isDownedAt(target, downedAtSeconds))
        && (explicit || canAutoRevive(e, target, timeSeconds, world))) {
        const distance = distance2d(e.transform, target.transform)
        if (!assigned || (explicit && !assigned.explicit) || (explicit === assigned.explicit && distance < assigned.distance)) {
          reviveAssignments.set(target.id, { id: e.id, explicit, distance })
        }
      }
    }
    if (e.factionId === 'neutral' && !neutralCombat) continue
    if (
      (e.health > 0 && !isDownedAt(e, downedAtSeconds) && (e.activeCommand?.type === 'attack' || e.behaviorState === 'attacking'))
      || (e.combat.lastDamagedAtSeconds !== undefined && e.combat.lastDamagedAtSeconds + 15 >= timeSeconds)
    ) {
      activeCombatFactions.add(e.factionId)
    }
  }
  for (let index = 0; index < entities.length; index += 1) {
    let entity = entities[index]
    if (passengers?.has(entity.id) && entity.health > 0 && !isDownedAt(entity, downedAtSeconds)) continue
    const combatJump = entity.physics?.combatJump
    if (combatJump && entity.controller === 'player') entity = { ...entity, physics: undefined }
    if (combatJump && entity.controller !== 'player' && entity.health > 0 && !isDownedAt(entity, downedAtSeconds)) {
      const previous = Math.max(0, (world.elapsedSeconds - combatJump.startedAtSeconds) / combatJumpSeconds)
      const progress = Math.min(1, (timeSeconds - combatJump.startedAtSeconds) / combatJumpSeconds)
      const clear = isCombatJumpClear(entity, combatJump, previous, progress, bricks, entityOccupancy)
      const strike = clear && previous < 0.5 && progress >= 0.5 ? combatJump.strike : undefined
      const damage = worldEntityDefinitionById.get(entity.definitionId)?.combat.damage ?? 0
      if (strike && targetLookup.brickById.has(strike.brickId)) {
        events.push(makeEvent(timeSeconds, 'attack', entity.id, strike.brickId, damage, { impactPoint: strike.point }))
        events.push(makeEvent(timeSeconds, 'brick-hit', entity.id, strike.brickId, damage, { impactPoint: strike.point }))
      }
      entity = {
        ...entity,
        transform: clear ? { ...entity.transform, ...sampleCombatJump(combatJump, progress) } : entity.transform,
        behaviorState: strike ? 'attacking' : clear && progress < 1 ? 'moving' : 'idle',
        physics: clear && progress < 1 ? entity.physics : undefined,
      }
      entities[index] = entity
      updateWorldEntityOccupancy(entityOccupancy, entity)
      continue
    }
    // TABS physics integration: knockback arcs, shockwave launches, gravity & wall fall damage
    if (entity.controller !== 'player') {
      const phys = entity.physics
      const supportY = entity.transform.y > 0.05 || (phys && Math.abs(phys.vy) > 0.05)
        ? getEntitySupportSurfaceY(entity.transform.x, entity.transform.z, entity.transform.y, bricks)
        : 0
      const hasVelocity = Boolean(phys && (Math.abs(phys.vx) > 0.05 || Math.abs(phys.vy) > 0.05 || Math.abs(phys.vz) > 0.05))
      const isElevatedUnsupported = entity.transform.y > supportY + 0.05
      const pendingLanding = phys && entity.combat.knockdown?.landedAtSeconds === undefined && phys.tumbleUntilSeconds !== undefined
      if (hasVelocity || isElevatedUnsupported || pendingLanding) {
        let vx = phys?.vx ?? 0
        let vy = phys?.vy ?? 0
        let vz = phys?.vz ?? 0
        let nextX = entity.transform.x
        let nextZ = entity.transform.z
        let wallSlammed = false
        if (Math.abs(vx) > 0.05 || Math.abs(vz) > 0.05) {
          const speedBeforeHit = Math.hypot(vx, vz)
          const candidatePoint = clampEntityPointToGround(entity, {
            x: entity.transform.x + vx * deltaSeconds,
            z: entity.transform.z + vz * deltaSeconds,
          }, groundBounds)
          if (!isWorldEntityGroundPointBlockedByBricks(entity, candidatePoint, bricks)) {
            nextX = candidatePoint.x
            nextZ = candidatePoint.z
          } else {
            if (speedBeforeHit >= 8.5 && entity.health > 0 && !entity.combat.buffs?.armor) {
              wallSlammed = true
            }
            vx *= -0.15
            vz *= -0.15
          }
        }
        const nextSupportY = getEntitySupportSurfaceY(nextX, nextZ, entity.transform.y, bricks)
        vy -= 26 * deltaSeconds
        let nextY = entity.transform.y + vy * deltaSeconds
        let fallDamage = 0
        let knockdown = entity.combat.knockdown
        let tumbleUntilSeconds = phys?.tumbleUntilSeconds
        if (nextY <= nextSupportY) {
          if (entity.health > 0 && -vy >= 9.5) {
            fallDamage = Math.min(28, Math.round((-vy - 7) * 2.2))
          }
          nextY = nextSupportY
          vy = 0
          vx *= 0.22
          vz *= 0.22
          if (knockdown && knockdown.landedAtSeconds === undefined && tumbleUntilSeconds !== undefined) {
            knockdown = { ...knockdown, landedAtSeconds: timeSeconds }
            if (entity.health > 0) {
              tumbleUntilSeconds = Math.max(tumbleUntilSeconds, getWorldKnockdownRecoveryAt(knockdown.startedAtSeconds, timeSeconds))
            }
          }
        } else {
          vx *= 0.96
          vz *= 0.96
        }
        const stillActivePhysics = Math.abs(vx) > 0.15 || Math.abs(vy) > 0.15 || Math.abs(vz) > 0.15
          || nextY > nextSupportY + 0.05
          || (tumbleUntilSeconds ?? 0) > timeSeconds
        const nextHealth = fallDamage > 0 ? Math.max(0, entity.health - fallDamage) : entity.health
        let nextCombat = recordWorldCombatNumber({ ...entity.combat, knockdown }, 'damage', fallDamage, timeSeconds)
        if (wallSlammed && nextHealth > 0) {
          const buffs = { ...nextCombat.buffs, stun: { source: entity.id, power: 1, until: Math.max(timeSeconds + 1.0, nextCombat.buffs?.stun?.until ?? 0), tick: timeSeconds + 1 } }
          nextCombat = recordWorldCombatCallout({ ...nextCombat, buffs, telegraph: undefined }, '撞墙!', timeSeconds)
        }
        entity = {
          ...entity,
          health: nextHealth,
          behaviorState: nextHealth <= 0 ? 'dead' : entity.behaviorState,
          transform: { ...entity.transform, x: nextX, y: nextY, z: nextZ },
          physics: stillActivePhysics
            ? { vx, vy, vz, tumbleUntilSeconds }
            : undefined,
          combat: nextCombat,
        }
        entities[index] = entity
        if (nextY > nextSupportY + 0.15 || (tumbleUntilSeconds ?? 0) > timeSeconds) {
          // Mid-air or tumbling from shockwave: briefly staggered until landing
          updateWorldEntityOccupancy(entityOccupancy, entity)
          continue
        }
      } else if ((phys?.tumbleUntilSeconds ?? 0) > timeSeconds) {
        updateWorldEntityOccupancy(entityOccupancy, entity)
        continue
      } else if (phys) {
        entity = { ...entity, physics: undefined }
        entities[index] = entity
      }
    }
    const locked = getLockedActorState(entity, downedAtSeconds, commandLocks)
    if (locked) {
      entities[index] = locked
      continue
    }
    if (entity.combat.buffs?.stun) {
      const interrupted = Boolean(entity.combat.telegraph)
      const baseCombat = { ...entity.combat, isBlocking: false, telegraph: undefined }
      entities[index] = {
        ...entity,
        behaviorState: 'idle',
        combat: interrupted ? recordWorldCombatCallout(baseCombat, '打断!', timeSeconds) : baseCombat,
      }
      continue
    }
    if (entity.combat.telegraph) {
      const tele = entity.combat.telegraph
      if (timeSeconds < tele.resolvesAtSeconds) {
        entities[index] = { ...entity, behaviorState: 'attacking', transform: { ...entity.transform, rotationRadians: tele.yaw } }
        continue
      }
      const teleDef = worldEntityDefinitionById.get(entity.definitionId)
      const cleared: WorldEntity = { ...entity, combat: { ...entity.combat, telegraph: undefined } }
      if (teleDef) {
        const [, , range, power] = techniques[tele.skill]
        const pool = nearbyLightningTargets(cleared.transform, range).filter(u => !reservePartyMemberIds.has(u.id))
        const ids = selectTechnique(tele.skill, cleared, tele.yaw, pool, world,
          hiddenEntityIds, timeSeconds, u => hasLineOfSight(cleared, u))
        entities[index] = spendAutoSkill(cleared, teleDef, tele.skill, timeSeconds)
        if (ids.length) {
          const origin = { x: cleared.transform.x, y: cleared.transform.y + teleDef.body.attackOriginHeightStuds, z: cleared.transform.z }
          events.push(makeEvent(timeSeconds, 'attack', cleared.id, ids[0], friendly(tele.skill) ? 0 : power,
            { origin, impactPoint: entities[targetLookup.entityIndexById.get(ids[0])!].transform }))
          for (const id of ids) {
            const i = targetLookup.entityIndexById.get(id)!
            entities[i] = enchant(entities[i], cleared, tele.skill, timeSeconds)
            if (!friendly(tele.skill)) applyEntityDamage(index, i, power)
          }
        }
        if (tele.skill === 'rush') {
          entities[index] = { ...entities[index], physics: { vx: 11 * Math.sin(tele.yaw), vy: 4, vz: 11 * Math.cos(tele.yaw) } }
        }
      } else {
        entities[index] = cleared
      }
      continue
    }
    let activeCommand = entity.activeCommand
    let commandQueue = entity.commandQueue
    let commandStarted = false
    const unitDefinition = worldEntityDefinitionById.get(entity.definitionId)
    if (!options.suspendAutomaticControllers && entity.controller === 'rule' && entity.definitionId === 'knight'
      && unitDefinition && !entity.combat.buffs?.ward && (entity.combat.autoSkillReadyAt?.wall ?? 0) <= timeSeconds) {
      const recentlyHit = entity.combat.lastDamagedAtSeconds !== undefined && timeSeconds - entity.combat.lastDamagedAtSeconds <= 1.2
      const wounded = entity.health < entity.maxHealth * 0.85
      const engaged = Boolean(activeCommand && (activeCommand.type === 'attack' || activeCommand.type === 'move' || activeCommand.type === 'guard'))
      if ((recentlyHit || wounded) && engaged) {
        const wallRange = techniques.wall[2]
        const pool = nearbyLightningTargets(entity.transform, wallRange).filter(u => !reservePartyMemberIds.has(u.id))
        const ids = selectTechnique('wall', entity, entity.transform.rotationRadians, pool, world,
          hiddenEntityIds, timeSeconds, u => hasLineOfSight(entity, u))
        if (ids.length) {
          entities[index] = spendAutoSkill(entity, unitDefinition, 'wall', timeSeconds)
          for (const id of ids) {
            const i = targetLookup.entityIndexById.get(id)!
            entities[i] = enchant(entities[i], entity, 'wall', timeSeconds)
          }
          entity = entities[index]
        }
      }
    }
    const previousSupportFollow = activeCommand?.type === 'follow' && activeCommand.autonomous
      ? activeCommand : undefined
    let supportFollowRange: number | undefined
    let castHeal = false
    const canChooseReviveTarget = (candidate: WorldEntity) => {
      const assigned = reviveAssignments.get(candidate.id)
      return (entity.combat.autoSkillReadyAt?.revive ?? 0) <= timeSeconds
        && !reservePartyMemberIds.has(candidate.id)
        && canAutoRevive(entity, candidate, timeSeconds, world)
        && !hiddenEntityIds.has(candidate.id)
        && !narrativeLockedEntityIds.has(candidate.id)
        && (!assigned || assigned.id === entity.id)
        && (entity.autonomy.reviveRetryAfter?.[candidate.id] ?? 0) <= timeSeconds
    }
    if (activeCommand?.type === 'revive' && activeCommand.autonomous) {
      const target = targetLookup.entityById.get(activeCommand.target.id)
      if (!target || (target.health > 0 && !isDownedAt(target, downedAtSeconds)) || !canChooseReviveTarget(target)
        || Math.abs(target.transform.y - entity.transform.y) > reviveVerticalReach) {
        if (reviveAssignments.get(activeCommand.target.id)?.id === entity.id) {
          reviveAssignments.delete(activeCommand.target.id)
        }
        if (entity.speech?.message === 'revive') entity = { ...entity, speech: undefined }
        activeCommand = undefined
      }
    }
    if (previousSupportFollow) activeCommand = undefined
    const ruleRanged = entity.controller === 'rule' && Boolean(unitDefinition?.combat.projectileKind)
    const holdingWallPost = ruleRanged && entity.definitionId !== 'catapult' && entity.transform.y >= 1.5
    const canShootFrom = (shooter: WorldEntity, candidate: WorldEntity) => {
      if (!unitDefinition) return false
      const highGroundBonus = shooter.transform.y - candidate.transform.y >= 1.2 ? 2 : 0
      const maxRange = unitDefinition.combat.attackRangeStuds + highGroundBonus
      const dx = shooter.transform.x - candidate.transform.x
      const dz = shooter.transform.z - candidate.transform.z
      if (Math.abs(dx) > maxRange || Math.abs(dz) > maxRange) return false
      const range = Math.hypot(dx, dz)
      const stone = unitDefinition.combat.projectileKind === 'stone'
      return range <= maxRange
        && (stone ? range >= (unitDefinition.combat.minimumRangeStuds ?? 0)
          : (unitDefinition.combat.projectileKind === 'spell' ? hasClearSpellPath : hasLineOfSight)(shooter, candidate))
    }
    const canShootNow = (candidate: WorldEntity) => canShootFrom(entity, candidate)
    const canPursueEnemy = (candidate: WorldEntity) =>
      (entity.autonomy.rangedRetryAfter?.[candidate.id] ?? 0) <= timeSeconds
    const bonusPerJump = 2
    const getLightningClusterBonus = unitDefinition?.combat.projectileKind === 'spell' ? (candidate: WorldEntity) => {
      const chain = getWorldLightningChain(entity, candidate, 0, nearbyLightningTargets, isLightningPathClear, undefined, undefined, world)
      return Math.max(0, chain.length - 1) * bonusPerJump
    } : undefined
    // Reuse even a miss when dropping a wall target and choosing a new order
    // in the same actor turn. Movement invalidates the result on the next turn.
    let shotCandidate: WorldEntity | undefined
    let searched = false
    const findShootableEnemy = () => {
      if (searched) return shotCandidate
      searched = true
      shotCandidate = findBestEnemy(world, entity,
        nearbyEntities(entity.transform, (unitDefinition?.combat.attackRangeStuds ?? 0) + 2),
        targetLookup.entityById, timeSeconds, meleeAttackersByTargetId, entities, canShootNow, getLightningClusterBonus, downedAtSeconds,
        (worldLightningDamageFactors.length - 1) * bonusPerJump)
      return shotCandidate
    }
    if (ruleRanged && !options.suspendAutomaticControllers && activeCommand?.type === 'attack' && activeCommand.target.kind === 'entity'
      && (activeCommand.autonomous || !entity.mind.goals[0])) {
      const targetIndex = targetLookup.entityIndexById.get(activeCommand.target.id)
      const enemy = targetIndex === undefined ? undefined : entities[targetIndex]
      if (!enemy || enemy.health <= 0 || isDownedAt(enemy, downedAtSeconds) || !canShootNow(enemy)) {
        const alternative = findShootableEnemy()
        if (alternative) {
          activeCommand = { type: 'attack', target: { kind: 'entity', id: alternative.id }, autonomous: true }
          commandStarted = true
        } else if (holdingWallPost) {
          activeCommand = undefined
        }
      }
    }
    if (entity.controller === 'rule' && !options.suspendAutomaticControllers && activeCombatFactions.has(entity.factionId)
      && yieldsToFactionCombat(activeCommand)) {
      activeCommand = undefined
    }
    const ruleMelee = entity.controller === 'rule' && !options.suspendAutomaticControllers
      && (entity.factionId !== 'neutral' || neutralCombat) && entity.definitionId === 'knight' && unitDefinition
    const canFightHere = (candidate: WorldEntity) => Boolean(ruleMelee
      && candidate.health > 0 && !isDownedAt(candidate, downedAtSeconds)
      && !worldEntityDefinitionById.get(candidate.definitionId)?.combat.behavior?.untargetable
      && !worldEntityDefinitionById.get(candidate.definitionId)?.combat.behavior?.lowThreatPriority
      && hostile(world, entity, candidate)
      && sharesAutonomousStoryline(entity, candidate)
      && Math.abs(candidate.transform.y - entity.transform.y) < 3.2
      && distance2d(entity.transform, candidate.transform)
        <= getWorldEntityCollisionRadius(entity) + getWorldEntityCollisionRadius(candidate) + ruleMelee.combat.attackRangeStuds
      && hasLineOfSight(entity, candidate))
    const contactEnemy = (guardPoint?: Point) => {
      if (!ruleMelee) return undefined
      const inPost = (candidate: WorldEntity) => !guardPoint || distance2d(candidate.transform, guardPoint) <= guardDetectionRadiusStuds
      const currentIndex = entity.combat.attackTargetId ? targetLookup.entityIndexById.get(entity.combat.attackTargetId) : undefined
      const current = currentIndex === undefined ? undefined : entities[currentIndex]
      if (current && inPost(current) && canFightHere(current)) return current
      const localRadius = ruleMelee.combat.attackRangeStuds + getWorldEntityCollisionRadius(entity) + 3.4
      return findNearestEntity(entity, nearbyEntities(entity.transform, localRadius), candidate =>
        inPost(candidate) && canFightHere(candidate))
    }
    if (ruleMelee && activeCommand?.type === 'attack' && activeCommand.autonomous && activeCommand.target.kind === 'entity') {
      const targetIndex = targetLookup.entityIndexById.get(activeCommand.target.id)
      const currentTarget = targetIndex === undefined ? undefined : entities[targetIndex]
      if (!currentTarget || !canFightHere(currentTarget)) {
        const closeHostile = contactEnemy()
        if (closeHostile) {
          activeCommand = { type: 'attack', target: { kind: 'entity', id: closeHostile.id }, autonomous: true }
          commandStarted = true
        }
      }
    }
    // Share one check between interrupt and selection, including an empty result.
    let revivalChecked = false
    let revivalCandidate: WorldEntity | undefined
    const checkRevival = () => {
      if (!revivalChecked && (entity.combat.autoSkillReadyAt?.revive ?? 0) <= timeSeconds) {
        revivalCandidate = findNearestReviveTarget(entity, entities, canChooseReviveTarget, downedAtSeconds)
        revivalChecked = true
      }
      return revivalCandidate
    }
    const supportHeal = unitDefinition?.support?.heal
    if (
      activeCommand?.type === 'attack'
      && supportHeal
      && activeCommand.autonomous
      && entity.controller !== 'player'
      && (entity.factionId !== 'neutral' || neutralSupport)
    ) {
      const needsRevive = Boolean(checkRevival())
      const needsHeal = !needsRevive && hasUrgentHealingNeed(entity, entities, hiddenEntityIds, supportHeal, timeSeconds, world, commandLocks, healingAssignments)
      if (needsRevive || needsHeal) {
        activeCommand = undefined
      }
    }
    const commandSource = getNextCommandSource(entity, activeCommand, options.suspendAutomaticControllers)
    if (commandSource === 'queued') {
      activeCommand = commandQueue[0]
      commandQueue = commandQueue.slice(1)
      // Restored queues can contain a stale autonomous cast. Reject it before
      // creating a speech bubble, starting the windup or applying any effect.
      if (activeCommand.type === 'revive' && activeCommand.autonomous) {
        const target = targetLookup.entityById.get(activeCommand.target.id)
        if (!target || !canChooseReviveTarget(target)) activeCommand = undefined
      }
      commandStarted = true
    } else if (commandSource === 'automatic') {
      const definition = unitDefinition
      const behavior = definition?.combat.behavior
      if (behavior?.nonCombatant) {
        const recentlyAttacked = Boolean(
          behavior.fleeWhenAttacked
          && entity.combat.lastAttackerId
          && (entity.combat.lastDamagedAtSeconds ?? -Infinity) + 6 >= timeSeconds,
        )
        if (recentlyAttacked) {
          let fleeTarget: WorldEntityCommand | undefined
          if (behavior.fleeWhenAttacked === 'leader' && entity.partyId) {
            const party = world.parties.find((candidate) => candidate.id === entity.partyId)
            const leader = party ? targetLookup.entityById.get(party.leaderId) : undefined
            if (leader && leader.id !== entity.id && leader.health > 0 && distance2d(entity.transform, leader.transform) > 2.5) {
              fleeTarget = { type: 'follow', target: { kind: 'entity', id: leader.id }, autonomous: true }
            }
          }
          if (!fleeTarget && entity.combat.lastAttackerId) {
            const attacker = targetLookup.entityById.get(entity.combat.lastAttackerId)
            if (attacker) {
              const retreat = clampEntityPointToGround(entity, getRetreatPoint(entity, attacker.transform, 7), groundBounds)
              fleeTarget = {
                type: 'move',
                autonomous: true,
                target: { kind: 'waypoint', id: `point:${retreat.x.toFixed(2)},0,${retreat.z.toFixed(2)}` },
              }
            }
          }
          if (fleeTarget) {
            activeCommand = fleeTarget
            commandStarted = true
          }
        }
      } else {
      const reviveTarget = definition?.support ? checkRevival() : undefined
      const partyEnemy = reviveTarget || holdingWallPost ? undefined : findPartyCombatTarget(world, entity, entities, targetLookup.entityIndexById, world.parties, timeSeconds, downedAtSeconds)
      const partyTarget = partyEnemy && (!ruleRanged || canPursueEnemy(partyEnemy) || canShootNow(partyEnemy)) ? partyEnemy : undefined
      const localEnemy = reviveTarget ? undefined : partyTarget ?? (ruleRanged ? findShootableEnemy() : undefined)
        ?? (holdingWallPost ? undefined : findBestEnemy(
        world, entity,
        nearbyEntities(entity.transform, (definition?.perception.detectionRangeStuds ?? 0) * 1.5),
        targetLookup.entityById,
        timeSeconds,
        meleeAttackersByTargetId,
        entities,
        ruleRanged ? canPursueEnemy : undefined,
        undefined,
        downedAtSeconds,
      ))
      if (holdingWallPost && definition && !reviveTarget && !localEnemy) {
        const continuingQuery = entity.navigation.target?.id === elevatedFiringTarget.id
        const isUnsafe = (x: number, z: number) => !hasLevelFooting(entity, { x, z }, bricks)
        const queryPhase = stableEntityNumber(decisionKey(entity)) % 100 / 100 * elevatedFiringRetrySeconds
        const retryDue = Math.floor((timeSeconds + queryPhase) / elevatedFiringRetrySeconds)
          !== Math.floor((timeSeconds - deltaSeconds + queryPhase) / elevatedFiringRetrySeconds)
        let path = continuingQuery && entity.navigation.status === 'moving'
          && entity.navigation.pathIndex < entity.navigation.path.length ? entity.navigation.path : []
        if (path.length || !continuingQuery || retryDue) {
          const maxShotRange = definition.combat.attackRangeStuds + 2
          const searchRadius = activeCombatFactions.has(entity.factionId) ? maximumStairSearchStuds : elevatedFiringSearchRadiusStuds
          const candidates = nearbyEntities(entity.transform, maxShotRange + searchRadius)
            .filter((candidate) => candidate.health > 0 && !isDownedAt(candidate, downedAtSeconds)
              && !worldEntityDefinitionById.get(candidate.definitionId)?.combat.behavior?.untargetable
              && (hostile(world, entity, candidate) || (entity.factionId === 'neutral'
                && !protectedAlly(world, entity, candidate) && candidate.id === entity.combat.lastAttackerId
                && (entity.combat.lastDamagedAtSeconds ?? -Infinity) + 8 >= timeSeconds))
              && !narrativeLockedEntityIds.has(candidate.id) && sharesAutonomousStoryline(entity, candidate)
              && distance2d(entity.transform, candidate.transform) <= maxShotRange + searchRadius)
          const hasShotAt = (point: Point) => {
            const shooter = { ...entity, transform: { ...entity.transform, ...point } }
            return candidates.some((candidate) => canShootFrom(shooter, candidate))
          }
          const endpoint = path.at(-1)
          let usesSteps = Boolean(entity.navigation.usesSteps)
          const reusePath = endpoint && hasShotAt(endpoint) && (usesSteps
            ? hasLevelFooting({ ...entity, transform: { ...entity.transform, ...endpoint } }, endpoint, bricks)
            : !isUnsafe(endpoint.x, endpoint.z) && !isWorldEntityGroundPointBlockedByBricks(entity, endpoint, bricks))
          if (!reusePath) {
            const localCandidates = candidates.some((candidate) =>
              distance2d(entity.transform, candidate.transform) <= maxShotRange + elevatedFiringSearchRadiusStuds)
            path = localCandidates
              ? findElevatedFiringPath(entity, isUnsafe, createObstacleTest(bricks, entity, entityOccupancy, groundBounds),
                  (x, z) => hasShotAt({ x, y: entity.transform.y, z }))
              : []
            usesSteps = false
            if (!path.length && candidates.length && entity.kind === 'actor') {
              const startY = entity.transform.y
              path = findWalkingStepPath(entity, bricks, entityOccupancy, groundBounds, searchRadius, (point) =>
                (searchRadius > elevatedFiringSearchRadiusStuds || Math.abs(point.y - startY) > 0.05)
                && hasShotAt(point)
                && hasLevelFooting({ ...entity, transform: { ...entity.transform, ...point } }, point, bricks))
              usesSteps = path.length > 0
            }
          }
          if (path.length) {
            const movement = moveEntityToward({
              ...entity, activeCommand, commandQueue,
              combat: { ...entity.combat, attackTargetId: undefined },
              navigation: { status: 'moving', target: elevatedFiringTarget, path, pathIndex: reusePath ? entity.navigation.pathIndex : 0, usesSteps },
            }, elevatedFiringTarget, path[path.length - 1], bricks, entityOccupancy, deltaSeconds, groundBounds,
            stepMaxPathNodes, stepReplanDistance, undefined, undefined, usesSteps ? undefined : isUnsafe)
            if (!movement.arrived && movement.entity.navigation.status === 'moving') {
              entities[index] = movement.entity
              updateWorldEntityOccupancy(entityOccupancy, movement.entity)
              continue
            }
          }
          entity = { ...entity, navigation: { status: 'blocked', target: elevatedFiringTarget, path: [], pathIndex: 0 } }
        }
      } else if (entity.navigation.target?.id === elevatedFiringTarget.id) {
        entity = { ...entity, navigation: { status: 'idle', path: [], pathIndex: 0 } }
      }
      // Once a faction battle is underway, idle units reinforce across the whole battlefield instead of freezing out of range
      const factionInCombat = !localEnemy && !reviveTarget && !holdingWallPost && (entity.factionId !== 'neutral' || neutralCombat) && (
        entity.combat.lastDamagedAtSeconds !== undefined
        || activeCombatFactions.has(entity.factionId)
      )
      const enemy = localEnemy ?? (factionInCombat ? findNearestEntity(entity, entities, (candidate) => (
        candidate.id !== entity.id
        && candidate.health > 0
        && !isDownedAt(candidate, downedAtSeconds)
        && !hiddenEntityIds.has(candidate.id)
        && !worldEntityDefinitionById.get(candidate.definitionId)?.combat.behavior?.untargetable
        && sharesAutonomousStoryline(entity, candidate)
        && hostile(world, entity, candidate)
        && (!ruleRanged || canPursueEnemy(candidate))
      )) : undefined)
      if (reviveTarget) {
        reviveAssignments.set(reviveTarget.id, {
          id: entity.id, explicit: false, distance: distance2d(entity.transform, reviveTarget.transform),
        })
        activeCommand = { type: 'revive', target: { kind: 'entity', id: reviveTarget.id }, autonomous: true }
        commandStarted = true
      } else if (supportHeal && (entity.factionId !== 'neutral' || neutralSupport)) {
        const intent = chooseSupportIntent(supportHeal, {
          world,
          entity, index, entities, parties: world.parties, locks: commandLocks, hiddenEntityIds,
          healingAssignments, previousEscortId: previousSupportFollow?.target.id, enemy,
          detectionRangeStuds: definition?.perception.detectionRangeStuds ?? 14,
          attackRangeStuds: definition?.combat.attackRangeStuds ?? 6.5,
          timeSeconds, downedAtSeconds,
        })
        if (intent?.kind === 'treat') {
          const ally = entities[intent.allyIndex]
          const healRotation = turnEntityToward(
            entity,
            ally.transform,
            definition?.movement.turningRadiansPerSecond ?? Math.PI * 1.7,
            deltaSeconds,
          )
          entity = {
            ...entity,
            transform: { ...entity.transform, rotationRadians: healRotation },
          }
          if (entity.combat.cooldownRemainingSeconds <= 0) {
            const hasDebuff = Boolean(ally.combat.buffs?.slow || ally.combat.buffs?.burn || ally.combat.buffs?.stun)
            const rescue: Technique = decisionKey(entity) === 'xy-tang' && hasDebuff ? 'cleanse' : 'barrier'
            const shouldRescue = rescue === 'cleanse'
              ? hasDebuff
              : ally.health < ally.maxHealth * .55 && !ally.combat.buffs?.ward
            if (definition && entity.definitionId === 'priest' && shouldRescue
              && (entity.combat.autoSkillReadyAt?.[rescue] ?? 0) <= timeSeconds
              && hasLineOfSight(entity, ally)) {
              const cleansed = rescue === 'cleanse' && hasDebuff
              let rescued = enchant(ally, entity, rescue, timeSeconds)
              if (cleansed) rescued = { ...rescued, combat: recordWorldCombatCallout(rescued.combat, '净化', timeSeconds) }
              entities[intent.allyIndex] = rescued
              entity = spendAutoSkill(entity, definition, rescue, timeSeconds)
            }
            const heal = chooseAutoHeal(entity, ally, skillContext, healingAssignments)
            castHeal = true
            entities[index] = heal && definition ? spendAutoSkill(entity, definition, heal.skill, timeSeconds) : entity
            for (const id of heal?.targets ?? [ally.id]) {
              const recipient = targetLookup.entityIndexById.get(id)
              if (recipient === undefined) continue
              healingAssignments.set(id, 'treated')
              healAllyEntity(index, recipient, heal?.amount ?? supportHeal.amount)
            }
            entity = {
              ...entities[index],
              combat: {
                ...entities[index].combat,
                cooldownRemainingSeconds: definition?.combat.cooldownSeconds ?? 1.55,
              },
            }
          } else if (enemy && distance2d(entity.transform, enemy.transform) <= (definition?.combat.attackRangeStuds ?? 6.5)) {
            activeCommand = { type: 'attack', target: { kind: 'entity', id: enemy.id }, autonomous: true }
            commandStarted = true
          } else {
            castHeal = true
          }
        } else if (intent?.kind === 'follow') {
          if (intent.forHealing) healingAssignments.set(intent.allyId, 'approaching')
          activeCommand = { type: 'follow', target: { kind: 'entity', id: intent.allyId }, autonomous: true }
          supportFollowRange = intent.range
          commandStarted = previousSupportFollow?.target.id !== intent.allyId
        } else if (intent?.kind === 'formation') {
          const { centerX: cx, centerZ: cz, enemy } = intent
          // A breached line must not pull a healer through the attacker.
          const fromSelf = !entity.storylineId && distance2d(entity.transform, enemy.transform) < 5
          const awayX = (fromSelf ? entity.transform.x : cx) - enemy.transform.x
          const awayZ = (fromSelf ? entity.transform.z : cz) - enemy.transform.z
          const awayLen = Math.hypot(awayX, awayZ)
          const anchorX = fromSelf ? enemy.transform.x : cx
          const anchorZ = fromSelf ? enemy.transform.z : cz
          const spacing = fromSelf ? 6.2 : 3.8
          const safePoint = awayLen > 0.1
            ? clampEntityPointToGround(entity, { x: anchorX + (awayX / awayLen) * spacing, z: anchorZ + (awayZ / awayLen) * spacing }, groundBounds)
            : { x: cx, z: cz }
          if (Math.hypot(safePoint.x - entity.transform.x, safePoint.z - entity.transform.z) > 2.2) {
            activeCommand = {
              type: 'move', autonomous: true,
              target: { kind: 'waypoint', id: `point:${safePoint.x.toFixed(2)},0,${safePoint.z.toFixed(2)}` },
            }
            commandStarted = true
          } else if (distance2d(entity.transform, enemy.transform) <= (definition?.combat.attackRangeStuds ?? 6.5)) {
            activeCommand = { type: 'attack', target: { kind: 'entity', id: enemy.id }, autonomous: true }
            commandStarted = true
          }
        } else if (intent?.kind === 'defend') {
          activeCommand = { type: 'attack', target: { kind: 'entity', id: intent.enemy.id }, autonomous: true }
          commandStarted = true
        }
      } else if (enemy) {
        activeCommand = { type: 'attack', target: { kind: 'entity', id: enemy.id }, autonomous: true }
        commandStarted = true
      } else if (entity.transform.y >= 1.5) {
        // Elevated wall defenders hold their battlement post instead of wandering off the wall
        entity = { ...entity, behaviorState: 'guarding' }
      } else if (!entity.autonomy.holdPositionWhenIdle && !activeCombatFactions.has(entity.factionId)
        && !(voyage?.phase === 'docked' && voyage.holdAreaId && entity.areaIds?.includes(voyage.holdAreaId)
          && voyage.passengerIds.includes(entity.id))
        && timeSeconds >= entity.autonomy.nextDecisionAtSeconds) {
        const socialTarget = findNearestSocialTarget(world, entity, entities, downedAtSeconds)
        const decisionSeed = Math.floor(timeSeconds * 10)
        const socialTargetIsClose = socialTarget && distance2d(entity.transform, socialTarget.transform)
          <= getWorldEntityCollisionRadius(entity) + getWorldEntityCollisionRadius(socialTarget) + arrivalDistanceStuds
        const socialRoll = Math.abs(stableDirectionRadians(`${decisionKey(entity)}:${decisionSeed}`)) / Math.PI
        const shouldSocialize = socialTarget
          && (
            (socialTargetIsClose && entity.mind.spark.initiative >= 0.35)
            || socialRoll <= 0.18 + entity.mind.spark.initiative * 0.42
          )
        entity = {
          ...entity,
          autonomy: {
            ...entity.autonomy,
            nextDecisionAtSeconds: timeSeconds + nextSocialDecisionDelay(entity, timeSeconds),
          },
        }
        if (socialTarget && shouldSocialize) {
          activeCommand = { type: 'interact', target: { kind: 'entity', id: socialTarget.id } }
          commandStarted = true
        } else {
          activeCommand = { type: 'wander', seed: decisionSeed }
          commandStarted = true
        }
      }
      }
    }
    const activeTarget = activeCommand && 'target' in activeCommand ? activeCommand.target : undefined
    if (activeTarget?.kind === 'entity' && narrativeLockedEntityIds.has(activeTarget.id)) {
      entities[index] = {
        ...entity,
        activeCommand: undefined,
        behaviorState: 'idle',
        navigation: { status: 'idle', path: [], pathIndex: 0 },
        combat: { ...entity.combat, attackTargetId: undefined },
      }
      continue
    }
    // Later actors should see this tick's assignments, not just the opening snapshot.
    if (ruleMelee && !entity.storylineId) {
      const previous = entity.activeCommand
      const before = previous?.type === 'attack' && previous.target.kind === 'entity' ? previous.target.id : undefined
      const after = activeCommand?.type === 'attack' && activeCommand.target.kind === 'entity' ? activeCommand.target.id : undefined
      if (before !== after) {
        if (before) meleeAttackersByTargetId.set(before, Math.max(0, (meleeAttackersByTargetId.get(before) ?? 0) - 1))
        if (after) meleeAttackersByTargetId.set(after, (meleeAttackersByTargetId.get(after) ?? 0) + 1)
      }
    }
    entity = { ...entity, activeCommand, commandQueue }
    if (commandStarted && activeCommand) {
      const isScriptedDialogue = activeCommand.type === 'interact'
        && Boolean(activeCommand.speechText?.trim())
      entity = {
        ...entity,
        speech: entity.speech?.message === 'combat-hurt' || entity.speech?.message === 'combat-victory'
          ? entity.speech
          : isScriptedDialogue
            ? undefined
            : {
              message: activeCommand.type,
              targetName: getCommandTargetName(activeCommand, entities, targetLookup),
              expiresAtSeconds: timeSeconds + commandSpeechDurationSeconds,
            },
      }
    }
    if (!activeCommand || activeCommand.type === 'stop') {
      entities[index] = {
        ...entity,
        activeCommand: undefined,
        behaviorState: castHeal ? 'reviving' : !activeCommand && holdingWallPost ? 'guarding' : 'idle',
        ...(previousSupportFollow ? { navigation: { status: 'idle', path: [], pathIndex: 0 } } : {}),
        combat: { ...entity.combat, attackTargetId: undefined },
      }
      continue
    }

    if (activeCommand.type === 'wander') {
      const wanderSeed = activeCommand.seed ?? Math.floor(timeSeconds * 10)
      const wanderCommand = activeCommand.seed === undefined
        ? { ...activeCommand, seed: wanderSeed }
        : activeCommand
      const wanderTarget: WorldTargetRef = {
        kind: 'waypoint',
        id: `wander:${entity.id}:${wanderSeed}`,
      }
      const continuingWander = entity.navigation.target?.kind === wanderTarget.kind
        && entity.navigation.target.id === wanderTarget.id
      const wanderPoint = continuingWander && entity.navigation.plannedTargetPoint
        ? {
            ...entity.transform,
            x: entity.navigation.plannedTargetPoint.x,
            z: entity.navigation.plannedTargetPoint.z,
          }
        : getWanderDestination(entity, wanderSeed, bricks, entityOccupancy, groundBounds)
      if (!wanderPoint) {
        entities[index] = {
          ...entity,
          activeCommand: undefined,
          behaviorState: 'idle',
          navigation: { status: 'idle', path: [], pathIndex: 0 },
          autonomy: {
            ...entity.autonomy,
            nextDecisionAtSeconds: Math.max(entity.autonomy.nextDecisionAtSeconds, timeSeconds + 2),
          },
        }
        updateWorldEntityOccupancy(entityOccupancy, entities[index])
        continue
      }
      const movement = moveEntityToward(
        { ...entity, activeCommand: wanderCommand },
        wanderTarget,
        wanderPoint,
        bricks,
        entityOccupancy,
        deltaSeconds,
        groundBounds,
      )
      const finished = movement.arrived || movement.entity.behaviorState === 'blocked'
      entities[index] = finished ? {
        ...movement.entity,
        activeCommand: undefined,
        behaviorState: 'idle',
        navigation: { status: 'idle', path: [], pathIndex: 0 },
        autonomy: {
          ...movement.entity.autonomy,
          nextDecisionAtSeconds: Math.max(movement.entity.autonomy.nextDecisionAtSeconds, timeSeconds + 2),
        },
      } : movement.entity
      updateWorldEntityOccupancy(entityOccupancy, entities[index])
      continue
    }

    if (activeCommand.type === 'revive') {
      const support = worldEntityDefinitionById.get(entity.definitionId)?.support
      const targetIndex = targetLookup.entityIndexById.get(activeCommand.target.id)
      const reviveTarget = targetIndex === undefined ? undefined : entities[targetIndex]
      const needsRevive = Boolean(reviveTarget && (reviveTarget.health <= 0 || isDownedAt(reviveTarget, downedAtSeconds)))
      if (!support || !reviveTarget || hiddenEntityIds.has(reviveTarget.id) || reviveTarget.id === entity.id || !needsRevive) {
        entities[index] = {
          ...entity,
          activeCommand: undefined,
          behaviorState: 'idle',
          navigation: { status: 'idle', path: [], pathIndex: 0 },
          combat: { ...entity.combat, attackTargetId: undefined },
        }
        updateWorldEntityOccupancy(entityOccupancy, entities[index])
        continue
      }

      const combinedBodyRadius = getWorldEntityCollisionRadius(entity) + getWorldEntityCollisionRadius(reviveTarget)
      if (withinReviveReach(entity, reviveTarget, support.reviveRangeStuds) && hasLineOfSight(entity, reviveTarget)) {
        const targetChanged = entity.combat.attackTargetId !== reviveTarget.id
        const definition = worldEntityDefinitionById.get(entity.definitionId)!
        const nextRotation = turnEntityToward(
          entity,
          reviveTarget.transform,
          definition.movement.turningRadiansPerSecond,
          deltaSeconds,
        )
        const desiredRotation = Math.atan2(
          reviveTarget.transform.x - entity.transform.x,
          reviveTarget.transform.z - entity.transform.z,
        )
        const aimError = Math.abs(normalizeAngleRadians(desiredRotation - nextRotation))
        entity = {
          ...entity,
          behaviorState: 'reviving',
          transform: { ...entity.transform, rotationRadians: nextRotation },
          combat: {
            ...entity.combat,
            attackTargetId: reviveTarget.id,
            cooldownRemainingSeconds: targetChanged
              ? Math.max(entity.combat.cooldownRemainingSeconds, support.reviveWindupSeconds)
              : entity.combat.cooldownRemainingSeconds,
          },
        }
        if (entity.combat.cooldownRemainingSeconds <= 0 && aimError <= 0.22
          && (entity.combat.autoSkillReadyAt?.revive ?? 0) <= timeSeconds) {
          const restored = restoreRevivedUnit(reviveTarget, entity, support.reviveHealthRatio, timeSeconds)
          entities[targetIndex!] = restored
          updateWorldEntityOccupancy(entityOccupancy, entities[targetIndex!], downedAtSeconds)
          recordCombatTotals(entity.id, { healing: restored.health - reviveTarget.health })
          events.push(makeEvent(timeSeconds, 'revive', entity.id, reviveTarget.id, restored.health, { impactPoint: reviveTarget.transform }))
          entity = {
            ...entity,
            activeCommand: undefined,
            behaviorState: 'idle',
            navigation: { status: 'idle', path: [], pathIndex: 0 },
            speech: {
              message: 'revive-success',
              targetName: reviveTarget.name,
              expiresAtSeconds: timeSeconds + 3,
            },
            combat: {
              ...entity.combat,
              autoSkillReadyAt: { ...entity.combat.autoSkillReadyAt, revive: timeSeconds + support.reviveCooldownSeconds },
              cooldownRemainingSeconds: support.reviveCooldownSeconds,
              attackTargetId: undefined,
            },
          }
        }
        entities[index] = entity
        updateWorldEntityOccupancy(entityOccupancy, entity)
        continue
      }

      const movement = moveEntityToward(
        entity,
        activeCommand.target,
        reviveTarget.transform,
        bricks,
        entityOccupancy,
        deltaSeconds,
        groundBounds,
        stepMaxPathNodes,
        stepReplanDistance,
        undefined,
        {
          min: 0,
          max: combinedBodyRadius + support.reviveRangeStuds - 0.2,
          accepts: (x, z) => hasLineOfSight({ ...entity, transform: { ...entity.transform, x, z } }, reviveTarget),
        },
        undefined, undefined, tacticalSpeed(entity, distance2d(entity.transform, reviveTarget.transform), 'rescue'),
      )
      if (activeCommand.autonomous && movement.entity.behaviorState === 'blocked') {
        reviveAssignments.delete(reviveTarget.id)
        const retryAfter = Object.fromEntries(Object.entries(entity.autonomy.reviveRetryAfter ?? {})
          .filter(([, until]) => until > timeSeconds))
        entities[index] = {
          ...movement.entity,
          activeCommand: undefined,
          combat: { ...movement.entity.combat, attackTargetId: undefined },
          autonomy: {
            ...entity.autonomy,
            reviveRetryAfter: { ...retryAfter, [reviveTarget.id]: timeSeconds + reviveRetrySeconds },
          },
        }
      } else {
        entities[index] = movement.entity
      }
      updateWorldEntityOccupancy(entityOccupancy, entities[index])
      continue
    }

    const assignedTarget = commandTarget(activeCommand)
    if (!assignedTarget) {
      entities[index] = entity
      continue
    }
    // Aim siege weapons at the exposed brick face. The center of the
    // remaining masonry can move out of range after a piece breaks off.
    const assignedTargetPoint = activeCommand.type === 'attack' && assignedTarget.kind === 'structure' && entity.definitionId === 'catapult'
      ? getSiegeImpactPoint(assignedTarget.id, entity.transform, targetLookup)
      : getTargetPoint(assignedTarget, entities, targetLookup)
    const assignedEntity = assignedTarget.kind === 'entity' ? targetLookup.entityById.get(assignedTarget.id) : undefined
    const staleAttack = activeCommand.type === 'attack' && assignedTarget.kind === 'entity' && (
      !assignedEntity || assignedEntity.health <= 0 || isDownedAt(assignedEntity, downedAtSeconds)
      || protectedAlly(world, entity, assignedEntity)
      || (activeCommand.autonomous && entity.factionId !== 'neutral' && !hostile(world, entity, assignedEntity)))
    if (!assignedTargetPoint || staleAttack) {
      entities[index] = {
        ...entity,
        activeCommand: undefined,
        behaviorState: 'idle',
        combat: { ...entity.combat, attackTargetId: undefined },
      }
      continue
    }
    const screenDuringOrder = activeCommand.type === 'move' ||
      (activeCommand.type === 'attack' && assignedTarget.kind !== 'entity')
    // Resolve a close threat without consuming the move or structure order.
    const immediateEnemy = activeCommand.type === 'guard' ? contactEnemy(assignedTargetPoint)
      : screenDuringOrder ? contactEnemy() : undefined
    const engagementPoint = activeCommand.type === 'guard' ? assignedTargetPoint
      : activeCommand.type === 'move' && activeCommand.engage ? entity.transform : undefined
    const engagementRadius = activeCommand.type === 'guard' ? guardDetectionRadiusStuds : advanceEngagementRadiusStuds
    let nearbyEnemy = immediateEnemy ?? (engagementPoint
      ? findNearestGuardEnemy(world, entity, nearbyEntities(engagementPoint, engagementRadius), engagementPoint, hasLineOfSight, engagementRadius, downedAtSeconds)
      : undefined)
    // Keep large garrisons on their side of solid walls until a lane opens.
    if (
      !nearbyEnemy
      && activeCommand.type === 'guard'
      && entity.controller === 'rule'
      && (entity.factionId !== 'neutral' || neutralCombat)
      && !unitDefinition?.combat.projectileKind
      && activeCombatFactions.has(entity.factionId)
    ) {
      const garrison = entities.length >= 100 && !entity.storylineId
      const reinforceRadius = garrison ? 22 : 34
      const nearby = nearbyEntities(entity.transform, reinforceRadius)
      const allyFightingNearby = nearby.some((ally) => (
        ally.id !== entity.id
        && ally.health > 0
        && !isDownedAt(ally, downedAtSeconds)
        && allied(world, ally, entity)
        && (
          (ally.combat.lastDamagedAtSeconds ?? -Infinity) + 5 >= timeSeconds
          || ally.behaviorState === 'attacking'
        )
      ))
      if (allyFightingNearby) {
        const canReinforceAgainst = (candidate: WorldEntity) => (
          candidate.factionId !== entity.factionId
          && Math.abs(candidate.transform.y - entity.transform.y) < 3.2
          && candidate.health > 0
          && !isDownedAt(candidate, downedAtSeconds)
          && !hiddenEntityIds.has(candidate.id)
          && !worldEntityDefinitionById.get(candidate.definitionId)?.combat.behavior?.untargetable
          && sharesAutonomousStoryline(entity, candidate)
          && hostile(world, entity, candidate)
        )
        // Favor an open approach before pursuing a threat across a wall.
        nearbyEnemy = findNearestEntity(entity, nearby, candidate =>
          canReinforceAgainst(candidate) && hasLineOfSight(entity, candidate))
          ?? (garrison ? undefined
            : findNearestEntity(entity, nearby, canReinforceAgainst))
      }
    }
    const target: WorldTargetRef = nearbyEnemy
      ? { kind: 'entity', id: nearbyEnemy.id }
      : assignedTarget
    const targetPoint = nearbyEnemy?.transform ?? assignedTargetPoint
    const definition = worldEntityDefinitionById.get(entity.definitionId)
    const isAttack = activeCommand.type === 'attack' || Boolean(nearbyEnemy)
    const targetEntityIndex = target.kind === 'entity' ? targetLookup.entityIndexById.get(target.id) : undefined
    const targetEntity = targetEntityIndex === undefined ? undefined : entities[targetEntityIndex]
    const centerDistance = distance2d(entity.transform, targetPoint)
    const combinedBodyRadius = targetEntity
      ? getWorldEntityCollisionRadius(entity) + getWorldEntityCollisionRadius(targetEntity)
      : 0
    // Every direct-contact attack must measure the gap between body edges.
    // Restricting this to the "melee" role made utility units such as priests
    // try to reach the target's center, which collision avoidance correctly
    // prevented whenever another ally was already engaging that target.
    const targetDistance = targetEntity && !definition?.combat.projectileKind
      ? Math.max(0, centerDistance - combinedBodyRadius)
      : centerDistance
    const breachOnAdvance = activeCommand.type === 'move' && activeCommand.engage && !isAttack
      && !definition?.combat.projectileKind
    if (!isAttack && !breachOnAdvance && entity.combat.attackTargetId) {
      entity = { ...entity, combat: { ...entity.combat, attackTargetId: undefined } }
    }
    const isInteractionInReach = activeCommand.type === 'interact'
      && targetEntity
      && centerDistance <= combinedBodyRadius + arrivalDistanceStuds
    if (isInteractionInReach) {
      const listenerIndex = targetLookup.entityIndexById.get(target.id)
      const listener = listenerIndex === undefined ? undefined : entities[listenerIndex]
      const scriptedSpeech = activeCommand.type === 'interact' ? activeCommand.speechText?.trim() : undefined
      events.push({
        ...makeScenarioAwareInteractionEvent(world, timeSeconds, entity.id, target.id, Boolean(scriptedSpeech)),
        ...(scriptedSpeech ? {
          dialogueText: scriptedSpeech,
          dialogueSpeakerId: entity.id,
          dialogueListenerId: target.id,
        } : {}),
      })
      const speechDurationSeconds = scriptedSpeech
        ? Math.min(14, Math.max(5, scriptedSpeech.length / 5))
        : conversationSpeechDurationSeconds
      const speakerFacing = listener
        ? computeFacingRadians(entity.transform, listener.transform, entity.transform.rotationRadians)
        : entity.transform.rotationRadians
      entities[index] = {
        ...entity,
        transform: { ...entity.transform, rotationRadians: speakerFacing },
        activeCommand: scriptedSpeech ? undefined : { type: 'wander', seed: Math.floor(timeSeconds * 10) + 1 },
        behaviorState: 'idle',
        speech: scriptedSpeech
          ? {
              message: 'scenario-dialogue',
              text: scriptedSpeech,
              expiresAtSeconds: timeSeconds + speechDurationSeconds,
            }
          : listener ? createConversationSpeech(entity, listener, timeSeconds) : entity.speech,
        navigation: { status: 'idle', path: [], pathIndex: 0 },
      }
      if (listener && listener.health > 0) {
        const shouldTurnListener = canTurnForConversation(listener)
        const listenerFacing = shouldTurnListener
          ? computeFacingRadians(listener.transform, entity.transform, listener.transform.rotationRadians)
          : listener.transform.rotationRadians
        if (!scriptedSpeech) {
          entities[listenerIndex!] = {
            ...listener,
            transform: shouldTurnListener
              ? { ...listener.transform, rotationRadians: listenerFacing }
              : listener.transform,
            ...(shouldTurnListener && listener.activeCommand?.type === 'wander'
              ? {
                  activeCommand: undefined,
                  behaviorState: 'idle' as const,
                  navigation: { status: 'idle' as const, path: [], pathIndex: 0 },
                }
              : {}),
            speech: createConversationSpeech(listener, entity, timeSeconds, true),
            autonomy: {
              ...listener.autonomy,
              nextDecisionAtSeconds: Math.max(listener.autonomy.nextDecisionAtSeconds, timeSeconds + 4),
            },
          }
        } else if (shouldTurnListener) {
          entities[listenerIndex!] = {
            ...listener,
            transform: { ...listener.transform, rotationRadians: listenerFacing },
            ...(listener.activeCommand?.type === 'wander'
              ? {
                  activeCommand: undefined,
                  behaviorState: 'idle' as const,
                  navigation: { status: 'idle' as const, path: [], pathIndex: 0 },
                }
              : {}),
            autonomy: {
              ...listener.autonomy,
              nextDecisionAtSeconds: Math.max(listener.autonomy.nextDecisionAtSeconds, timeSeconds + 4),
            },
          }
        }
      }
      continue
    }
    // Use only the recovery window of a completed strike. Never postpone a
    // ready shot, interrupt a windup, abandon a wall or override a direct order.
    if (definition && targetEntity && entity.controller === 'rule' && !options.suspendAutomaticControllers
      && !entity.storylineId && activeCommand.type === 'attack' && activeCommand.autonomous
      && entity.kind === 'actor' && entity.transform.y === 0 && targetEntity.transform.y === 0
      && entity.combat.attackTargetId === targetEntity.id && entity.combat.castCount
      && entity.combat.cooldownRemainingSeconds > definition.combat.windupSeconds
      && !entity.combat.telegraph && !entity.combat.buffs?.slow && !entity.combat.buffs?.stun
      && centerDistance > .01 && centerDistance < 4.5) {
      const kite = entity.definitionId === 'archer' && !worldEntityDefinitionById.get(targetEntity.definitionId)?.combat.projectileKind
      const spareReach = definition.combat.attackRangeStuds - targetDistance - .18
      const covered = !kite && spareReach > .05 && definition.role === 'melee' && entity.health <= entity.maxHealth * .3
        && nearbyEntities(entity.transform, 5).some(ally => ally.id !== entity.id
          && ally.health > ally.maxHealth * .5 && ally.transform.y === 0 && !isDownedAt(ally, downedAtSeconds)
          && ally.activeCommand?.type === 'attack' && ally.activeCommand.target.id === targetEntity.id
          && worldEntityDefinitionById.get(ally.definitionId)?.role === 'melee'
          && allied(world, entity, ally) && distance2d(ally.transform, targetPoint) <= 4
          && distance2d(ally.transform, entity.transform) <= 5)
      if (kite || covered) {
        // Stay inside melee reach. Otherwise every recovery creates a new chase.
        const step = Math.min(.45, kite ? 4.5 - centerDistance : spareReach,
          definition.movement.speedStudsPerSecond * deltaSeconds)
        const point = {
          x: entity.transform.x + (entity.transform.x - targetPoint.x) * step / centerDistance,
          y: entity.transform.y,
          z: entity.transform.z + (entity.transform.z - targetPoint.z) * step / centerDistance,
        }
        const shifted = { ...entity, transform: { ...entity.transform, ...point } }
        if (isClearNavigationSegment(entity.transform, point, createObstacleTest(bricks, entity, entityOccupancy, groundBounds))
          && hasLineOfSight(shifted, targetEntity)) {
          entities[index] = {
            ...shifted, behaviorState: 'moving',
            navigation: { status: 'moving', target, path: [], pathIndex: 0 },
          }
          updateWorldEntityOccupancy(entityOccupancy, entities[index], downedAtSeconds)
          continue
        }
      }
    }
    // An autonomous archer can take a close shot. Insisting on a full retreat
    // while melee units follow it can keep it from ever releasing an arrow.
    const minimumRangeStuds = ruleRanged && entity.definitionId === 'archer' ? 0 : definition?.combat.minimumRangeStuds ?? 0
    const seekFiringPosition = isAttack && entity.controller === 'rule' && definition?.combat.projectileKind === 'stone'
    const computeRangedApproach = () => (
      isAttack && targetEntity && definition?.combat.projectileKind
        ? getRangedAttackApproachPoint(
            entity,
            targetEntity,
            entities,
            minimumRangeStuds,
            definition.combat.attackRangeStuds,
            bricks,
            entityOccupancy,
            groundBounds,
            definition.combat.projectileKind !== 'stone',
            hasLineOfSight,
          )
        : undefined
    )
    const steeringContext = (
      isAttack
      || (activeCommand.type === 'move' && assignedTarget.kind === 'waypoint' && entities.length > 16 && entity.controller === 'rule')
      || (activeCommand.type === 'follow' && centerDistance > combinedBodyRadius + arrivalDistanceStuds + 0.5)
    )
      ? { entityById: targetLookup.entityById, allowWallSlide: entities.length > 16 }
      : undefined
    const kiteMinRangeStuds = minimumRangeStuds > 0
      ? minimumRangeStuds
      : definition?.kind === 'actor' && definition.combat.projectileKind === 'spell'
        ? 3.2
        : 0
    if (isAttack && !seekFiringPosition && !holdingWallPost && targetEntity && entity.transform.y < 1.5
      && kiteMinRangeStuds > 0 && targetDistance < kiteMinRangeStuds) {
      const retreat = moveEntityToward(
        entity,
        target,
        computeRangedApproach() ?? getRetreatPoint(entity, targetPoint, kiteMinRangeStuds + combinedBodyRadius),
        bricks,
        entityOccupancy,
        deltaSeconds,
        groundBounds,
        stepMaxPathNodes,
        stepReplanDistance,
        steeringContext,
        undefined, undefined, undefined, tacticalSpeed(entity, centerDistance, 'retreat'),
      )
      if (definition?.kind !== 'actor' || retreat.entity.behaviorState !== 'blocked') {
        entities[index] = retreat.entity
        updateWorldEntityOccupancy(entityOccupancy, retreat.entity)
        continue
      }
    }
    const altSpec = definition?.combat.alternateAttack
    const useAltAttack = Boolean(
      altSpec
      && targetEntity
      && centerDistance >= altSpec.minRangeStuds
      && centerDistance <= altSpec.maxRangeStuds,
    )
    const activeProjectileKind = useAltAttack ? altSpec?.projectileKind : definition?.combat.projectileKind
    const activeDamage = useAltAttack ? altSpec!.damage : (definition?.combat.damage ?? 0)
    const activeEffects = useAltAttack ? altSpec?.effects : definition?.combat.effects
    const effectiveAttackRange = useAltAttack
      ? altSpec!.maxRangeStuds
      : (definition?.combat.attackRangeStuds ?? 0)
    const hasAttackLineOfSight = activeProjectileKind === 'stone' || !targetEntity || Boolean(nearbyEnemy)
      || hasLineOfSight(entity, targetEntity)
    const inVerticalReach = Boolean(activeProjectileKind) || !targetEntity || Math.abs(targetPoint.y - entity.transform.y) < 3.2
    // High-ground range bonus for ranged units firing from elevated bricks; structural reach allowance for hacking wide bricks/gates
    const highGroundRangeBonus = activeProjectileKind && entity.transform.y - targetPoint.y >= 1.2 ? 2.0 : 0
    const structuralReachBonus = !activeProjectileKind && (target.kind === 'brick' || target.kind === 'structure') ? 2.2 : 0
    const effectiveMeasureDistance = useAltAttack ? centerDistance : targetDistance
    if (isAttack && definition && !definition.combat.behavior?.nonCombatant && inVerticalReach
      && (!seekFiringPosition || !targetEntity || targetDistance >= minimumRangeStuds)
      && effectiveMeasureDistance <= effectiveAttackRange + highGroundRangeBonus + structuralReachBonus && hasAttackLineOfSight) {
      const attackTargetChanged = entity.combat.attackTargetId !== target.id
      const aimPoint = activeProjectileKind
        ? computeLeadAimPoint(entity, targetEntity, targetPoint, activeProjectileKind, groundBounds)
        : targetPoint
      const nextRotation = turnEntityToward(
        entity,
        aimPoint,
        definition.movement.turningRadiansPerSecond,
        deltaSeconds,
      )
      const desiredRotation = Math.atan2(aimPoint.x - entity.transform.x, aimPoint.z - entity.transform.z)
      const aimError = Math.abs(normalizeAngleRadians(desiredRotation - nextRotation))
      entity = {
        ...entity,
        behaviorState: 'attacking',
        combat: {
          ...entity.combat,
          ...(entity.controller !== 'player' && definition.combat.defense ? { isBlocking: false } : {}),
          attackTargetId: target.id,
          cooldownRemainingSeconds: attackTargetChanged
            ? Math.max(entity.combat.cooldownRemainingSeconds, definition.combat.windupSeconds)
            : entity.combat.cooldownRemainingSeconds,
        },
        transform: {
          ...entity.transform,
          rotationRadians: nextRotation,
        },
      }
      if (entity.combat.cooldownRemainingSeconds <= 0 && aimError <= 0.22) {
        const nextCastCount = (entity.combat.castCount ?? 0) + 1
        entity = {
          ...entity,
          speech: entity.speech ?? {
            message: 'combat-attack',
            targetName: getCommandTargetName({ type: 'attack', target: target as Extract<WorldTargetRef, { kind: 'entity' | 'brick' | 'structure' }> }, entities, targetLookup),
            expiresAtSeconds: timeSeconds + 2.4,
          },
          combat: {
            ...entity.combat,
            cooldownRemainingSeconds: definition.combat.cooldownSeconds,
            castCount: nextCastCount,
          },
        }
        const pulseReplace = activeEffects?.allyPulseHeal?.replaceAttack
          && activeEffects.allyPulseHeal.everyNCasts
          && nextCastCount % activeEffects.allyPulseHeal.everyNCasts === 0
        if (pulseReplace && activeEffects?.allyPulseHeal) {
          entities[index] = entity
          applyAllyPulseHeal(index, activeEffects.allyPulseHeal)
          continue
        }
        const structureMult = definition.combat.structureDamageMultiplier ?? 1
        const attackOrigin = {
          x: entity.transform.x,
          y: entity.transform.y + definition.body.attackOriginHeightStuds,
          z: entity.transform.z,
        }
        const intendedImpactPoint = targetEntity ? {
          x: aimPoint.x,
          y: aimPoint.y + (worldEntityDefinitionById.get(targetEntity.definitionId)?.body.heightStuds ?? 2) * 0.55,
          z: aimPoint.z,
        } : { ...aimPoint }
        let resolvedTarget = target as Extract<WorldTargetRef, { kind: 'entity' | 'brick' | 'structure' }>
        let resolvedImpactPoint = intendedImpactPoint
        let resolvedPendingPoint = aimPoint
        if (activeProjectileKind && getWorldProjectileProfile(activeProjectileKind).interceptedByBricks) {
          const arcDistance = distance2d(attackOrigin, intendedImpactPoint)
          const arcHeight = getWorldProjectileArcHeight(activeProjectileKind, arcDistance)
          const intercepted = findProjectileArcBrickImpact(attackOrigin, intendedImpactPoint, arcHeight, bricks)
          if (intercepted) {
            const belongsToTargetStructure = resolvedTarget.kind === 'structure'
              && Boolean(targetLookup.structureById.get(resolvedTarget.id)?.brickIds.includes(intercepted.brickId))
            if (!belongsToTargetStructure) {
              resolvedTarget = { kind: 'brick', id: intercepted.brickId }
            }
            resolvedImpactPoint = intercepted.point
            resolvedPendingPoint = intercepted.point
          }
        }
        if (!options.suspendAutomaticControllers && entity.controller === 'rule' && targetEntity
          && resolvedTarget.kind === 'entity' && activeCommand.type === 'attack' && activeCommand.autonomous
          && hostile(world, entity, targetEntity) && nextCastCount % 3 === 0) {
          const tech = entity.definitionId === 'priest' ? undefined : skillLoadout(entity.definitionId, decisionKey(entity)).skills.find(isTechnique)
          if (tech && (entity.combat.autoSkillReadyAt?.[tech] ?? 0) <= timeSeconds) {
            const [, , range, power] = techniques[tech]
            const pool = nearbyLightningTargets(entity.transform, range).filter(u => !reservePartyMemberIds.has(u.id))
            const ids = selectTechnique(tech, entity, entity.transform.rotationRadians, pool, world,
              hiddenEntityIds, timeSeconds, u => hasLineOfSight(entity, u))
            if (ids.length && (friendly(tech) || ids.includes(targetEntity.id))) {
              if (tech === 'rush' || tech === 'wind' || tech === 'frost' || tech === 'quake') {
                entities[index] = {
                  ...entity,
                  behaviorState: 'attacking',
                  combat: {
                    ...entity.combat,
                    telegraph: {
                      skill: tech,
                      startedAtSeconds: timeSeconds,
                      resolvesAtSeconds: timeSeconds + 0.65,
                      yaw: entity.transform.rotationRadians,
                      range,
                    },
                  },
                }
                continue
              }
              entities[index] = spendAutoSkill(entity, definition, tech, timeSeconds)
              events.push(makeEvent(timeSeconds, 'attack', entity.id, ids[0], friendly(tech) ? 0 : power,
                { origin: attackOrigin, impactPoint: entities[targetLookup.entityIndexById.get(ids[0])!].transform }))
              for (const id of ids) {
                const i = targetLookup.entityIndexById.get(id)!
                entities[i] = enchant(entities[i], entity, tech, timeSeconds)
                if (!friendly(tech)) applyEntityDamage(index, i, power)
              }
              if (tech === 'cloud') {
                const yaw = entity.transform.rotationRadians
                entities[index] = { ...entities[index], physics: { vx: 11*Math.sin(yaw), vy: 4, vz: 11*Math.cos(yaw) } }
              }
              continue
            }
          }
        }
        const special = !options.suspendAutomaticControllers && activeCommand.type === 'attack'
          && activeCommand.autonomous && targetEntity && resolvedTarget.kind === 'entity'
          ? chooseAutoAttack(entity, targetEntity, skillContext) : undefined
        if (special && special.skill !== 'volley') {
          entities[index] = spendAutoSkill(entity, definition, special.skill, timeSeconds)
          events.push(makeEvent(timeSeconds, 'attack', entity.id, resolvedTarget.id, special.damage, {
            projectileKind: activeProjectileKind, origin: attackOrigin, impactPoint: resolvedImpactPoint,
          }))
          for (const id of special.targets) {
            const victimIndex = targetLookup.entityIndexById.get(id)
            if (victimIndex === undefined) continue
            const defeated = applyEntityDamage(index, victimIndex, special.damage, {
              projectileKind: activeProjectileKind, origin: attackOrigin, impactPoint: resolvedImpactPoint,
            })
            if (defeated && id === resolvedTarget.id) entities[index] = { ...entities[index], activeCommand: undefined }
          }
          continue
        }
        let volley = false
        if (special?.skill === 'volley' && activeProjectileKind === 'arrow') {
          const extra = special.targets.slice(1).flatMap(id => {
            const i = targetLookup.entityIndexById.get(id)
            if (i === undefined) return []
            const unit = entities[i]
            const point = computeLeadAimPoint(entity, unit, unit.transform, 'arrow', groundBounds)
            const end = { ...point, y: point.y + (worldEntityDefinitionById.get(unit.definitionId)?.body.heightStuds ?? 2) * 0.55 }
            const arc = getWorldProjectileArcHeight('arrow', distance2d(attackOrigin, end))
            if (findProjectileArcBrickImpact(attackOrigin, end, arc, bricks)) return []
            return [{ id, point, end }]
          })
          if (extra.length === 2) {
            volley = true
            entity = spendAutoSkill(entity, definition, special.skill, timeSeconds)
            for (const { id, point, end } of extra) {
              const shot = makeEvent(timeSeconds, 'attack', entity.id, id, activeDamage,
                { projectileKind: 'arrow', origin: attackOrigin, impactPoint: end })
              events.push({ ...shot, id: shot.id + '-' + id })
              pendingImpacts.push({ ...createPendingImpact(timeSeconds, entity,
                { kind: 'entity', id }, activeDamage, 'arrow', point), hostileOnly: true })
            }
          }
        }
        events.push(makeEvent(timeSeconds, 'attack', entity.id, resolvedTarget.id, activeDamage, {
          ...(activeProjectileKind ? { projectileKind: activeProjectileKind } : {}),
          origin: attackOrigin,
          impactPoint: resolvedImpactPoint,
        }))
        if (activeProjectileKind === 'spell' || activeEffects?.chain) {
          entities[index] = entity
          if (resolvedTarget.kind === 'entity') {
            if (targetEntity && applyLightning(index, targetEntity, activeDamage)) {
              entities[index] = { ...entities[index], activeCommand: undefined }
            }
            entity = entities[index]
          } else {
            events.push(makeEvent(timeSeconds, resolvedTarget.kind === 'brick' ? 'brick-hit' : 'structure-hit',
              entity.id, resolvedTarget.id, Math.round(activeDamage * structureMult),
              { projectileKind: activeProjectileKind ?? 'spell', impactPoint: resolvedImpactPoint }))
          }
        } else if (activeProjectileKind) {
          const impact = createPendingImpact(
            timeSeconds,
            entity,
            resolvedTarget,
            activeDamage,
            activeProjectileKind,
            resolvedPendingPoint,
          )
          if (volley || (activeProjectileKind === 'arrow' && activeCommand.type === 'attack'
            && activeCommand.autonomous && targetEntity && resolvedTarget.kind === 'entity'
            && hostile(world, entity, targetEntity))) impact.hostileOnly = true
          pendingImpacts.push(impact)
        } else if (target.kind === 'entity') {
          const targetIndex = targetLookup.entityIndexById.get(target.id)
          if (targetIndex !== undefined) {
            entities[index] = entity
            const defeated = applyEntityDamage(index, targetIndex, activeDamage, { ignoreBlock: activeEffects?.ignoreBlock })
            // Baseline melee knockback when the unit does not define a custom knockback spec
            if (!activeEffects?.knockback) {
              const struck = entities[targetIndex]
              if (struck && struck.health > 0) {
                const kdx = struck.transform.x - entity.transform.x
                const kdz = struck.transform.z - entity.transform.z
                const kdist = Math.hypot(kdx, kdz)
                if (kdist > 0.01) {
                  entities[targetIndex] = applyKnockbackImpulse(
                    struck,
                    (kdx / kdist) * 3.6,
                    1.2,
                    (kdz / kdist) * 3.6,
                  )
                }
              }
            }
            applyCombatSkillEffects(index, targetIndex, targetPoint, activeDamage, activeEffects, undefined, true)
            // Multi-target simultaneous attack (e.g. six-headed monster)
            const maxSimultaneous = definition.combat.maxSimultaneousTargets ?? 1
            if (maxSimultaneous > 1) {
              let extraHits = 0
              for (let otherIndex = 0; otherIndex < entities.length && extraHits < maxSimultaneous - 1; otherIndex += 1) {
                if (otherIndex === index || otherIndex === targetIndex) continue
                const other = entities[otherIndex]
                if (other.health <= 0 || isDownedAt(other, downedAtSeconds) || hiddenEntityIds.has(other.id)) continue
                if (!collateralTarget(entity, other)) continue
                if (worldEntityDefinitionById.get(other.definitionId)?.combat.behavior?.untargetable) continue
                if (distance2d(entity.transform, other.transform) <= effectiveAttackRange + getWorldEntityCollisionRadius(entity) + getWorldEntityCollisionRadius(other)) {
                  applyEntityDamage(index, otherIndex, activeDamage, { ignoreBlock: activeEffects?.ignoreBlock })
                  extraHits += 1
                }
              }
            }
            entity = entities[index]
            if (defeated) {
              if (activeCommand.type === 'attack' && activeCommand.target.id === target.id) {
                entity = { ...entity, activeCommand: undefined }
              }
            }
          }
        } else if (target.kind === 'brick') {
          events.push(makeEvent(timeSeconds, 'brick-hit', entity.id, target.id, Math.round(activeDamage * structureMult), { impactPoint: aimPoint }))
        } else if (target.kind === 'structure') {
          events.push(makeEvent(timeSeconds, 'structure-hit', entity.id, target.id, Math.round(activeDamage * structureMult), { impactPoint: aimPoint }))
        }
      }
      entities[index] = entity
      continue
    }

    // Elevated wall defenders (e.g. archers on castle battlements) hold their high-ground post instead of walking off the wall
    if (isAttack && entity.transform.y >= 1.5 && definition?.combat.projectileKind) {
      const nextRotation = turnEntityToward(entity, targetPoint, definition.movement.turningRadiansPerSecond, deltaSeconds)
      entities[index] = {
        ...entity,
        behaviorState: 'guarding',
        transform: { ...entity.transform, rotationRadians: nextRotation },
      }
      updateWorldEntityOccupancy(entityOccupancy, entities[index])
      continue
    }

    const canBreakThrough = definition && entity.kind === 'actor' && (
      breachOnAdvance || (isAttack && targetEntity && entity.controller !== 'player' && !options.suspendAutomaticControllers)
    )
    if (canBreakThrough && targetEntity) {
      const jump = findCombatJump(entity, targetPoint, bricks, entityOccupancy, groundBounds, timeSeconds)
      if (jump) {
        entities[index] = {
          ...entity,
          behaviorState: 'moving',
          navigation: { status: 'moving', target, path: [], pathIndex: 0 },
          transform: {
            ...entity.transform,
            rotationRadians: Math.atan2(jump.landing.x - entity.transform.x, jump.landing.z - entity.transform.z),
          },
          physics: { vx: 0, vy: 0, vz: 0, combatJump: jump },
        }
        continue
      }
    }

    const firingRange = seekFiringPosition && definition ? {
      min: targetEntity ? minimumRangeStuds + 0.35 : 0,
      max: definition.combat.attackRangeStuds + highGroundRangeBonus - 0.55,
    } : undefined
    const reinforcementTarget = activeCommand.type === 'guard' ? nearbyEnemy : undefined
    // A blocked melee slot needs a reachable attack position even on flat maps.
    // Only the larger navigation budget depends on the long-route settings.
    const explicitPlayerAttack = entity.controller === 'player'
      && activeCommand.type === 'attack' && !activeCommand.autonomous && targetEntity && definition
      && !activeProjectileKind
    // Keep the alternative target through the entire walk. Switching back
    // to an obstructed preferred attack slot on the first successful step
    // discarded the newly computed path every tick.
    const plannedContact = entity.navigation.plannedTargetPoint
    const followingContactRoute = explicitPlayerAttack && entity.navigation.status === 'moving' && entity.navigation.path.length > 0 &&
      plannedContact && Math.hypot(plannedContact.x - targetPoint.x, plannedContact.z - targetPoint.z) < stepReplanDistance
    const retryPlayerContact = explicitPlayerAttack && entity.navigation.target?.id === target.id
      && Math.abs(targetPoint.y - entity.transform.y) < 0.6 && (followingContactRoute ||
        ((entity.navigation.status === 'idle' || entity.navigation.status === 'blocked')
          && (!hasAttackLineOfSight || effectiveMeasureDistance > effectiveAttackRange)))
    const contactRange = retryPlayerContact ? {
      min: combinedBodyRadius + 0.05, max: combinedBodyRadius + effectiveAttackRange - 0.05,
      searchNodes: 420, accepts: (x: number, z: number) => hasLineOfSight({
        ...entity, transform: { ...entity.transform, x, z },
      }, targetEntity),
    } : ruleMelee && reinforcementTarget
      && Math.abs(targetPoint.y - entity.transform.y) < 0.6 && !hasLineOfSight(entity, reinforcementTarget) ? {
        min: combinedBodyRadius + 0.1,
        max: combinedBodyRadius + ruleMelee.combat.attackRangeStuds - 0.15,
        searchNodes: 420,
        accepts: (x: number, z: number) => hasLineOfSight({
          ...entity, transform: { ...entity.transform, x, z },
        }, reinforcementTarget),
      } : undefined
    // Stagger expensive retries. Keep following existing routes and never delay a ready strike.
    const crowdRetry = entities.length >= 100 && entity.controller === 'rule'
      && (activeCommand.type === 'guard' || (activeCommand.type === 'attack' && activeCommand.autonomous))
    if (crowdRetry && (firingRange || contactRange || (entity.navigation.status === 'blocked' && activeProjectileKind))
      && (entity.navigation.status === 'blocked' || entity.navigation.pathIndex >= entity.navigation.path.length)) {
      const interval = contactRange ? 8 : 5
      if ((Math.round(timeSeconds / worldSimulationStepSeconds) + index) % interval !== 0) {
        entities[index] = entity
        continue
      }
    } else if ((firingRange || contactRange) && entity.navigation.status === 'blocked'
      && entity.navigation.target?.kind === target.kind && entity.navigation.target.id === target.id) {
      const retryRate = contactRange ? 1 : 2
      if (Math.floor(timeSeconds * retryRate) === Math.floor((timeSeconds - deltaSeconds) * retryRate)) {
        entities[index] = entity
        continue
      }
    }
    const supportRange = supportFollowRange === undefined ? undefined : { min: 0, max: supportFollowRange - 0.25 }
    // Crowd throttling is for automatic orders. A single explicit player
    // walk/talk must still cross a full district, even with 37 cast members.
    const procession = entity.autonomy.raisedRoadRoutes && !!entity.partyId && activeCommand.type === 'move' && activeCommand.procession === true
    const playerGoal = (procession || (entity.autonomy.longPlayerRoutes && entity.controller === 'player')) && entity.kind === 'actor' && !isAttack
      && ((activeCommand.type === 'move' && !activeCommand.autonomous && !activeCommand.engage && target.kind === 'waypoint')
        || (activeCommand.type === 'interact' && target.kind === 'entity'))
    if (activeCommand.type === 'move' && !activeCommand.engage && target.kind === 'waypoint'
      && entity.navigation.status === 'blocked' && entity.navigation.target?.kind === 'waypoint'
      && entity.navigation.target.id === target.id && (
        (!playerGoal && steeringContext?.allowWallSlide && entity.controller === 'rule' && Math.abs(targetPoint.y - entity.transform.y) <= 0.05)
        || (!playerGoal && !activeCommand.autonomous && entity.kind === 'actor' && Math.abs(targetPoint.y - entity.transform.y) > 0.05
          && centerDistance > directedWalkThresholdStuds)
      )) {
      // Stagger larger detour searches so a crowd at the same doorway
      // does not request every path on the same simulation update.
      const stagger = stableEntityNumber(decisionKey(entity)) / 0xffffffff * 0.5
      if (Math.floor((timeSeconds + stagger) * 2) === Math.floor((timeSeconds + stagger - deltaSeconds) * 2)) {
        entities[index] = entity
        continue
      }
    }
    if ((playerGoal || explicitPlayerAttack) && entity.navigation.status === 'blocked' && entity.navigation.target?.kind === target.kind
      && entity.navigation.target.id === target.id && Math.floor(timeSeconds * 2) === Math.floor((timeSeconds - deltaSeconds) * 2)) {
      entities[index] = entity
      continue
    }
    const movementTargetPoint = firingRange || supportRange || contactRange ? targetPoint : isAttack && targetEntity && definition && !definition.combat.projectileKind
      ? getContactAttackApproachPoint(
          entity,
          targetEntity,
          entities,
          definition.combat.attackRangeStuds,
        )
      : computeRangedApproach() ?? targetPoint
    const chargeBoost = isAttack
      && Boolean(targetEntity)
      && Boolean(definition?.combat.defense?.chargeRangeStuds)
      && entity.combat.cooldownRemainingSeconds <= 0
      && centerDistance <= definition!.combat.defense!.chargeRangeStuds!
      ? 1.65
      : 1
    const movement = moveEntityToward(
      entity,
      target,
      movementTargetPoint,
      bricks,
      entityOccupancy,
      deltaSeconds * chargeBoost,
      groundBounds,
      playerGoal || (explicitPlayerAttack && entity.autonomy.raisedRoadRoutes && entity.autonomy.longPlayerRoutes) ? maxNavigationNodes : stepMaxPathNodes,
      stepReplanDistance,
      steeringContext,
      firingRange ?? supportRange ?? contactRange,
      undefined,
      playerGoal ? combinedBodyRadius : undefined,
      chargeBoost > 1 || procession ? 1
        : isAttack && targetEntity ? tacticalSpeed(entity, centerDistance, 'pursue')
          : activeCommand.type === 'follow' ? tacticalSpeed(entity, centerDistance, 'follow')
            : activeCommand.type === 'move' && activeCommand.engage ? tacticalSpeed(entity, centerDistance, 'pursue')
              : 1,
    )
    const previousNavigation = entity.navigation
    entity = movement.entity
    if (!('autonomous' in activeCommand && activeCommand.autonomous) && entity.navigation.status === 'blocked') {
      const same = previousNavigation.status === 'blocked' && previousNavigation.target?.id === target.id &&
        previousNavigation.target.kind === target.kind
      entity = { ...entity, navigation: { ...entity.navigation,
        blockedSinceSeconds: same ? previousNavigation.blockedSinceSeconds ?? timeSeconds : timeSeconds } }
    }
    if (activeCommand.type === 'move' && activeCommand.autonomous && Boolean(definition?.support?.heal)
      && entity.navigation.status === 'blocked') {
      // Let an ally briefly occupying the lane pass before giving up the support post.
      const blockedSince = previousNavigation.target?.kind === target.kind && previousNavigation.target.id === target.id
        ? previousNavigation.blockedSinceSeconds ?? timeSeconds : timeSeconds
      entity = timeSeconds - blockedSince >= supportRepositionStallSeconds ? {
        ...entity, activeCommand: undefined,
        autonomy: { ...entity.autonomy, supportRepositionRetryAtSeconds: timeSeconds + supportRepositionRetrySeconds },
      } : { ...entity, navigation: { ...entity.navigation, blockedSinceSeconds: blockedSince } }
    }
    if (canBreakThrough && (entity.behaviorState === 'blocked'
      || (movement.arrived && (!breachOnAdvance || centerDistance > navigationGridStuds)))) {
      const projectileKind = definition.combat.projectileKind
      const origin = {
        ...entity.transform,
        y: entity.transform.y + definition.body.attackOriginHeightStuds,
      }
      const dx = targetPoint.x - origin.x
      const dz = targetPoint.z - origin.z
      const aim = { x: dx, y: targetPoint.y + 1.8 - origin.y, z: dz }
      const range = definition.combat.attackRangeStuds + (projectileKind ? 0 : 0.35)
      const obstruction = findCombatObstruction(origin, aim, range, bricks)
      const jumpOrigin = { ...origin, y: origin.y + combatJumpStrikeHeight }
      const aerialObstruction = !obstruction && !projectileKind && targetPoint.y > entity.transform.y + 0.45
        ? findCombatObstruction(jumpOrigin, { ...aim, y: aim.y - combatJumpStrikeHeight }, range, bricks)
        : undefined
      const lowOrigin = { ...origin, y: entity.transform.y + 0.45 }
      const horizontalAim = { x: dx, y: 0, z: dz }
      const closeLowRange = projectileKind ? Math.min(range, 3.2) : range
      const facingAim = { x: Math.sin(entity.transform.rotationRadians), y: 0, z: Math.cos(entity.transform.rotationRadians) }
      const strike = obstruction ?? aerialObstruction
        ?? findCombatObstruction(lowOrigin, horizontalAim, closeLowRange, bricks)
        ?? findCombatObstruction(lowOrigin, facingAim, Math.min(range, 2.2), bricks)
      const jump = aerialObstruction ? { startedAtSeconds: timeSeconds, from: entity.transform, landing: entity.transform, strike: aerialObstruction } : undefined
      if (strike && (!jump || isCombatJumpClear(entity, jump, 0, 1, bricks, entityOccupancy))) {
        const rotationRadians = turnEntityToward(entity, strike.point, definition.movement.turningRadiansPerSecond, deltaSeconds)
        const desiredRotation = Math.atan2(strike.point.x - entity.transform.x, strike.point.z - entity.transform.z)
        const previousTarget = entity.combat.attackTargetId
        const cooldown = previousTarget === strike.brickId ? entity.combat.cooldownRemainingSeconds
          : Math.max(entity.combat.cooldownRemainingSeconds, definition.combat.windupSeconds)
        entity = {
          ...entity,
          behaviorState: 'attacking',
          transform: { ...entity.transform, rotationRadians },
          combat: { ...entity.combat, attackTargetId: strike.brickId, cooldownRemainingSeconds: cooldown, isBlocking: false },
        }
        if (cooldown <= 0 && Math.abs(normalizeAngleRadians(desiredRotation - rotationRadians)) <= 0.22) {
          entity.combat.cooldownRemainingSeconds = definition.combat.cooldownSeconds
          const brickTarget = { kind: 'brick' as const, id: strike.brickId }
          if (jump) {
            entity.physics = { vx: 0, vy: 0, vz: 0, combatJump: jump }
          } else {
            const damage = definition.combat.damage
            events.push(makeEvent(timeSeconds, 'attack', entity.id, strike.brickId, damage, {
              projectileKind, origin, impactPoint: strike.point,
            }))
            if (projectileKind) {
              pendingImpacts.push(createPendingImpact(timeSeconds, entity, brickTarget, damage, projectileKind, strike.point))
            } else {
              events.push(makeEvent(timeSeconds, 'brick-hit', entity.id, strike.brickId, damage, { impactPoint: strike.point }))
            }
          }
        }
        entities[index] = entity
        updateWorldEntityOccupancy(entityOccupancy, entity)
        continue
      }
      const wall = findCombatObstruction(lowOrigin, horizontalAim, range + 6, bricks)
      const wallDistance = wall ? distance2d(entity.transform, wall.point) : 0
      if (wall && wallDistance > range) {
        const approach = moveEntityToward(entity, { kind: 'brick', id: wall.brickId }, {
          x: wall.point.x - dx / Math.hypot(dx, dz) * (range - 0.15),
          y: entity.transform.y,
          z: wall.point.z - dz / Math.hypot(dx, dz) * (range - 0.15),
        }, bricks, entityOccupancy, deltaSeconds, groundBounds, stepMaxPathNodes, stepReplanDistance, steeringContext)
        if (approach.entity.behaviorState === 'moving') {
          entities[index] = approach.entity
          updateWorldEntityOccupancy(entityOccupancy, approach.entity)
          continue
        }
      }
    }
    if (breachOnAdvance && entity.combat.attackTargetId) {
      entity = { ...entity, combat: { ...entity.combat, attackTargetId: undefined } }
    }
    // Shield-bearing melee units raise their shields while marching into combat
    if (entity.controller !== 'player' && Boolean(definition?.combat.defense)) {
      const shouldRaiseShield = isAttack && entity.behaviorState === 'moving' && !runners?.has(entity.id)
      if (Boolean(entity.combat.isBlocking) !== shouldRaiseShield) {
        entity = { ...entity, combat: { ...entity.combat, isBlocking: shouldRaiseShield } }
      }
    }
    // A blocked pursuit can pick another enemy once it has no breach to make.
    if (
      activeCommand.type === 'attack'
      && target.kind === 'entity'
      && entity.behaviorState === 'blocked'
      && entity.controller === 'rule'
      && (activeCommand.autonomous || entity.mind.goals[0]?.target?.id !== target.id)
      && definition
      && !definition.combat.projectileKind
    ) {
      entity = { ...entity, activeCommand: undefined, combat: { ...entity.combat, attackTargetId: undefined } }
    }
    if (ruleRanged && !options.suspendAutomaticControllers && activeCommand.type === 'attack' && activeCommand.autonomous
      && target.kind === 'entity' && entity.behaviorState === 'blocked') {
      const rangedRetryAfter = Object.fromEntries(Object.entries(entity.autonomy.rangedRetryAfter ?? {})
        .filter(([, until]) => until > timeSeconds))
      entity = {
        ...entity,
        activeCommand: undefined,
        combat: { ...entity.combat, attackTargetId: undefined },
        autonomy: { ...entity.autonomy, rangedRetryAfter: { ...rangedRetryAfter, [target.id]: timeSeconds + blockedRangedRetrySeconds } },
      }
    }
    if (movement.arrived && !isAttack) {
      if (activeCommand.type === 'follow') {
        entity = { ...entity, behaviorState: 'following' }
      } else if (activeCommand.type === 'guard') {
        entity = { ...entity, behaviorState: 'guarding' }
      } else if (activeCommand.type === 'interact' && target.kind === 'entity') {
        const listenerIndex = targetLookup.entityIndexById.get(target.id)
        const listener = listenerIndex === undefined ? undefined : entities[listenerIndex]
        const scriptedSpeech = activeCommand.speechText?.trim()
        events.push({
          ...makeScenarioAwareInteractionEvent(world, timeSeconds, entity.id, target.id, Boolean(scriptedSpeech)),
          ...(scriptedSpeech ? {
            dialogueText: scriptedSpeech,
            dialogueSpeakerId: entity.id,
            dialogueListenerId: target.id,
          } : {}),
        })
        const speechDurationSeconds = scriptedSpeech
          ? Math.min(14, Math.max(5, scriptedSpeech.length / 5))
          : conversationSpeechDurationSeconds
        const speakerFacing = listener
          ? computeFacingRadians(entity.transform, listener.transform, entity.transform.rotationRadians)
          : entity.transform.rotationRadians
        entity = {
          ...entity,
          transform: { ...entity.transform, rotationRadians: speakerFacing },
          activeCommand: scriptedSpeech ? undefined : { type: 'wander', seed: Math.floor(timeSeconds * 10) + 1 },
          behaviorState: 'idle',
          speech: scriptedSpeech
            ? {
                message: 'scenario-dialogue',
                text: scriptedSpeech,
                expiresAtSeconds: timeSeconds + speechDurationSeconds,
              }
            : listener ? createConversationSpeech(entity, listener, timeSeconds) : entity.speech,
          navigation: { status: 'idle', path: [], pathIndex: 0 },
        }
        if (listener && listener.health > 0) {
          const shouldTurnListener = canTurnForConversation(listener)
          const listenerFacing = shouldTurnListener
            ? computeFacingRadians(listener.transform, entity.transform, listener.transform.rotationRadians)
            : listener.transform.rotationRadians
          if (!scriptedSpeech) {
            entities[listenerIndex!] = {
              ...listener,
              transform: shouldTurnListener
                ? { ...listener.transform, rotationRadians: listenerFacing }
                : listener.transform,
              ...(shouldTurnListener && listener.activeCommand?.type === 'wander'
                ? {
                    activeCommand: undefined,
                    behaviorState: 'idle' as const,
                    navigation: { status: 'idle' as const, path: [], pathIndex: 0 },
                  }
                : {}),
              speech: createConversationSpeech(listener, entity, timeSeconds, true),
              autonomy: {
                ...listener.autonomy,
                nextDecisionAtSeconds: Math.max(listener.autonomy.nextDecisionAtSeconds, timeSeconds + 4),
              },
            }
          } else if (shouldTurnListener) {
            entities[listenerIndex!] = {
              ...listener,
              transform: { ...listener.transform, rotationRadians: listenerFacing },
              ...(listener.activeCommand?.type === 'wander'
                ? {
                    activeCommand: undefined,
                    behaviorState: 'idle' as const,
                    navigation: { status: 'idle' as const, path: [], pathIndex: 0 },
                  }
                : {}),
              autonomy: {
                ...listener.autonomy,
                nextDecisionAtSeconds: Math.max(listener.autonomy.nextDecisionAtSeconds, timeSeconds + 4),
              },
            }
          }
        }
      } else {
        events.push({
          ...makeEvent(timeSeconds, 'command-complete', entity.id, target.id),
          commandType: activeCommand.type,
          commandSource: entity.controller,
        })
        entity = { ...entity, activeCommand: undefined }
      }
    }
    entities[index] = entity
    updateWorldEntityOccupancy(entityOccupancy, entity)
  }

  applyScenarioSimulationPass(world.entities, entities, events, timeSeconds, world.scenarios, { bricks: allBricks, structures: allStructures })

  const entityNameById = new Map(entities.map((entity) => [entity.id, entity.name]))
  const structureNameById = new Map(structures.map((structure) => [structure.id, structure.name]))
  const brickName = (id: string) => {
    const brick = targetLookup.brickById.get(id)
    return brick && (brickById.get(brick.brickId)?.name ?? brick.brickId)
  }
  const reconciledEntities = entities.map((entity) => reconcileWorldEntityGoals(
    entity,
    timeSeconds,
    (target) => target.kind === 'entity'
      ? entityNameById.get(target.id)
      : target.kind === 'structure'
        ? structureNameById.get(target.id)
        : target.kind === 'brick'
          ? brickName(target.id)
          : target.id,
  ))
  // Simultaneous hits and heals need distinct ids for narrative processing and VFX.
  const seenEvents = new Set<string>()
  for (const event of events) {
    if (seenEvents.has(event.id)) event.id += '-' + event.targetId + '-' + seenEvents.size
    seenEvents.add(event.id)
  }
  const enrichedEvents = events.map((event) => ({
    ...event,
    actorName: entityNameById.get(event.actorId) ?? event.actorName,
    targetName: event.targetId
      ? entityNameById.get(event.targetId) ?? structureNameById.get(event.targetId) ?? event.targetName
      : event.targetName,
  }))
  const processedEventIds = new Set(world.narrative.processedEventIds)
  const pendingExistingEvents = world.events.filter((event) => !processedEventIds.has(event.id))
  const simulatedEntityById = new Map(reconciledEntities.map((entity) => [entity.id, entity]))
  const mergedEntities = world.entities.map((entity) => {
    let simulated = simulatedEntityById.get(entity.id) ?? entity
    if (simulated.stamina || runners?.has(entity.id)) {
      const ran = Boolean(runners?.has(entity.id)) && simulated.behaviorState === 'moving'
        && (entity.transform.x !== simulated.transform.x || entity.transform.z !== simulated.transform.z)
      const stamina = simulated.health > 0 ? advanceStamina(simulated.stamina, ran, deltaSeconds) : undefined
      simulated = { ...simulated, stamina }
    }
    const change = combatTotals.get(entity.id)
    if (!change) return simulated
    return {
      ...simulated,
      combat: { ...simulated.combat, totals: addWorldCombatTotals(entity.combat.totals, change) },
    }
  })
  const unprocessedEvents = [...pendingExistingEvents, ...enrichedEvents]
  let nextWorld: WorldState = {
    ...world,
    elapsedSeconds: timeSeconds,
    entities: mergedEntities,
    events: [...world.events, ...enrichedEvents].slice(-maxEventHistory),
    pendingImpacts,
    narrative: ingestWorldEvents(world.narrative, unprocessedEvents, new Set(mergedEntities.map((entity) => entity.id))),
  }
  for (const event of unprocessedEvents) {
    if (
      event.type === 'interaction'
      && event.targetId
      && event.dialogueText
      && !processedEventIds.has(event.id)
    ) {
      nextWorld = propagateWorldClueFromDialogue(
        nextWorld,
        event.dialogueSpeakerId ?? event.actorId,
        event.dialogueListenerId ?? event.targetId,
        event.dialogueText,
      )
    }
  }
  return nextWorld
}

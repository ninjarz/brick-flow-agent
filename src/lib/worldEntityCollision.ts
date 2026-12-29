import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import type { WorldEntity } from '../types/world'
import { assertWorldCellRange } from './worldCoordinates'

export type WorldEntityGroundPoint = { x: number; z: number }

export type WorldEntityOccupancyEntry = {
  id: string
  entityIndex: number
  x: number
  y: number
  z: number
  head: number
  radius: number
  alive: boolean
  minCellX: number
  maxCellX: number
  minCellZ: number
  maxCellZ: number
}

export type WorldEntityOccupancyIndex = {
  entitiesById: Map<string, WorldEntity>
  entriesById: Map<string, WorldEntityOccupancyEntry>
  entriesByCell: Map<number, WorldEntityOccupancyEntry[]>
  allEntries: WorldEntityOccupancyEntry[]
}

const occupancyCellSizeStuds = 4
const placementGridStuds = 0.5
const placementSearchRadiusStuds = 20
const overlapToleranceStuds = 0.02
const separatingToleranceStuds = 0.0001
// Signed cell coordinates span ±25,032 at four studs per cell. Keep
// common keys small without aliasing opposite edges of the world.
const cellKey = (x: number, z: number) => x * 65536 + z

const bodyMetricsCache = new Map<string, { radius: number; height: number }>()
const getBodyMetrics = (definitionId: string) => {
  let metrics = bodyMetricsCache.get(definitionId)
  if (metrics) return metrics
  const body = worldEntityDefinitionById.get(definitionId)?.body
  const radius = !body
    ? 0.7
    : body.shape === 'capsule'
      ? body.radiusStuds
      : Math.hypot(body.widthStuds, body.depthStuds) / 2
  const height = body?.heightStuds ?? 4.8
  metrics = { radius, height }
  bodyMetricsCache.set(definitionId, metrics)
  return metrics
}

export const getWorldEntityCollisionRadius = (entity: WorldEntity) => (
  getBodyMetrics(entity.definitionId).radius
)

const isEntityDownedAt = (entity: WorldEntity, nowSeconds?: number) => (
  nowSeconds !== undefined
  && Boolean(entity.essential)
  && (entity.combat.downedUntilSeconds ?? Number.NEGATIVE_INFINITY) > nowSeconds
)

export const createWorldEntityOccupancyIndex = (
  entities: WorldEntity[],
  nowSeconds?: number,
): WorldEntityOccupancyIndex => {
  const index: WorldEntityOccupancyIndex = {
    entitiesById: new Map(),
    entriesById: new Map(),
    entriesByCell: new Map(),
    allEntries: [],
  }
  for (let i = 0; i < entities.length; i += 1) updateWorldEntityOccupancy(index, entities[i], nowSeconds)
  return index
}

export const updateWorldEntityOccupancy = (
  index: WorldEntityOccupancyIndex,
  entity: WorldEntity,
  nowSeconds?: number,
) => {
  const metrics = getBodyMetrics(entity.definitionId)
  const radius = metrics.radius
  const x = entity.transform.x
  const y = entity.transform.y
  const z = entity.transform.z
  const head = y + metrics.height
  const alive = entity.health > 0 && !isEntityDownedAt(entity, nowSeconds)
  assertWorldCellRange(x - radius, x + radius, occupancyCellSizeStuds)
  assertWorldCellRange(z - radius, z + radius, occupancyCellSizeStuds)
  const minCellX = Math.floor((x - radius) / occupancyCellSizeStuds)
  const maxCellX = Math.floor((x + radius) / occupancyCellSizeStuds)
  const minCellZ = Math.floor((z - radius) / occupancyCellSizeStuds)
  const maxCellZ = Math.floor((z + radius) / occupancyCellSizeStuds)

  index.entitiesById.set(entity.id, entity)
  const existing = index.entriesById.get(entity.id)
  if (existing) {
    existing.x = x
    existing.y = y
    existing.z = z
    existing.head = head
    existing.radius = radius
    existing.alive = alive
    if (
      existing.minCellX === minCellX
      && existing.maxCellX === maxCellX
      && existing.minCellZ === minCellZ
      && existing.maxCellZ === maxCellZ
    ) {
      return
    }
    for (let cx = existing.minCellX; cx <= existing.maxCellX; cx += 1) {
      for (let cz = existing.minCellZ; cz <= existing.maxCellZ; cz += 1) {
        const key = cellKey(cx, cz)
        const bucket = index.entriesByCell.get(key)
        if (!bucket) continue
        const pos = bucket.indexOf(existing)
        if (pos >= 0) {
          bucket[pos] = bucket[bucket.length - 1]
          bucket.pop()
          if (bucket.length === 0) index.entriesByCell.delete(key)
        }
      }
    }
    existing.minCellX = minCellX
    existing.maxCellX = maxCellX
    existing.minCellZ = minCellZ
    existing.maxCellZ = maxCellZ
    for (let cx = minCellX; cx <= maxCellX; cx += 1) {
      for (let cz = minCellZ; cz <= maxCellZ; cz += 1) {
        const key = cellKey(cx, cz)
        const bucket = index.entriesByCell.get(key)
        if (bucket) bucket.push(existing)
        else index.entriesByCell.set(key, [existing])
      }
    }
    return
  }

  const entry: WorldEntityOccupancyEntry = {
    id: entity.id,
    entityIndex: index.allEntries.length,
    x,
    y,
    z,
    head,
    radius,
    alive,
    minCellX,
    maxCellX,
    minCellZ,
    maxCellZ,
  }
  index.entriesById.set(entity.id, entry)
  index.allEntries.push(entry)
  for (let cx = minCellX; cx <= maxCellX; cx += 1) {
    for (let cz = minCellZ; cz <= maxCellZ; cz += 1) {
      const key = cellKey(cx, cz)
      const bucket = index.entriesByCell.get(key)
      if (bucket) bucket.push(entry)
      else index.entriesByCell.set(key, [entry])
    }
  }
}

let querySeenStamp = new Uint32Array(256)
let querySeenGen = 1

/** Broad-phase candidates; callers apply their exact distance and health rules. */
export const queryWorldEntityOccupantIds = (
  index: WorldEntityOccupancyIndex,
  point: WorldEntityGroundPoint,
  radius: number,
) => {
  const minX = Math.floor((point.x - radius) / occupancyCellSizeStuds)
  const maxX = Math.floor((point.x + radius) / occupancyCellSizeStuds)
  const minZ = Math.floor((point.z - radius) / occupancyCellSizeStuds)
  const maxZ = Math.floor((point.z + radius) / occupancyCellSizeStuds)
  if (minX === maxX && minZ === maxZ) {
    const bucket = index.entriesByCell.get(cellKey(minX, minZ))
    if (!bucket) return []
    const out: string[] = new Array(bucket.length)
    for (let i = 0; i < bucket.length; i += 1) out[i] = bucket[i].id
    return out
  }
  const allEntries = index.allEntries
  const entryCount = allEntries.length
  const cellCount = (maxX - minX + 1) * (maxZ - minZ + 1)
  if (cellCount * 2 >= entryCount) {
    const out: string[] = []
    for (let i = 0; i < entryCount; i += 1) {
      const entry = allEntries[i]
      if (entry.maxCellX >= minX && entry.minCellX <= maxX && entry.maxCellZ >= minZ && entry.minCellZ <= maxZ) {
        out.push(entry.id)
      }
    }
    return out
  }
  if (querySeenStamp.length < entryCount) {
    querySeenStamp = new Uint32Array(1 << Math.ceil(Math.log2(entryCount)))
    querySeenGen = 1
  } else {
    querySeenGen += 1
    if (querySeenGen >= 0xffff_fffe) {
      querySeenStamp.fill(0)
      querySeenGen = 1
    }
  }
  const gen = querySeenGen
  const out: string[] = []
  for (let x = minX; x <= maxX; x += 1) {
    for (let z = minZ; z <= maxZ; z += 1) {
      const bucket = index.entriesByCell.get(cellKey(x, z))
      if (!bucket) continue
      for (let i = 0; i < bucket.length; i += 1) {
        const entry = bucket[i]
        if (querySeenStamp[entry.entityIndex] !== gen) {
          querySeenStamp[entry.entityIndex] = gen
          out.push(entry.id)
        }
      }
    }
  }
  return out
}

export const isWorldEntityPositionOccupied = (
  index: WorldEntityOccupancyIndex,
  entity: WorldEntity,
  point: WorldEntityGroundPoint,
  options: { allowSeparatingFromCurrent?: boolean } = {},
) => {
  if (entity.health <= 0) return false
  const metrics = getBodyMetrics(entity.definitionId)
  const radius = metrics.radius
  const feet = entity.transform.y
  const head = feet + metrics.height
  const px = point.x
  const pz = point.z
  const ex = entity.transform.x
  const ez = entity.transform.z
  const entityId = entity.id
  const allowSeparating = Boolean(options.allowSeparatingFromCurrent)
  const minX = Math.floor((px - radius) / occupancyCellSizeStuds)
  const maxX = Math.floor((px + radius) / occupancyCellSizeStuds)
  const minZ = Math.floor((pz - radius) / occupancyCellSizeStuds)
  const maxZ = Math.floor((pz + radius) / occupancyCellSizeStuds)
  for (let x = minX; x <= maxX; x += 1) {
    for (let z = minZ; z <= maxZ; z += 1) {
      const candidates = index.entriesByCell.get(cellKey(x, z))
      if (!candidates) continue
      for (let i = 0; i < candidates.length; i += 1) {
        const candidate = candidates[i]
        if (!candidate.alive || candidate.id === entityId || candidate.y >= head || candidate.head <= feet) continue
        const minimumDistance = radius + candidate.radius - overlapToleranceStuds
        const dx = px - candidate.x
        const dz = pz - candidate.z
        const distSq = dx * dx + dz * dz
        if (distSq >= minimumDistance * minimumDistance) continue
        if (!allowSeparating) return true
        const cdx = ex - candidate.x
        const cdz = ez - candidate.z
        const nextDistance = Math.sqrt(distSq)
        const currentDistance = Math.sqrt(cdx * cdx + cdz * cdz)
        if (nextDistance <= currentDistance + separatingToleranceStuds) return true
      }
    }
  }
  return false
}

const placementRingPoints = (center: WorldEntityGroundPoint, radiusSteps: number) => {
  const points: WorldEntityGroundPoint[] = []
  for (let offset = -radiusSteps; offset <= radiusSteps; offset += 1) {
    points.push(
      { x: center.x + offset * placementGridStuds, z: center.z - radiusSteps * placementGridStuds },
      { x: center.x + offset * placementGridStuds, z: center.z + radiusSteps * placementGridStuds },
    )
  }
  for (let offset = -radiusSteps + 1; offset < radiusSteps; offset += 1) {
    points.push(
      { x: center.x - radiusSteps * placementGridStuds, z: center.z + offset * placementGridStuds },
      { x: center.x + radiusSteps * placementGridStuds, z: center.z + offset * placementGridStuds },
    )
  }
  return points.sort((left, right) => (
    Math.hypot(left.x - center.x, left.z - center.z) - Math.hypot(right.x - center.x, right.z - center.z)
  ))
}

export const findNearestAvailablePointInIndex = (
  entity: WorldEntity,
  preferredPoint: WorldEntityGroundPoint,
  index: WorldEntityOccupancyIndex,
  isBlocked: (point: WorldEntityGroundPoint) => boolean = () => false,
  searchRadiusStuds = placementSearchRadiusStuds,
) => {
  if (!isBlocked(preferredPoint) && !isWorldEntityPositionOccupied(index, entity, preferredPoint)) return preferredPoint

  const maxRadiusSteps = Math.ceil(searchRadiusStuds / placementGridStuds)
  for (let radiusSteps = 1; radiusSteps <= maxRadiusSteps; radiusSteps += 1) {
    const available = placementRingPoints(preferredPoint, radiusSteps)
      .find((point) => !isBlocked(point) && !isWorldEntityPositionOccupied(index, entity, point))
    if (available) return available
  }
  return undefined
}

export const findNearestAvailableWorldEntityPoint = (
  entity: WorldEntity,
  preferredPoint: WorldEntityGroundPoint,
  otherEntities: WorldEntity[],
  options: { isBlocked?: (point: WorldEntityGroundPoint) => boolean; searchRadiusStuds?: number } = {},
) => findNearestAvailablePointInIndex(
  entity,
  preferredPoint,
  createWorldEntityOccupancyIndex(otherEntities),
  options.isBlocked,
  options.searchRadiusStuds,
)

export const resolveOverlappingWorldEntities = (
  entities: WorldEntity[],
  isBlockedByTerrain?: (entity: WorldEntity, point: WorldEntityGroundPoint) => boolean,
  nowSeconds?: number,
  pinnedIds?: ReadonlySet<string>,
) => {
  const resolved: WorldEntity[] = []
  const occupancy = createWorldEntityOccupancyIndex([])
  for (const entity of entities) {
    if (pinnedIds?.has(entity.id) || isEntityDownedAt(entity, nowSeconds)) {
      resolved.push(entity)
      updateWorldEntityOccupancy(occupancy, entity, nowSeconds)
      continue
    }
    const availablePoint = isBlockedByTerrain
      // In a running match, separation is a local nudge and must stay on
      // navigable ground. Saved workspace recovery uses the broader search.
      ? (isWorldEntityPositionOccupied(occupancy, entity, entity.transform)
          ? findNearestAvailablePointInIndex(entity, entity.transform, occupancy, point => isBlockedByTerrain(entity, point), 2)
          : entity.transform)
      : findNearestAvailablePointInIndex(entity, entity.transform, occupancy)
    if (!availablePoint || (
      availablePoint.x === entity.transform.x
      && availablePoint.z === entity.transform.z
    )) {
      resolved.push(entity)
      updateWorldEntityOccupancy(occupancy, entity, nowSeconds)
      continue
    }
    const previousHome = entity.autonomy.home ?? entity.transform
    const repositioned = {
      ...entity,
      transform: { ...entity.transform, x: availablePoint.x, z: availablePoint.z },
      behaviorState: entity.health > 0 ? 'blocked' : entity.behaviorState,
      navigation: { status: 'blocked', path: [], pathIndex: 0, target: entity.navigation.target },
      autonomy: isBlockedByTerrain ? entity.autonomy : {
        ...entity.autonomy,
        home: {
          x: previousHome.x + availablePoint.x - entity.transform.x,
          z: previousHome.z + availablePoint.z - entity.transform.z,
        },
      },
    } satisfies WorldEntity
    resolved.push(repositioned)
    updateWorldEntityOccupancy(occupancy, repositioned, nowSeconds)
  }
  return resolved
}

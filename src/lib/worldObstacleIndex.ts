import type { PlacedBrick } from '../types/bricks'
import { getVoyageFrameParts } from './worldVoyage'
import { getBrickBounds } from './planUtils'
import { brickById } from '../data/basicBricks'
import { getBrickFootprintWorldBounds } from './ldrawBounds'
import { assertWorldCellRange, worldNavigationPaddingStuds } from './worldCoordinates'

export type WorldGroundBounds = { minX: number; maxX: number; minZ: number; maxZ: number }

const defaultWorldGridExtentStuds = 15
const groundBoundsCache = new WeakMap<PlacedBrick[], WorldGroundBounds>()

export const getWorldGroundBounds = (bricks: PlacedBrick[]): WorldGroundBounds => {
  const cached = groundBoundsCache.get(bricks)
  if (cached) return cached
  const frame = getVoyageFrameParts(bricks)
  if (frame) {
    const base = getWorldGroundBounds(frame.stationary)
    const moving = getWorldGroundBounds(frame.moving)
    const bounds = {
      minX: Math.min(base.minX, moving.minX), maxX: Math.max(base.maxX, moving.maxX),
      minZ: Math.min(base.minZ, moving.minZ), maxZ: Math.max(base.maxZ, moving.maxZ),
    }
    groundBoundsCache.set(bricks, bounds)
    return bounds
  }
  // An expanded scene can exceed JS's argument limit when bounds are
  // spread into Math.min/max. Preserve zero-inclusive bounds in one pass.
  let modelMinX = 0, modelMaxX = 0, modelMinZ = 0, modelMaxZ = 0
  bricks.forEach(brick => {
    const bounds = getBrickBounds(brick)
    if (!bounds) return
    modelMinX = Math.min(modelMinX, bounds.minX)
    modelMaxX = Math.max(modelMaxX, bounds.maxX)
    modelMinZ = Math.min(modelMinZ, bounds.minZ)
    modelMaxZ = Math.max(modelMaxZ, bounds.maxZ)
  })
  const rawMinX = Math.min(-defaultWorldGridExtentStuds, modelMinX - worldNavigationPaddingStuds)
  const rawMaxX = Math.max(defaultWorldGridExtentStuds, modelMaxX + worldNavigationPaddingStuds)
  const rawMinZ = Math.min(-defaultWorldGridExtentStuds, modelMinZ - worldNavigationPaddingStuds)
  const rawMaxZ = Math.max(defaultWorldGridExtentStuds, modelMaxZ + worldNavigationPaddingStuds)
  const size = Math.ceil(Math.max(rawMaxX - rawMinX, rawMaxZ - rawMinZ))
  const centerX = (rawMinX + rawMaxX) / 2
  const centerZ = (rawMinZ + rawMaxZ) / 2
  const bounds = { minX: centerX - size / 2, maxX: centerX + size / 2, minZ: centerZ - size / 2, maxZ: centerZ + size / 2 }
  groundBoundsCache.set(bricks, bounds)
  return bounds
}

export type WorldObstacleBounds = NonNullable<ReturnType<typeof getBrickBounds>> & { brickId?: string }

export type WorldObstacleIndex = {
  bounds: WorldObstacleBounds[]
  cells: Map<number, number[]>
  /** Optional overlay for the live ship; its cells never alter the static map. */
  moving?: WorldObstacleIndex
}

const cellSizeStuds = 2
const cellKey = (x: number, z: number) => (x + 131072) * 262144 + (z + 131072)

export const getWorldBrickBodyBounds = (brick: PlacedBrick) => {
  const definition = brickById.get(brick.brickId)
  // Minifigures stand on the deck height. Decorative studs above it are not
  // obstacles, even when the renderer has loaded detailed LDraw meshes.
  if (definition?.pack === 'lego' && /^(brick|plate)-\d+x\d+$/.test(brick.brickId)) {
    return getBrickFootprintWorldBounds(definition, brick.pose)
  }
  return getBrickBounds(brick)
}

export const createWorldObstacleIndex = (bricks: PlacedBrick[]): WorldObstacleIndex => {
  // An open door remains editable and visible, but no longer blocks the world
  // navigation lane through its original closed plane.
  const bounds: WorldObstacleBounds[] = bricks
    .filter((brick) => !(brick.brickId === 'minecraft-oak-door' && brick.voxelState?.open))
    .map((brick) => {
      const item = getWorldBrickBodyBounds(brick)
      return item ? { ...item, brickId: brick.id } : undefined
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
  const cells = new Map<number, number[]>()
  bounds.forEach((item, index) => {
    assertWorldCellRange(item.minX, item.maxX, cellSizeStuds)
    assertWorldCellRange(item.minZ, item.maxZ, cellSizeStuds)
    const minX = Math.floor(item.minX / cellSizeStuds)
    const maxX = Math.floor(item.maxX / cellSizeStuds)
    const minZ = Math.floor(item.minZ / cellSizeStuds)
    const maxZ = Math.floor(item.maxZ / cellSizeStuds)
    for (let x = minX; x <= maxX; x += 1) {
      for (let z = minZ; z <= maxZ; z += 1) {
        const key = cellKey(x, z)
        const bucket = cells.get(key)
        if (bucket) bucket.push(index)
        else cells.set(key, [index])
      }
    }
  })
  return { bounds, cells }
}

type WorldObstacleArea = { minX: number; maxX: number; minZ: number; maxZ: number }

export const queryWorldObstacleBounds = (
  index: WorldObstacleIndex,
  area: WorldObstacleArea,
): WorldObstacleBounds[] => {
  const candidateIndices = new Set<number>()
  const minX = Math.floor(area.minX / cellSizeStuds)
  const maxX = Math.floor(area.maxX / cellSizeStuds)
  const minZ = Math.floor(area.minZ / cellSizeStuds)
  const maxZ = Math.floor(area.maxZ / cellSizeStuds)
  for (let x = minX; x <= maxX; x += 1) {
    for (let z = minZ; z <= maxZ; z += 1) {
      const bucket = index.cells.get(cellKey(x, z))
      if (!bucket) continue
      for (let i = 0; i < bucket.length; i += 1) candidateIndices.add(bucket[i])
    }
  }
  const result: WorldObstacleBounds[] = index.moving ? queryWorldObstacleBounds(index.moving, area) : []
  for (const candidate of candidateIndices) result.push(index.bounds[candidate])
  return result
}

/** Test occupancy without collecting or deduplicating every overlapping cell. */
export const someWorldObstacleBounds = (
  index: WorldObstacleIndex,
  area: WorldObstacleArea,
  matches: (bounds: WorldObstacleBounds) => boolean,
): boolean => {
  if (index.moving && someWorldObstacleBounds(index.moving, area, matches)) return true
  const minX = Math.floor(area.minX / cellSizeStuds)
  const maxX = Math.floor(area.maxX / cellSizeStuds)
  const minZ = Math.floor(area.minZ / cellSizeStuds)
  const maxZ = Math.floor(area.maxZ / cellSizeStuds)
  for (let x = minX; x <= maxX; x += 1) {
    for (let z = minZ; z <= maxZ; z += 1) {
      const candidates = index.cells.get(cellKey(x, z))
      if (!candidates) continue
      for (let i = 0; i < candidates.length; i += 1) {
        if (matches(index.bounds[candidates[i]])) return true
      }
    }
  }
  return false
}

/** Visit overlapping obstacle bounds without Set/array allocations (may visit multi-cell bricks more than once). */
export const forEachWorldObstacleBounds = (
  index: WorldObstacleIndex,
  minXStuds: number,
  maxXStuds: number,
  minZStuds: number,
  maxZStuds: number,
  visit: (bounds: WorldObstacleBounds) => void,
): void => {
  if (index.moving) forEachWorldObstacleBounds(index.moving, minXStuds, maxXStuds, minZStuds, maxZStuds, visit)
  const minX = Math.floor(minXStuds / cellSizeStuds)
  const maxX = Math.floor(maxXStuds / cellSizeStuds)
  const minZ = Math.floor(minZStuds / cellSizeStuds)
  const maxZ = Math.floor(maxZStuds / cellSizeStuds)
  for (let x = minX; x <= maxX; x += 1) {
    for (let z = minZ; z <= maxZ; z += 1) {
      const candidates = index.cells.get(cellKey(x, z))
      if (!candidates) continue
      for (let i = 0; i < candidates.length; i += 1) {
        visit(index.bounds[candidates[i]])
      }
    }
  }
}

/** Test occupancy along a 2D line segment using grid DDA traversal instead of scanning the full AABB. */
export const someWorldObstacleBoundsAlongSegment = (
  index: WorldObstacleIndex,
  startX: number,
  startZ: number,
  endX: number,
  endZ: number,
  margin: number,
  matches: (bounds: WorldObstacleBounds) => boolean,
): boolean => {
  if (index.moving && someWorldObstacleBoundsAlongSegment(index.moving, startX, startZ, endX, endZ, margin, matches)) return true
  const pad = margin > 0 ? Math.ceil(margin / cellSizeStuds) : 0
  let cx = Math.floor(startX / cellSizeStuds)
  let cz = Math.floor(startZ / cellSizeStuds)
  const endCx = Math.floor(endX / cellSizeStuds)
  const endCz = Math.floor(endZ / cellSizeStuds)

  const checkCell = (x: number, z: number) => {
    if (pad === 0) {
      const candidates = index.cells.get(cellKey(x, z))
      if (!candidates) return false
      for (let i = 0; i < candidates.length; i += 1) {
        if (matches(index.bounds[candidates[i]])) return true
      }
      return false
    }
    for (let ox = x - pad; ox <= x + pad; ox += 1) {
      for (let oz = z - pad; oz <= z + pad; oz += 1) {
        const candidates = index.cells.get(cellKey(ox, oz))
        if (!candidates) continue
        for (let i = 0; i < candidates.length; i += 1) {
          if (matches(index.bounds[candidates[i]])) return true
        }
      }
    }
    return false
  }

  if (checkCell(cx, cz)) return true
  if (cx === endCx && cz === endCz) return false

  const dx = endX - startX
  const dz = endZ - startZ
  const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0
  const stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0
  const tDeltaX = stepX !== 0 ? Math.abs(cellSizeStuds / dx) : Infinity
  const tDeltaZ = stepZ !== 0 ? Math.abs(cellSizeStuds / dz) : Infinity
  const nextBoundaryX = stepX > 0 ? (cx + 1) * cellSizeStuds : cx * cellSizeStuds
  const nextBoundaryZ = stepZ > 0 ? (cz + 1) * cellSizeStuds : cz * cellSizeStuds
  let tMaxX = stepX !== 0 && cx !== endCx ? (nextBoundaryX - startX) / dx : Infinity
  let tMaxZ = stepZ !== 0 && cz !== endCz ? (nextBoundaryZ - startZ) / dz : Infinity
  const maxSteps = Math.abs(endCx - cx) + Math.abs(endCz - cz) + 2

  for (let step = 0; step < maxSteps && (cx !== endCx || cz !== endCz); step += 1) {
    if (Math.abs(tMaxX - tMaxZ) < 1e-9) {
      if (stepX !== 0 && cx !== endCx && checkCell(cx + stepX, cz)) return true
      if (stepZ !== 0 && cz !== endCz && checkCell(cx, cz + stepZ)) return true
      if (cx !== endCx) {
        cx += stepX
        tMaxX = cx === endCx ? Infinity : tMaxX + tDeltaX
      }
      if (cz !== endCz) {
        cz += stepZ
        tMaxZ = cz === endCz ? Infinity : tMaxZ + tDeltaZ
      }
    } else if (tMaxX < tMaxZ) {
      cx += stepX
      tMaxX = cx === endCx ? Infinity : tMaxX + tDeltaX
    } else {
      cz += stepZ
      tMaxZ = cz === endCz ? Infinity : tMaxZ + tDeltaZ
    }
    if (checkCell(cx, cz)) return true
  }

  return false
}

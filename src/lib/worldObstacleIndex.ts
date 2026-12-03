import { gridCellIndices } from './worldCoordinates'
import type { PlacedBrick } from '../types/bricks'
import { getBrickBounds } from './planUtils'
import { brickById } from '../data/basicBricks'
import { getBrickFootprintWorldBounds } from './ldrawBounds'

export type WorldObstacleBounds = NonNullable<ReturnType<typeof getBrickBounds>> & { brickId?: string }

export type WorldObstacleIndex = {
  bounds: WorldObstacleBounds[]
  cells: Map<string, number[]>
}

const cellSizeStuds = 2
const cellKey = (x: number, z: number) => `${x}:${z}`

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
  const cells = new Map<string, number[]>()
  bounds.forEach((item, index) => {
    for (const x of gridCellIndices(item.minX, item.maxX, cellSizeStuds)) {
      for (const z of gridCellIndices(item.minZ, item.maxZ, cellSizeStuds)) {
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
) => {
  const candidateIndices = new Set<number>()
  for (const x of gridCellIndices(area.minX, area.maxX, cellSizeStuds)) {
    for (const z of gridCellIndices(area.minZ, area.maxZ, cellSizeStuds)) {
      for (const candidate of index.cells.get(cellKey(x, z)) ?? []) candidateIndices.add(candidate)
    }
  }
  return [...candidateIndices].map((candidate) => index.bounds[candidate])
}

/** Test occupancy without collecting or deduplicating every overlapping cell. */
export const someWorldObstacleBounds = (
  index: WorldObstacleIndex,
  area: WorldObstacleArea,
  matches: (bounds: WorldObstacleBounds) => boolean,
) => {
  for (const x of gridCellIndices(area.minX, area.maxX, cellSizeStuds)) {
    for (const z of gridCellIndices(area.minZ, area.maxZ, cellSizeStuds)) {
      const candidates = index.cells.get(cellKey(x, z))
      if (!candidates) continue
      for (const candidate of candidates) {
        if (matches(index.bounds[candidate])) return true
      }
    }
  }
  return false
}

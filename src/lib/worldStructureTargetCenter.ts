import type { BrickStructure, PlacedBrick } from '../types/bricks'
import type { BrickBounds } from './ldrawBounds'
import { getBrickBounds } from './planUtils'

type Lookup = {
  structureById: Pick<ReadonlyMap<string, BrickStructure>, 'get'>
  brickById: Pick<ReadonlyMap<string, PlacedBrick>, 'get'>
}

/** Aggregate the current members, reusing mould extrema only within one synchronous query. */
export const getStructureTargetCenter = (id: string, lookup: Lookup) => {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, minZ = Infinity, maxZ = -Infinity
  let found = false
  const shapes = new Map<string, Map<number, BrickBounds | undefined>>()
  for (const member of lookup.structureById.get(id)?.brickIds ?? []) {
    const brick = lookup.brickById.get(member)
    if (!brick) continue
    const pose = brick.pose
    const r = pose.rotationQuarterTurns
    const v = pose.verticalQuarterTurns ?? 0
    const t = pose.rollQuarterTurns ?? 0
    let bounds: BrickBounds | undefined
    // Negative zero preserves both signs of exact zero when added to extrema.
    let x = -0, y = -0, z = -0
    if (pose.orientationMatrix || r !== (r & 3) || v !== (v & 3) || t !== (t & 3)) {
      bounds = getBrickBounds(brick)
    } else {
      let turns = shapes.get(brick.brickId)
      if (!turns) {
        turns = new Map()
        shapes.set(brick.brickId, turns)
      }
      const key = r + 4 * v + 16 * t
      if (turns.has(key)) {
        bounds = turns.get(key)
      } else {
        bounds = getBrickBounds({ ...brick, pose: { ...pose, xStud: -0, yStud: -0, zStud: -0 } })
        turns.set(key, bounds)
      }
      // The ordinary and mould-vertex world-bounds paths both add translation last.
      x = pose.xStud; y = pose.yStud; z = pose.zStud
    }
    if (!bounds) continue
    found = true
    minX = Math.min(minX, x + bounds.minX); maxX = Math.max(maxX, x + bounds.maxX)
    minY = Math.min(minY, y + bounds.minY)
    minZ = Math.min(minZ, z + bounds.minZ); maxZ = Math.max(maxZ, z + bounds.maxZ)
  }
  return found ? { x: (minX + maxX) / 2, y: minY, z: (minZ + maxZ) / 2 } : undefined
}

import { brickById } from '../data/basicBricks'
import type { BrickColor, BuildPlan, PlacedBrick } from '../types/bricks'
import { getBrickStructure } from './brickStructures'

export function paintBricks(plan: BuildPlan, source: PlacedBrick, color: BrickColor, group: boolean) {
  const unchanged = { plan, count: 0 }
  if (source.color === color || !plan.bricks.includes(source)) return unchanged
  const structure = group && getBrickStructure(plan, source.id)
  const members = structure ? new Set(structure.brickIds) : undefined
  let count = 0
  const bricks = plan.bricks.map(brick => {
    if (brick.color !== source.color) return brick
    if (brick !== source) {
      if (!group) return brick
      if (members) {
        if (!members.has(brick.id)) return brick
      } else {
        const dx = brick.pose.xStud - source.pose.xStud
        const dy = brick.pose.yStud - source.pose.yStud
        const dz = brick.pose.zStud - source.pose.zStud
        if (dx * dx + dy * dy + dz * dz > 36) return brick
      }
    }
    const def = brickById.get(brick.brickId)
    if (def && !def.colors.includes(color)) return brick
    count++
    return { ...brick, color }
  })
  return count ? { plan: { ...plan, bricks }, count } : unchanged
}

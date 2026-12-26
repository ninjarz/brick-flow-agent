import type { BrickEmissiveLight, BuildPlan, PlacedBrick } from '../types/bricks'

/** Undefined restores automatic lighting. A switch or slider changes only its own fields. */
export function patchBrickLight(brick: PlacedBrick, patch?: BrickEmissiveLight): PlacedBrick {
  const previous = brick.emissiveLight
  if (!patch) {
    if (!previous) return brick
    const copy = { ...brick }
    delete copy.emissiveLight
    return copy
  }
  const next = { ...previous, ...patch }
  if (previous && previous.enabled === next.enabled && previous.radius === next.radius && previous.tone === next.tone) return brick
  return { ...brick, emissiveLight: next }
}

export function updateBrickLights(plan: BuildPlan, ids: ReadonlySet<string>, patch?: BrickEmissiveLight): BuildPlan {
  if (!ids.size) return plan
  let bricks: PlacedBrick[] | undefined
  plan.bricks.forEach((brick, index) => {
    if (!ids.has(brick.id)) return
    const next = patchBrickLight(brick, patch)
    if (next === brick) return
    bricks ??= plan.bricks.slice()
    bricks[index] = next
  })
  return bricks ? { ...plan, bricks } : plan
}

import type { WorldEntity, WorldEvent } from '../types/world'

export type BattleFocusPoint = Pick<WorldEntity['transform'], 'x' | 'y' | 'z'>

const combatWeights: Partial<Record<WorldEvent['type'], number>> = {
  damage: 1,
  defeated: 2,
  'brick-hit': 1,
  'structure-hit': 2,
}

export const findWorldBattleFocus = (
  events: readonly WorldEvent[],
  entities: readonly WorldEntity[],
  elapsed: number,
  hidden: ReadonlySet<string>,
  previous?: BattleFocusPoint,
): BattleFocusPoint | undefined => {
  let positions: Map<string, BattleFocusPoint> | undefined
  const candidates: Array<{ point: BattleFocusPoint; weight: number }> = []
  for (let index = events.length - 1; index >= 0 && candidates.length < 48; index -= 1) {
    const event = events[index]
    const age = elapsed - event.timeSeconds
    if (age > 6) break
    const weight = combatWeights[event.type]
    if (!weight || age < 0 || hidden.has(event.actorId) || (event.targetId && hidden.has(event.targetId))) continue
    let point = event.impactPoint
    if (!point && event.targetId) {
      positions ??= new Map(entities.map(entity => [entity.id, entity.transform]))
      point = positions.get(event.targetId)
    }
    if (!point) continue
    candidates.push({ point, weight: (weight + (event.projectileKind === 'stone' ? 1 : 0)) * (1 - age / 8) })
  }
  let bestScore = 0
  let best: BattleFocusPoint | undefined
  for (const { point } of candidates) {
    let weightSum = 0
    let x = 0, y = 0, z = 0
    for (const candidate of candidates) {
      const distance = Math.hypot(point.x - candidate.point.x, point.y - candidate.point.y, point.z - candidate.point.z)
      if (distance >= 10) continue
      const weight = candidate.weight * (1 - distance / 10)
      weightSum += weight
      x += candidate.point.x * weight
      y += candidate.point.y * weight
      z += candidate.point.z * weight
    }
    const center = { x: x / weightSum, y: y / weightSum + 1.5, z: z / weightSum }
    const stayingOnFront = previous && Math.hypot(center.x - previous.x, center.y - previous.y, center.z - previous.z) < 12
    const score = weightSum * (stayingOnFront ? 1.25 : 1)
    if (score <= bestScore) continue
    bestScore = score
    best = center
  }
  return best
}

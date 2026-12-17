import type { WorldEntity, WorldEvent } from '../types/world'

export type BattleFocusPoint = Pick<WorldEntity['transform'], 'x' | 'y' | 'z'>
export type BattleFocusShot = BattleFocusPoint & {
  radius: number
  azimuthDegrees?: number
  elevationDegrees?: number
  landmarkTour?: boolean
  /** An authored arrival shot may follow its moving teleport subject first. */
  teleportCueId?: string
  overviewHalfExtents?: BattleFocusPoint
}
export type BattleFocusFrame = { point: BattleFocusShot; movedAt: number; switchedAt: number }
export type PendingBattleFocus = { shot: BattleFocusShot; since: number }

const frontRadius = 10
const focusDistance = (a: BattleFocusPoint, b: BattleFocusPoint) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)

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
): BattleFocusShot | undefined => {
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
  let best: BattleFocusShot | undefined
  for (const { point } of candidates) {
    let weightSum = 0
    let x = 0, y = 0, z = 0, squaredRadius = 0
    for (const candidate of candidates) {
      const distance = focusDistance(point, candidate.point)
      if (distance >= frontRadius) continue
      const weight = candidate.weight * (1 - distance / frontRadius)
      weightSum += weight
      x += candidate.point.x * weight
      y += candidate.point.y * weight
      z += candidate.point.z * weight
      squaredRadius += distance * distance * weight
    }
    const centroid = { x: x / weightSum, y: y / weightSum, z: z / weightSum }
    const center = { ...centroid, y: centroid.y + 1.5 }
    const stayingOnFront = previous && focusDistance(center, previous) < 12
    const score = weightSum * (stayingOnFront ? 1.25 : 1)
    if (score <= bestScore) continue
    bestScore = score
    // Frame the bulk of the clashes, with room around individual units.
    const variance = squaredRadius / weightSum - focusDistance(point, centroid) ** 2
    best = { ...center, radius: 6 + Math.min(9, Math.sqrt(Math.max(0, variance)) * 1.8) }
  }
  return best
}

export const sampleBattleFocus = (
  current: BattleFocusFrame,
  next: BattleFocusShot | undefined,
  elapsed: number,
  pending: PendingBattleFocus | undefined,
): { frame?: BattleFocusFrame; pending?: PendingBattleFocus } => {
  if (!next) return {}
  const travel = focusDistance(current.point, next)
  const switchingFront = travel >= 12
  if (travel < 4 && Math.abs(current.point.radius - next.radius) < 3) return {}
  if (switchingFront ? elapsed - current.switchedAt < 4.5 : elapsed - current.movedAt < 2.5) return {}
  // Require the destination to stay relevant in simulation time. A burst
  // between samples or repeated samples of the same paused tick cannot cut.
  if (!pending || focusDistance(pending.shot, next) >= 6) return { pending: { shot: next, since: elapsed } }
  if (elapsed - pending.since < (switchingFront ? 1.25 : .5)) return { pending }
  return { frame: { point: next, movedAt: elapsed, switchedAt: switchingFront ? elapsed : current.switchedAt } }
}

export const getBattleShotDistance = (radius: number, verticalFov: number, aspect: number) => {
  const halfVertical = verticalFov * Math.PI / 360
  const halfHorizontal = Math.atan(Math.tan(halfVertical) * Math.max(.1, aspect))
  return Math.max(27, radius / Math.sin(Math.min(halfVertical, halfHorizontal)) * 1.08)
}

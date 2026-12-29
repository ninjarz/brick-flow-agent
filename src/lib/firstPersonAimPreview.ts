import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { isActiveActor } from './worldActorStatus'
import { allied, type Diplomacy } from './worldCombatDiplomacy'
import type { PlacedBrick } from '../types/bricks'
import type { WorldEntity } from '../types/world'

export function clipTrajectoryToHostileActor(
  arcPoints: [number, number, number][],
  actor: WorldEntity,
  others: readonly WorldEntity[],
  diplomacy: Diplomacy | undefined,
  hiddenIds: ReadonlySet<string>,
  elapsedSeconds: number,
  hitRadius = 0.85,
): [number, number, number][] {
  const rSq = hitRadius * hitRadius
  for (let p = 1; p < arcPoints.length; p++) {
    const [px, py, pz] = arcPoints[p]
    for (let j = 0; j < others.length; j++) {
      const other = others[j]
      if (other.id === actor.id || !isActiveActor(other, hiddenIds, elapsedSeconds) || allied(diplomacy, actor, other)) continue
      const otherH = worldEntityDefinitionById.get(other.definitionId)?.body.heightStuds ?? 4.8
      const dx = px - other.transform.x
      const dz = pz - other.transform.z
      if (dx * dx + dz * dz <= rSq && py >= other.transform.y - 0.3 && py <= other.transform.y + otherH + 0.4) {
        return arcPoints.slice(0, p + 1)
      }
    }
  }
  return arcPoints
}

export function computeBreakHighlightBox(
  brick: PlacedBrick,
  footprint: { widthStuds: number; depthStuds: number; heightStuds: number } | undefined,
  progress: number,
  nowMs: number,
) {
  const rot = Math.abs(brick.pose.rotationQuarterTurns ?? 0) % 2
  const sx = (rot ? footprint?.depthStuds : footprint?.widthStuds) ?? 1
  const sz = (rot ? footprint?.widthStuds : footprint?.depthStuds) ?? 1
  const sy = footprint?.heightStuds ?? 1.2
  const jitter = Math.sin(nowMs * 0.07) * 0.045 * progress
  return {
    x: brick.pose.xStud + sx / 2 + jitter,
    y: brick.pose.yStud + sy / 2,
    z: brick.pose.zStud + sz / 2 - jitter * 0.7,
    sx: sx + 0.06,
    sy: sy + 0.06,
    sz: sz + 0.06,
  }
}

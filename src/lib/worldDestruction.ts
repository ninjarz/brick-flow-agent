import { CATAPULT_BLAST_RADIUS, getBrickIdsInBlastRadius } from './catapultBallistics'
import type { BrickStructure, PlacedBrick } from '../types/bricks'
import type { WorldEvent } from '../types/world'

export type StructuralDestructionBurst = {
  bricks: PlacedBrick[]
  destroyedIds: Set<string>
  impact: { x: number; y: number; z: number }
  maxDebris: number
}

export type StructuralDestructionResult = {
  destroyedIds: Set<string>
  bursts: StructuralDestructionBurst[]
}

/**
 * Pure authoritative masonry destruction resolver for world combat events.
 * Catapult stones blast all nearby bricks within `CATAPULT_BLAST_RADIUS` (matching
 * first-person catapult attacks); melee structural strikes damage the targeted structure/brick.
 */
export const resolveStructuralHitDestruction = (
  bricks: PlacedBrick[],
  structures: BrickStructure[],
  events: WorldEvent[],
  processedEventIds: Set<string>,
  elapsedSeconds?: number,
): StructuralDestructionResult => {
  const destroyedIds = new Set<string>()
  const bursts: StructuralDestructionBurst[] = []
  if (bricks.length === 0 || events.length === 0) return { destroyedIds, bursts }

  const structureById = new Map(structures.map((structure) => [structure.id, structure]))
  for (let i = 0; i < events.length; i += 1) {
    const ev = events[i]
    if (ev.type !== 'brick-hit' && ev.type !== 'structure-hit') continue
    if (ev.projectileKind === 'arrow' || !ev.impactPoint || !ev.targetId) continue
    if (elapsedSeconds !== undefined && elapsedSeconds - ev.timeSeconds > 0.75) continue
    if (processedEventIds.has(ev.id)) continue
    processedEventIds.add(ev.id)

    const isStone = ev.projectileKind === 'stone'
    const candidateBricks = isStone
      ? bricks.filter((brick) => !destroyedIds.has(brick.id))
      : (() => {
          const targetIds = new Set(ev.type === 'structure-hit' ? structureById.get(ev.targetId)?.brickIds : [ev.targetId])
          return targetIds.size > 0
            ? bricks.filter((brick) => targetIds.has(brick.id) && !destroyedIds.has(brick.id))
            : []
        })()
    if (candidateBricks.length === 0) continue

    const blastRadius = isStone ? CATAPULT_BLAST_RADIUS : 2.2
    const hitIds = getBrickIdsInBlastRadius(candidateBricks, ev.impactPoint, blastRadius)
    if (ev.type === 'brick-hit' && !destroyedIds.has(ev.targetId)) {
      hitIds.add(ev.targetId)
    }
    if (hitIds.size === 0) continue

    for (const id of hitIds) destroyedIds.add(id)
    bursts.push({
      bricks: candidateBricks,
      destroyedIds: hitIds,
      impact: ev.impactPoint,
      maxDebris: isStone ? 24 : 14,
    })
  }

  return { destroyedIds, bursts }
}

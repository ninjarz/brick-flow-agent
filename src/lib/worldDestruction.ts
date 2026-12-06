import { CATAPULT_BLAST_RADIUS, getBrickIdsInBlastRadius } from './catapultBallistics'
import type { BrickStructure, PlacedBrick } from '../types/bricks'
import type { WorldEvent, WorldProjectileKind } from '../types/world'
import { getWorldBrickBodyBounds } from './worldObstacleIndex'

export type StructuralDestructionBurst = {
  bricks: PlacedBrick[]
  destroyedIds: Set<string>
  impact: { x: number; y: number; z: number }
  maxDebris: number
  masonry?: boolean
}

export const WEAK_BRICK_BREAK_DAMAGE = 36

export type StructuralDestructionResult = {
  destroyedIds: Set<string>
  bursts: StructuralDestructionBurst[]
  damagedWear: Array<{ id: string; wear: number }>
  chipBursts: StructuralDestructionBurst[]
}

/** Resolves blast damage and tracks wear from repeated hits on individual bricks. */
export const resolveStructuralHitDestruction = (
  bricks: PlacedBrick[],
  structures: BrickStructure[],
  events: WorldEvent[],
  processedEventIds: Set<string>,
  elapsedSeconds?: number,
  weakDamage = new WeakMap<PlacedBrick, number>(),
): StructuralDestructionResult => {
  const destroyedIds = new Set<string>()
  const bursts: StructuralDestructionBurst[] = []
  const damagedWear: Array<{ id: string; wear: number }> = []
  const chipBursts: StructuralDestructionBurst[] = []
  if (bricks.length === 0 || events.length === 0) return { destroyedIds, bursts, damagedWear, chipBursts }

  const structureById = new Map(structures.map((structure) => [structure.id, structure]))
  let brickById: Map<string, PlacedBrick> | undefined
  for (let i = 0; i < events.length; i += 1) {
    const ev = events[i]
    if (ev.type !== 'brick-hit' && ev.type !== 'structure-hit') continue
    if (!ev.impactPoint || !ev.targetId) continue
    if (elapsedSeconds !== undefined && elapsedSeconds - ev.timeSeconds > 0.75) continue
    if (processedEventIds.has(ev.id)) continue
    processedEventIds.add(ev.id)

    if (ev.projectileKind !== 'stone') {
      brickById ??= new Map(bricks.map(brick => [brick.id, brick]))
      const targetIds = ev.type === 'brick-hit' ? [ev.targetId] : structureById.get(ev.targetId)?.brickIds ?? []
      const targets = targetIds.filter(id => !destroyedIds.has(id)).flatMap(id => {
        const brick = brickById?.get(id)
        return brick ? [brick] : []
      })
      const brick = findNearestWorldImpactBrick(targets, ev.impactPoint, 2.2)
      if (!brick) continue
      if (!applyWeakStructuralDamage(weakDamage, brick, ev.amount ?? 0, ev.projectileKind)) {
        const currentDamage = weakDamage.get(brick) ?? 0
        if (currentDamage > 0) {
          damagedWear.push({ id: brick.id, wear: Math.min(0.95, currentDamage / WEAK_BRICK_BREAK_DAMAGE) })
          chipBursts.push({ bricks: [brick], destroyedIds: new Set([brick.id]), impact: ev.impactPoint, maxDebris: 2 })
        }
        continue
      }
      destroyedIds.add(brick.id)
      bursts.push({ bricks: [brick], destroyedIds: new Set([brick.id]), impact: ev.impactPoint, maxDebris: 6 })
      continue
    }
    const candidateBricks = bricks.filter((brick) => !destroyedIds.has(brick.id))
    const hitIds = getBrickIdsInBlastRadius(candidateBricks, ev.impactPoint, CATAPULT_BLAST_RADIUS)
    if (ev.type === 'brick-hit' && candidateBricks.some(brick => brick.id === ev.targetId)) hitIds.add(ev.targetId)
    if (hitIds.size === 0) continue

    // Scorch surviving rim bricks just outside the blast crater so breaches look visibly battered
    const scorchIds = getBrickIdsInBlastRadius(candidateBricks, ev.impactPoint, CATAPULT_BLAST_RADIUS + 2.0)
    for (const scorchId of scorchIds) {
      if (!hitIds.has(scorchId)) damagedWear.push({ id: scorchId, wear: 0.55 })
    }

    const damagedMasonry = candidateBricks.filter(brick => hitIds.has(brick.id))
    for (const brick of damagedMasonry) {
      weakDamage.delete(brick)
      destroyedIds.add(brick.id)
    }
    bursts.push({
      bricks: damagedMasonry,
      destroyedIds: hitIds,
      impact: ev.impactPoint,
      maxDebris: 24,
      masonry: true,
    })
  }

  return { destroyedIds, bursts, damagedWear, chipBursts }
}

export const worldMasonryDustSeconds = 1.4

export type WorldMasonryDustShape = {
  spreadX: number
  spreadZ: number
  rise: number
  baseY: number
}

export const getWorldMasonryDust = (bricks: PlacedBrick[], impact: NonNullable<WorldEvent['impactPoint']>) => {
  if (bricks.length < 3) return undefined
  let x = 0, y = 0, z = 0, count = 0
  let minX = Infinity, minY = Infinity, minZ = Infinity
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity
  for (const brick of bricks) {
    const bounds = getWorldBrickBodyBounds(brick)
    if (!bounds) continue
    x += (bounds.minX + bounds.maxX) / 2
    y += (bounds.minY + bounds.maxY) / 2
    z += (bounds.minZ + bounds.maxZ) / 2
    minX = Math.min(minX, bounds.minX)
    minY = Math.min(minY, bounds.minY)
    minZ = Math.min(minZ, bounds.minZ)
    maxX = Math.max(maxX, bounds.maxX)
    maxY = Math.max(maxY, bounds.maxY)
    maxZ = Math.max(maxZ, bounds.maxZ)
    count += 1
  }
  if (count < 3) return undefined
  const masonryShape: WorldMasonryDustShape = {
    spreadX: Math.min(4.2, .65 + (maxX - minX) * .46),
    spreadZ: Math.min(4.2, .65 + (maxZ - minZ) * .46),
    rise: Math.min(3.6, .75 + (maxY - minY) * .48),
    baseY: minY + .28,
  }
  return {
    x: (x / count + impact.x) / 2,
    y: (y / count + impact.y) / 2,
    z: (z / count + impact.z) / 2,
    radius: Math.min(3.6, 1.35 + Math.sqrt(count) * 0.38),
    masonryShape,
  }
}

export const applyWeakStructuralDamage = (
  damageByBrick: WeakMap<PlacedBrick, number>,
  brick: PlacedBrick,
  amount: number,
  projectile?: WorldProjectileKind,
) => {
  const damage = (damageByBrick.get(brick) ?? 0) + amount * (projectile === 'arrow' || projectile === 'spell' ? 0.5 : 1)
  if (damage < 36) {
    damageByBrick.set(brick, damage)
    return false
  }
  damageByBrick.delete(brick)
  return true
}

export const findNearestWorldImpactBrick = (
  bricks: PlacedBrick[],
  impact: NonNullable<WorldEvent['impactPoint']>,
  radius: number,
) => {
  let nearest: PlacedBrick | undefined
  let distance = radius
  for (const brick of bricks) {
    if (brick.brickId === 'minecraft-oak-door' && brick.voxelState?.open) continue
    const bounds = getWorldBrickBodyBounds(brick)
    if (!bounds) continue
    const gap = Math.hypot(
      Math.max(bounds.minX - impact.x, impact.x - bounds.maxX, 0),
      Math.max(bounds.minY - impact.y, impact.y - bounds.maxY, 0),
      Math.max(bounds.minZ - impact.z, impact.z - bounds.maxZ, 0),
    )
    if (gap > distance || (nearest && gap === distance)) continue
    nearest = brick
    distance = gap
  }
  return nearest
}

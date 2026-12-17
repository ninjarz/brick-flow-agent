import type { PlacedBrick } from '../types/bricks'
import { isWorldCoordinate } from './worldCoordinates'
import type { WorldEntity, WorldVoyage } from '../types/world'

const origin = { x: 0, y: 0, z: 0 } as const

/**
 * Absolute offset at a fixed-step time. Travel at constant speed along the
 * authored polyline, easing over the first and last fifth of the passage.
 * Rendering, collision and carried actors must all use the same clock.
 */
export function getWorldVoyageOffset(voyage?: WorldVoyage) {
  if (!voyage || voyage.phase === 'idle' || voyage.phase === 'boarding') return origin
  if (voyage.phase === 'docked') return { ...voyage.displacement, y: 0 }
  const t = Math.max(0, Math.min(1, voyage.elapsedSeconds / voyage.durationSeconds))
  const u = t < 0.2 ? t * t / 0.4 : t > 0.8 ? 0.8 - (1 - t) ** 2 / 0.4 : t - 0.1
  const points = [origin, ...voyage.via ?? [], voyage.displacement]
  const lengths = points.slice(1).map((p, i) => Math.hypot(p.x - points[i].x, p.z - points[i].z))
  let distance = lengths.reduce((total, length) => total + length, 0) * (u / 0.8)
  for (let i = 0; i < lengths.length; i += 1) {
    if (lengths[i] > 0 && distance <= lengths[i]) {
      const along = distance / lengths[i]
      return {
        x: points[i].x + along * (points[i + 1].x - points[i].x),
        y: 0,
        z: points[i].z + along * (points[i + 1].z - points[i].z),
      }
    }
    distance -= lengths[i]
  }
  return { ...voyage.displacement, y: 0 }
}

/** A passenger must actually be on the deck, not on the gangway or below it. */
export function isVoyagePassengerAboard(voyage: WorldVoyage, entity: WorldEntity) {
  const { deck } = voyage
  const offset = getWorldVoyageOffset(voyage)
  const { x, y, z } = entity.transform
  return entity.health > 0 && voyage.passengerIds.includes(entity.id)
    && Math.abs(y - deck.y) <= 0.08
    && x >= deck.minX + offset.x + 0.5 && x <= deck.maxX + offset.x - 0.5
    && z >= deck.minZ + offset.z + 0.5 && z <= deck.maxZ + offset.z - 0.5
}

type VoyageBrickFrame = {
  stationary: PlacedBrick[]
  moving: PlacedBrick[]
}
const frameParts = new WeakMap<PlacedBrick[], VoyageBrickFrame>()
const frameCache = new WeakMap<PlacedBrick[], {
  brickIds: string[]
  indices: number[]
  stationary: PlacedBrick[]
  last?: { x: number; z: number; bricks: PlacedBrick[] }
}>()

export const getVoyageFrameParts = (bricks: PlacedBrick[]) => frameParts.get(bricks)

/**
 * A transient collision view, never stored in the plan or sent as a plan
 * revision. Keep all stationary brick objects and their spatial index; only
 * the moving group gets new poses. Worker snapshots clone manifest arrays.
 */
export function getWorldVoyageBricks(bricks: PlacedBrick[], voyage?: WorldVoyage) {
  if (!voyage || (voyage.phase !== 'sailing' && voyage.phase !== 'docked')) return bricks
  const { x, z } = getWorldVoyageOffset(voyage)
  if (x === 0 && z === 0) return bricks
  let cached = frameCache.get(bricks)
  if (!cached || cached.brickIds.length !== voyage.brickIds.length
    || cached.brickIds.some((id, i) => id !== voyage.brickIds[i])) {
    const ids = new Set(voyage.brickIds)
    const indices: number[] = []
    const stationary = bricks.filter((brick, i) => {
      if (!ids.has(brick.id)) return true
      indices.push(i)
      return false
    })
    if (!indices.length) return bricks
    cached = { brickIds: voyage.brickIds, indices, stationary }
    frameCache.set(bricks, cached)
  }
  if (cached.last?.x === x && cached.last.z === z) return cached.last.bricks
  const frame = bricks.slice()
  const moving: PlacedBrick[] = []
  for (const i of cached.indices) {
    const brick = bricks[i]
    const xStud = brick.pose.xStud + x
    const zStud = brick.pose.zStud + z
    if (!isWorldCoordinate(xStud) || !isWorldCoordinate(zStud)) return bricks
    frame[i] = { ...brick, pose: { ...brick.pose, xStud, zStud } }
    moving.push(frame[i])
  }
  frameParts.set(frame, { stationary: cached.stationary, moving })
  cached.last = { x, z, bricks: frame }
  return frame
}

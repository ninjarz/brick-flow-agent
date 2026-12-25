import { getBrickBounds } from './planUtils'
import { isAutoNightLight } from './sceneNightLights'
import type { BrickStructure, PlacedBrick } from '../types/bricks'

export type NearbyInteractiveProp =
  | {
      kind: 'lantern'
      brickId: string
      currentlyLit: boolean
      x: number
      y: number
      z: number
      distance: number
    }
  | {
      kind: 'bell'
      label: string
      x: number
      y: number
      z: number
      distance: number
    }

const BELL_KEYWORD = /(钟|鼓|bell|belfry|drum)/i
const LANTERN_MAX_XZ = 6.2
const LANTERN_MAX_Y = 7.5
const BELL_MAX_XZ = 10.5

/**
 * Finds the closest interactive architectural prop (lantern to toggle or
 * temple bell / drum tower to ring) near the controlled player position.
 */
export function findNearbyInteractiveProp(
  pos: { x: number; y: number; z: number },
  bricks: readonly PlacedBrick[],
  structures: readonly BrickStructure[] = [],
): NearbyInteractiveProp | undefined {
  let best: NearbyInteractiveProp | undefined

  // 1. Check nearby lantern bricks (both auto-detected lamps and user-configured lights).
  for (let i = 0; i < bricks.length; i += 1) {
    const brick = bricks[i]
    const isLamp = brick.emissiveLight !== undefined || isAutoNightLight(brick)
    if (!isLamp) continue
    const b = getBrickBounds(brick)
    if (!b) continue
    const cx = (b.minX + b.maxX) * 0.5
    const cy = (b.minY + b.maxY) * 0.5
    const cz = (b.minZ + b.maxZ) * 0.5
    const dy = Math.abs(cy - (pos.y + 1.4))
    if (dy > LANTERN_MAX_Y) continue
    const dist = Math.hypot(cx - pos.x, cz - pos.z)
    if (dist > LANTERN_MAX_XZ) continue
    if (!best || dist < best.distance) {
      const currentlyLit = brick.emissiveLight ? brick.emissiveLight.enabled : true
      best = { kind: 'lantern', brickId: brick.id, currentlyLit, x: cx, y: cy, z: cz, distance: dist }
    }
  }

  // 2. Check nearby bell / drum towers by structure metadata.
  if (structures.length > 0) {
    const brickMap = new Map<string, PlacedBrick>()
    for (const brick of bricks) brickMap.set(brick.id, brick)
    for (const structure of structures) {
      if (!BELL_KEYWORD.test(`${structure.name} ${structure.description}`)) continue
      let sumX = 0
      let sumZ = 0
      let maxY = 0
      let count = 0
      for (const id of structure.brickIds) {
        const brick = brickMap.get(id)
        if (!brick) continue
        const b = getBrickBounds(brick)
        if (!b) continue
        sumX += (b.minX + b.maxX) * 0.5
        sumZ += (b.minZ + b.maxZ) * 0.5
        if (b.maxY > maxY) maxY = b.maxY
        count += 1
      }
      if (count === 0) continue
      const cx = sumX / count
      const cz = sumZ / count
      const dist = Math.hypot(cx - pos.x, cz - pos.z)
      if (dist > BELL_MAX_XZ) continue
      // Give temple bells slight priority when inside the belfry courtyard.
      if (!best || dist < best.distance + 2.0) {
        best = { kind: 'bell', label: structure.name, x: cx, y: Math.max(2, maxY * 0.45), z: cz, distance: dist }
      }
    }
  }

  return best
}

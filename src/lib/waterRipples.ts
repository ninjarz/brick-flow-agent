import type { Vector4 } from 'three'
import { getBrickBounds } from './planUtils'
import type { PlacedBrick } from '../types/bricks'

export const MAX_WATER_RIPPLES = 8
export const WATER_RIPPLE_LIFETIME_SECONDS = 1.35

const WATER_COLORS = new Set(['blue', 'trans-blue', 'light-blue'])

export type WaterSurfaceIndex = {
  /** Returns water surface elevation Y if world (x, z) lies on a low horizontal water brick, else undefined. */
  getWaterY: (x: number, z: number) => number | undefined
  readonly cellCount: number
}

/** Builds an O(1) 1×1 stud XZ lookup for low horizontal water tiles (ponds, canals, streams). */
export function buildWaterSurfaceIndex(bricks: readonly PlacedBrick[]): WaterSurfaceIndex {
  const cells = new Map<string, number>()
  for (let i = 0; i < bricks.length; i += 1) {
    const brick = bricks[i]
    if (!WATER_COLORS.has(brick.color)) continue
    const b = getBrickBounds(brick)
    if (!b || b.maxY > 2.4 || b.maxY < -0.2) continue
    const x0 = Math.floor(b.minX)
    const x1 = Math.floor(b.maxX - 0.001)
    const z0 = Math.floor(b.minZ)
    const z1 = Math.floor(b.maxZ - 0.001)
    for (let x = x0; x <= x1; x += 1) {
      for (let z = z0; z <= z1; z += 1) {
        const key = `${x}:${z}`
        const prev = cells.get(key)
        if (prev === undefined || b.maxY > prev) {
          cells.set(key, b.maxY)
        }
      }
    }
  }
  return {
    cellCount: cells.size,
    getWaterY: (x: number, z: number) => cells.get(`${Math.floor(x)}:${Math.floor(z)}`),
  }
}

type RippleNode = {
  x: number
  z: number
  bornAt: number
  strength: number
}

export type WaterRippleController = {
  pushRipple: (x: number, z: number, nowSeconds: number, strength?: number) => void
  clear: () => void
  syncUniforms: (nowSeconds: number, targetSlots: Vector4[], targetCount: { value: number }) => boolean
}

export function createWaterRippleController(): WaterRippleController {
  const ripples: RippleNode[] = []

  const pushRipple = (x: number, z: number, nowSeconds: number, strength = 0.85) => {
    if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(nowSeconds)) return
    ripples.push({ x, z, bornAt: nowSeconds, strength: Math.max(0.2, Math.min(1.2, strength)) })
    if (ripples.length > MAX_WATER_RIPPLES) {
      ripples.splice(0, ripples.length - MAX_WATER_RIPPLES)
    }
  }

  const clear = () => {
    ripples.length = 0
  }

  const syncUniforms = (nowSeconds: number, targetSlots: Vector4[], targetCount: { value: number }) => {
    let write = 0
    for (let i = 0; i < ripples.length; i += 1) {
      const r = ripples[i]
      const age = nowSeconds - r.bornAt
      if (age >= WATER_RIPPLE_LIFETIME_SECONDS || age < -0.05) continue
      ripples[write] = r
      write += 1
    }
    ripples.length = write

    const count = Math.min(ripples.length, targetSlots.length)
    for (let i = 0; i < count; i += 1) {
      const r = ripples[i]
      targetSlots[i].set(r.x, r.z, Math.max(0, nowSeconds - r.bornAt), r.strength)
    }
    for (let i = count; i < targetSlots.length; i += 1) {
      targetSlots[i].set(0, 0, 99, 0)
    }
    targetCount.value = count
    return count > 0
  }

  return { pushRipple, clear, syncUniforms }
}

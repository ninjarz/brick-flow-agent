import { DataTexture, LinearFilter, RGBAFormat, UnsignedByteType } from 'three'

export const MEADOW_DYNAMIC_SIZE = 256
const TRAMPLE_DECAY_SECONDS = 4.5
const DECAY_TICK_SECONDS = 1 / 15

export type MeadowDynamicField = {
  texture: DataTexture
  data: Uint8Array
  stampTrample: (worldX: number, worldZ: number, radiusStuds: number, dirX: number, dirZ: number, strength?: number) => void
  stampShockwave: (worldX: number, worldZ: number, radiusStuds: number, strength?: number) => void
  stampScorch: (worldX: number, worldZ: number, radiusStuds: number, strength?: number) => void
  clearScorch: () => void
  stepDecay: (deltaSeconds: number) => boolean
  dispose: () => void
}

/**
 * 256x256 RGBA8 world-locked dynamic field for GPU grass:
 * - R: trample depression (0..1), decays smoothly over ~4.5s so marching armies leave trails
 * - G: battle scorch/charring (0..1), chars & trims grass where blasts/fire strike
 * - B/A: trample lay-down direction encoded as (0.5 + 0.5 * dirX, 0.5 + 0.5 * dirZ)
 */
export function createMeadowDynamicField(centerX: number, centerZ: number, radius: number): MeadowDynamicField {
  const size = MEADOW_DYNAMIC_SIZE
  const data = new Uint8Array(size * size * 4)
  // Initialize B/A direction neutral (128, 128)
  for (let i = 0; i < data.length; i += 4) {
    data[i + 2] = 128
    data[i + 3] = 128
  }
  const texture = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType)
  texture.flipY = false
  texture.minFilter = LinearFilter
  texture.magFilter = LinearFilter
  texture.needsUpdate = true

  const invSpan = 1 / Math.max(0.001, 2 * radius)
  let hasActiveTrample = false
  let decayAccumulator = 0
  let dirty = false

  const worldToTexel = (wx: number, wz: number) => ({
    u: ((wx - centerX) * invSpan + 0.5) * size,
    v: ((wz - centerZ) * invSpan + 0.5) * size,
  })

  const stampTrample = (worldX: number, worldZ: number, radiusStuds: number, dirX: number, dirZ: number, strength = 0.92) => {
    const { u, v } = worldToTexel(worldX, worldZ)
    const rTex = Math.max(1.2, radiusStuds * invSpan * size)
    const minX = Math.max(0, Math.floor(u - rTex))
    const maxX = Math.min(size - 1, Math.ceil(u + rTex))
    const minY = Math.max(0, Math.floor(v - rTex))
    const maxY = Math.min(size - 1, Math.ceil(v + rTex))
    if (minX > maxX || minY > maxY) return

    const len = Math.hypot(dirX, dirZ)
    const nx = len > 0.01 ? dirX / len : 0.84
    const nz = len > 0.01 ? dirZ / len : 0.54
    const encX = Math.round((0.5 + 0.5 * nx) * 255)
    const encZ = Math.round((0.5 + 0.5 * nz) * 255)
    const rSq = rTex * rTex

    for (let y = minY; y <= maxY; y += 1) {
      const dy = y + 0.5 - v
      for (let x = minX; x <= maxX; x += 1) {
        const dx = x + 0.5 - u
        const dSq = dx * dx + dy * dy
        if (dSq > rSq) continue
        const falloff = 1 - Math.sqrt(dSq) / rTex
        const target = Math.min(255, Math.round(falloff * strength * 255))
        const idx = (y * size + x) * 4
        if (target > data[idx]) {
          data[idx] = target
          data[idx + 2] = encX
          data[idx + 3] = encZ
          hasActiveTrample = true
          dirty = true
        }
      }
    }
  }

  const stampShockwave = (worldX: number, worldZ: number, radiusStuds: number, strength = 1.0) => {
    const { u, v } = worldToTexel(worldX, worldZ)
    const rTex = Math.max(2.0, radiusStuds * invSpan * size)
    const minX = Math.max(0, Math.floor(u - rTex))
    const maxX = Math.min(size - 1, Math.ceil(u + rTex))
    const minY = Math.max(0, Math.floor(v - rTex))
    const maxY = Math.min(size - 1, Math.ceil(v + rTex))
    if (minX > maxX || minY > maxY) return

    const rSq = rTex * rTex
    for (let y = minY; y <= maxY; y += 1) {
      const dy = y + 0.5 - v
      for (let x = minX; x <= maxX; x += 1) {
        const dx = x + 0.5 - u
        const dSq = dx * dx + dy * dy
        if (dSq > rSq) continue
        const dist = Math.sqrt(dSq)
        const falloff = Math.min(1, (1 - dist / rTex) * 1.45)
        const target = Math.min(255, Math.round(falloff * strength * 255))
        const idx = (y * size + x) * 4
        if (target >= data[idx]) {
          const nx = dist > 0.05 ? dx / dist : 0.84
          const nz = dist > 0.05 ? dy / dist : 0.54
          data[idx] = target
          data[idx + 2] = Math.round((0.5 + 0.5 * nx) * 255)
          data[idx + 3] = Math.round((0.5 + 0.5 * nz) * 255)
          hasActiveTrample = true
          dirty = true
        }
      }
    }
    if (dirty) {
      texture.needsUpdate = true
      dirty = false
    }
  }

  const stampScorch = (worldX: number, worldZ: number, radiusStuds: number, strength = 1.0) => {
    const { u, v } = worldToTexel(worldX, worldZ)
    const rTex = Math.max(1.5, radiusStuds * invSpan * size)
    const minX = Math.max(0, Math.floor(u - rTex))
    const maxX = Math.min(size - 1, Math.ceil(u + rTex))
    const minY = Math.max(0, Math.floor(v - rTex))
    const maxY = Math.min(size - 1, Math.ceil(v + rTex))
    if (minX > maxX || minY > maxY) return

    const rSq = rTex * rTex
    for (let y = minY; y <= maxY; y += 1) {
      const dy = y + 0.5 - v
      for (let x = minX; x <= maxX; x += 1) {
        const dx = x + 0.5 - u
        const dSq = dx * dx + dy * dy
        if (dSq > rSq) continue
        const falloff = Math.min(1, (1 - Math.sqrt(dSq) / rTex) * 1.35)
        const target = Math.min(255, Math.round(falloff * strength * 255))
        const idx = (y * size + x) * 4
        if (target > data[idx + 1]) {
          data[idx + 1] = target
          dirty = true
        }
      }
    }
    if (dirty) {
      texture.needsUpdate = true
      dirty = false
    }
  }

  const clearScorch = () => {
    let changed = false
    for (let i = 1; i < data.length; i += 4) {
      if (data[i] !== 0) {
        data[i] = 0
        changed = true
      }
    }
    if (changed) {
      texture.needsUpdate = true
    }
  }

  const stepDecay = (deltaSeconds: number) => {
    if (hasActiveTrample) {
      decayAccumulator += Math.min(deltaSeconds, 0.1)
      if (decayAccumulator >= DECAY_TICK_SECONDS) {
        const stepByte = Math.max(1, Math.round((decayAccumulator / TRAMPLE_DECAY_SECONDS) * 255))
        decayAccumulator = 0
        let anyLeft = false
        for (let i = 0; i < data.length; i += 4) {
          const v = data[i]
          if (v > 0) {
            const next = v > stepByte ? v - stepByte : 0
            data[i] = next
            if (next > 0) anyLeft = true
            dirty = true
          }
        }
        hasActiveTrample = anyLeft
      }
    }
    if (dirty) {
      texture.needsUpdate = true
      dirty = false
      return true
    }
    return false
  }

  return {
    texture,
    data,
    stampTrample,
    stampShockwave,
    stampScorch,
    clearScorch,
    stepDecay,
    dispose: () => texture.dispose(),
  }
}

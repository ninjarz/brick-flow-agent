import type { WorldTeleportAnimation, WorldTeleportCue, WorldTeleportEffect } from '../types/world'

export const teleportAnimationLimits = {
  durationSeconds: { min: 0.1, max: 6 },
  arcAngleDegrees: { min: -90, max: 90 },
  arcRadiusStuds: { min: 0, max: 60 },
} as const

export const teleportAnimationPresets: Record<'cloud' | 'lightning' | 'mist' | 'dash', WorldTeleportAnimation> = {
  cloud: {
    path: 'arc', durationSeconds: 1.4, easing: 'ease-in-out', arcAngleDegrees: 0, arcRadiusStuds: 6,
    departureEffects: ['mist'], travelEffects: ['mist', 'spark'], arrivalEffects: ['mist'],
  },
  lightning: {
    path: 'instant', durationSeconds: 0.5, easing: 'linear',
    departureEffects: ['lightning', 'spark', 'fade'], travelEffects: [], arrivalEffects: ['lightning', 'spark', 'fade'],
  },
  mist: {
    path: 'instant', durationSeconds: 1, easing: 'ease-in-out',
    departureEffects: ['mist', 'fade'], travelEffects: [], arrivalEffects: ['mist', 'fade'],
  },
  dash: {
    path: 'line', durationSeconds: 0.45, easing: 'ease-out',
    departureEffects: [], travelEffects: ['spark'], arrivalEffects: ['spark'],
  },
}

const bounded = (value: unknown, { min, max }: { min: number; max: number }, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback

const effects = (value: unknown): WorldTeleportEffect[] => {
  const result: WorldTeleportEffect[] = []
  if (Array.isArray(value)) {
    for (const effect of value) {
      if (effect !== 'mist' && effect !== 'fade' && effect !== 'lightning' && effect !== 'spark') continue
      if (!result.includes(effect)) result.push(effect)
    }
  }
  return result
}

/** Used at file, additive import and playback boundaries. Missing data keeps legacy jumps. */
export function normalizeTeleportAnimation(value: unknown): WorldTeleportAnimation | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return
  const raw = value as Record<string, unknown>
  const { path, easing } = raw
  if (path !== 'instant' && path !== 'line' && path !== 'arc') return
  return {
    path,
    durationSeconds: bounded(raw.durationSeconds, teleportAnimationLimits.durationSeconds, 0.68),
    easing: easing === 'ease-in' || easing === 'ease-out' || easing === 'ease-in-out' ? easing : 'linear',
    ...(path === 'arc' ? {
      arcAngleDegrees: bounded(raw.arcAngleDegrees, teleportAnimationLimits.arcAngleDegrees, 0),
      arcRadiusStuds: bounded(raw.arcRadiusStuds, teleportAnimationLimits.arcRadiusStuds, 6),
    } : {}),
    departureEffects: effects(raw.departureEffects),
    travelEffects: path === 'instant' ? [] : effects(raw.travelEffects),
    arrivalEffects: effects(raw.arrivalEffects),
  }
}

export function easeTeleportProgress(progress: number, easing: WorldTeleportAnimation['easing']) {
  const t = Number.isNaN(progress) ? 0 : Math.min(1, Math.max(0, progress))
  switch (easing) {
    case 'ease-in': return t * t
    case 'ease-out': return t * (2 - t)
    case 'ease-in-out': return t * t * (3 - 2 * t)
    case 'linear': return t
  }
}

type Point = WorldTeleportCue['from']

// A linear speed setting should not slow down at the crest of a high, short arc.
// Invert the parabola's arc length, measured outwards from its midpoint (u = 2t - 1).
const arcParameter = (progress: number, length: number, radius: number) => {
  const slope = radius * 4
  if (slope < 1e-8 || length < 1e-8) return progress
  const distance = (u: number) => (u * Math.hypot(length, slope * u)
    + length * length / slope * Math.asinh(slope * u / length)) / 2
  const fraction = 2 * progress - 1
  const wanted = Math.abs(fraction) * distance(1)
  let u = Math.sqrt(Math.abs(fraction))
  for (let i = 0; i < 5; i++) u -= (distance(u) - wanted) / Math.hypot(length, slope * u)
  return (1 + Math.sign(fraction) * u) / 2
}

/** Sample normalized time (before easing). The caller can reuse an output vector. */
export function sampleTeleportPath(
  from: Point, to: Point, animation: WorldTeleportAnimation, progress: number,
  target: Point = { x: 0, y: 0, z: 0 },
): Point {
  const eased = easeTeleportProgress(progress, animation.easing)
  let t = animation.path === 'instant' ? (eased < 0.5 ? 0 : 1) : eased
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z
  const radius = animation.path === 'arc' ? animation.arcRadiusStuds ?? 6 : 0
  let ox = 0, oy = 0, oz = 0
  if (radius > 0 && t > 0 && t < 1) {
    const horizontal = Math.hypot(dx, dz)
    const length = Math.hypot(horizontal, dy)
    if (length > 0) {
      t = arcParameter(t, length, radius)
      const bulge = 4 * t * (1 - t) * radius
      const tilt = (animation.arcAngleDegrees ?? 0) * Math.PI / 180
      const up = bulge * Math.cos(tilt), side = bulge * Math.sin(tilt)
      // Use a stable local frame even for vertical landings.
      const x = horizontal ? dx / horizontal : 1, z = horizontal ? dz / horizontal : 0
      ox = -x * dy / length * up - z * side
      oy = horizontal / length * up
      oz = -z * dy / length * up + x * side
    }
  }
  target.x = (1 - t) * from.x + t * to.x + ox
  target.y = (1 - t) * from.y + t * to.y + oy
  target.z = (1 - t) * from.z + t * to.z + oz
  return target
}

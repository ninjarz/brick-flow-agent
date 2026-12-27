import type { WorldEntityTransform } from '../types/world'

// Render the latest authoritative movement over one simulation interval.
// Interpolate from the displayed position so a late worker frame never rewinds it.
export function createMotionBlend() {
  let tick = -1, remaining = 0
  let x = 0, z = 0
  return (pose: WorldEntityTransform, seconds: number, dt: number, moving: boolean, tickSeconds: number) => {
    const jump = Math.abs(pose.x - x) + Math.abs(pose.z - z) > 4
    const changed = pose.x !== x || pose.z !== z
    // Direct control also changes position between simulation ticks.
    if (!moving || jump || seconds < tick || (seconds === tick && changed)) remaining = 0
    else if (seconds > tick && changed) {
      // Workers may publish two simulation steps together. Avoid a sprint followed by a frozen frame.
      remaining = tick < 0 ? tickSeconds : Math.min(2 * tickSeconds, Math.max(tickSeconds, seconds - tick))
    }
    tick = seconds
    x = pose.x
    z = pose.z
    if (remaining <= 0) return 1 - Math.exp(-dt * 18)
    const blend = Math.min(1, dt / remaining)
    remaining = Math.max(0, remaining - dt)
    return blend
  }
}

// Animate recovery between authoritative snapshots without advancing simulation.
export function createVisualCooldown() {
  let tick = -1, offset = 0, previous = 0
  return (seconds: number, remaining: number, dt: number, paused: boolean) => {
    if (paused || seconds !== tick || remaining !== previous) offset = 0
    else offset = Math.min(.1, offset + dt)
    tick = seconds
    previous = remaining
    return Math.max(0, remaining - offset)
  }
}

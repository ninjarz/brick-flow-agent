import type { WorldEntityTransform, WorldEvent } from '../types/world'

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

// These are display-space offsets only. A stalled worker must not advance feet.
export const createGait = () => ({
  amount: 0, run: 0, forward: 1, side: 0, phase: 0, turn: 0, brake: 0, block: 0, hit: 0,
})

export type Gait = ReturnType<typeof createGait>

export function advanceGait(gait: Gait, dt: number, travel: number, moving: boolean, running: boolean, yawError: number, direction = 0) {
  if (dt <= 0) return
  const stepping = moving && travel > .0001 && travel < 2
  // Only an actual stop can initiate braking, not a gap between movement ticks.
  const braking = !moving && gait.run > .45
  const blend = 1 - Math.exp(-dt * (stepping ? 12 : 17))
  const brakeTarget = braking ? gait.run : 0
  gait.brake += (brakeTarget - gait.brake) * (1 - Math.exp(-dt * (braking ? 25 : 11)))
  gait.forward += (Math.cos(direction) - gait.forward) * blend
  gait.side += ((stepping ? Math.sin(direction) : 0) - gait.side) * blend
  gait.amount += (Number(stepping) - gait.amount) * blend
  gait.run += (Number(stepping && running) - gait.run) * blend
  const bank = stepping ? Math.max(-1, Math.min(1, yawError * 1.65)) : 0
  gait.turn += (bank - gait.turn) * blend
  if (stepping) gait.phase += travel * (2.15 - .36 * gait.run)
}

// Strike peaks early, then eases back to rest. Heavy hits have a longer recovery.
// Catch briefly at peak recoil on a heavy hit without stopping simulation time.
export function impactPulse(age: number, damage: number, blocked: boolean) {
  const duration = blocked ? .19 : damage >= 20 ? .32 : .22
  if (age <= 0 || age >= duration) return 0
  const t = age / duration
  if (t < .25) return Math.sin(t * Math.PI * 2)
  const release = !blocked && damage >= 20 ? .36 : .25
  const recovery = Math.max(0, t - release) / (1 - release)
  return 1 - recovery * recovery * (3 - 2 * recovery)
}

// A raised shield alone doesn't confirm a block. Keep only the latest damage
// at each target so simultaneous penetrating hits can supersede a block.
export function recentBlocks(events: readonly WorldEvent[], now: number) {
  const blocks = new Map<string, number>()
  for (const event of events) {
    if (event.type !== 'damage' || !event.targetId || now - event.timeSeconds > .32 || event.timeSeconds > now) continue
    if (event.blocked) blocks.set(event.targetId, event.timeSeconds)
    else blocks.delete(event.targetId)
  }
  return blocks
}

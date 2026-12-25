import { Vector4 } from 'three'

export const MAX_SAND_TRAIL_POINTS = 48
export const SAND_TRAIL_FADE_IN_SECONDS = 0.09
export const SAND_TRAIL_LIFETIME_SECONDS = 1.0
export const SAND_TRAIL_MIN_STEP_STUDS = 0.55
export const SAND_TRAIL_BREAK_DISTANCE_STUDS = 22

export type SandTrailNode = {
  x: number
  z: number
  bornAt: number
  lifetime: number
  radius: number
  /** Per-node organic strength variance (0.72..1.08) so strokes breathe naturally. */
  weight: number
  /** Whether this node connects continuously as a capsule segment from the previous node. */
  connected: boolean
}

export type SandTrailController = {
  /** Uniform array bound to shader: (x, z, signedStrength, radius).
   * Positive z = connected segment from previous slot; negative z = stroke start (new segment). */
  uniforms: {
    uSandTrail: { value: Vector4[] }
    uSandTrailCount: { value: number }
    /** Tight XZ bounding box (minX, minZ, maxX, maxZ) padded by max trail influence radius for fast shader early-out. */
    uSandTrailBounds: { value: Vector4 }
  }
  pushPoint: (x: number, z: number, nowSeconds: number, radius?: number) => boolean
  endStroke: () => void
  clear: () => void
  /** Updates uniform buffer for `nowSeconds`; returns true while any trail imprint is still alive (including fade-in). */
  syncUniforms: (nowSeconds: number) => boolean
  getNodeCount: () => number
}

/** Smooth asymmetric envelope: soft feather-in (~0.09s) + breezy ~1.0s fade-out. */
export function evaluateSandTrailStrength(ageSeconds: number, lifetimeSeconds = SAND_TRAIL_LIFETIME_SECONDS): number {
  const safeLife = Math.max(SAND_TRAIL_FADE_IN_SECONDS + 0.05, lifetimeSeconds)
  if (ageSeconds < 0 || ageSeconds >= safeLife) return 0
  const fadeIn = Math.min(1, ageSeconds / SAND_TRAIL_FADE_IN_SECONDS)
  const smoothIn = fadeIn * fadeIn * (3 - 2 * fadeIn)
  const tOut = Math.max(0, (ageSeconds - SAND_TRAIL_FADE_IN_SECONDS) / (safeLife - SAND_TRAIL_FADE_IN_SECONDS))
  // Ease out with a gentle concave wind-erasure tail so the mark vanishes lightly.
  const fadeOut = Math.pow(1 - tOut, 1.65)
  return smoothIn * fadeOut
}

export function createSandTrailController(options?: { random?: () => number }): SandTrailController {
  const rand = options?.random ?? Math.random
  const nodes: SandTrailNode[] = []
  let strokeOpen = false
  const slots = Array.from({ length: MAX_SAND_TRAIL_POINTS }, () => new Vector4(0, 0, 0, 0))
  const bounds = new Vector4(1e9, 1e9, -1e9, -1e9)
  const uniforms = {
    uSandTrail: { value: slots },
    uSandTrailCount: { value: 0 },
    uSandTrailBounds: { value: bounds },
  }

  const pushPoint = (x: number, z: number, nowSeconds: number, radius = 1.15) => {
    if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(nowSeconds)) return false
    const safeRadius = Math.max(0.45, radius)
    const minStep = Math.max(SAND_TRAIL_MIN_STEP_STUDS, safeRadius * 0.45)
    const breakDist = Math.max(SAND_TRAIL_BREAK_DISTANCE_STUDS, safeRadius * 11)
    const prev = nodes[nodes.length - 1]
    // Subtle organic variation in width, position, pressure, and fade duration (~0.82s..1.18s).
    const jitterRadius = safeRadius * (0.82 + rand() * 0.36)
    const jitterX = x + (rand() - 0.5) * safeRadius * 0.22
    const jitterZ = z + (rand() - 0.5) * safeRadius * 0.22
    const lifetime = SAND_TRAIL_LIFETIME_SECONDS * (0.82 + rand() * 0.36)
    const weight = 0.76 + rand() * 0.30
    if (prev) {
      const dist = Math.hypot(x - prev.x, z - prev.z)
      if (strokeOpen && dist < minStep) return false
      const connected = strokeOpen && dist <= breakDist
      nodes.push({ x: jitterX, z: jitterZ, bornAt: nowSeconds, lifetime, radius: jitterRadius, weight, connected })
    } else {
      nodes.push({ x: jitterX, z: jitterZ, bornAt: nowSeconds, lifetime, radius: jitterRadius, weight, connected: false })
    }
    strokeOpen = true
    if (nodes.length > MAX_SAND_TRAIL_POINTS) {
      nodes.splice(0, nodes.length - MAX_SAND_TRAIL_POINTS)
      if (nodes[0]) nodes[0].connected = false
    }
    return true
  }

  const endStroke = () => {
    strokeOpen = false
  }

  const clear = () => {
    nodes.length = 0
    strokeOpen = false
    uniforms.uSandTrailCount.value = 0
    bounds.set(1e9, 1e9, -1e9, -1e9)
    for (let i = 0; i < MAX_SAND_TRAIL_POINTS; i += 1) slots[i].set(0, 0, 0, 0)
  }

  const syncUniforms = (nowSeconds: number) => {
    // Prune expired nodes (accounting for per-node random lifetime variance).
    let writeIdx = 0
    let brokePrev = false
    for (let i = 0; i < nodes.length; i += 1) {
      const n = nodes[i]
      if (nowSeconds - n.bornAt >= n.lifetime) {
        brokePrev = true
        continue
      }
      if (brokePrev) {
        n.connected = false
        brokePrev = false
      }
      nodes[writeIdx] = n
      writeIdx += 1
    }
    nodes.length = writeIdx
    if (nodes[0]) nodes[0].connected = false

    let count = 0
    let minX = Infinity
    let minZ = Infinity
    let maxX = -Infinity
    let maxZ = -Infinity
    for (let i = 0; i < nodes.length && count < MAX_SAND_TRAIL_POINTS; i += 1) {
      const n = nodes[i]
      const strength = evaluateSandTrailStrength(nowSeconds - n.bornAt, n.lifetime) * n.weight
      if (strength <= 0.001) continue
      // Encode connection flag in sign of z: positive = capsule from slot[count-1], negative = new stroke start.
      const connected = count > 0 && n.connected
      slots[count].set(n.x, n.z, connected ? strength : -strength, n.radius)
      const pad = n.radius * 1.95
      if (n.x - pad < minX) minX = n.x - pad
      if (n.z - pad < minZ) minZ = n.z - pad
      if (n.x + pad > maxX) maxX = n.x + pad
      if (n.z + pad > maxZ) maxZ = n.z + pad
      count += 1
    }
    uniforms.uSandTrailCount.value = count
    if (count > 0) {
      bounds.set(minX, minZ, maxX, maxZ)
    } else {
      bounds.set(1e9, 1e9, -1e9, -1e9)
    }
    for (let i = count; i < MAX_SAND_TRAIL_POINTS; i += 1) slots[i].set(0, 0, 0, 0)
    // Return true whenever any unexpired node exists (including freshly born fade-in nodes at age 0)
    // so demand-driven rendering always pumps smoothly through fade-in and fade-out, then sleeps at 0.
    return nodes.length > 0
  }

  return {
    uniforms,
    pushPoint,
    endStroke,
    clear,
    syncUniforms,
    getNodeCount: () => nodes.length,
  }
}

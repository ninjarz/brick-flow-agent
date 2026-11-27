import type { PlacedBrick } from '../types/bricks'
import { getBrickBounds } from './planUtils'
import type { ThirdPersonCollider } from './thirdPersonPhysics'

export const CATAPULT_LAUNCH_SPEED = 32
export const CATAPULT_GRAVITY = -24
export const CATAPULT_BLAST_RADIUS = 3.2
export const CATAPULT_COOLDOWN_SECONDS = 0.45

export type CatapultVec3 = { x: number; y: number; z: number }

export type ActiveBoulder = {
  id: number
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  age: number
}

/** Computes initial boulder velocity from camera aim direction, clamped to a satisfying mortar arc. */
export const computeCatapultLaunchVelocity = (
  cameraForward: CatapultVec3,
  speed = CATAPULT_LAUNCH_SPEED,
): CatapultVec3 => {
  const horizLen = Math.hypot(cameraForward.x, cameraForward.z)
  const fx = horizLen > 1e-6 ? cameraForward.x / horizLen : 0
  const fz = horizLen > 1e-6 ? cameraForward.z / horizLen : -1
  const rawPitch = Math.atan2(cameraForward.y, Math.max(1e-4, horizLen))
  // Aiming slightly down still launches in a lobbing arc; aiming up raises the loft to hit tall towers.
  const pitch = Math.max(0.28, Math.min(1.05, rawPitch + 0.48))
  const cosP = Math.cos(pitch)
  const sinP = Math.sin(pitch)
  return {
    x: fx * cosP * speed,
    y: sinP * speed,
    z: fz * cosP * speed,
  }
}

/** Checks whether a 3D point hits any brick in the spatial collider. */
export const doesPointHitCollider = (
  x: number,
  y: number,
  z: number,
  collider: ThirdPersonCollider,
  radius = 0.35,
): boolean => {
  const x0 = Math.floor((x - radius) / collider.cellSize)
  const x1 = Math.floor((x + radius) / collider.cellSize)
  const z0 = Math.floor((z - radius) / collider.cellSize)
  const z1 = Math.floor((z + radius) / collider.cellSize)
  for (let cx = x0; cx <= x1; cx++) {
    for (let cz = z0; cz <= z1; cz++) {
      const bucket = collider.cells.get(`${cx}:${cz}`)
      if (!bucket) continue
      for (let i = 0; i < bucket.length; i++) {
        const box = bucket[i]
        if (y + radius < box.minY || y - radius > box.maxY) continue
        if (x + radius < box.minX || x - radius > box.maxX) continue
        if (z + radius < box.minZ || z - radius > box.maxZ) continue
        const obb = box.obb
        if (!obb) return true
        const dx = x - obb.ox
        const dy = y - obb.oy
        const dz = z - obb.oz
        const lx = dx * obb.ax0 + dy * obb.ax1 + dz * obb.ax2
        const ly = dx * obb.ay0 + dy * obb.ay1 + dz * obb.ay2
        const lz = dx * obb.az0 + dy * obb.az1 + dz * obb.az2
        const clampedX = Math.max(obb.minX, Math.min(lx, obb.maxX))
        const clampedY = Math.max(obb.minY, Math.min(ly, obb.maxY))
        const clampedZ = Math.max(obb.minZ, Math.min(lz, obb.maxZ))
        const ex = lx - clampedX
        const ey = ly - clampedY
        const ez = lz - clampedZ
        if (ex * ex + ey * ey + ez * ez <= radius * radius) return true
      }
    }
  }
  return false
}

/** Samples the parabolic trajectory until it hits a brick, the ground, or maxSteps. */
export const sampleCatapultTrajectory = (
  origin: CatapultVec3,
  velocity: CatapultVec3,
  collider: ThirdPersonCollider,
  maxSteps = 44,
  stepSeconds = 0.06,
): [number, number, number][] => {
  const points: [number, number, number][] = [[origin.x, origin.y, origin.z]]
  let x = origin.x
  let y = origin.y
  let z = origin.z
  let vy = velocity.y
  for (let i = 0; i < maxSteps; i++) {
    x += velocity.x * stepSeconds
    y += vy * stepSeconds + 0.5 * CATAPULT_GRAVITY * stepSeconds * stepSeconds
    z += velocity.z * stepSeconds
    vy += CATAPULT_GRAVITY * stepSeconds
    if (y <= 0) {
      points.push([x, 0.05, z])
      break
    }
    points.push([x, y, z])
    if (i >= 2 && doesPointHitCollider(x, y, z, collider, 0.35)) break
  }
  return points
}

/** Advances a flying boulder with substepping so fast stones never tunnel through thin walls. */
export const stepCatapultBoulder = (
  boulder: ActiveBoulder,
  collider: ThirdPersonCollider,
  deltaSeconds: number,
): { boulder: ActiveBoulder; impact?: CatapultVec3 } => {
  const dt = Math.min(Math.max(deltaSeconds, 0), 0.05)
  const substeps = 4
  const subDt = dt / substeps
  const { vx, vz } = boulder
  let { x, y, z, vy, age } = boulder
  for (let s = 0; s < substeps; s++) {
    x += vx * subDt
    y += vy * subDt + 0.5 * CATAPULT_GRAVITY * subDt * subDt
    z += vz * subDt
    vy += CATAPULT_GRAVITY * subDt
    age += subDt
    if (y <= 0.15) {
      return { boulder: { ...boulder, x, y: 0.15, z, vx, vy, vz, age }, impact: { x, y: 0.15, z } }
    }
    if (age > 0.08 && doesPointHitCollider(x, y, z, collider, 0.42)) {
      return { boulder: { ...boulder, x, y, z, vx, vy, vz, age }, impact: { x, y, z } }
    }
  }
  return { boulder: { ...boulder, x, y, z, vx, vy, vz, age } }
}

/** Returns IDs of all bricks whose bounding box overlaps the spherical blast zone. */
export const getBrickIdsInBlastRadius = (
  bricks: PlacedBrick[],
  impact: CatapultVec3,
  radius = CATAPULT_BLAST_RADIUS,
): Set<string> => {
  const hitIds = new Set<string>()
  const radiusSq = radius * radius
  for (let i = 0; i < bricks.length; i++) {
    const brick = bricks[i]
    const b = getBrickBounds(brick)
    if (!b) continue
    const cx = Math.max(b.minX, Math.min(impact.x, b.maxX))
    const cy = Math.max(b.minY, Math.min(impact.y, b.maxY))
    const cz = Math.max(b.minZ, Math.min(impact.z, b.maxZ))
    const dx = impact.x - cx
    const dy = impact.y - cy
    const dz = impact.z - cz
    if (dx * dx + dy * dy + dz * dz <= radiusSq) {
      hitIds.add(brick.id)
    }
  }
  return hitIds
}

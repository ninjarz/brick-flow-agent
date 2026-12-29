import { Euler } from 'three'
import { getLDrawSceneMatrix } from './ldrawSceneMatrix'
import { brickById, colorHex } from '../data/basicBricks'
import type { PlacedBrick } from '../types/bricks'
import type { WorldProjectileKind } from '../types/world'
import { getBrickRotationMatrix } from './brickOrientation'
import { createBuildGraph, getBrickBounds } from './planUtils'
import type { ThirdPersonCollider } from './thirdPersonPhysics'

export const CATAPULT_LAUNCH_SPEED = 32
export const CATAPULT_GRAVITY = -24
export const CATAPULT_BLAST_RADIUS = 3.2
export const ARCHER_ARROW_SPEED = 24
export const ARCHER_GRAVITY = -20
export const KNIGHT_CLEAVE_RANGE = 2.6
export const KNIGHT_CLEAVE_RADIUS = 1.6

export type CatapultVec3 = { x: number; y: number; z: number }

export type ActiveBoulder = {
  id: number
  kind: WorldProjectileKind
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  age: number
}

export const MAX_STORY_COLLAPSE_PIECES = 96
export const DEBRIS_FALL_SUBLIMATION_DELAY = 1.05
export const DEBRIS_LANDED_SUBLIMATION_DELAY = 0.14
export const DEBRIS_SUBLIMATION_DURATION = 0.85

export type DebrisFragment = {
  id: number
  brickId?: string
  /** Falling original, not an explosion fragment. */
  collapseBrickId?: string
  floorOffset?: number
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  rx: number
  ry: number
  rz: number
  vrx: number
  vry: number
  vrz: number
  sx: number
  sy: number
  sz: number
  color: string
  age: number
  landedAge?: number
  sublimationProgress?: number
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
  gravity = CATAPULT_GRAVITY,
): [number, number, number][] => {
  const points: [number, number, number][] = [[origin.x, origin.y, origin.z]]
  let x = origin.x
  let y = origin.y
  let z = origin.z
  let vy = velocity.y
  for (let i = 0; i < maxSteps; i++) {
    x += velocity.x * stepSeconds
    y += vy * stepSeconds + 0.5 * gravity * stepSeconds * stepSeconds
    z += velocity.z * stepSeconds
    vy += gravity * stepSeconds
    if (y <= 0) {
      points.push([x, 0.05, z])
      break
    }
    points.push([x, y, z])
    if (i >= 2 && doesPointHitCollider(x, y, z, collider, 0.35)) break
  }
  return points
}

/** Advances a flying boulder or arrow with substepping so fast projectiles never tunnel through thin walls. */
export const stepCatapultBoulder = (
  boulder: ActiveBoulder,
  collider: ThirdPersonCollider,
  deltaSeconds: number,
): { boulder: ActiveBoulder; impact?: CatapultVec3 } => {
  const dt = Math.min(Math.max(deltaSeconds, 0), 0.05)
  const substeps = 4
  const subDt = dt / substeps
  const gravity = boulder.kind === 'spell' ? 0 : boulder.kind === 'arrow' ? ARCHER_GRAVITY : CATAPULT_GRAVITY
  const hitRadius = boulder.kind === 'stone' ? 0.42 : 0.25
  const { vx, vz } = boulder
  let { x, y, z, vy, age } = boulder
  for (let s = 0; s < substeps; s++) {
    x += vx * subDt
    y += vy * subDt + 0.5 * gravity * subDt * subDt
    z += vz * subDt
    vy += gravity * subDt
    age += subDt
    if (y <= 0.15) {
      return { boulder: { ...boulder, x, y: 0.15, z, vx, vy, vz, age }, impact: { x, y: 0.15, z } }
    }
    if (age > 0.05 && doesPointHitCollider(x, y, z, collider, hitRadius)) {
      return { boulder: { ...boulder, x, y, z, vx, vy, vz, age }, impact: { x, y, z } }
    }
  }
  return { boulder: { ...boulder, x, y, z, vx, vy, vz, age } }
}

/** Computes initial arrow velocity along camera aim with slight upward loft. */
export const computeArcherArrowVelocity = (
  cameraForward: CatapultVec3,
  speed = ARCHER_ARROW_SPEED,
): CatapultVec3 => {
  const len = Math.hypot(cameraForward.x, cameraForward.y, cameraForward.z)
  if (len < 1e-6) return { x: 0, y: 2, z: -speed }
  return {
    x: (cameraForward.x / len) * speed,
    y: (cameraForward.y / len) * speed + 2.2,
    z: (cameraForward.z / len) * speed,
  }
}

/**
 * Finds all bricks destroyed by an impact: both direct blast hits AND any
 * bricks that lose ground support and collapse as a result (up to maxCollapse).
 */
export const computeDestructionWithCollapse = (
  bricks: PlacedBrick[],
  impact: CatapultVec3,
  blastRadius = CATAPULT_BLAST_RADIUS,
  enableCollapse = true,
): { destroyedIds: Set<string>; collapsedIds: Set<string> } => {
  const directIds = getBrickIdsInBlastRadius(bricks, impact, blastRadius)
  const collapsedIds = new Set<string>()
  if (!enableCollapse || directIds.size === 0) {
    return { destroyedIds: directIds, collapsedIds }
  }
  const remaining = bricks.filter((brick) => !directIds.has(brick.id))
  if (remaining.length === 0) return { destroyedIds: directIds, collapsedIds }

  if (remaining.length <= 500) {
    const graphAfter = createBuildGraph(remaining)
    for (let i = 0; i < remaining.length; i++) {
      const brick = remaining[i]
      if (!graphAfter.groundedIds.has(brick.id)) {
        collapsedIds.add(brick.id)
      }
    }
  } else {
    // On large models (e.g. Hogwarts with thousands of bricks), scope collapse
    // analysis to a local neighborhood around the blast so impact stays < 2ms.
    const localRadius = blastRadius + 5.5
    const localRadiusSq = localRadius * localRadius
    const anchorRadius = localRadius + 2.5
    const anchorRadiusSq = anchorRadius * anchorRadius
    const localBricks: PlacedBrick[] = []
    const outerBoundaryBounds: Array<NonNullable<ReturnType<typeof getBrickBounds>>> = []
    for (let i = 0; i < remaining.length; i++) {
      const brick = remaining[i]
      const b = getBrickBounds(brick)
      if (!b) continue
      const cx = (b.minX + b.maxX) * 0.5
      const cz = (b.minZ + b.maxZ) * 0.5
      const dSq = (cx - impact.x) ** 2 + (cz - impact.z) ** 2
      if (dSq <= localRadiusSq && b.maxY >= impact.y - 2) {
        localBricks.push(brick)
      } else if (dSq <= anchorRadiusSq) {
        outerBoundaryBounds.push(b)
      }
    }
    if (localBricks.length > 0 && localBricks.length <= 320) {
      const localGraph = createBuildGraph(localBricks)
      const supported = new Set<string>(localGraph.groundedIds)
      // Any local brick touching the intact outer structure stays anchored
      const queue: string[] = [...supported]
      for (const brick of localBricks) {
        if (supported.has(brick.id)) continue
        const b = getBrickBounds(brick)
        if (!b) continue
        const touchesOuter = outerBoundaryBounds.some((ob) => (
          b.minX <= ob.maxX + 0.08 && b.maxX >= ob.minX - 0.08
          && b.minY <= ob.maxY + 0.08 && b.maxY >= ob.minY - 0.08
          && b.minZ <= ob.maxZ + 0.08 && b.maxZ >= ob.minZ - 0.08
        ))
        if (touchesOuter) {
          supported.add(brick.id)
          queue.push(brick.id)
        }
      }
      while (queue.length > 0) {
        const current = queue.pop()!
        const neighbors = localGraph.attachmentEdges.get(current)
        if (!neighbors) continue
        for (const neighbor of neighbors) {
          if (!supported.has(neighbor)) {
            supported.add(neighbor)
            queue.push(neighbor)
          }
        }
      }
      for (const brick of localBricks) {
        if (!supported.has(brick.id)) collapsedIds.add(brick.id)
      }
    }
  }
  const destroyedIds = new Set(directIds)
  for (const id of collapsedIds) destroyedIds.add(id)
  return { destroyedIds, collapsedIds }
}

/** Spawns up to maxFragments tumbling colored 3D brick debris pieces from destroyed bricks. */
export const spawnDebrisFromBricks = (
  bricks: PlacedBrick[],
  destroyedIds: Set<string>,
  impact: CatapultVec3,
  nextId: () => number,
  maxFragments = 48,
  motion: 'blast' | 'support-loss' = 'blast',
): DebrisFragment[] => {
  const candidates: PlacedBrick[] = []
  for (let i = 0; i < bricks.length; i++) {
    if (destroyedIds.has(bricks[i].id)) candidates.push(bricks[i])
  }
  if (candidates.length === 0) return []
  const stride = Math.max(1, Math.ceil(candidates.length / maxFragments))
  const fragments: DebrisFragment[] = []
  for (let i = 0; i < candidates.length && fragments.length < maxFragments; i += stride) {
    const brick = candidates[i]
    const b = getBrickBounds(brick)
    if (!b) continue
    const cx = (b.minX + b.maxX) * 0.5
    const cy = (b.minY + b.maxY) * 0.5
    const cz = (b.minZ + b.maxZ) * 0.5
    if (motion === 'support-loss') {
      const definition = brickById.get(brick.brickId)!
      const matrix = getLDrawSceneMatrix(definition, brick)
      const rotation = new Euler().setFromRotationMatrix(matrix)
      const [x, y, z] = matrix.elements.slice(12, 15)
      const fp = definition.footprint
      fragments.push({
        id: nextId(), collapseBrickId: brick.id, brickId: brick.brickId, x, y, z,
        // The support disappeared: pieces start at rest vertically. The same
        // gravity, floor contact and dissolve below do the rest, without a blast.
        vx: Math.sin(i * 2.4) * .32, vy: 0, vz: Math.cos(i * 2.4) * .32,
        rx: rotation.x, ry: rotation.y, rz: rotation.z,
        vrx: Math.sin(i + .3) * .45, vry: Math.cos(i) * .3, vrz: Math.cos(i + .7) * .45,
        sx: fp.widthStuds, sy: fp.heightStuds, sz: fp.depthStuds,
        floorOffset: Math.max(0, y - b.minY), color: colorHex[brick.color] ?? '#94a3b8', age: 0,
      })
      continue
    }
    const dx = cx - impact.x
    const dy = cy - impact.y
    const dz = cz - impact.z
    const dist = Math.max(0.4, Math.hypot(dx, dy, dz))
    const blastSpeed = Math.min(18, 9.5 / Math.sqrt(dist) + Math.random() * 5)
    const initialEuler = new Euler().setFromRotationMatrix(getBrickRotationMatrix(brick.pose))
    fragments.push({
      id: nextId(),
      brickId: brick.brickId,
      x: cx,
      y: Math.max(0.2, cy),
      z: cz,
      vx: (dx / dist) * blastSpeed + (Math.random() - 0.5) * 4,
      vy: Math.max(3.5, (dy / dist) * blastSpeed * 0.7 + 4 + Math.random() * 5),
      vz: (dz / dist) * blastSpeed + (Math.random() - 0.5) * 4,
      rx: initialEuler.x,
      ry: initialEuler.y,
      rz: initialEuler.z,
      vrx: (Math.random() - 0.5) * 10,
      vry: (Math.random() - 0.5) * 10,
      vrz: (Math.random() - 0.5) * 10,
      sx: Math.min(2.2, Math.max(0.35, b.maxX - b.minX)),
      sy: Math.min(1.4, Math.max(0.28, b.maxY - b.minY)),
      sz: Math.min(2.2, Math.max(0.35, b.maxZ - b.minZ)),
      color: colorHex[brick.color] ?? '#94a3b8',
      age: 0,
    })
  }
  return fragments
}

/** Advances tumbling brick debris with gravity, floor bounce, and grainy mist sublimation. */
export const stepDebrisFragments = (
  fragments: DebrisFragment[],
  deltaSeconds: number,
  maxAge = 3.2,
): DebrisFragment[] => {
  const dt = Math.min(Math.max(deltaSeconds, 0), 0.05)
  const next: DebrisFragment[] = []
  for (let i = 0; i < fragments.length; i++) {
    const f = fragments[i]
    const age = f.age + dt
    if (age >= maxAge) continue

    let landedAge = f.landedAge
    let sublimationProgress = f.sublimationProgress ?? 0
    const isSublimating =
      sublimationProgress > 0
      || (landedAge !== undefined && landedAge >= DEBRIS_LANDED_SUBLIMATION_DELAY)
      || age >= DEBRIS_FALL_SUBLIMATION_DELAY

    let vx = f.vx
    let vy = f.vy
    let vz = f.vz
    let vrx = f.vrx
    let vry = f.vry
    let vrz = f.vrz
    let x = f.x
    let y = f.y
    let z = f.z
    const floorY = f.floorOffset ?? f.sy * 0.5

    if (isSublimating) {
      sublimationProgress += dt / DEBRIS_SUBLIMATION_DURATION
      if (sublimationProgress >= 1) continue
      // Gentle upward sublimation lift into grainy mist
      const liftTarget = 1.25 + sublimationProgress * 1.1
      vy = vy + (liftTarget - vy) * Math.min(1, dt * 6.5)
      vx *= Math.pow(0.18, dt)
      vz *= Math.pow(0.18, dt)
      vrx *= Math.pow(0.25, dt)
      vry *= Math.pow(0.25, dt)
      vrz *= Math.pow(0.25, dt)
      x += vx * dt
      y = Math.max(floorY, y + vy * dt)
      z += vz * dt
    } else {
      vy += CATAPULT_GRAVITY * dt
      x += vx * dt
      y += vy * dt
      z += vz * dt
      if (y <= floorY) {
        y = floorY
        landedAge = (landedAge ?? 0) + dt
        if (Math.abs(vy) > 1.8) {
          vy = -vy * 0.34
          vx *= 0.65
          vz *= 0.65
          vrx *= 0.6
          vry *= 0.6
          vrz *= 0.6
        } else {
          vy = 0
          vx *= 0.78
          vz *= 0.78
          vrx *= 0.45
          vry *= 0.45
          vrz *= 0.45
        }
      } else if (landedAge !== undefined) {
        landedAge += dt
      }
    }

    next.push({
      ...f,
      x,
      y,
      z,
      vx,
      vy,
      vz,
      rx: f.rx + vrx * dt,
      ry: f.ry + vry * dt,
      rz: f.rz + vrz * dt,
      vrx,
      vry,
      vrz,
      age,
      landedAge,
      sublimationProgress,
    })
  }
  return next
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

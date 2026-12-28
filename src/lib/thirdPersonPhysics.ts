import type { WorldEntity, WorldVoyage } from '../types/world'
import { getWorldEntityCollisionRadius } from './worldEntityCollision'
import { getVoyageFrameParts, getWorldVoyageOffset } from './worldVoyage'
import { brickById } from '../data/basicBricks'
import type { PlacedBrick } from '../types/bricks'
import { getBrickLocalBounds } from './ldrawBounds'
import { getLDrawSceneMatrix } from './ldrawSceneMatrix'
import { getWorldBrickBodyBounds } from './worldObstacleIndex'
import { worldWalkingStepStuds } from './worldCoordinates'
import { THIRD_PERSON_RADIUS } from './worldPlayerDimensions'

export type ThirdPersonObb = {
  ox: number; oy: number; oz: number
  ax0: number; ax1: number; ax2: number
  ay0: number; ay1: number; ay2: number
  az0: number; az1: number; az2: number
  minX: number; maxX: number
  minY: number; maxY: number
  minZ: number; maxZ: number
}

export type ThirdPersonBox = {
  brickId?: string
  minX: number
  maxX: number
  minY: number
  maxY: number
  minZ: number
  maxZ: number
  obb?: ThirdPersonObb
}

export type ThirdPersonCollider = {
  cellSize: number
  cells: Map<string, ThirdPersonBox[]>
  entriesByBrickId?: Map<string, { box: ThirdPersonBox; keys: string[]; brick: PlacedBrick }>
}

export type ThirdPersonState = {
  x: number
  y: number
  z: number
  vy: number
  rotationRadians: number
  grounded: boolean
  moving: boolean
}

export type ThirdPersonInput = {
  forward: boolean
  backward: boolean
  left: boolean
  right: boolean
  jump: boolean
  speedScale?: number
  sprint: boolean
  cameraForwardX: number
  cameraForwardZ: number
}

export const THIRD_PERSON_WALK_SPEED = 7.5
export const THIRD_PERSON_SPRINT_SPEED = 11.5
export const THIRD_PERSON_JUMP_VELOCITY = 10.2
export const THIRD_PERSON_GRAVITY = -26
export const THIRD_PERSON_STEP_UP_HEIGHT = worldWalkingStepStuds
export { THIRD_PERSON_RADIUS }

const COLLIDER_CELL_SIZE = 4
const EPS = 1e-4

const buildBrickObb = (brick: PlacedBrick): ThirdPersonObb | undefined => {
  if (!brick.pose.orientationMatrix) return undefined
  const definition = brickById.get(brick.brickId)
  if (!definition) return undefined
  const local = getBrickLocalBounds(definition)
  const matrix = getLDrawSceneMatrix(definition, brick)
  const e = matrix.elements
  const halfW = definition.footprint.widthStuds / 2
  const halfH = definition.footprint.heightStuds / 2
  const halfD = definition.footprint.depthStuds / 2
  return {
    ox: e[12], oy: e[13], oz: e[14],
    ax0: e[0], ax1: e[1], ax2: e[2],
    ay0: e[4], ay1: e[5], ay2: e[6],
    az0: e[8], az1: e[9], az2: e[10],
    minX: local.minX - halfW, maxX: local.maxX - halfW,
    minY: local.minY - halfH, maxY: local.maxY - halfH,
    minZ: local.minZ - halfD, maxZ: local.maxZ - halfD,
  }
}

const doesCircleOverlapBox = (box: ThirdPersonBox, x: number, z: number, radius: number) => {
  if (box.maxX <= x - radius + EPS || box.minX >= x + radius - EPS
    || box.maxZ <= z - radius + EPS || box.minZ >= z + radius - EPS) {
    return false
  }
  const obb = box.obb
  if (!obb) {
    const cx = Math.max(box.minX, Math.min(x, box.maxX))
    const cz = Math.max(box.minZ, Math.min(z, box.maxZ))
    const dx = x - cx
    const dz = z - cz
    return dx * dx + dz * dz < (radius - EPS) * (radius - EPS)
  }
  // Project character XZ center (at brick mid-height) into brick's tight local OBB frame
  const midY = (box.minY + box.maxY) * 0.5
  const dx = x - obb.ox
  const dy = midY - obb.oy
  const dz = z - obb.oz
  const lx = dx * obb.ax0 + dy * obb.ax1 + dz * obb.ax2
  const ly = dx * obb.ay0 + dy * obb.ay1 + dz * obb.ay2
  const lz = dx * obb.az0 + dy * obb.az1 + dz * obb.az2
  const cx = Math.max(obb.minX, Math.min(lx, obb.maxX))
  const cy = Math.max(obb.minY, Math.min(ly, obb.maxY))
  const cz = Math.max(obb.minZ, Math.min(lz, obb.maxZ))
  const ex = lx - cx
  const ey = ly - cy
  const ez = lz - cz
  return ex * ex + ey * ey + ez * ez < (radius - EPS) * (radius - EPS)
}

const insertBrickIntoCollider = (
  cells: Map<string, ThirdPersonBox[]>,
  entriesByBrickId: Map<string, { box: ThirdPersonBox; keys: string[]; brick: PlacedBrick }>,
  brick: PlacedBrick,
) => {
  const b = getWorldBrickBodyBounds(brick)
  if (!b) return
  const obb = buildBrickObb(brick)
  const entry: ThirdPersonBox = obb ? { brickId: brick.id, ...b, obb } : { brickId: brick.id, ...b }
  const x0 = Math.floor(b.minX / COLLIDER_CELL_SIZE)
  const x1 = Math.floor(b.maxX / COLLIDER_CELL_SIZE)
  const z0 = Math.floor(b.minZ / COLLIDER_CELL_SIZE)
  const z1 = Math.floor(b.maxZ / COLLIDER_CELL_SIZE)
  const keys: string[] = []
  for (let cx = x0; cx <= x1; cx++) {
    for (let cz = z0; cz <= z1; cz++) {
      const key = `${cx}:${cz}`
      keys.push(key)
      let bucket = cells.get(key)
      if (!bucket) { bucket = []; cells.set(key, bucket) }
      bucket.push(entry)
    }
  }
  entriesByBrickId.set(brick.id, { box: entry, keys, brick })
}

const removeBrickFromCollider = (
  cells: Map<string, ThirdPersonBox[]>,
  entriesByBrickId: Map<string, { box: ThirdPersonBox; keys: string[]; brick: PlacedBrick }>,
  brickId: string,
) => {
  const existing = entriesByBrickId.get(brickId)
  if (!existing) return
  for (let i = 0; i < existing.keys.length; i++) {
    const bucket = cells.get(existing.keys[i])
    if (!bucket) continue
    const idx = bucket.indexOf(existing.box)
    if (idx >= 0) bucket.splice(idx, 1)
  }
  entriesByBrickId.delete(brickId)
}

const shipColliderBase = new WeakMap<ThirdPersonCollider, PlacedBrick[]>()

/** Builds a fast 2D spatial hash of brick bounds (with exact OBBs for angled bricks) for 60 FPS collision. */
export const createThirdPersonCollider = (bricks: PlacedBrick[]): ThirdPersonCollider => {
  const cells = new Map<string, ThirdPersonBox[]>()
  const entriesByBrickId = new Map<string, { box: ThirdPersonBox; keys: string[]; brick: PlacedBrick }>()
  for (let i = 0; i < bricks.length; i++) {
    insertBrickIntoCollider(cells, entriesByBrickId, bricks[i])
  }
  const collider = { cellSize: COLLIDER_CELL_SIZE, cells, entriesByBrickId }
  const frame = getVoyageFrameParts(bricks)
  if (frame) shipColliderBase.set(collider, frame.stationary)
  return collider
}

/** Incrementally updates an existing collider in O(Δ) when bricks are broken or placed during combat. */
export const syncThirdPersonCollider = (
  collider: ThirdPersonCollider | undefined,
  bricks: PlacedBrick[],
): ThirdPersonCollider => {
  if (!collider?.entriesByBrickId) return createThirdPersonCollider(bricks)
  const entries = collider.entriesByBrickId
  const frame = getVoyageFrameParts(bricks)
  // Once partitioned, the only possible changes in this frame are the
  // ship's bricks. A plan edit always invalidates the shared base.
  if (frame && shipColliderBase.get(collider) === frame.stationary) {
    for (const brick of frame.moving) {
      if (entries.get(brick.id)?.brick === brick) continue
      removeBrickFromCollider(collider.cells, entries, brick.id)
      insertBrickIntoCollider(collider.cells, entries, brick)
    }
    return collider
  }
  if (frame) shipColliderBase.set(collider, frame.stationary)
  else shipColliderBase.delete(collider)
  const currentIds = new Set<string>()
  for (let i = 0; i < bricks.length; i++) {
    const brick = bricks[i]
    currentIds.add(brick.id)
    const prev = entries.get(brick.id)
    if (!prev) {
      insertBrickIntoCollider(collider.cells, entries, brick)
    } else if (prev.brick !== brick) {
      removeBrickFromCollider(collider.cells, entries, brick.id)
      insertBrickIntoCollider(collider.cells, entries, brick)
    }
  }
  for (const existingId of entries.keys()) {
    if (!currentIds.has(existingId)) {
      removeBrickFromCollider(collider.cells, entries, existingId)
    }
  }
  return collider
}

const queryNearbyBoxes = (
  collider: ThirdPersonCollider,
  x: number,
  z: number,
  radius: number,
  out: ThirdPersonBox[],
) => {
  out.length = 0
  const seen = new Set<ThirdPersonBox>()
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
        if (seen.has(box)) continue
        if (doesCircleOverlapBox(box, x, z, radius)) {
          seen.add(box)
          out.push(box)
        }
      }
    }
  }
}

const resolveHorizontalTarget = (
  collider: ThirdPersonCollider,
  x: number,
  y: number,
  z: number,
  radius: number,
  height: number,
  stepUpHeight: number,
  scratch: ThirdPersonBox[],
): { blocked: boolean; stepY: number } => {
  queryNearbyBoxes(collider, x, z, radius, scratch)
  let stepY = y
  // Find highest step-able surface within stepUpHeight
  for (let i = 0; i < scratch.length; i++) {
    const box = scratch[i]
    if (box.maxY > y + EPS && box.maxY <= y + stepUpHeight + EPS && box.minY < y + height - EPS) {
      if (box.maxY > stepY) stepY = box.maxY
    }
  }
  // Check whether any solid brick obstructs the body at stepY
  for (let i = 0; i < scratch.length; i++) {
    const box = scratch[i]
    if (box.maxY > stepY + 0.08 && box.minY < stepY + height - 0.08) {
      return { blocked: true, stepY: y }
    }
  }
  return { blocked: false, stepY }
}

/**
 * The controller owns a pose at render rate. Between worker snapshots it
 * may be ahead of the simulated actor, so carry that pose by the ship's
 * delta instead of overwriting the player's latest local input.
 */
export function rideVoyageFrame(
  state: ThirdPersonState,
  actor: WorldEntity,
  voyage?: WorldVoyage,
  previous?: WorldVoyage,
): ThirdPersonState {
  if (!voyage || !voyage.passengerIds.includes(actor.id)) return state
  if (voyage.walking || previous?.walking || voyage.phase === 'boarding' || previous?.phase === 'boarding') {
    return { ...state, ...actor.transform, grounded: true, vy: 0, moving: actor.behaviorState === 'moving' }
  }
  if (previous?.phase !== 'sailing' || previous === voyage) return state
  const from = getWorldVoyageOffset(previous)
  const to = getWorldVoyageOffset(voyage)
  return { ...state, x: state.x + (to.x - from.x), z: state.z + (to.z - from.z) }
}

/**
 * Close the gangways at sea. Reserve space for the story capsule here:
 * the smaller first-person capsule alone could wedge a sailor against a
 * rail where the first scripted step ashore would never pass collision.
 */
export function confineToVoyageDeck(state: ThirdPersonState, voyage: WorldVoyage, actor: WorldEntity) {
  const { deck } = voyage
  const { x, z } = getWorldVoyageOffset(voyage)
  const margin = Math.max(getWorldEntityCollisionRadius(actor), 0.5)
  return {
    ...state,
    x: Math.max(deck.minX + x + margin, Math.min(deck.maxX + x - margin, state.x)),
    z: Math.max(deck.minZ + z + margin, Math.min(deck.maxZ + z - margin, state.z)),
  }
}

const normalizeAngleDelta = (delta: number) => Math.atan2(Math.sin(delta), Math.cos(delta))

export const advanceFirstPersonEyeBaseY = (
  displayedY: number,
  previous: ThirdPersonState,
  next: ThirdPersonState,
  deltaSeconds: number,
) => {
  const rise = next.y - previous.y
  if (!previous.grounded || !next.grounded || rise < -EPS || rise > THIRD_PERSON_STEP_UP_HEIGHT + EPS) return next.y
  const remaining = next.y - displayedY
  if (remaining <= 0.005) return next.y
  return displayedY + remaining * -Math.expm1(-24 * Math.max(0, deltaSeconds))
}

/**
 * Advances Minecraft-style 3rd-person character physics by one frame:
 * camera-relative WASD movement, wall sliding, stair step-up, Space jumping,
 * gravity, ceiling bonk, and landing on bricks or the floor.
 */
export const stepThirdPersonPhysics = (
  state: ThirdPersonState,
  input: ThirdPersonInput,
  collider: ThirdPersonCollider,
  deltaSeconds: number,
  characterHeight = 2.0,
  radius = THIRD_PERSON_RADIUS,
): ThirdPersonState => {
  const dt = Math.min(Math.max(deltaSeconds, 0), 0.05)
  const scratch: ThirdPersonBox[] = []

  // Camera-relative horizontal basis
  const fwdLen = Math.hypot(input.cameraForwardX, input.cameraForwardZ)
  const fx = fwdLen > 1e-6 ? input.cameraForwardX / fwdLen : 0
  const fz = fwdLen > 1e-6 ? input.cameraForwardZ / fwdLen : -1
  // Right = forward x up = (-fz, fx) in Three.js right-handed Y-up? Wait:
  // forward = (fx, 0, fz), up = (0, 1, 0) -> forward x up = (-fz, 0, fx)
  const rx = -fz
  const rz = fx

  let moveX = 0
  let moveZ = 0
  if (input.forward) { moveX += fx; moveZ += fz }
  if (input.backward) { moveX -= fx; moveZ -= fz }
  if (input.right) { moveX += rx; moveZ += rz }
  if (input.left) { moveX -= rx; moveZ -= rz }

  const moveLen = Math.hypot(moveX, moveZ)
  const moving = moveLen > 1e-4
  let x = state.x
  let y = state.y
  let z = state.z
  let vy = state.vy
  let grounded = state.grounded
  let rotationRadians = state.rotationRadians

  if (moving) {
    moveX /= moveLen
    moveZ /= moveLen
    const speed = (input.sprint ? THIRD_PERSON_SPRINT_SPEED : THIRD_PERSON_WALK_SPEED) * (input.speedScale ?? 1)
    const dx = moveX * speed * dt
    const dz = moveZ * speed * dt

    const allowedStep = grounded ? THIRD_PERSON_STEP_UP_HEIGHT : 0.15
    const tryX = resolveHorizontalTarget(collider, x + dx, y, z, radius, characterHeight, allowedStep, scratch)
    if (!tryX.blocked) {
      x += dx
      if (grounded && tryX.stepY > y) y = tryX.stepY
    }
    const tryZ = resolveHorizontalTarget(collider, x, y, z + dz, radius, characterHeight, allowedStep, scratch)
    if (!tryZ.blocked) {
      z += dz
      if (grounded && tryZ.stepY > y) y = tryZ.stepY
    }

    const desiredRotation = Math.atan2(moveX, moveZ)
    const turnAlpha = 1 - Math.exp(-dt * 16)
    rotationRadians += normalizeAngleDelta(desiredRotation - rotationRadians) * turnAlpha
  }

  // Jump when grounded
  if (input.jump && grounded) {
    vy = THIRD_PERSON_JUMP_VELOCITY
    grounded = false
  }

  // Gravity & vertical collision
  const prevY = y
  vy += THIRD_PERSON_GRAVITY * dt
  y += vy * dt

  queryNearbyBoxes(collider, x, z, radius, scratch)

  // Ceiling collision while rising
  if (vy > 0) {
    for (let i = 0; i < scratch.length; i++) {
      const box = scratch[i]
      if (box.minY >= prevY + characterHeight - 0.15 && box.minY < y + characterHeight) {
        y = box.minY - characterHeight
        vy = 0
      }
    }
  }

  // Floor / brick-top landing
  let floorY = 0
  for (let i = 0; i < scratch.length; i++) {
    const box = scratch[i]
    if (box.maxY <= prevY + 0.18 && box.maxY > floorY) {
      floorY = box.maxY
    }
  }
  if (y <= floorY + EPS) {
    y = floorY
    vy = 0
    grounded = true
  } else {
    grounded = false
  }

  return { x, y, z, vy, rotationRadians, grounded, moving }
}

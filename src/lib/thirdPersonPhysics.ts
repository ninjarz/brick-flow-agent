import type { PlacedBrick } from '../types/bricks'
import { getBrickBounds } from './planUtils'

export type ThirdPersonBox = {
  minX: number
  maxX: number
  minY: number
  maxY: number
  minZ: number
  maxZ: number
}

export type ThirdPersonCollider = {
  cellSize: number
  cells: Map<string, ThirdPersonBox[]>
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
  sprint: boolean
  cameraForwardX: number
  cameraForwardZ: number
}

export const THIRD_PERSON_WALK_SPEED = 7.5
export const THIRD_PERSON_SPRINT_SPEED = 11.5
export const THIRD_PERSON_JUMP_VELOCITY = 10.2
export const THIRD_PERSON_GRAVITY = -26
export const THIRD_PERSON_STEP_UP_HEIGHT = 0.85
export const THIRD_PERSON_RADIUS = 0.42

const COLLIDER_CELL_SIZE = 4
const EPS = 1e-4

/** Builds a fast 2D spatial hash of brick world bounds for 60 FPS character collision. */
export const createThirdPersonCollider = (bricks: PlacedBrick[]): ThirdPersonCollider => {
  const cells = new Map<string, ThirdPersonBox[]>()
  for (let i = 0; i < bricks.length; i++) {
    const b = getBrickBounds(bricks[i])
    if (!b) continue
    const x0 = Math.floor(b.minX / COLLIDER_CELL_SIZE)
    const x1 = Math.floor(b.maxX / COLLIDER_CELL_SIZE)
    const z0 = Math.floor(b.minZ / COLLIDER_CELL_SIZE)
    const z1 = Math.floor(b.maxZ / COLLIDER_CELL_SIZE)
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const key = `${cx}:${cz}`
        let bucket = cells.get(key)
        if (!bucket) { bucket = []; cells.set(key, bucket) }
        bucket.push(b)
      }
    }
  }
  return { cellSize: COLLIDER_CELL_SIZE, cells }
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
        if (box.maxX > x - radius + EPS && box.minX < x + radius - EPS
          && box.maxZ > z - radius + EPS && box.minZ < z + radius - EPS) {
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

const normalizeAngleDelta = (delta: number) => Math.atan2(Math.sin(delta), Math.cos(delta))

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
    const speed = input.sprint ? THIRD_PERSON_SPRINT_SPEED : THIRD_PERSON_WALK_SPEED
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

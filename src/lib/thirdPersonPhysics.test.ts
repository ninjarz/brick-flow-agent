import { describe, expect, it } from 'vitest'
import { makeBrick } from './planUtils'
import { loadLDrawGeneratedVisual } from './ldrawGeneratedVisualLoader'
import {
  THIRD_PERSON_JUMP_VELOCITY,
  advanceFirstPersonEyeBaseY,
  createThirdPersonCollider,
  stepThirdPersonPhysics,
  type ThirdPersonInput,
  type ThirdPersonState,
} from './thirdPersonPhysics'

const idleInput: ThirdPersonInput = {
  forward: false,
  backward: false,
  left: false,
  right: false,
  jump: false,
  sprint: false,
  cameraForwardX: 0,
  cameraForwardZ: -1,
}

const createGroundedState = (x = 0, y = 0, z = 0): ThirdPersonState => ({
  x,
  y,
  z,
  vy: 0,
  rotationRadians: 0,
  grounded: true,
  moving: false,
})

describe('thirdPersonPhysics', () => {
  it('keeps a controlled archer on a raised deck after stud geometry loads', async () => {
    await loadLDrawGeneratedVisual(['3001'])
    const collider = createThirdPersonCollider([makeBrick('brick-2x4', 'gray', 0, 10.8, 0)])
    let state = createGroundedState(2, 12, 1)
    for (let frame = 0; frame < 70; frame += 1) {
      state = stepThirdPersonPhysics(state, idleInput, collider, 1 / 60)
    }
    expect(state.grounded).toBe(true)
    expect(state.y).toBeCloseTo(12)
  })

  it('moves forward relative to camera direction and faces the movement heading', () => {
    const collider = createThirdPersonCollider([])
    const next = stepThirdPersonPhysics(
      createGroundedState(0, 0, 0),
      { ...idleInput, forward: true, cameraForwardX: 0, cameraForwardZ: -1 },
      collider,
      0.05,
    )
    expect(next.z).toBeLessThan(0)
    expect(next.x).toBeCloseTo(0)
    expect(next.moving).toBe(true)
    expect(next.grounded).toBe(true)
  })

  it('jumps on Space, rises against gravity, and lands cleanly back on the ground', () => {
    const collider = createThirdPersonCollider([])
    let state = stepThirdPersonPhysics(
      createGroundedState(0, 0, 0),
      { ...idleInput, jump: true },
      collider,
      0.016,
    )
    expect(state.grounded).toBe(false)
    expect(state.vy).toBeLessThan(THIRD_PERSON_JUMP_VELOCITY)
    expect(state.y).toBeGreaterThan(0)

    let peakY = state.y
    for (let i = 0; i < 80; i++) {
      state = stepThirdPersonPhysics(state, idleInput, collider, 0.016)
      peakY = Math.max(peakY, state.y)
    }
    expect(peakY).toBeGreaterThan(1.5)
    expect(state.y).toBe(0)
    expect(state.grounded).toBe(true)
  })

  it('steps up onto plates and single bricks and is blocked by tall brick walls', () => {
    const lowPlate = makeBrick('plate-2x2', 'gray', -1, 0, -3)
    const plateCollider = createThirdPersonCollider([lowPlate])
    let state = createGroundedState(0, 0, -0.5)
    for (let i = 0; i < 7; i++) {
      state = stepThirdPersonPhysics(state, { ...idleInput, forward: true }, plateCollider, 0.03)
    }
    expect(state.y).toBeGreaterThanOrEqual(0.39)

    // Tall wall at z = -2 (2 bricks tall = 2.4 studs > stepUpHeight)
    const wallBottom = makeBrick('brick-2x4', 'gray', -2, 0, -3)
    const wallTop = makeBrick('brick-2x4', 'gray', -2, 1.2, -3)
    const oneBrickCollider = createThirdPersonCollider([wallBottom])
    let stepState = createGroundedState(0, 0, 0)
    for (let i = 0; i < 10; i++) {
      stepState = stepThirdPersonPhysics(stepState, { ...idleInput, forward: true }, oneBrickCollider, 0.03)
    }
    expect(stepState.y).toBeCloseTo(1.2)
    const wallCollider = createThirdPersonCollider([wallBottom, wallTop])
    let wallState = createGroundedState(0, 0, 0)
    for (let i = 0; i < 20; i++) {
      wallState = stepThirdPersonPhysics(wallState, { ...idleInput, forward: true }, wallCollider, 0.03)
    }
    // Blocked before penetrating the wall at z = -1
    expect(wallState.z).toBeGreaterThan(-1.5)
  })

  it('smooths successive stair rises without bobbing and settles after releasing movement', () => {
    const staircase = [0, 1, 2].flatMap(tread =>
      Array.from({ length: tread + 1 }, (_, course) => makeBrick('brick-2x4', 'gray', -2, course * 1.2, -3 - tread * 2)))
    const collider = createThirdPersonCollider(staircase)
    let state = createGroundedState(0, 0, 0)
    let eyeY = 0
    let intermediateFrames = 0
    for (let frame = 0; frame < 48; frame += 1) {
      const next = stepThirdPersonPhysics(state, { ...idleInput, forward: true }, collider, 1 / 60)
      const nextEyeY = advanceFirstPersonEyeBaseY(eyeY, state, next, 1 / 60)
      expect(next.grounded).toBe(true)
      expect(next.y).toBeGreaterThanOrEqual(state.y)
      expect(nextEyeY).toBeGreaterThanOrEqual(eyeY)
      expect(nextEyeY - eyeY).toBeLessThan(0.5)
      if (nextEyeY < next.y - 0.005) intermediateFrames += 1
      eyeY = nextEyeY
      state = next
    }
    expect(state.y).toBeCloseTo(3.6)
    expect(intermediateFrames).toBeGreaterThan(3)
    for (let frame = 0; frame < 30; frame += 1) {
      const next = stepThirdPersonPhysics(state, idleInput, collider, 1 / 60)
      eyeY = advanceFirstPersonEyeBaseY(eyeY, state, next, 1 / 60)
      state = next
    }
    expect(eyeY).toBe(state.y)
    const jump = stepThirdPersonPhysics(state, { ...idleInput, jump: true }, collider, 1 / 60)
    expect(advanceFirstPersonEyeBaseY(eyeY, state, jump, 1 / 60)).toBe(jump.y)
  })

  it('uses tight OBBs for angled walls so empty AABB corners do not create invisible walls', () => {
    // 1x8 brick rotated 45 degrees around Y: its AABB corner sticks out ~2.8 studs into empty space
    const c = Math.SQRT1_2
    const angledWall = {
      ...makeBrick('brick-1x8', 'gray', 0, 0, 0),
      pose: {
        xStud: 0,
        yStud: 0,
        zStud: 0,
        rotationQuarterTurns: 0 as const,
        orientationMatrix: [c, 0, c, 0, 1, 0, -c, 0, c] as [number, number, number, number, number, number, number, number, number],
      },
    }
    const collider = createThirdPersonCollider([angledWall])
    // Start in the empty AABB corner at (3.2, 0, 3.2) and walk toward (3.2, 0, 1.5) — should move freely!
    let state = createGroundedState(3.2, 0, 3.2)
    for (let i = 0; i < 6; i++) {
      state = stepThirdPersonPhysics(state, { ...idleInput, forward: true }, collider, 0.03)
    }
    expect(state.z).toBeLessThan(2.2)
  })
})

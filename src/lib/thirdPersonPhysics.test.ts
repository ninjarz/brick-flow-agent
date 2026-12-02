import { describe, expect, it } from 'vitest'
import { makeBrick } from './planUtils'
import { loadLDrawGeneratedVisual } from './ldrawGeneratedVisualLoader'
import {
  THIRD_PERSON_JUMP_VELOCITY,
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

  it('steps up onto low plates and is blocked by tall brick walls', () => {
    // Low plate at z = -2 (height 0.4 <= stepUpHeight 0.85)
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
    const wallCollider = createThirdPersonCollider([wallBottom, wallTop])
    let wallState = createGroundedState(0, 0, 0)
    for (let i = 0; i < 20; i++) {
      wallState = stepThirdPersonPhysics(wallState, { ...idleInput, forward: true }, wallCollider, 0.03)
    }
    // Blocked before penetrating the wall at z = -1
    expect(wallState.z).toBeGreaterThan(-1.5)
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

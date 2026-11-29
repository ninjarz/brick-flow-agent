import { describe, expect, it } from 'vitest'
import { makeBrick } from './planUtils'
import { createThirdPersonCollider } from './thirdPersonPhysics'
import {
  CATAPULT_BLAST_RADIUS,
  computeCatapultLaunchVelocity,
  computeDestructionWithCollapse,
  getBrickIdsInBlastRadius,
  sampleCatapultTrajectory,
  spawnDebrisFromBricks,
  stepCatapultBoulder,
  stepDebrisFragments,
  type ActiveBoulder,
  type DebrisFragment,
} from './catapultBallistics'

describe('catapultBallistics', () => {
  it('computes an upward lobbing velocity along the horizontal camera aim', () => {
    const vel = computeCatapultLaunchVelocity({ x: 0, y: -0.1, z: -1 })
    expect(vel.z).toBeLessThan(0)
    expect(vel.y).toBeGreaterThan(0)
    expect(Math.abs(vel.x)).toBeLessThan(1e-6)
  })

  it('detects impact against a brick wall and collects bricks inside the blast radius', () => {
    const wallBricks = [
      makeBrick('brick-2x4', 'gray', -2, 0, -12),
      makeBrick('brick-2x4', 'gray', -2, 1.2, -12),
      makeBrick('brick-2x4', 'gray', -2, 2.4, -12),
      makeBrick('brick-2x4', 'gray', 20, 0, -12), // far away, should survive
    ]
    const collider = createThirdPersonCollider(wallBricks)
    const origin = { x: 0, y: 3.4, z: 0 }
    const vel = computeCatapultLaunchVelocity({ x: 0, y: -0.25, z: -1 }, 24)
    const trajectory = sampleCatapultTrajectory(origin, vel, collider)
    expect(trajectory.length).toBeGreaterThan(2)

    let boulder: ActiveBoulder = { id: 1, kind: 'stone', ...origin, vx: vel.x, vy: vel.y, vz: vel.z, age: 0 }
    let impact: { x: number; y: number; z: number } | undefined
    for (let i = 0; i < 120 && !impact; i++) {
      const stepped = stepCatapultBoulder(boulder, collider, 0.025)
      boulder = stepped.boulder
      impact = stepped.impact
    }
    expect(impact).toBeDefined()
    const destroyed = getBrickIdsInBlastRadius(wallBricks, impact!, CATAPULT_BLAST_RADIUS)
    expect(destroyed.size).toBeGreaterThan(0)
    expect(destroyed.has(wallBricks[3].id)).toBe(false)
  })

  it('collapses unsupported upper bricks when the base is blasted away and bounces debris', () => {
    const tower = [
      makeBrick('brick-2x2', 'gray', 0, 0, 0),
      makeBrick('brick-2x2', 'gray', 0, 1.2, 0),
      makeBrick('brick-2x2', 'red', 0, 2.4, 0),
      makeBrick('brick-2x2', 'red', 0, 3.6, 0),
    ]
    const { destroyedIds, collapsedIds } = computeDestructionWithCollapse(tower, { x: 1, y: 0.4, z: 1 }, 1.0, true)
    expect(destroyedIds.has(tower[0].id)).toBe(true)
    expect(collapsedIds.has(tower[2].id)).toBe(true)
    expect(collapsedIds.has(tower[3].id)).toBe(true)

    let id = 1
    let debris = spawnDebrisFromBricks(tower, destroyedIds, { x: 1, y: 0.4, z: 1 }, () => id++)
    expect(debris.length).toBeGreaterThan(0)
    for (let i = 0; i < 30; i++) debris = stepDebrisFragments(debris, 0.03)
    expect(debris.every((f) => f.y >= f.sy * 0.5 - 1e-4)).toBe(true)
  })

  it('triggers grainy mist sublimation after landing or prolonged falling and removes finished debris', () => {
    let landed: DebrisFragment[] = [{
      id: 1, x: 0, y: 0.3, z: 0, vx: 0, vy: -1, vz: 0,
      rx: 0, ry: 0, rz: 0, vrx: 1, vry: 1, vrz: 1,
      sx: 1, sy: 0.4, sz: 1, color: '#ef4444', age: 0,
    }]
    for (let i = 0; i < 10; i++) landed = stepDebrisFragments(landed, 0.04)
    expect(landed[0]?.sublimationProgress).toBeGreaterThan(0)
    const yAtStart = landed[0]!.y
    for (let i = 0; i < 8; i++) landed = stepDebrisFragments(landed, 0.04)
    expect(landed[0]?.y).toBeGreaterThan(yAtStart)
    for (let i = 0; i < 30; i++) landed = stepDebrisFragments(landed, 0.04)
    expect(landed.length).toBe(0)

    let highFall: DebrisFragment[] = [{
      id: 2, x: 0, y: 80, z: 0, vx: 0, vy: 0, vz: 0,
      rx: 0, ry: 0, rz: 0, vrx: 1, vry: 1, vrz: 1,
      sx: 1, sy: 0.4, sz: 1, color: '#38bdf8', age: 0,
    }]
    for (let i = 0; i < 30; i++) highFall = stepDebrisFragments(highFall, 0.04)
    expect(highFall[0]?.sublimationProgress).toBeGreaterThan(0)
    for (let i = 0; i < 30; i++) highFall = stepDebrisFragments(highFall, 0.04)
    expect(highFall.length).toBe(0)
  })
})

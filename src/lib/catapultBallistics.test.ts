import { describe, expect, it } from 'vitest'
import { makeBrick } from './planUtils'
import { createThirdPersonCollider } from './thirdPersonPhysics'
import {
  CATAPULT_BLAST_RADIUS,
  computeCatapultLaunchVelocity,
  getBrickIdsInBlastRadius,
  sampleCatapultTrajectory,
  stepCatapultBoulder,
  type ActiveBoulder,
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

    let boulder: ActiveBoulder = { id: 1, ...origin, vx: vel.x, vy: vel.y, vz: vel.z, age: 0 }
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
})

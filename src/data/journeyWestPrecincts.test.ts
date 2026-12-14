import { beforeAll, describe, expect, it } from 'vitest'
import { getAutoHiddenRoofBrickIds } from '../lib/brickArchitecture'
import { createBuildGraph } from '../lib/planUtils'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { type SceneCheckpoint, validateSceneRoute } from '../lib/sceneArchitectureRoutes'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import type { PlacedBrick } from '../types/bricks'
import { brickById } from './basicBricks'
import { createJourneyWestScenario, JOURNEY_WEST_MOONWELL_ROUTE } from './worldScenarioJourneyWest'

// Reversing the physical walk catches stair drops and low lintels that a
// top-down check of just the scripted interaction points would miss.
function walkBothWays(bricks: PlacedBrick[], path: readonly SceneCheckpoint[]) {
  const collider = createThirdPersonCollider(bricks)
  for (const route of [path, [...path].reverse()]) {
    const report = validateSceneRoute(bricks, route)
    expect(report.failure).toBeUndefined()
    const [{ x, y, z }, ...stops] = report.checkpoints
    let body = { x, y, z, vy: 0, rotationRadians: 0, moving: false, grounded: true }
    for (const stop of stops) {
      const dx = stop.x - body.x, dz = stop.z - body.z
      const move = {
        forward: true, backward: false, left: false, right: false, jump: false, sprint: false,
        cameraForwardX: Math.sign(dx), cameraForwardZ: Math.sign(dz),
      }
      // The removed timber door leaves a two-stud recess. The collision
      // solver needs to land on the ground before it can step out again.
      const frames = 8 * (Math.abs(dx) + Math.abs(dz)) + 8
      for (let i = 0; i < frames && (body.x !== stop.x || body.z !== stop.z); i++) {
        body = stepThirdPersonPhysics(body, move, collider, 1 / (8 * THIRD_PERSON_WALK_SPEED), 5.5)
      }
      expect(body, stop.id).toMatchObject({ x: stop.x, z: stop.z, grounded: true })
      expect(body.y, stop.id).toBeCloseTo(stop.y)
    }
  }
}

describe('Journey West: usable rooms and open crags', () => {
  const { plan, world } = createJourneyWestScenario()
  const structure = (id: string) => plan.structures!.find(s => s.id === id)!
  const player = world.entities.find(e => e.controller === 'player')!
  const roofAt = (x: number, z: number, thirdPersonId?: string) =>
    getAutoHiddenRoofBrickIds(plan.structures, plan.bricks, {
      entities: [{ ...player, transform: { ...player.transform, x, z } }], hiddenTargets: [],
    }, thirdPersonId)

  beforeAll(async () => {
    const moulds = new Set(plan.bricks.map(p => p.brickId))
    await prepareAnalysisGeometry([...moulds].map(id => brickById.get(id)!), [])
  }, 60_000)

  it('lifts the shrine cap as one without removing the altar, door arches or incense burner', () => {
    const shrine = structure('struct-earth-god-temple')
    const upper = plan.bricks.filter(b => shrine.brickIds.includes(b.id) && b.pose.yStud >= 7.2)
    expect(createBuildGraph(upper).components).toHaveLength(1)
    expect(roofAt(8, 2)).toEqual(upper.map(b => b.id))
    expect(roofAt(8, 2, player.id)).toEqual([])
    expect(roofAt(12, 13)).toEqual([])
  })

  it('reaches the north reading room from the lotus bridge with both visitor aisles clear', () => {
    const hidden = roofAt(84, -54)
    expect(hidden).toEqual(structure('struct-xy-sutra-hall').roofBrickIds)
    expect(hidden.some(id => id.startsWith('xy-study-'))).toBe(false)
    walkBothWays(plan.bricks, [
      { id: 'lotus', x: 84, z: -35, y: .8 }, { id: 'study', x: 84, z: -54, y: .8 },
      { id: 'case', x: 80, z: -54, y: .8 }, { id: 'desk', x: 88, z: -54, y: .8 },
    ])
  })

  it('keeps both moonlit bypasses clear while the cell is shut', () => {
    walkBothWays(plan.bricks, JOURNEY_WEST_MOONWELL_ROUTE)
  })

  it('only reaches the tall dais through the unlocked north gate, then walks back to the shrine', () => {
    const gate = new Set(structure('struct-banana-gate').brickIds)
    const route = [
      { id: 'shrine', x: 12, y: .4, z: 0 }, { id: 'approach', x: 12, y: .4, z: 13 },
      { id: 'iron-fan', x: 12, y: .4, z: 27 }, { id: 'dais', x: 12, y: 2, z: 42 },
    ]
    const closed = validateSceneRoute(plan.bricks, route)
    expect(closed.failure?.reason).toBe('blocked')
    expect(gate.has(closed.failure!.brickId!)).toBe(true)
    walkBothWays(plan.bricks.filter(b => !gate.has(b.id)), route)
  })
})

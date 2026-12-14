import { beforeAll, describe, expect, it } from 'vitest'
import { getBrickConnectors } from '../lib/brickUnits'
import { validateBuildPlan } from '../lib/planUtils'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { validateSceneRoute } from '../lib/sceneArchitectureRoutes'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import { getWorldBrickBodyBounds } from '../lib/worldObstacleIndex'
import { isWorldEntityGroundPointBlockedByBricks } from '../lib/worldSimulation'
import type { PlacedBrick } from '../types/bricks'
import { brickById } from './basicBricks'
import { createDefaultWorldScenario } from './worldScenarios'

const walkAcross = (bricks: PlacedBrick[], from: number, to: number, z: number, height = 4.8) => {
  const collider = createThirdPersonCollider(bricks)
  let player = { x: from, y: 0, z, grounded: true, moving: false, vy: 0, rotationRadians: 0 }
  const input = {
    forward: true, backward: false, left: false, right: false, jump: false, sprint: false,
    cameraForwardX: Math.sign(to - from), cameraForwardZ: 0,
  }
  const frames = Math.ceil(Math.abs(to - from) * 60 / THIRD_PERSON_WALK_SPEED)
  for (let i = 0; i < frames; i++) player = stepThirdPersonPhysics(player, input, collider, 1 / 60, height)
  return player
}

describe('arena architecture', () => {
  const duel = createDefaultWorldScenario('zh-CN', 'scenario-siege-team-battle')!
  const siege = createDefaultWorldScenario('zh-CN', 'scenario-castle-siege')!

  beforeAll(async () => {
    const ids = new Set([...duel.plan.bricks, ...siege.plan.bricks].map(b => b.brickId))
    await prepareAnalysisGeometry([...ids].map(id => brickById.get(id)!), [])
  }, 30_000)

  it('keeps the authored 5v5 spawns clear before import and reflects every obstacle about x=0', () => {
    const { bricks } = duel.plan
    expect(duel.world.entities).toHaveLength(10)
    for (const unit of duel.world.entities) {
      expect(isWorldEntityGroundPointBlockedByBricks(unit, unit.transform, bricks), unit.id).toBe(false)
    }
    const geometry = (mirror: boolean) => bricks.map(brick => {
      const { minX, maxX, minY, maxY, minZ, maxZ } = getWorldBrickBodyBounds(brick)!
      // Quarter turns can leave floating-point tails on the axis-aligned hulls.
      const bounds = [mirror ? -maxX : minX, mirror ? -minX : maxX, minY, maxY, minZ, maxZ]
      return [brick.brickId, ...bounds.map(value => value.toFixed(6))].join(':')
    }).sort()
    expect(geometry(true)).toEqual(geometry(false))
    expect(validateBuildPlan(duel.plan).filter(issue => issue.type !== 'disconnected-island')).toEqual([])
  })

  it('walks both gates and the center in equal time, with the two ruins still solid', () => {
    const { bricks } = duel.plan
    for (const side of [-1, 1]) {
      expect(walkAcross(bricks, 14 * side, -14 * side, 0)).toMatchObject({ x: -14 * side, y: 0, grounded: true })
      for (const z of [-2, 2]) {
        expect(walkAcross(bricks, 5 * side, -5 * side, z)).toMatchObject({ x: -5 * side, y: 0, grounded: true })
      }
      for (const z of [-5, 5]) expect(walkAcross(bricks, 5 * side, 0, z).x * side).toBeGreaterThan(2)
    }
  })

  it('keeps both walk-through shelters clear with a small fixed model budget', () => {
    const { bricks, structures } = siege.plan
    expect(siege.world.entities).toHaveLength(200)
    expect(structures).toHaveLength(14)
    expect(bricks.length).toBeLessThanOrEqual(1710)
    expect(new Set(bricks.map(brick => brick.brickId)).size).toBeLessThanOrEqual(11)
    for (const z of [-30, 30]) {
      const route = [{ id: 'yard', x: 7, z }, { id: 'lantern', x: 13, z }]
      expect(validateSceneRoute(bricks, route, { height: 6 })).toMatchObject({
        valid: true, maxStepStuds: 0, minHeadroomStuds: 7.2,
      })
      for (const [a, b] of [route, [...route].reverse()]) {
        expect(walkAcross(bricks, a.x, b.x, z, 6)).toMatchObject({ x: b.x, y: 0, grounded: true })
      }
    }
  })

  it('preserves each independent door and its actual walking clearance', () => {
    const { bricks, structures } = siege.plan
    for (const [id, z] of [['north-gate', -24], ['gate', 0], ['south-gate', 24]] as const) {
      const door = structures!.find(s => s.id === `scenario-castle-siege-${id}`)!
      const ids = new Set(door.brickIds)
      expect(ids.size).toBe(z === 0 ? 20 : 8)
      expect(walkAcross(bricks, -17, -29, z).x).toBeGreaterThan(-22)
      const passage = bricks.filter(b => !ids.has(b.id))
      expect(walkAcross(passage, -17, -29, z)).toMatchObject({ x: -29, y: 0, grounded: true })
    }
  })

  it('faces the high stud rows of the turret and shelter slopes toward each ridge', () => {
    const slopes = siege.plan.bricks.filter(b => b.brickId === 'slope-2x2')
    expect(slopes).toHaveLength(28)
    for (const b of slopes) {
      const shelter = b.pose.xStud > 0
      const studs = getBrickConnectors(brickById.get(b.brickId)!, b.pose).filter(c => c.kind === 'stud')
      expect(studs).toHaveLength(2)
      for (const { pose } of studs) {
        const distance = shelter ? Math.abs(pose.xStud - 11) : Math.abs(Math.abs(pose.zStud) - 36)
        expect(distance).toBeCloseTo(.5)
      }
    }
  })
})

import { describe, expect, it } from 'vitest'
import { validateSceneRoute } from '../lib/sceneArchitectureRoutes'
import { createWorldObstacleIndex, queryWorldObstacleBounds } from '../lib/worldObstacleIndex'
import { getWorldVoyageBricks, getWorldVoyageOffset } from '../lib/worldVoyage'
import { COVE_RAIL } from './odysseyCyclopsCove'
import { createOdysseyScenario } from './worldScenarioOdyssey'

describe('Troy galley clearance', () => {
  const { plan, world } = createOdysseyScenario()
  const voyage = world.voyage!

  it('takes only the ship and clears both quays and the other vessel at 60 Hz', () => {
    const hull = new Set(voyage.brickIds)
    const ship = createWorldObstacleIndex(plan.bricks.filter(brick => hull.has(brick.id)))
    const shore = createWorldObstacleIndex(plan.bricks.filter(brick => !hull.has(brick.id)))
    expect(ship.bounds.length).toBeGreaterThan(0)
    expect(ship.bounds).toHaveLength(hull.size)
    const secondShip = plan.structures!.find(item => item.id === 'struct-black-ship')!
    expect(secondShip.brickIds.some(id => hull.has(id))).toBe(false)
    const eps = .0001
    for (let frame = 0; frame <= voyage.durationSeconds * 60; frame++) {
      const { x, z } = getWorldVoyageOffset({ ...voyage, phase: 'sailing', elapsedSeconds: frame / 60 })
      for (const b of ship.bounds) {
        const box = { minX: b.minX + x, maxX: b.maxX + x, minZ: b.minZ + z, maxZ: b.maxZ + z }
        const hit = queryWorldObstacleBounds(shore, box).find(s =>
          s.minX + eps < box.maxX && s.maxX > box.minX + eps &&
          s.minZ + eps < box.maxZ && s.maxZ > box.minZ + eps &&
          s.minY + eps < b.maxY && s.maxY > b.minY + eps)
        if (hit) throw new Error(`Frame ${frame}: ${b.brickId} intersects ${hit.brickId}`)
      }
    }
  })

  it('requires the movable rails and the boulder to be clear for a reversible two-stud walk to the cave', () => {
    const dock = getWorldVoyageBricks(plan.bricks, { ...voyage, phase: 'docked' })
    const stone = new Set(plan.structures!.find(item => item.id === 'struct-cyclops-boulder')!.brickIds)
    const marks = voyage.landing![0].points.slice(0, 5).map((point, index) => ({ ...point, id: 'landing-' + index }))
    const railsOpen = dock.filter(b => !b.id.startsWith(COVE_RAIL + '-'))
    const route = railsOpen.filter(b => !stone.has(b.id))
    expect(validateSceneRoute(dock, marks).failure?.brickId?.startsWith(COVE_RAIL + '-')).toBe(true)
    expect(stone.has(validateSceneRoute(railsOpen, marks).failure!.brickId!)).toBe(true)
    for (const path of [marks, [...marks].reverse()]) {
      const report = validateSceneRoute(route, path)
      expect(report.failure).toBeUndefined()
      expect(report.maxStepStuds).toBeLessThanOrEqual(.4)
    }
  })
})

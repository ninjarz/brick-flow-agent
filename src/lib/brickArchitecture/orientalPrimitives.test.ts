import { describe, expect, it } from 'vitest'
import { createBuildGraph } from '../planUtils'
import { createSceneRouteValidator } from '../sceneArchitectureRoutes'
import {
  ArchitectureBuilder,
  buildClerestoryTransom,
  buildLanternPost,
  buildPitchedRoofDeck,
  buildScreenWall,
  buildStiltPavilion,
  buildWatersideQuay,
} from './index'

describe('oriental architecture primitives', () => {
  it('builds grounded screen walls, lantern posts, waterside quays and light pavilions with zero floating parts', () => {
    const b = new ArchitectureBuilder('test-oriental')
    buildScreenWall(b, {
      axis: 'x',
      fixed: 0,
      from: 0,
      to: 12,
      y0: 0,
      courses: 4,
      window: { from: 4, to: 8, yOffset: 1, heightCourses: 2 },
    })
    buildLanternPost(b, { x: 16, z: 0, y0: 0, style: 'stone' })
    buildLanternPost(b, { x: 20, z: 0, y0: 0, style: 'timber' })
    buildWatersideQuay(b, {
      x0: 0,
      x1: 12,
      z0: 6,
      z1: 12,
      y0: 0,
      stepSide: '+z',
      bollards: [[0, 6], [10, 6]],
    })
    buildStiltPavilion(b, {
      x0: 16,
      z0: 6,
      width: 10,
      depth: 8,
      y0: 0,
      pillarCourses: 6,
      backRailSide: 'north',
    })

    const grounded = createBuildGraph(b.bricks).groundedIds
    expect(b.bricks.filter(p => !grounded.has(p.id)).map(p => p.id)).toEqual([])
    expect(b.getRoofBrickIds().length).toBeGreaterThan(0)

    // Pavilion interior stays walkable with full human clearance (width 2, height 5.5)
    const walk = createSceneRouteValidator(b.bricks)
    const report = walk([
      { id: 'west', x: 18, y: 0.4, z: 10 },
      { id: 'east', x: 24, y: 0.4, z: 10 },
    ], { width: 2, height: 5.5 })
    expect(report.failure).toBeUndefined()
  })

  it('builds grounded clerestory transoms and pitched roof decks over column bays', () => {
    const b = new ArchitectureBuilder('test-clerestory')
    b.plateFloor(0, 14, 0, 8, 0, 'tan')
    for (const x of [0, 6, 12]) {
      for (const z of [0, 6]) {
        b.pillar({ x, z, y0: 0.4, courses: 8, color: 'brown' })
      }
    }
    buildClerestoryTransom(b, {
      axis: 'x',
      fixed: 0,
      bays: [[2, 6], [8, 12]],
      y0: 5.2,
      courses: 4,
    })
    buildPitchedRoofDeck(b, {
      x0: 0,
      x1: 14,
      z0: 0,
      z1: 8,
      yBase: 10,
      ridgeAxis: 'x',
    })

    const grounded = createBuildGraph(b.bricks).groundedIds
    expect(b.bricks.filter(p => !grounded.has(p.id)).map(p => p.id)).toEqual([])
    expect(b.getRoofBrickIds().length).toBeGreaterThan(10)
  })
})

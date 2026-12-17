import { beforeAll, describe, expect, it } from 'vitest'
import { getAutoHiddenRoofBrickIds } from '../lib/brickArchitecture'
import { createBuildGraph, validateBuildPlanStructural } from '../lib/planUtils'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { validateSceneRoute } from '../lib/sceneArchitectureRoutes'
import { createThirdPersonCollider, stepThirdPersonPhysics } from '../lib/thirdPersonPhysics'
import { applyScenarioExtensionAction, getScenarioStructureBounds } from '../lib/worldScenarioExtensions'
import { createWorldClearSegmentTest } from '../lib/worldSimulation'
import { brickById } from './basicBricks'
import {
  JOURNEY_WEST_HUAGUO_GALLERY as gallery, JOURNEY_WEST_HUAGUO_ROUTE as route,
  JOURNEY_WEST_WATER_CURTAIN_WALK as curtain, reshapeHuaguoRim,
} from './journeyWestHuaguo'
import { createJourneyWestScenario, JOURNEY_WEST_ENTITY_IDS as E } from './worldScenarioJourneyWest'

describe('Flower-Fruit Mountain: enclosure and Water Curtain Cave', () => {
  const asset = createJourneyWestScenario()
  const classic = createJourneyWestScenario('zh-CN', 'classic')
  const id = 'struct-huaguo-mountain'
  const partsOf = ({ plan }: typeof asset) => {
    const ids = new Set(plan.structures!.find(s => s.id === id)!.brickIds)
    return plan.bricks.filter(p => ids.has(p.id))
  }
  const parts = partsOf(asset), former = partsOf(classic)
  const preCave = reshapeHuaguoRim(former)
  const cave = parts.filter(p => p.id.startsWith('xy-huaguo-cave-'))
  const rim = parts.filter(p => p.id.startsWith('xy-huaguo-rim-'))

  beforeAll(async () => {
    const moulds = new Set([...parts, ...former].map(p => p.brickId))
    await prepareAnalysisGeometry([...moulds].map(id => brickById.get(id)!), [])
  }, 30_000)

  it('opens the view of both arrivals and the pool, not a passage through the mountain', () => {
    const south = { x: 11, y: 7.5, z: -20.5 }
    const oldView = createWorldClearSegmentTest(former)
    const newView = createWorldClearSegmentTest(parts)
    for (const target of [
      { x: 11, y: 2.8, z: -30 }, { x: 11, y: 2.8, z: -31.5 },
      { x: 6, y: 2.5, z: -28 }, { x: 5, y: 1.0, z: -32 },
    ]) {
      expect(oldView(south, target)).toBe(false)
      expect(newView(south, target), JSON.stringify(target)).toBe(true)
    }
    const collider = createThirdPersonCollider(parts)
    for (let x = 8; x <= 14; x++) {
      let player = { x, z: -20, y: 0, grounded: true, vy: 0, moving: false, rotationRadians: 0 }
      for (let frame = 0; frame < 60; frame++) {
        player = stepThirdPersonPhysics(player, {
          forward: true, backward: false, left: false, right: false, jump: frame === 0,
          sprint: false, cameraForwardX: 0, cameraForwardZ: -1,
        }, collider, 1 / 60, 4.8)
      }
      expect(player.z).toBeGreaterThan(-23)
    }
  })

  it('raises the western peak while preserving the peach grove, footprint, paving and map mould set', () => {
    expect(former).toHaveLength(240)
    expect(parts.length).toBeLessThanOrEqual(300)
    expect(createBuildGraph(rim).components).toHaveLength(1)
    expect([...rim, ...cave].filter(b => b.color === 'red')).toEqual([])
    const otherMoulds = new Set(asset.plan.bricks.filter(p => !rim.includes(p) && !cave.includes(p)).map(p => p.brickId))
    expect([...rim, ...cave].every(b => otherMoulds.has(b.brickId))).toBe(true)
    const protectedParts = preCave.filter(({ brickId, pose }) =>
      pose.zStud >= -34 && brickId !== 'hogwarts-ldraw-3062b')
    const afterById = new Map(parts.map(p => [p.id, p]))
    expect(protectedParts.map(p => afterById.get(p.id))).toEqual(protectedParts)
    const previous = getScenarioStructureBounds(classic.plan, id)!
    const current = getScenarioStructureBounds(asset.plan, id)!
    expect(current).toEqual({ ...previous, maxY: current.maxY })
    expect(current.maxY - previous.maxY).toBeGreaterThanOrEqual(6)
  })

  it('only lifts the upper ridge inside the gallery, never at either cloud landing or in first person', () => {
    const roof = asset.plan.structures!.find(s => s.id === id)!.roofBrickIds!
    const hero = asset.world.entities.find(e => e.id === E.wukong)!
    const hidden = (x: number, z: number, firstPersonId?: string) =>
      getAutoHiddenRoofBrickIds(asset.plan.structures, asset.plan.bricks, {
        entities: [{ ...hero, transform: { ...hero.transform, x, y: .4, z } }], hiddenTargets: [],
      }, firstPersonId)
    expect(roof.length).toBeGreaterThan(20)
    for (const z of [-30, -31.5]) expect(hidden(11, z)).toEqual([])
    for (const x of [7, 13, 16]) {
      expect(hidden(x, -36)).toEqual(roof)
      expect(hidden(x, -36, hero.id)).toEqual([])
    }
    const uncovered = parts.filter(p => !roof.includes(p.id))
    expect(validateBuildPlanStructural({ ...asset.plan, bricks: uncovered })
      .filter(i => i.type === 'unsupported')).toEqual([])
  })

  it('keeps new cave and waterfall pieces supported and out of neighbouring bricks', () => {
    const ids = new Set(cave.map(b => b.id))
    const issues = validateBuildPlanStructural({ ...asset.plan, bricks: parts })
      .filter(i => i.type === 'collision' ? i.brickIds.some(x => ids.has(x)) :
        i.type === 'unsupported' ? ids.has(i.brickId) : false)
    expect(issues).toEqual([])
  })

  it('walks past the water into a sheltered chamber and out again at 60 Hz', () => {
    const walk = (geometry: typeof parts, path: ReadonlyArray<{ x: number; z: number }> = curtain) => {
      const start = path[0]
      let p = { ...start, y: .4, vy: 0, grounded: true, moving: false, rotationRadians: 0 }
      const collider = createThirdPersonCollider(geometry)
      const stops = []
      for (const to of path.slice(1)) {
        const d = Math.hypot(to.x - p.x, to.z - p.z)
        const cameraForwardX = (to.x - p.x) / d
        const cameraForwardZ = (to.z - p.z) / d
        for (let frame = 0; frame < Math.round(d * 8); frame++) {
          p = stepThirdPersonPhysics(p, {
            forward: true, backward: false, left: false, right: false, jump: false,
            sprint: false, cameraForwardX, cameraForwardZ,
          }, collider, 1 / 60, 5.5)
        }
        stops.push(Math.hypot(p.x - to.x, p.z - to.z))
      }
      return { p, stops }
    }
    for (const path of [gallery, [...gallery].reverse()]) {
      const report = validateSceneRoute(asset.plan.bricks, path)
      expect(report.failure).toBeUndefined()
      expect(report).toMatchObject({ valid: true, lengthStuds: 34, maxStepStuds: .4 })
      expect(report.minHeadroomStuds).toBeGreaterThanOrEqual(6)
      const lap = walk(parts, path)
      expect(lap.stops.every(d => d < .2), JSON.stringify(lap)).toBe(true)
      expect(lap.p).toMatchObject({ grounded: true, y: .4 })
    }
    const entering = walk(parts)
    expect(entering.stops.every(distance => distance < .2)).toBe(true)
    expect(entering.p).toMatchObject({ grounded: true, y: .4 })
    const leaving = walk(parts, [...curtain].reverse())
    expect(leaving.stops.every(distance => distance < .2), JSON.stringify(leaving)).toBe(true)
    expect(walk(preCave).p.z).toBeGreaterThan(-34)
    // The rear is solid: the new cavern is not an alternate way into or
    // out of the quest-gated mountain from the overworld.
    const collider = createThirdPersonCollider(parts)
    let p = { ...entering.p }
    for (let frame = 0; frame < 60; frame++) {
      p = stepThirdPersonPhysics(p, {
        forward: true, backward: false, left: false, right: false, jump: frame === 0,
        sprint: false, cameraForwardX: 0, cameraForwardZ: -1,
      }, collider, 1 / 60, 5.5)
    }
    expect(p.z).toBeGreaterThan(-37)
  })

  it('lands Wukong first, then finds Bajie his own spot on the same level with the full cast', () => {
    const land = ({ world, scenario, plan }: typeof asset) => {
      for (const entityId of [E.wukong, E.bajie]) {
        world = applyScenarioExtensionAction(world, scenario!, {
          type: 'teleport', entityId, target: { kind: 'structure', id },
        }, { id: entityId, type: 'interaction', actorId: entityId, timeSeconds: 0 }, plan, [])
      }
      return [E.huaguoMonkey, E.wukong, E.bajie].map(key => world.entities.find(e => e.id === key)!.transform)
    }
    const landings = land(asset)
    // Exact parity between editions, even when loaded LDraw shells extend
    // a tiny fraction of a stud beyond the nominal northern cliff.
    expect(landings).toEqual(land(classic))
    expect(landings[0]).toMatchObject({ x: 6, y: .4, z: -28 })
    expect(landings[1].z).toBeCloseTo(-30, 3)
    expect(landings[2].z).toBeCloseTo(-31.5, 3)
    for (const visitor of landings.slice(1)) expect(visitor).toMatchObject({ x: 11, y: .4 })
    for (const path of [route, [...route].reverse()]) {
      const report = validateSceneRoute(asset.plan.bricks, path, { width: 4 })
      expect(report).toMatchObject({ valid: true, lengthStuds: 8, maxStepStuds: 0 })
    }
  })
})

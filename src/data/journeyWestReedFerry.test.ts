import { expect, it } from 'vitest'
import { createBuildGraph, getBlockingBuildPlanIssues, getBrickBounds, validateBuildPlan } from '../lib/planUtils'
import { createSceneRouteValidator } from '../lib/sceneArchitectureRoutes'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { stepWorldSimulation } from '../lib/worldSimulation'
import type { WorldState } from '../types/world'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import { buildPilgrimageWetland } from './journeyWestPilgrimageWetland'
import { brickById, colorOpacity } from './basicBricks'
import { createJourneyWestScenario, JOURNEY_WEST_ENTITY_IDS } from './worldScenarioJourneyWest'
import { buildReedFerry } from './journeyWestReedFerry'

it('walks the double crossing and side access in both directions', () => {
  const district = buildReedFerry()
  const walk = createSceneRouteValidator([...district.bricks])
  for (const route of district.routes) {
    for (const path of [route, [...route].reverse()]) {
      expect(walk(path, { width: 3, height: 5.5 }).failure, path[0].id).toBeUndefined()
    }
  }
  const spur = district.routes.find(r => r.at(-1)?.id === 'xy-reed-lodge')!
  expect(spur.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - spur[i].x, p.z - spur[i].z), 0)).toBe(58)
  expect(district.bricks.every(brick => {
    const b = getBrickBounds(brick)!
    return b.minX >= -42 && b.maxX <= 42 && b.minZ >= 0 && b.maxZ <= 112 && (b.maxZ <= 66 || b.minX >= -35 && b.maxX <= -15)
  })).toBe(true)
})

it('moves the existing shelter as a unit, not by replacing its saved brick IDs', () => {
  const d = buildReedFerry()
  const hut = d.structures.find(s => s.id === 'struct-xy-reed-lodge')!
  expect(hut.brickIds).toEqual(Array.from({ length: 193 }, (_, i) => 'xy-reed-' + (1610 + i)))
  const anchor = d.anchors.find(p => p.id === 'xy-reed-lodge')!
  expect(anchor).toMatchObject({ x: -28, z: 106 })
  const moved = new Set(hut.brickIds)
  expect(d.bricks.filter(b => moved.has(b.id)).every(b => b.pose.zStud >= 100 && b.pose.zStud <= 112)).toBe(true)
})

it('distinguishes all four crossings from either shore without pinching the deck', () => {
  const d = buildReedFerry()
  const sample = (key: string, x: number) => {
    const group = d.structures.find(s => s.id === 'struct-xy-reed-' + key + '-bridge')!
    const bricks = d.bricks.filter(b => group.brickIds.includes(b.id))
    expect(bricks.length).toBeLessThanOrEqual(58)
    const fixtures = bricks.filter(b => b.pose.yStud >= 2.4)
    for (const part of fixtures) {
      const box = getBrickBounds(part)!
      expect(box.maxX <= x - 2 + .001 || box.minX >= x + 2 - .001, key + ':' + part.id).toBe(true)
    }
    return fixtures
  }
  const weir = sample('north', 0)
  const mooring = sample('south', 0)
  const fish = sample('west', -29)
  const shrine = sample('east', 30)
  expect(weir.filter(b => b.brickId === 'brick-1x6').map(b => b.pose)).toMatchObject([
    { xStud: -4, yStud: 4.8, zStud: 18, rotationQuarterTurns: 1 },
  ])
  expect(mooring.filter(b => b.brickId === 'brick-round-2x2-axle').map(b => b.pose.xStud)).toEqual([-4, 2])
  expect(fish.filter(b => b.color === 'lego-320').map(b => b.pose.zStud)).toEqual([18, 25])
  expect(shrine.filter(b => b.color === 'blue').map(b => b.pose.zStud)).toEqual([42, 49])
  expect(shrine.filter(b => b.color === 'white').map(b => b.pose.zStud)).toEqual([42, 49])
})

it('keeps all structures, manual steps and cutaway groups structurally valid', async () => {
  const d = buildReedFerry()
  const moulds = [...new Set(d.bricks.map(b => b.brickId))]
  const { plan } = createJourneyWestScenario()
  const stock = new Set(plan.bricks.map(b => b.brickId))
  expect(moulds.filter(id => !stock.has(id))).toEqual([])
  expect(d.bricks.every(b => colorOpacity[b.color] === 1)).toBe(true)
  await prepareAnalysisGeometry(moulds.map(id => brickById.get(id)!), [])
  const bricks = [...d.bricks]
  const build = { ...plan, bricks, steps: [...d.steps], structures: [...d.structures] }
  const graph = createBuildGraph(bricks)
  const issues = getBlockingBuildPlanIssues(validateBuildPlan(build, graph))
  expect(issues.slice(0, 8)).toEqual([])
  expect(graph.groundedIds.size).toBe(d.bricks.length)
  const ids = d.bricks.map(b => b.id)
  expect(d.steps.flatMap(s => s.brickIds)).toEqual(ids)
  expect(d.structures.flatMap(s => s.brickIds)).toEqual(ids)
  expect(new Set(ids).size).toBe(ids.length)
  expect(ids.length).toBeGreaterThan(1_800)
  expect(ids.length).toBeLessThan(2_800)
  for (const group of d.structures.filter(s => s.roofBrickIds?.length)) {
    const cap = new Set(group.roofBrickIds)
    expect(createBuildGraph(bricks.filter(b => cap.has(b.id))).components, group.name).toHaveLength(1)
  }
  const en = buildReedFerry(false)
  expect(en.bricks).toEqual(bricks)
  expect(en.structures.every((s, i) => s.name !== d.structures[i].name)).toBe(true)
}, 25_000)

it('keeps a level seam from the wetland’s south bank into the hamlet', () => {
  const wetland = buildPilgrimageWetland()
  const ferry = buildReedFerry()
  const end = wetland.anchors.find(p => p.id === 'xy-atlas-wetland-south')!
  const start = ferry.anchors.find(p => p.id === 'xy-reed-north')!
  expect(end).toMatchObject({ y: .4, x: 0, z: 62 })
  expect(start).toMatchObject({ y: .4, x: 0, z: 0 })
  const map = [...wetland.bricks, ...ferry.bricks.map(p => ({ ...p, pose: { ...p.pose, zStud: p.pose.zStud + end.z } }))]
  const validate = createSceneRouteValidator(map)
  const route = [{ ...end, id: 'wetland-far-bank', z: 59 }, end, { ...start, id: 'ferry-near-bank', z: 68 }]
  expect(validate(route, { width: 3, height: 5.5 })).toMatchObject({ valid: true, maxStepStuds: 0 })
  expect(validate([...route].reverse(), { width: 3, height: 5.5 })).toMatchObject({ valid: true, maxStepStuds: 0 })
})

it('walks staged viewpoints and exits, with both heights and without teleport or jump', () => {
  const d = buildReedFerry()
  const bricks = [...d.bricks]
  const collider = createThirdPersonCollider(bricks)
  const track = createSceneRouteValidator(bricks)
  for (const route of d.routes) for (const path of [route, [...route].reverse()]) {
    const report = track(path, { width: 3, height: 5.5 })
    expect(report.failure).toBeUndefined()
    expect(report.maxStepStuds).toBeLessThanOrEqual(.4)
    for (const height of [4.8, 5.5]) {
      const [{ x, y, z }, ...points] = report.checkpoints
      let body = { x, y, z, vy: 0, rotationRadians: 0, moving: false, grounded: true }
      for (const next of points) {
        const dx = next.x - body.x, dz = next.z - body.z
        const inputs = {
          forward: true, backward: false, left: false, right: false,
          jump: false, sprint: false, cameraForwardX: Math.sign(dx), cameraForwardZ: Math.sign(dz),
        }
        for (let step = 0; step < 8 * (Math.abs(dx) + Math.abs(dz)); step++) {
          body = stepThirdPersonPhysics(body, inputs, collider, 1 / (8 * THIRD_PERSON_WALK_SPEED), height)
          if (body.y < .399) throw new Error('Lost footing before ' + next.id)
        }
        for (let step = 0; !body.grounded && step < 30; step++) {
          body = stepThirdPersonPhysics(body, { ...inputs, forward: false }, collider, 1 / 60, height)
        }
        expect(body, next.id).toMatchObject({ x: next.x, z: next.z, grounded: true })
        expect(body.y, next.id).toBeCloseTo(next.y)
      }
    }
  }
}, 15_000)

it('reaches each boat and shrine waypoint using the pilgrim AI movement step', () => {
  const d = buildReedFerry()
  const scenario = createJourneyWestScenario()
  const monk = scenario.world.entities.find(e => e.autonomy.decisionKey === JOURNEY_WEST_ENTITY_IDS.tang)!
  const bricks = [...d.bricks]
  const structures = [...d.structures]
  for (const [origin, ...legs] of d.routes) {
    let world: WorldState = {
      ...scenario.world, paused: false,
      entities: [{ ...monk, transform: { ...monk.transform, x: origin.x, y: origin.y!, z: origin.z } }],
    }
    for (const p of [...legs, ...[origin, ...legs.slice(0, -1)].reverse()]) {
      const target = { kind: 'waypoint' as const, id: 'point:' + [p.x, p.y, p.z].join(',') }
      world = { ...world, entities: [{ ...world.entities[0], activeCommand: { type: 'move', target } }] }
      const frameBudget = 220 + Math.ceil(Math.hypot(world.entities[0].transform.x - p.x, world.entities[0].transform.z - p.z) * 15)
      for (let frame = 0; frame < frameBudget && world.entities[0].activeCommand; frame++) {
        world = stepWorldSimulation(world, bricks, .1, structures, { suspendAutomaticControllers: true })
      }
      const { transform, navigation } = world.entities[0]
      expect(navigation.status, p.id).toBe('idle')
      expect(transform.y, p.id).toBeCloseTo(p.y!)
      expect(Math.hypot(transform.x - p.x, transform.z - p.z), p.id).toBeLessThan(.36)
    }
    expect(world.teleportCue).toBeUndefined()
  }
}, 15_000)

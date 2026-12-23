import { expect, it } from 'vitest'
import { getAutoHiddenRoofBrickIds } from '../lib/brickArchitecture'
import { createSceneRouteValidator } from '../lib/sceneArchitectureRoutes'
import { createBuildGraph, getBlockingBuildPlanIssues, getBrickBounds, validateBuildPlan } from '../lib/planUtils'
import { buildCourierGarden } from './journeyWestCourierGarden'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import { brickById, colorOpacity } from './basicBricks'
import { buildPilgrimMarket } from './journeyWestPilgrimMarket'
import { createJourneyWestScenario } from './worldScenarioJourneyWest'

it('supports every authored Courier Garden traversal both ways', () => {
  const d = buildCourierGarden()
  const validate = createSceneRouteValidator([...d.bricks])
  for (const path of d.routes) for (const route of [path, [...path].reverse()]) {
    expect(validate(route, { width: 3, height: 5.5 }).failure).toBeUndefined()
  }
  expect(d.bricks.every(brick => {
    const a = getBrickBounds(brick)!
    return a.minX >= 0 && a.maxX <= 84 && a.minZ >= -37 && a.maxZ <= 37
  })).toBe(true)
})

it('keeps the expanded guest room usable across the rear hall and distinguishes the tall theatre from the stable', () => {
  const d = buildCourierGarden()
  const walk = createSceneRouteValidator([...d.bricks])
  const hall = [{ id: 'west-bed-aisle', x: 14, y: .4, z: -14 }, { id: 'east-bed-aisle', x: 34, y: .4, z: -14 }]
  for (const path of [hall, [...hall].reverse()]) expect(walk(path, { width: 3, height: 5.5 }).failure).toBeUndefined()
  for (const [key, height] of [['guesthouse', 18], ['terrace', 20.8], ['orchard', 15.6]] as const) {
    const ids = new Set(d.structures.find(s => s.id === 'struct-xy-courier-' + key)!.roofBrickIds)
    expect(Math.max(...d.bricks.filter(b => ids.has(b.id)).map(b => getBrickBounds(b)!.maxY)), key).toBeCloseTo(height)
  }
})

it('builds within previously loaded mould stock and grounds all floors, roofs and props', async () => {
  const d = buildCourierGarden()
  const stock = createJourneyWestScenario()
  const parts = [...new Set(d.bricks.map(b => b.brickId))]
  await prepareAnalysisGeometry(parts.map(p => brickById.get(p)!), [])
  const loaded = new Set([...stock.plan.bricks, ...buildPilgrimMarket().bricks].map(b => b.brickId))
  expect(parts.filter(p => !loaded.has(p))).toEqual([])
  expect(d.bricks.some(b => colorOpacity[b.color] < 1)).toBe(false)
  expect(d.bricks.length).toBeGreaterThan(2100)
  expect(d.bricks.length).toBeLessThan(3000)
  expect(new Set(d.bricks.map(b => b.id)).size).toBe(d.bricks.length)
  expect(d.structures.flatMap(s => s.brickIds)).toEqual(d.bricks.map(b => b.id))
  expect(d.steps.flatMap(s => s.brickIds)).toEqual(d.bricks.map(b => b.id))
  const plan = { ...stock.plan, bricks: [...d.bricks], structures: [...d.structures], steps: [...d.steps] }
  const graph = createBuildGraph(plan.bricks)
  expect(getBlockingBuildPlanIssues(validateBuildPlan(plan, graph))).toEqual([])
  expect(graph.groundedIds.size).toBe(d.bricks.length)
  const roofed = d.structures.filter(s => s.roofBrickIds?.length)
  expect(roofed).toHaveLength(6)
  for (const s of roofed) {
    const ids = new Set(s.roofBrickIds)
    const comps = createBuildGraph(d.bricks.filter(b => ids.has(b.id))).components
    expect(comps, s.name).toHaveLength(1)
  }
  const en = buildCourierGarden(false)
  expect(en.bricks).toEqual(d.bricks)
  expect(en.structures.every((s, i) => s.name !== d.structures[i].name)).toBe(true)
}, 30_000)

it('runs the actual Bell Market east socket and leveled paths with both third-person heights', () => {
  const d = buildCourierGarden(), m = buildPilgrimMarket()
  const bricks = [...d.bricks, ...m.bricks.map(b => ({ ...b, pose: { ...b.pose, xStud: b.pose.xStud - 80 } }))]
  const routes = [
    [{ id: 'bell-crossing', x: -40, y: .4, z: 0 }, d.anchors[0], { id: 'orchard-drive', x: 10, y: .4, z: 0 }],
    ...d.routes,
  ]
  const collider = createThirdPersonCollider(bricks)
  for (const path of routes) for (const route of [path, [...path].reverse()]) for (const height of [4.8, 5.5]) {
    const [{ x, y, z }, ...stops] = route
    let body = { x, y: y!, z, vy: 0, grounded: true, moving: false, rotationRadians: 0 }
    for (const next of stops) {
      const dx = next.x - body.x, dz = next.z - body.z
      const input = {
        forward: true, backward: false, left: false, right: false, jump: false, sprint: false,
        cameraForwardX: Math.sign(dx), cameraForwardZ: Math.sign(dz),
      }
      for (let i = 0; i < 8 * (Math.abs(dx) + Math.abs(dz)); i++) {
        body = stepThirdPersonPhysics(body, input, collider, 1 / (8 * THIRD_PERSON_WALK_SPEED), height)
        expect(body.y, next.id).toBeGreaterThanOrEqual(.399)
      }
      for (let i = 0; !body.grounded && i < 16; i++) {
        body = stepThirdPersonPhysics(body, { ...input, forward: false }, collider, 1 / 60, height)
      }
      expect(body, next.id).toMatchObject({ x: next.x, z: next.z, grounded: true })
      expect(body.y, next.id).toBeCloseTo(next.y!)
    }
  }
}, 15_000)

it('reveals the occupied guesthouse, orchard shelter, or stage from above without deleting floors', () => {
  const d = buildCourierGarden()
  const player = createJourneyWestScenario().world.entities.find(e => e.controller === 'player')!
  const rooms = { guest: 'guesthouse', stables: 'orchard', stage: 'terrace', 'guest-court': undefined, pool: undefined }
  for (const [id, room] of Object.entries(rooms)) {
    const p = d.anchors.find(a => a.id === 'xy-courier-' + id)!
    const world = { hiddenTargets: [], entities: [{ ...player, transform: { ...player.transform, x: p.x, y: p.y!, z: p.z } }] }
    const roof = d.structures.find(s => s.id === 'struct-xy-courier-' + room)?.roofBrickIds ?? []
    expect(getAutoHiddenRoofBrickIds(d.structures, d.bricks, world), id).toEqual(roof)
    expect(getAutoHiddenRoofBrickIds(d.structures, d.bricks, world, player.id), id).toEqual([])
  }
})

it('distinguishes the east exit canopy and keeps both gallery cutaways independent', () => {
  const district = buildCourierGarden()
  const player = createJourneyWestScenario().world.entities.find(e => e.controller === 'player')!
  const galleries = (['west', 'east'] as const).map((side, i) => {
    const group = district.structures.find(s => s.id === `struct-xy-courier-${side}-cloister`)!
    const roof = district.bricks.filter(b => group.roofBrickIds!.includes(b.id))
    const world = { hiddenTargets: [], entities: [{
      ...player, transform: { ...player.transform, x: i === 0 ? 49 : 77, y: .4, z: -16 },
    }] }
    expect(roof).toHaveLength(95)
    expect(getAutoHiddenRoofBrickIds(district.structures, district.bricks, world)).toEqual(group.roofBrickIds)
    return roof
  })
  const [pine, water] = galleries
  const height = (roof: typeof pine) => Math.max(...roof.map(b => getBrickBounds(b)!.maxY))
  expect(height(water) - height(pine)).toBeGreaterThan(2)
  expect(water.some(b => b.brickId === 'slope-2x2' && b.color === 'cyan')).toBe(true)
  expect(pine.some(b => b.brickId === 'slope-2x2' && b.color === 'black')).toBe(true)
  for (const zStud of [-4, 3]) {
    expect(district.bricks).toContainEqual(expect.objectContaining({
      brickId: 'cone-1x1-stop', color: 'white', pose: expect.objectContaining({ xStud: 81, zStud }),
    }))
  }
})

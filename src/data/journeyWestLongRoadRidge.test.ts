import { expect, it } from 'vitest'
import { ArchitectureBuilder } from '../lib/brickArchitecture'
import { getBrickBounds, validateBuildPlanStructural } from '../lib/planUtils'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import { brickById } from './basicBricks'
import { createJourneyWestLongRoadScenario } from './journeyWestLongRoad'
import { buildCanalDistrict } from './journeyWestCanalDistrict'
import { buildHighPass } from './journeyWestHighPass'
import { buildPilgrimageWetland } from './journeyWestPilgrimageWetland'
import { buildReedFerry } from './journeyWestReedFerry'
import { buildPilgrimMarket } from './journeyWestPilgrimMarket'
import { buildScriptorium } from './journeyWestScriptorium'
import { JOURNEY_WEST_MAP_BOUNDS } from './worldScenarioJourneyWest'

function wetlandPilot() {
  const b = new ArchitectureBuilder('test-wetland')
  b.place('plate-4x8', 'tan', -4, 0, 0)
  b.place('plate-4x8', 'gray', -4, 0, 58)
  const anchors = [{ id: 'test-wetland-entry', x: 0, y: .4, z: 0 }, { id: 'test-wetland-lane', x: 0, y: .4, z: 2 }]
  const brickIds = b.bricks.map(b => b.id)
  return {
    bricks: b.bricks, anchors, routes: [anchors],
    structures: [{ id: 'test-wetland', name: 'wetland', description: 'wetland', brickIds }],
    steps: [{ id: 'step-test-wetland', title: 'wetland', description: 'wetland', brickIds }],
  }
}

it.each(['north', 'south'] as const)('closes the new %s strip with permanent rock, not a second M12 gate', async side => {
  const north = side === 'north'
  const base = { market: buildPilgrimMarket, canal: buildCanalDistrict }
  const pilot = createJourneyWestLongRoadScenario('zh-CN', base)
  const { plan } = createJourneyWestLongRoadScenario('zh-CN', {
    ...base, ...(north ? { scriptorium: buildScriptorium } : { pilgrimageWetland: wetlandPilot }),
  })
  const id = 'struct-xy-' + side + '-divide'
  expect(pilot.plan.structures!.some(s => s.id === id)).toBe(false)
  const group = plan.structures!.find(s => s.id === id)!
  const ids = new Set(group.brickIds)
  const ridge = plan.bricks.filter(p => ids.has(p.id))
  // Keep the authored ember pockets, not the bright fallback on wide stone strata.
  expect(ridge.filter(p => p.color === 'red')).toHaveLength(north ? 4 : 15)
  expect(ridge.filter(p => p.color === 'trans-orange')).toHaveLength(6)
  expect(ridge.some(p => p.color === 'black')).toBe(true)
  const gate = plan.structures!.find(s => s.id === 'struct-fire-wall')!
  expect(gate.brickIds.some(key => ids.has(key))).toBe(false)
  const palette = new Set(pilot.plan.bricks.map(p => p.brickId))
  const moulds = [...new Set(ridge.map(p => p.brickId))]
  expect(moulds.filter(key => !palette.has(key))).toEqual([])
  await prepareAnalysisGeometry(moulds.map(key => brickById.get(key)!), [])
  expect(validateBuildPlanStructural({ ...plan, bricks: ridge })).toEqual([])

  // Authoring bounds only. The sandbox admits movement on unbuilt ground
  // beyond the map, so story advancement must not rely solely on a collider.
  const bounds = ridge.map(p => getBrickBounds(p)!)
  const existing = plan.bricks.filter(p => !ids.has(p.id)).map(p => getBrickBounds(p)!)
  const start = north ? Math.min(...existing.map(b => b.minZ)) : JOURNEY_WEST_MAP_BOUNDS.maxZ
  const end = north ? JOURNEY_WEST_MAP_BOUNDS.minZ : Math.max(...existing.map(b => b.maxZ))
  expect(Math.min(...bounds.map(b => b.minZ))).toBe(start)
  expect(Math.max(...bounds.map(b => b.maxZ))).toBe(end)
  const collider = createThirdPersonCollider(ridge)
  for (let z = start + .5; z < end; z++) {
    const row = bounds.filter(b => b.minZ < z && b.maxZ > z)
    for (let x = -9.5; x < -6; x++) {
      for (let y = .6; y < 7.2; y += 1.2) {
        expect(row.some(b => b.minX < x && b.maxX > x && b.minY < y && b.maxY > y), 'gap at ' + [x, y, z]).toBe(true)
      }
    }
    for (const direction of [-1, 1]) {
      const move = {
        forward: true, backward: false, left: false, right: false,
        jump: false, sprint: false, cameraForwardX: direction, cameraForwardZ: 0,
      }
      let body = { x: -8 - direction * 6, y: 0, z, vy: 0, grounded: true, moving: false, rotationRadians: 0 }
      for (let frame = 0; frame < 96; frame++) {
        body = stepThirdPersonPhysics(body, move, collider, 1 / (8 * THIRD_PERSON_WALK_SPEED), 5.5)
      }
      expect((body.x + 8) * direction).toBeLessThan(-2)
    }
  }
}, 15_000)

it('extends the southern divide only to the ferry edge, not across the sandbox', async () => {
  const { plan } = createJourneyWestLongRoadScenario('zh-CN', {
    market: buildPilgrimMarket, canal: buildCanalDistrict, pilgrimageWetland: buildPilgrimageWetland, reedFerry: buildReedFerry,
  })
  const group = plan.structures!.find(s => s.id === 'struct-xy-reed-divide')!
  const ids = new Set(group.brickIds)
  const bricks = plan.bricks.filter(p => ids.has(p.id))
  expect(bricks.filter(p => p.color === 'red')).toHaveLength(6)
  expect(bricks.some(p => p.color === 'green' || p.color === 'lego-28')).toBe(true)
  const moulds = [...new Set(bricks.map(p => p.brickId))]
  await prepareAnalysisGeometry(moulds.map(key => brickById.get(key)!), [])
  expect(validateBuildPlanStructural({ ...plan, bricks })).toEqual([])
  const bounds = bricks.map(p => getBrickBounds(p)!)
  expect(Math.min(...bounds.map(b => b.minZ))).toBe(110)
  expect(Math.max(...bounds.map(b => b.maxZ))).toBe(176)
  const left = plan.structures!.find(s => s.id === 'struct-xy-south-divide')!
  const original = new Set(left.brickIds)
  expect(Math.max(...plan.bricks.filter(b => original.has(b.id)).map(p => getBrickBounds(p)!.maxZ))).toBe(110)
  const height = 5.5
  const collider = createThirdPersonCollider(bricks)
  for (const z of Array.from({ length: 68 }, (_, i) => 109.5 + i)) {
    for (const direction of [-1, 1]) {
      const input = {
        forward: true, backward: false, left: false, right: false,
        jump: false, sprint: false, cameraForwardX: direction, cameraForwardZ: 0
      }
      let body = { x: -8 - direction * 6, y: 0, z, vy: 0, grounded: true, moving: false, rotationRadians: 0 }
      for (let i = 0; i < 96; i++) {
        body = stepThirdPersonPhysics(body, input, collider, 1 / (8 * THIRD_PERSON_WALK_SPEED), height)
      }
      // Native y=0 ground outside this group remains available by design.
      expect((body.x + 8) * direction >= 5, 'x at z=' + z).toBe(z < 110 || z > 176)
    }
  }
}, 15_000)

it('uses legal neutral treads and wetland banks without stray red variants', () => {
  const groups = [
    [buildHighPass(), 'struct-xy-pass-ridge'],
    [buildReedFerry(), 'struct-xy-reed-marsh'],
  ] as const
  for (const [district, id] of groups) {
    const group = district.structures.find(s => s.id === id)!
    const ids = new Set(group.brickIds)
    const bricks = district.bricks.filter(p => ids.has(p.id))
    expect(bricks.length).toBeGreaterThan(300)
    expect(bricks.some(p => p.color === 'red')).toBe(false)
    expect(bricks.every(p => brickById.get(p.brickId)?.colors.includes(p.color))).toBe(true)
  }
})

it('joins the full catalogue’s northern travel ridge exactly once, with a solid walk barrier in both directions', async () => {
  const { createDefaultWorldScenario } = await import('./worldScenarios')
  const asset = createDefaultWorldScenario('zh-CN', 'scenario-journey-west-long-road')!
  const native = asset.plan.bricks.filter(p => p.id.startsWith('xy-north-divide-'))
  const extra = asset.plan.bricks.filter(p => p.id.startsWith('xy-interval-divide-') && p.pose.zStud < 0)
  const rest = asset.plan.bricks.filter(p => !p.id.startsWith('xy-north-divide-') && !p.id.startsWith('xy-interval-divide-'))
  const outer = rest.reduce((v, b) => Math.min(v, getBrickBounds(b)!.minZ), Infinity)
  const seam = native.reduce((v, b) => Math.min(v, getBrickBounds(b)!.minZ), Infinity)
  const boxes = extra.map(b => getBrickBounds(b)!)
  expect(Math.min(...boxes.map(b => b.minZ))).toBe(outer)
  expect(Math.max(...boxes.map(b => b.maxZ))).toBe(seam)
  expect(outer).toBeLessThan(seam)
  const collider = createThirdPersonCollider([...extra, ...native])
  for (let z = outer + .5; z <= seam + .5; z++) {
    for (const direction of [-1, 1]) {
      let body = { x: -40 - direction * 6, y: 0, z, vy: 0, grounded: true, moving: false, rotationRadians: 0 }
      for (let frame = 0; frame < 96; frame++) body = stepThirdPersonPhysics(body, {
        forward: true, backward: false, left: false, right: false, jump: false, sprint: false, cameraForwardX: direction, cameraForwardZ: 0
      }, collider, 1 / (8 * THIRD_PERSON_WALK_SPEED), 5.5)
      expect((body.x + 40) * direction).toBeLessThan(-2)
    }
  }
  expect(native.filter(p => p.color === 'red')).toHaveLength(4)
  expect(native.filter(p => p.color === 'trans-orange')).toHaveLength(6)
  expect(extra.every(p => p.color !== 'red' && p.color !== 'trans-orange')).toBe(true)
}, 30_000)

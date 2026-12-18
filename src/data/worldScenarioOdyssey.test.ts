import type { WorldScenarioCondition } from '../types/world'
import { lateLandingIds, lateLandingNodes, withoutStraitLandingAdjustment } from '../../tests/odysseyLateLandings'
import { beforeAll, describe, expect, it } from 'vitest'
import { withoutRescueCopy } from '../../tests/odysseyRescue'
import { withoutWindBagCopy } from '../../tests/odysseyWindBag'
import { withoutSirenStaging } from '../../tests/odysseySirenStaging'
import { brickById } from './basicBricks'
import { getAutoHiddenRoofBrickIds } from '../lib/brickArchitecture'
import { validateSceneRoute } from '../lib/sceneArchitectureRoutes'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { createBuildGraph, getBlockingBuildPlanIssues, getBrickBounds, validateBuildPlan, validateBuildPlanBasics } from '../lib/planUtils'
import { createWorldObstacleIndex } from '../lib/worldObstacleIndex'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getWorldStoryActions } from '../lib/worldStoryActions'
import { issueWorldEntityCommand } from '../lib/worldEntity'
import { applyScenarioSimulationPass } from '../lib/worldScenarioSimulation'
import { scenarioAuthoredActions, validateWorldScenario } from '../lib/worldScenarioValidation'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import { isWorldEntityGroundPointBlockedByBricks } from '../lib/worldSimulation'
import type { WorldEvent, WorldState } from '../types/world'
import { worldEntityDefinitionById } from './worldEntityDefinitions'
import { createDefaultWorldScenarios } from './worldScenarios'
import {
  ODYSSEY_CAMPAIGN_ID,
  ODYSSEY_CLASSIC_STRUCTURE_SPECS,
  ODYSSEY_AEOLIA_ROUTE,
  ODYSSEY_CYCLOPS_ROUTE,
  ODYSSEY_ITHACA_ROUTE,
  ODYSSEY_ENTITY_IDS,
  ODYSSEY_MAP_BOUNDS,
  ODYSSEY_STRUCTURE_SPECS,
  ODYSSEY_WAYPOINTS,
  buildOdysseyAreas,
  buildOdysseyMapPlan,
  createOdysseyScenario,
} from './worldScenarioOdyssey'
import { ODYSSEY_SIREN_MAST } from './odysseyIslandShores'

it.each([
  ['zh-CN', 'classic', '原来如此！有国王坦诚相告，我这就守在桅杆旁。', 3.5],
  ['zh-CN', 'expanded', '明白了。轮班的事交给我，谁也不许碰绳结。', 3.5],
  ['en-US', 'classic', 'Then I will guard it myself beside the mast, my king!', 9],
  ['en-US', 'expanded', 'Understood, my king. I’ll make sure no one unties it.', 9],
] as const)('keeps the exact wind-bag agreement and timing (%s, %s)', (locale, edition, text, durationSeconds) => {
  const graph = createOdysseyScenario(locale, edition).additionalScenarios!.find(story =>
    story.graph.nodes.some(node => node.id === 'od-c1-say'))!.graph
  const line = graph.nodes.find(node => node.id === 'od-c1-say')
  expect(line).toMatchObject({ kind: 'dialogue', lines: [
    { id: 'od-c1-say-l1', speakerId: ODYSSEY_ENTITY_IDS.odysseus, text: expect.any(String) },
    { id: 'od-c1-say-l2', speakerId: ODYSSEY_ENTITY_IDS.eurylochus, text, durationSeconds },
  ] })
})

it.each([
  ['zh-CN', 'classic', '宫顶', '东廊'],
  ['zh-CN', 'expanded', '东廊', '宫顶'],
  ['en-US', 'classic', 'roof', 'east gallery'],
  ['en-US', 'expanded', 'east gallery', 'roof'],
] as const)('aligns the Elpenor aftermath with %s %s Circe’s palace', (locale, edition, location, wrongLocation) => {
  const asset = createOdysseyScenario(locale, edition)
  const shade = asset.world.entities.find(entity => entity.id === ODYSSEY_ENTITY_IDS.elpenorShade)
  const speech = asset.scenario!.graph.nodes.find(node => node.id === 'od-m6-elp-say')
  const loss = asset.scenario!.graph.nodes.find(node => node.id === 'od-m6-elp-act-3')
  if (speech?.kind !== 'dialogue' || loss?.kind !== 'action' || loss.action.type !== 'adjust-relationship') {
    throw new Error('Missing Elpenor aftermath')
  }
  expect(shade?.description).toContain(location)
  expect(speech.lines[0].text).toContain(location)
  expect(speech.lines[0].text).not.toContain(wrongLocation)
  expect(loss.action.trustDelta).toBe(-10)
  if (edition === 'expanded') expect(loss.action.reason).toContain(location)
})

const EPS = 1e-3

type Box2D = { minX: number; maxX: number; minZ: number; maxZ: number }

const structureBounds = (plan: ReturnType<typeof buildOdysseyMapPlan>, structureId: string) => {
  const structure = plan.structures?.find((item) => item.id === structureId)
  if (!structure) throw new Error(`Missing structure: ${structureId}`)
  const brickById = new Map(plan.bricks.map((brick) => [brick.id, brick]))
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (const id of structure.brickIds) {
    const brick = brickById.get(id)
    if (!brick) throw new Error(`Missing brick ${id} in ${structureId}`)
    const b = getBrickBounds(brick)
    if (!b) throw new Error(`Missing bounds for ${brick.brickId}`)
    minX = Math.min(minX, b.minX)
    maxX = Math.max(maxX, b.maxX)
    minY = Math.min(minY, b.minY)
    maxY = Math.max(maxY, b.maxY)
    minZ = Math.min(minZ, b.minZ)
    maxZ = Math.max(maxZ, b.maxZ)
  }
  return { minX, maxX, minY, maxY, minZ, maxZ }
}

const interiorOverlapArea2D = (a: Box2D, b: Box2D) => {
  const ox = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX)
  const oz = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ)
  return ox > EPS && oz > EPS ? ox * oz : 0
}

const isPointBlockedForActor = (
  definitionId: string,
  point: { x: number; z: number },
  bricks: ReturnType<typeof buildOdysseyMapPlan>['bricks'],
  index: ReturnType<typeof createWorldObstacleIndex>,
) => {
  const def = worldEntityDefinitionById.get(definitionId)!
  const radius = def.body.shape === 'capsule' ? def.body.radiusStuds : Math.hypot(def.body.widthStuds, def.body.depthStuds) / 2
  let floorY = 0
  for (const b of index.bounds) {
    if (b.maxY <= 0.85 && point.x + radius > b.minX && point.x - radius < b.maxX && point.z + radius > b.minZ && point.z - radius < b.maxZ) {
      if (b.maxY > floorY) floorY = b.maxY
    }
  }
  return isWorldEntityGroundPointBlockedByBricks({ definitionId, transform: { y: floorY } }, point, bricks)
}

/** 1-stud BFS walkability check inside the authored archipelago bounds. */
const canWalkWithinMap = (
  bricks: ReturnType<typeof buildOdysseyMapPlan>['bricks'],
  from: { x: number; z: number },
  to: { x: number; z: number },
  definitionId = 'wanderer-hero',
) => {
  const index = createWorldObstacleIndex(bricks)
  const key = (x: number, z: number) => `${x},${z}`
  const visited = new Set<string>([key(from.x, from.z)])
  const queue: Array<{ x: number; z: number }> = [{ x: from.x, z: from.z }]
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const

  while (queue.length > 0) {
    const cur = queue.shift()!
    if (Math.abs(cur.x - to.x) <= 1 && Math.abs(cur.z - to.z) <= 1) return true
    for (const [dx, dz] of dirs) {
      const nx = cur.x + dx
      const nz = cur.z + dz
      if (nx < ODYSSEY_MAP_BOUNDS.minX || nx > ODYSSEY_MAP_BOUNDS.maxX) continue
      if (nz < ODYSSEY_MAP_BOUNDS.minZ || nz > ODYSSEY_MAP_BOUNDS.maxZ) continue
      const k = key(nx, nz)
      if (visited.has(k)) continue
      if (isPointBlockedForActor(definitionId, { x: nx, z: nz }, bricks, index)) continue
      visited.add(k)
      queue.push({ x: nx, z: nz })
    }
  }
  return false
}

describe('The Odyssey deterministic LEGO archipelago builder (12 islands + 4 new districts + 3 mechanisms)', () => {
  const plan = buildOdysseyMapPlan('zh-CN')

  beforeAll(async () => {
    const usedDefs = Array.from(new Set(plan.bricks.map((brick) => brick.brickId)))
      .map((id) => brickById.get(id)!)
    await prepareAnalysisGeometry(usedDefs, [])
  }, 30_000)

  it('passes validateBuildPlanBasics and full structural validation with zero floating/unsupported or colliding bricks', () => {
    const basicIssues = validateBuildPlanBasics(plan)
    expect(basicIssues).toEqual([])
    const blockingIssues = getBlockingBuildPlanIssues(validateBuildPlan(plan))
    expect(blockingIssues).toEqual([])
    expect(plan.bricks.length).toBeGreaterThanOrEqual(1100)
    const troy = plan.structures!.find(structure => structure.id === 'struct-troy-shore')!
    // Only the 90 new Troy pieces raise the budget; the rest of the map keeps its ceiling.
    expect(troy.brickIds).toHaveLength(503)
    expect(plan.bricks.length - troy.brickIds.length).toBeLessThanOrEqual(4276 - 413)
  })

  it('is 100% deterministic and exports localized zh-CN / en-US structures and the expanded stone contact area', () => {
    expect(buildOdysseyMapPlan('zh-CN')).toEqual(plan)

    const enPlan = buildOdysseyMapPlan('en-US')
    expect(enPlan.structures).toHaveLength(19)
    expect(enPlan.structures![0].name).not.toBe(plan.structures![0].name)

    expect(buildOdysseyAreas('zh-CN')).toHaveLength(26)
    expect(buildOdysseyAreas('zh-CN', 'classic')).toHaveLength(25)
    expect(buildOdysseyAreas('en-US')).toHaveLength(26)
  })

  it('keeps only the Troy rear lodging in the two-stud northern extension', () => {
    const troy = new Set(plan.structures!.find(structure => structure.id === 'struct-troy-shore')!.brickIds)
    const northern: number[] = []
    for (const brick of plan.bricks) {
      const b = getBrickBounds(brick)
      expect(b, `missing bounds for ${brick.id} (${brick.brickId})`).toBeDefined()
      expect(b!.minX, `${brick.id} minX`).toBeGreaterThanOrEqual(ODYSSEY_MAP_BOUNDS.minX - EPS)
      expect(b!.maxX, `${brick.id} maxX`).toBeLessThanOrEqual(ODYSSEY_MAP_BOUNDS.maxX + EPS)
      expect(b!.minZ, `${brick.id} minZ`).toBeGreaterThanOrEqual(ODYSSEY_MAP_BOUNDS.minZ - EPS)
      if (b!.minZ < -45 - EPS) {
        expect(troy.has(brick.id), brick.id).toBe(true)
        expect(b!.maxX, brick.id).toBeLessThanOrEqual(-63 + EPS)
        northern.push(b!.minZ)
      }
      expect(b!.maxZ, `${brick.id} maxZ`).toBeLessThanOrEqual(ODYSSEY_MAP_BOUNDS.maxZ + EPS)
      expect(b!.minY, `${brick.id} minY`).toBeGreaterThanOrEqual(-EPS)
    }
    expect(Math.min(...northern)).toBeCloseTo(-47)
  })

  it('matches all 12 islands and four extension boxes with zero pairwise overlap and nests all 3 mechanisms strictly inside their parents', () => {
    expect(plan.structures).toHaveLength(19)

    const topSpecs = ODYSSEY_STRUCTURE_SPECS.filter((spec) => !spec.parentId)
    const subSpecs = ODYSSEY_STRUCTURE_SPECS.filter((spec) => Boolean(spec.parentId))
    expect(topSpecs).toHaveLength(16)
    expect(subSpecs).toHaveLength(3)

    const computed: Array<{ id: string; box: Box2D }> = []
    for (const spec of topSpecs) {
      const b = structureBounds(plan, spec.id)
      expect(b.minX, `${spec.id} minX`).toBeCloseTo(spec.bounds.minX, 2)
      expect(b.maxX, `${spec.id} maxX`).toBeCloseTo(spec.bounds.maxX, 2)
      expect(b.minZ, `${spec.id} minZ`).toBeCloseTo(spec.bounds.minZ, 2)
      expect(b.maxZ, `${spec.id} maxZ`).toBeCloseTo(spec.bounds.maxZ, 2)
      computed.push({ id: spec.id, box: b })
    }

    for (let i = 0; i < computed.length; i += 1) {
      for (let j = i + 1; j < computed.length; j += 1) {
        const area = interiorOverlapArea2D(computed[i].box, computed[j].box)
        expect(area, `overlap between ${computed[i].id} and ${computed[j].id}`).toBe(0)
      }
    }

    for (const sub of subSpecs) {
      const childBox = structureBounds(plan, sub.id)
      const parentBox = structureBounds(plan, sub.parentId!)
      expect(childBox.minX).toBeGreaterThanOrEqual(parentBox.minX - EPS)
      expect(childBox.maxX).toBeLessThanOrEqual(parentBox.maxX + EPS)
      expect(childBox.minZ).toBeGreaterThanOrEqual(parentBox.minZ - EPS)
      expect(childBox.maxZ).toBeLessThanOrEqual(parentBox.maxZ + EPS)
    }
  })

  it('has zero 3D bounding-box overlap between any two placed bricks across the entire archipelago', () => {
    const boxes = plan.bricks.map((brick) => ({ id: brick.id, brickId: brick.brickId, b: getBrickBounds(brick)! }))
    for (let i = 0; i < boxes.length; i += 1) {
      const a = boxes[i]
      for (let j = i + 1; j < boxes.length; j += 1) {
        const c = boxes[j]
        const ox = Math.min(a.b.maxX, c.b.maxX) - Math.max(a.b.minX, c.b.minX)
        if (ox <= EPS) continue
        const oz = Math.min(a.b.maxZ, c.b.maxZ) - Math.max(a.b.minZ, c.b.minZ)
        if (oz <= EPS) continue
        const oy = Math.min(a.b.maxY, c.b.maxY) - Math.max(a.b.minY, c.b.minY)
        if (oy <= 0.22) continue
        throw new Error(`3D brick overlap between ${a.id} (${a.brickId}) and ${c.id} (${c.brickId}): ${ox.toFixed(2)}x${oy.toFixed(2)}x${oz.toFixed(2)}`)
      }
    }
  })

  it('keeps Aeolia connected around a hollow roof and limits its cutaway to the audience hall', () => {
    const island = plan.structures!.find(s => s.id === 'struct-aeolia')!
    const members = new Set(island.brickIds)
    const roof = new Set(island.roofBrickIds)
    expect(createBuildGraph(plan.bricks.filter(b => members.has(b.id))).components).toHaveLength(1)
    const lantern = plan.bricks.filter(b => roof.has(b.id))
    expect(createBuildGraph(lantern).components).toHaveLength(1)
    for (const brick of lantern) {
      const box = getBrickBounds(brick)!
      expect(interiorOverlapArea2D(box, { minX: 8, maxX: 14, minZ: -39, maxZ: -33 }), brick.id).toBeLessThan(EPS)
    }
    const { world } = createOdysseyScenario()
    const hero = world.entities.find(e => e.controller === 'player')!
    const king = world.entities.find(e => e.id === ODYSSEY_ENTITY_IDS.aeolus)!
    const staticMap = createOdysseyScenario('zh-CN', 'expanded', 'expanded', 'static')
    const oldPost = staticMap.world.entities.find(e => e.id === king.id)!
    expect(oldPost.transform).toMatchObject({ x: 13, y: .4, z: -34 })
    // The playable map puts the host within reach of the landing, even
    // when the six surviving sailors occupy every adjacent approach.
    const landing = ODYSSEY_AEOLIA_ROUTE.find(p => p.id === 'landfall')!
    expect(king.transform).toMatchObject({ x: landing.x, y: landing.y, z: landing.z + 1.6 })
    expect(king.autonomy.holdPositionWhenIdle).toBe(true)
    const at = (mark: string) => {
      const point = ODYSSEY_AEOLIA_ROUTE.find(p => p.id === mark)!
      const player = { ...hero, transform: { ...hero.transform, ...point } }
      return getAutoHiddenRoofBrickIds(plan.structures, plan.bricks, { ...world, entities: [player] })
    }
    expect(at('landfall')).toEqual(island.roofBrickIds)
    expect(at('aeolus')).toEqual(island.roofBrickIds)
    for (const mark of ['bronze-quay', 'wind-gate', 'stair-foot', 'wind-lookout']) expect(at(mark)).toEqual([])
    expect(canWalkWithinMap(plan.bricks, ODYSSEY_WAYPOINTS.aeoliaHall, { x: 13, z: -12 })).toBe(false)
  })

  it('climbs from the bronze quay through the wind hall and back from the high lookout without jumping', () => {
    const collider = createThirdPersonCollider(plan.bricks)
    for (const path of [ODYSSEY_AEOLIA_ROUTE, [...ODYSSEY_AEOLIA_ROUTE].reverse()]) {
      const route = validateSceneRoute(plan.bricks, path)
      expect(route.failure).toBeUndefined()
      expect(route.minHeadroomStuds).toBeGreaterThanOrEqual(5.5)
      const { x, y, z } = route.checkpoints[0]
      let player = { x, y, z, rotationRadians: 0, vy: 0, grounded: true, moving: false }
      for (const next of path.slice(1)) {
        const dx = next.x - player.x, dz = next.z - player.z
        const move = {
          forward: true, backward: false, left: false, right: false, sprint: false, jump: false,
          cameraForwardX: Math.sign(dx), cameraForwardZ: Math.sign(dz),
        }
        for (let i = 0; i < 8 * (Math.abs(dx) + Math.abs(dz)); i++) {
          player = stepThirdPersonPhysics(player, move, collider, 1 / (8 * THIRD_PERSON_WALK_SPEED), 5.5)
        }
        // Keep gravity running until the player lands after the last riser.
        for (let i = 0; i < 30 && !player.grounded; i++) {
          player = stepThirdPersonPhysics(player, { ...move, forward: false }, collider, 1 / 60, 5.5)
        }
        expect(player, next.id).toMatchObject({ x: next.x, z: next.z, grounded: true })
        expect(player.y, next.id).toBeCloseTo(next.y)
      }
    }
  })

  it('ties the full Ithaca roof to eight column capitals, independently of the contest mechanism', () => {
    const palace = plan.structures!.find((s) => s.id === 'struct-ithaca-palace')!
    const members = new Set(palace.brickIds)
    const roof = new Set(palace.roofBrickIds)
    const graph = createBuildGraph(plan.bricks.filter((brick) => members.has(brick.id)))
    const capitals = new Set<string>()
    const covered = new Set<string>()
    for (const id of roof) {
      expect(graph.groundedIds.has(id), id).toBe(true)
      for (const neighbor of graph.attachmentEdges.get(id) ?? []) {
        if (!roof.has(neighbor)) capitals.add(neighbor)
      }
      const b = graph.boundsById.get(id)!
      for (let x = Math.round(b.minX); x < Math.round(b.maxX); x += 1) {
        for (let z = Math.round(b.minZ); z < Math.round(b.maxZ); z += 1) covered.add(`${x},${z}`)
      }
    }
    expect(capitals.size).toBe(8)
    for (let x = 28; x < 52; x += 1) {
      for (let z = 14; z < 38; z += 1) expect(covered.has(`${x},${z}`)).toBe(true)
    }
  })

  it('holds four independent awnings on the market posts and cuts away only their roofs on approach', () => {
    const market = plan.structures!.find(s => s.id === 'struct-ithaca-agora')!
    const roof = new Set(market.roofBrickIds)
    const canopies = createBuildGraph(plan.bricks.filter(piece => roof.has(piece.id))).components
    expect(canopies).toHaveLength(4)
    const members = new Set(market.brickIds)
    const marketGraph = createBuildGraph(plan.bricks.filter(piece => members.has(piece.id)))
    for (const canopy of canopies) {
      const supports = new Set(canopy.flatMap(({ id }) =>
        [...marketGraph.attachmentEdges.get(id) ?? []].filter(neighbor => !roof.has(neighbor))))
      expect(supports.size).toBe(4)
      expect(canopy.every(piece => marketGraph.groundedIds.has(piece.id))).toBe(true)
    }

    const { world } = createOdysseyScenario()
    const hero = world.entities.find(e => e.controller === 'player')!
    // Walk up to a stall from the white lane, leaving the palace roof visible.
    const approach = [{ id: 'lane', x: 7, z: 57 }, { id: 'counter', x: 7, z: 51 }]
    expect(validateSceneRoute(plan.bricks, approach).valid).toBe(true)
    const player = { ...hero, transform: { ...hero.transform, x: 7, z: 51, y: 0.4 } }
    expect(getAutoHiddenRoofBrickIds(plan.structures, plan.bricks, { ...world, entities: [player] })).toEqual(market.roofBrickIds)
  })

  it('keeps the disguised hero’s route open from the nurse to Penelope and back to the dais after the contest appears', () => {
    const contest = new Set(plan.structures!.find((s) => s.id === 'struct-axe-line')!.brickIds)
    const before = plan.bricks.filter((brick) => !contest.has(brick.id))
    const nurse = { x: 46, z: 33 }
    const chamber = { x: 54, z: 38 }
    const dais = { x: 31, z: 26 }
    expect(canWalkWithinMap(before, ODYSSEY_WAYPOINTS.ithacaHall, nurse, 'wanderer-beggar')).toBe(true)
    expect(canWalkWithinMap(before, nurse, chamber, 'wanderer-beggar')).toBe(true)
    expect(canWalkWithinMap(plan.bricks, chamber, dais, 'wanderer-beggar')).toBe(true)
  })

  it.each([
    { name: 'Ithaca cottage', x: 14, z: 37, dx: -1, dz: 0, distance: 9, clearance: 5.6 },
    // The far side of the portico has one stud before the sealed island
    // boundary. Walk the last half stud beyond the integer route by hand.
    { name: 'Helios portico', x: -42, z: 21, dx: 0, dz: -1, distance: 5.5, clearance: 6 },
  ])('walks into the $name and back at full height', ({ x, z, dx, dz, distance, clearance }) => {
    const route = validateSceneRoute(plan.bricks, [
      { id: 'outside', x, z }, { id: 'inside', x: x + dx * Math.floor(distance), z: z + dz * Math.floor(distance) },
    ])
    expect(route.failure).toBeUndefined()
    expect(route.minHeadroomStuds).toBeCloseTo(clearance)
    const collider = createThirdPersonCollider(plan.bricks)
    const y = route.checkpoints[0].y
    let player = { x, y, z, vy: 0, rotationRadians: 0, moving: false, grounded: true }
    for (const direction of [1, -1]) {
      const move = {
        forward: true, backward: false, left: false, right: false, jump: false, sprint: false,
        cameraForwardX: dx * direction, cameraForwardZ: dz * direction,
      }
      for (let tick = 0; tick < 8 * distance; tick++) {
        player = stepThirdPersonPhysics(player, move, collider, 1 / (8 * THIRD_PERSON_WALK_SPEED), 5.5)
      }
      const d = direction > 0 ? distance : 0
      expect(player).toMatchObject({ x: x + d * dx, z: z + d * dz, y, grounded: true })
    }
  })

  it('cuts away the cottage roof only when the hero enters, not while crossing the yard', () => {
    const { world } = createOdysseyScenario()
    const hero = world.entities.find(e => e.controller === 'player')!
    const roof = plan.structures!.find(s => s.id === 'struct-ithaca-shore')!.roofBrickIds!
    const hidden = (x: number) => getAutoHiddenRoofBrickIds(plan.structures, plan.bricks, {
      ...world, entities: [{ ...hero, transform: { ...hero.transform, x, y: .4, z: 37 } }],
    })
    expect(roof.length).toBeGreaterThan(0)
    expect(hidden(14)).toEqual([])
    expect(hidden(5)).toEqual(roof)
  })

  it.each(['zh-CN', 'en-US'] as const)('directs the timed rescue to the lower gallery in %s', locale => {
    const site = locale === 'zh-CN' ? '东廊' : 'east gallery'
    const roof = locale === 'zh-CN' ? '屋顶' : 'roof'
    const classic = createOdysseyScenario(locale, 'classic')
    const expanded = createOdysseyScenario(locale)
    const countdown = (asset: typeof classic) => asset.scenario!.graph.nodes.find(n => n.id === 'od-m5-sail-wait')
    expect(countdown(classic)?.description).toContain(roof)
    expect(countdown(expanded)?.description).toContain(site)
    const crew = expanded.additionalScenarios!.find(s => s.id === 'od-side-crew')!.graph.nodes
    const task = crew.find(n => n.id === 'od-c2')
    expect(task?.description).toContain(site)
    expect(task?.kind === 'wait' && task.cases.find(c => c.id === 'wake')?.label).toContain(site)
    const hints = [...expanded.scenario!.graph.nodes, ...crew].filter(n =>
      ['od-m5-act-13', 'od-c2-say', 'od-c2-act-1'].includes(n.id))
    expect(hints).toHaveLength(3)
    for (const hint of hints) {
      const text = JSON.stringify(hint).toLowerCase()
      expect(text).toContain(site)
      expect(text).not.toMatch(/屋顶|宫顶|roof/)
    }
  })

  it.each(['zh-CN', 'en-US'] as const)('stages the expanded Siren scene at the physical mast in %s', locale => {
    const expanded = createOdysseyScenario(locale)
    const main = expanded.scenario!.graph.nodes
    const crew = expanded.additionalScenarios!.find(s => s.id === 'od-side-crew')!.graph.nodes
    const bound = main.find(n => n.id === 'od-m7-bound-say')
    const order = crew.find(n => n.id === 'od-c3-say')
    const pending = crew.find(n => n.id === 'od-c3-clue')
    expect(bound?.kind === 'dialogue' && bound.lines[0]).toMatchObject({
      speakerId: ODYSSEY_ENTITY_IDS.eurylochus, listenerId: ODYSSEY_ENTITY_IDS.odysseus, text: expect.stringMatching(/桅杆到了|Here is the mast/),
    })
    expect(order?.kind === 'dialogue' && order.lines[0].text).toMatch(/等我走到桅杆旁|Once I reach the mast/)
    expect(pending?.kind === 'action' && pending.action.type === 'grant-clue' && pending.action.clue.text).toMatch(/等你走到桅杆旁|when you reach the mast/)
    const song = buildOdysseyAreas(locale).find(a => a.id === 'od-area-siren-song')
    expect(song).toMatchObject({ waypointY: ODYSSEY_SIREN_MAST.y, shape: { kind: 'box', minX: 14, maxX: 17, minZ: 2.5, maxZ: 4.5 } })
    expect(buildOdysseyAreas(locale, 'classic').find(a => a.id === song?.id)?.shape)
      .toEqual({ kind: 'circle', x: 15, z: -2, radius: 8 })
  })

  it('keeps a playable classic edition and opens the four new districts only in the expanded edition', () => {
    const classic = createOdysseyScenario('zh-CN', 'classic')
    expect(classic.plan.structures!.map(s => s.id)).toEqual(ODYSSEY_CLASSIC_STRUCTURE_SPECS.map(s => s.id))
    expect(classic.plan.structures).toHaveLength(15)
    expect(classic.plan.bricks).toHaveLength(2500)
    expect(getBlockingBuildPlanIssues(validateBuildPlan(classic.plan))).toEqual([])
    expect(canWalkWithinMap(classic.plan.bricks, ODYSSEY_WAYPOINTS.ithacaShore, ODYSSEY_WAYPOINTS.ithacaHall)).toBe(true)
    expect(validateSceneRoute(classic.plan.bricks, ODYSSEY_ITHACA_ROUTE).valid).toBe(false)
    // Compare the editions using the static-architecture compiler's script;
    // below we independently drive the actual playable voyage, not a timer.
    const expanded = createOdysseyScenario('zh-CN', 'expanded', 'expanded', 'static')
    expect(expanded.plan).toEqual(plan)
    expect(expanded.world.voyage).toBeUndefined()
    expect(classic.world.voyage).toBeUndefined()
    const playable = createOdysseyScenario()
    const outsidePassage = (scenario: typeof playable) => scenario.scenario!.graph.nodes
      .filter(n => !n.id.startsWith('od-m1-')).map(n => ({ ...n, position: undefined }))
    expect(outsidePassage(playable)).toEqual(outsidePassage(expanded))
    expect(playable.additionalScenarios).toEqual(expanded.additionalScenarios)
    expect(playable.scenario!.graph.nodes.some(n => n.id === 'od-m1-tp' || n.id === 'od-m1-sail-d')).toBe(false)
    expect(expanded.world.entities.map(e => e.transform)).toEqual(classic.world.entities.map(e => e.transform))
    expect(expanded.world.hiddenTargets).toEqual(classic.world.hiddenTargets)
    const staging = [
      'od-m1-hearth', 'od-m1-guard', 'od-m1-hold',
      ...Array.from({ length: 6 }, (_, i) => `od-m4-landfall-${i + 1}`),
    ]
    // Compare the unchanged cross-edition content strictly. These are the
    // exact rows rewritten for physically opening the expanded stone door.
    const stoneRows = new Set([
      'od-m2-blind-act-1', 'od-m2-blind-act-2', 'od-m2-blind-act-3',
      'od-m2-open-2', 'od-m2-open-3', 'od-m2-open-4', 'od-m2-open-5',
      'od-m2-shoulder', 'od-m2-guide', 'od-m2-clear-passage', 'od-m2-heave', 'od-m2-release',
    ])
    const row = (asset: typeof classic, id: string) => asset.scenario!.graph.nodes.find(n => n.id === id)
    expect(row(expanded, 'od-m2-blind-act-1')).toMatchObject({ action: { type: 'set-health', entityId: E.polyphemus, value: .5 } })
    expect(row(expanded, 'od-m2-blind-act-2')).toMatchObject({ action: { command: { type: 'guard', target: { id: 'point:-13.5,0.4,-32' } } } })
    expect(row(expanded, 'od-m2-open-2')).toMatchObject({ action: { command: { type: 'move', target: { id: 'point:-22,0,-32' } } } })
    expect(row(expanded, 'od-m2-open-3')).toMatchObject({ action: { type: 'grant-clue', clue: { id: 'od-clue-nobody' } } })
    expect(row(expanded, 'od-m2-open-4')).toMatchObject({ action: { type: 'adjust-relationship', trustDelta: 10 } })
    expect(row(expanded, 'od-m2-open-5')).toMatchObject({ action: { type: 'add-story', title: '启航倒计时 25 息' } })
    expect(row(classic, 'od-m2-blind-act-1')).toMatchObject({ action: { type: 'grant-clue', clue: { id: 'od-clue-nobody' } } })
    expect(row(classic, 'od-m2-blind-act-3')).toMatchObject({ action: { command: { type: 'move', target: { id: 'point:-22,0,-32' } } } })
    expect(row(classic, 'od-m2-shoulder')).toBeUndefined()
    const cameraArrivals = (asset: typeof classic) => asset.scenario!.graph.nodes.flatMap(node =>
      node.kind === 'action' && node.action.type === 'teleport' && node.action.focusCamera ? [node.id] : [],
    )
    // One authored transition per story beat, never one per passenger.
    for (const [asset, total, crossings] of [[classic, 29, 11], [expanded, 52, 11], [playable, 51, 10]] as const) {
      const moves = [asset.scenario!, ...asset.additionalScenarios!].flatMap(sc => sc.graph.nodes.flatMap(node =>
        node.kind === 'action' && node.action.type === 'teleport' ? [node.action] : [],
      ))
      expect(moves).toHaveLength(total)
      const effects = moves.filter(move => move.animation)
      expect(effects.filter(move => move.entityId === E.odysseus)).toHaveLength(crossings)
      expect(effects.filter(move => move.entityId !== E.odysseus).map(move => move.entityId).sort())
        .toEqual([E.athena, E.hermes, E.sailor4, E.sailor4].sort())
      for (const move of effects) {
        expect(move.animation).toMatchObject({ path: 'instant', travelEffects: [] })
        if (move.entityId === E.hermes) {
          expect(move.animation).toMatchObject({ durationSeconds: 1.2, arrivalEffects: ['spark', 'mist', 'fade'] })
          expect(move.focusCamera).not.toBe(true)
        } else {
          expect(move.animation!.durationSeconds).toBeGreaterThanOrEqual(1.6)
        }
      }
    }
    expect(cameraArrivals(classic)).toEqual([])
    expect(cameraArrivals(expanded)).toEqual([
      'od-m1-tp', 'od-m2-tp-aeolia', 'od-m3-tp', 'od-m4-tp-aeaea', 'od-m5-tp-underworld', 'od-m6-tp-siren',
      'od-m7-tp-strait', 'od-m8-tp-thrinacia', 'od-m9-tp-ogygia', 'od-m9-tp-ithaca', 'od-m10-tp-ithaca',
    ])
    expect(row(expanded, 'od-m7-tp-strait')).toMatchObject({ action: { target: { id: 'point:36,0,-3' } } })
    expect(row(classic, 'od-m7-tp-strait')).toMatchObject({ action: { target: { id: 'point:35,0,-3' } } })
    const lateNodesOf = (asset: typeof classic) => asset.scenario!.graph.nodes.filter(node => lateLandingIds.has(node.id))
    expect(lateNodesOf(classic)).toEqual([])
    expect(lateNodesOf(expanded).map(({ id, kind }) => `${id}:${kind}`).sort())
      .toEqual(lateLandingNodes.map(({ id, kind }) => `${id}:${kind}`).sort())
    for (const node of lateNodesOf(expanded)) {
      if (node.kind !== 'action' || node.action.type !== 'teleport') continue
      expect(node.action).toMatchObject({ type: 'teleport', suppressAreaEvents: true })
      expect(node.action).not.toHaveProperty('focusCamera')
      expect(node.action).not.toHaveProperty('animation')
      const entityId = node.action.entityId
      const guardId = node.id.replace(/-(\d+)$/, '-check-$1')
      const conditions: WorldScenarioCondition[] = [
        { type: 'party-member', leaderId: E.odysseus, entityId, status: 'active' },
        { type: 'entity-alive', entityId, alive: true },
        { type: 'visibility', target: { kind: 'entity', id: entityId }, visible: true },
        { type: 'entity-downed', entityId, downed: false },
      ]
      if (entityId === E.elpenor) conditions.push({ type: 'clue', entityId: E.odysseus, clueId: 'od-clue-elpenor-safe' })
      expect(row(expanded, guardId)).toMatchObject({ kind: 'check', cases: [{ id: 'ready', conditions: { mode: 'all', conditions } }] })
    }
    const content = (asset: typeof classic) => asset.scenario!.graph.nodes.map(withoutRescueCopy).map(withoutSirenStaging).map(withoutStraitLandingAdjustment)
      .filter(node => !staging.includes(node.id) && !stoneRows.has(node.id) && !lateLandingIds.has(node.id)).map(node => {
        if (node.kind === 'dialogue' && node.id === 'od-m11-say') {
          expect(node.lines[0].text).toContain(asset === classic ? '北方欧迈俄斯' : '南方欧迈俄斯')
          return { ...node, position: undefined, lines: node.lines.map(line => ({ ...line, text: line.text.replace('南方欧迈俄斯', '北方欧迈俄斯') })) }
        }
        if (node.kind === 'action' && node.action.type === 'set-faction' && node.id.startsWith('od-m13-peace-act-')) {
          expect(node.action.ceasefire).toBe(asset === classic ? undefined : true)
          return { ...node, position: undefined, action: { ...node.action, ceasefire: undefined } }
        }
        if (node.kind !== 'action' || node.action.type !== 'teleport') return { ...node, position: undefined }
        const action = { ...node.action }
        delete action.focusCamera // Display-only metadata, never a change to the campaign.
        return { ...node, action, position: undefined }
      })
    expect(content(expanded)).toEqual(content(classic))
    expect(classic.scenario!.graph.nodes.some(node => staging.includes(node.id))).toBe(false)
    expect(expanded.scenario!.graph.nodes.filter(node => staging.includes(node.id)).map(node => node.id)).toEqual(staging)
    const sideContent = (asset: typeof classic) => asset.additionalScenarios!.slice(0, 3).map(s => ({
      ...s, graph: { ...s.graph, nodes: s.graph.nodes.map(withoutRescueCopy).map(withoutSirenStaging).map(withoutWindBagCopy) },
    }))
    expect(sideContent(expanded)).toEqual(sideContent(classic))
    const house = (asset: typeof classic) => asset.additionalScenarios!.find(s => s.id === 'od-side-ithaca')!.graph
    expect(house(classic).nodes.find(n => n.id === 'od-t1-show-son-2')).toMatchObject({
      action: { command: { type: 'move', target: { kind: 'structure', id: 'struct-ithaca-shore' } } },
    })
    for (const [id, point] of [['od-t1-show-son-2', 'point:12,0.4,35'], ['od-t2-gate', 'point:22,0.4,27']]) {
      expect(house(expanded).nodes.find(n => n.id === id)).toMatchObject({
        action: { type: 'issue-command', entityId: ODYSSEY_ENTITY_IDS.telemachus, command: { type: 'guard', target: { kind: 'waypoint', id: point } } },
      })
    }
    expect(classic.world.entities.some(e => e.autonomy.holdPositionWhenIdle || e.autonomy.longPlayerRoutes)).toBe(false)
  })

  it('connects the landing, market, fountain, palace, sanctuary and beacon without opening the island to the sea', () => {
    const route = validateSceneRoute(plan.bricks, ODYSSEY_ITHACA_ROUTE)
    expect(route.failure).toBeUndefined()
    expect(route.valid).toBe(true)
    expect(route.lengthStuds).toBeGreaterThan(200)
    expect(route.maxStepStuds).toBeLessThanOrEqual(0.4)
    expect(route.minHeadroomStuds).toBeGreaterThanOrEqual(5.5)
    expect(route.checkpoints.every(({ y }) => y >= 0.4)).toBe(true)
    expect(validateSceneRoute(plan.bricks, [...ODYSSEY_ITHACA_ROUTE].reverse()).valid).toBe(true)
    const end = ODYSSEY_ITHACA_ROUTE.at(-1)!
    expect(canWalkWithinMap(plan.bricks, end, { x: 67, z: 70 })).toBe(false)
    expect(canWalkWithinMap(plan.bricks, end, ODYSSEY_WAYPOINTS.sirenWest)).toBe(false)
  })

  it('opens the sheepfold and hearth to a reversible no-jump escape via the lookout and black ship', () => {
    const boulder = new Set(plan.structures!.find(s => s.id === 'struct-cyclops-boulder')!.brickIds)
    const sealed = validateSceneRoute(plan.bricks, ODYSSEY_CYCLOPS_ROUTE)
    expect(sealed.failure).toMatchObject({ reason: 'blocked', to: 'boulder' })
    expect(boulder.has(sealed.failure!.brickId!)).toBe(true)
    const visible = plan.bricks.filter(brick => !boulder.has(brick.id))
    const collider = createThirdPersonCollider(visible)
    for (const path of [ODYSSEY_CYCLOPS_ROUTE, [...ODYSSEY_CYCLOPS_ROUTE].reverse()]) {
      const route = validateSceneRoute(visible, path)
      expect(route.failure).toBeUndefined()
      expect(route.maxStepStuds).toBeLessThanOrEqual(.4)
      const { x, y, z } = route.checkpoints[0]
      let player = { x, y, z, rotationRadians: 0, vy: 0, grounded: true, moving: false }
      for (const next of route.checkpoints.slice(1)) {
        const dx = next.x - player.x, dz = next.z - player.z
        const move = {
          forward: true, backward: false, left: false, right: false, sprint: false, jump: false,
          cameraForwardX: Math.sign(dx), cameraForwardZ: Math.sign(dz),
        }
        for (let i = 0; i < 8 * (Math.abs(dx) + Math.abs(dz)); i++) {
          player = stepThirdPersonPhysics(player, move, collider, 1 / (8 * THIRD_PERSON_WALK_SPEED), 5.5)
        }
        expect(player, next.id).toMatchObject({ x: next.x, z: next.z })
      }
    }
    const end = ODYSSEY_CYCLOPS_ROUTE.at(-1)!
    expect(canWalkWithinMap(visible, end, { x: -30, z: -26 })).toBe(false)
    expect(canWalkWithinMap(visible, end, ODYSSEY_WAYPOINTS.underworld)).toBe(false)
  })

  it('keeps all 17 waypoints standable, enforces strict island walking isolation, and tests Cyclops boulder & Ithaca gate connectivity', () => {
    const index = createWorldObstacleIndex(plan.bricks)
    for (const [name, point] of Object.entries(ODYSSEY_WAYPOINTS)) {
      expect(
        isPointBlockedForActor('wanderer-hero', point, plan.bricks, index),
        `waypoint ${name} (${point.x},${point.z}) should be standable`,
      ).toBe(false)
    }

    // Chapter 7 test #3: from Troy, EVERY other island is unreachable on foot!
    const troy = ODYSSEY_WAYPOINTS.troy
    for (const [name, target] of Object.entries(ODYSSEY_WAYPOINTS)) {
      if (name === 'troy') continue
      expect(canWalkWithinMap(plan.bricks, troy, target), `Troy must not walk to ${name}`).toBe(false)
    }

    // Cyclops boulder blocks cave -> shore when visible, opens cave -> shore when hidden
    expect(canWalkWithinMap(plan.bricks, ODYSSEY_WAYPOINTS.cyclopsCaveIn, ODYSSEY_WAYPOINTS.cyclopsShore)).toBe(false)
    const boulderIds = new Set(plan.structures!.find((s) => s.id === 'struct-cyclops-boulder')!.brickIds)
    const withoutBoulder = plan.bricks.filter((b) => !boulderIds.has(b.id))
    expect(canWalkWithinMap(withoutBoulder, ODYSSEY_WAYPOINTS.cyclopsCaveIn, ODYSSEY_WAYPOINTS.cyclopsShore)).toBe(true)
    // Even with boulder hidden, Cyclops island remains sealed from Troy & Aeolia
    expect(canWalkWithinMap(withoutBoulder, ODYSSEY_WAYPOINTS.cyclopsShore, ODYSSEY_WAYPOINTS.aeoliaHall)).toBe(false)

    // Ithaca Shore <-> Ithaca Palace is walkably connected through the palace gate, yet isolated from Ogygia
    expect(canWalkWithinMap(plan.bricks, ODYSSEY_WAYPOINTS.ithacaShore, ODYSSEY_WAYPOINTS.ithacaHall)).toBe(true)
    expect(canWalkWithinMap(plan.bricks, ODYSSEY_WAYPOINTS.ithacaShore, ODYSSEY_WAYPOINTS.ogygiaShore)).toBe(false)

    // Strait: west entry reaches both Scylla north channel and Charybdis south channel
    expect(canWalkWithinMap(plan.bricks, ODYSSEY_WAYPOINTS.straitWest, { x: 46, z: -8 })).toBe(true)
    expect(canWalkWithinMap(plan.bricks, ODYSSEY_WAYPOINTS.straitWest, { x: 48, z: 1 })).toBe(true)
  }, 15_000)
})

const E = ODYSSEY_ENTITY_IDS

const makePlayableOdysseyWorld = () => {
  const asset = createOdysseyScenario('zh-CN')
  const scenarios = [asset.scenario!, ...(asset.additionalScenarios ?? [])]
  const world: WorldState = { ...asset.world, scenarios }
  return { asset, world }
}

const syncAreaEvents = (
  previousEntities: WorldState['entities'],
  state: WorldState,
  plan: ReturnType<typeof buildOdysseyMapPlan>,
): { world: WorldState; addedEvents: number } => {
  const hiddenIds = new Set(
    state.hiddenTargets.filter((target) => target.kind === 'entity').map((target) => target.id),
  )
  const prevVisible = previousEntities.filter((entity) => !hiddenIds.has(entity.id))
  const nextVisible = state.entities.filter((entity) => !hiddenIds.has(entity.id)).map((entity) => ({ ...entity }))
  const areaEvents: WorldEvent[] = []
  applyScenarioSimulationPass(prevVisible, nextVisible, areaEvents, state.elapsedSeconds, state.scenarios, plan)
  const visibleById = new Map(nextVisible.map((entity) => [entity.id, entity]))
  const entities = state.entities.map((entity) => visibleById.get(entity.id) ?? entity)
  return {
    world: areaEvents.length > 0 ? { ...state, entities, events: [...state.events, ...areaEvents] } : { ...state, entities },
    addedEvents: areaEvents.length,
  }
}

const advanceStory = (
  state: WorldState,
  plan: ReturnType<typeof buildOdysseyMapPlan>,
  timeSeconds: number,
  ...newEvents: WorldEvent[]
): WorldState => {
  let current: WorldState = {
    ...state,
    elapsedSeconds: timeSeconds,
    events: [...state.events, ...newEvents],
  }
  if (timeSeconds === 0 && newEvents.length === 0) {
    current = syncAreaEvents(current.entities, current, plan).world
  }
  for (let i = 0; i < 16; i += 1) {
    const beforeEntities = current.entities
    current = advanceWorldScenarios(current, { plan })
    const synced = syncAreaEvents(beforeEntities, current, plan)
    current = synced.world
    if (synced.addedEvents > 0) continue
    // A timeline skip cannot move a ship. Drive the actual simulation for
    // this leg even in the event-based harness that checks all five endings.
    if (current.voyage?.phase === 'boarding' || current.voyage?.phase === 'sailing' || current.voyage?.walking) {
      const sailing = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false, suspendAutomaticControllers: true }
      const paused = current.paused
      current = { ...current, paused: false }
      for (let tick = 0; tick < 350 && (current.voyage?.walking || current.voyage?.phase !== 'docked'); tick++) {
        current = advanceWorldSimulationSteps(current, plan, 1, sailing)
      }
      expect(current.voyage?.phase).toBe('docked')
      expect(current.voyage?.walking).toBeUndefined()
      current = { ...current, paused }
      continue
    }
    // Like the galley, a character must actually walk to an authored mark.
    // A clock jump must never stand in for contact with the sealed stone.
    const atPush = () => current.scenarios.some(sc => sc.graphState?.tokens.some(tok =>
      tok.nodeId === 'od-m2-shoulder' || tok.nodeId === 'od-m2-clear-passage'))
    if (atPush()) {
      const paused = current.paused
      current = { ...current, paused: false }
      for (let tick = 0; tick < 120 && atPush(); tick++)
        current = advanceWorldSimulationSteps(current, plan, 1, {
          enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false,
        })
      expect(atPush()).toBe(false)
      current = { ...current, paused }
      continue
    }
    const hasPendingDialogue = current.scenarios.some((sc) => sc.graphState?.tokens.some((tok) => tok.status === 'dialogue' || tok.status === 'queued'))
    if (hasPendingDialogue) {
      current = { ...current, elapsedSeconds: current.elapsedSeconds + 15 }
      continue
    }
    const nextDelay = current.scenarios
      .flatMap((sc) => sc.graphState?.tokens ?? [])
      .filter((tok) => tok.status === 'delay' && tok.readyAtSeconds !== undefined)
      .reduce<number | undefined>((min, tok) => min === undefined ? tok.readyAtSeconds : Math.min(min, tok.readyAtSeconds!), undefined)
    if (nextDelay !== undefined && nextDelay > current.elapsedSeconds) {
      current = { ...current, elapsedSeconds: nextDelay + 0.1 }
      continue
    }
    break
  }
  return current
}

const ev = (id: string, timeSeconds: number, type: WorldEvent['type'], actorId: string, targetId?: string, extra: Partial<WorldEvent> = {}): WorldEvent => ({
  id, timeSeconds, type, actorId, ...(targetId ? { targetId } : {}), ...extra,
})

const tickOf = (state: WorldState, dt = 1) => state.elapsedSeconds + dt

const walkOdysseus = (
  state: WorldState,
  plan: ReturnType<typeof buildOdysseyMapPlan>,
  x: number,
  z: number,
): WorldState => {
  const before = state.entities
  const moved: WorldState = {
    ...state,
    elapsedSeconds: tickOf(state),
    entities: state.entities.map((entity) => entity.id === E.odysseus ? { ...entity, transform: { ...entity.transform, x, z } } : entity),
  }
  const synced = syncAreaEvents(before, moved, plan).world
  return advanceStory(synced, plan, synced.elapsedSeconds)
}

/** Drives the voyage cleanly from m1 (Troy) through m8 (Strait) to landing on Thrinacia (m9 active). */
const sailToThrinacia = (
  initial: WorldState,
  plan: ReturnType<typeof buildOdysseyMapPlan>,
  options: {
    boast?: boolean
    guardBag?: boolean
    saveElpenor?: boolean
    bindMast?: boolean
    route?: 'scylla' | 'charybdis'
  } = {},
) => {
  let w = advanceStory(initial, plan, 0)
  let seq = 1
  const id = (p: string) => `${p}-${seq++}`

  // m1: embark from Troy -> Cyclops cave (sailors 1 & 2 lost)
  w = advanceStory(w, plan, tickOf(w), ev(id('m1'), tickOf(w), 'interaction', E.odysseus, E.eurylochus))
  expect(w.hiddenTargets.some((t) => t.kind === 'entity' && t.id === E.sailor1)).toBe(true)
  expect(w.hiddenTargets.some((t) => t.kind === 'entity' && t.id === E.sailor2)).toBe(true)

  // m2: "Nobody" stratagem -> boulder hidden -> 25s sail window
  w = advanceStory(w, plan, tickOf(w), ev(id('m2'), tickOf(w), 'interaction', E.odysseus, E.polyphemus))
  expect(w.hiddenTargets.some((t) => t.kind === 'structure' && t.id === 'struct-cyclops-boulder')).toBe(true)
  if (options.boast) {
    w = walkOdysseus(w, plan, -22, -32)
    w = advanceStory(w, plan, tickOf(w), ev(id('p1'), tickOf(w), 'interaction', E.odysseus, E.polyphemus))
    expect(w.narrative.cluesByEntityId[E.odysseus]?.some((c) => c.id === 'od-clue-poseidon-wrath')).toBe(true)
  }
  // 25s sail timer -> lands at Aeolia Hall (S1 closes p1 if missed!)
  w = advanceStory(w, plan, tickOf(w, 26))

  // m3: Aeolus wind-bag -> Black Ship deck
  w = advanceStory(w, plan, tickOf(w), ev(id('m3'), tickOf(w), 'interaction', E.odysseus, E.aeolus))

  // m4: Ship deck -> optional c1 guard watch
  if (options.guardBag) {
    w = advanceStory(w, plan, tickOf(w), ev(id('c1'), tickOf(w), 'interaction', E.odysseus, E.eurylochus))
    expect(w.narrative.cluesByEntityId[E.odysseus]?.some((c) => c.id === 'od-clue-bag-watch')).toBe(true)
    // Early departure interaction
    w = advanceStory(w, plan, tickOf(w), ev(id('m4k'), tickOf(w), 'interaction', E.odysseus, E.eurylochus))
  } else {
    w = advanceStory(w, plan, tickOf(w, 42))
    expect(w.narrative.cluesByEntityId[E.odysseus]?.some((c) => c.id === 'od-clue-bag-opened')).toBe(true)
    expect(w.hiddenTargets.some((t) => t.kind === 'entity' && t.id === E.sailor3)).toBe(true)
  }

  expect(w.teleportCue).toMatchObject({ entityId: E.odysseus, animation: { arrivalEffects: ['mist', 'fade'] } })
  // h1-woods -> swine transform -> h1 Hermes moly -> m5 Circe restores Polites & Sailor 4
  w = walkOdysseus(w, plan, 37, -27)
  expect(w.teleportCue).toMatchObject({ entityId: E.sailor4, animation: { departureEffects: ['spark', 'fade'] } })
  expect(w.entities.find((e) => e.id === E.polites)?.definitionId).toBe('swine')
  w = advanceStory(w, plan, tickOf(w), ev(id('h1'), tickOf(w), 'interaction', E.odysseus, E.hermes))
  expect(w.narrative.cluesByEntityId[E.odysseus]?.some((c) => c.id === 'od-clue-moly')).toBe(true)

  w = walkOdysseus(w, plan, 50, -35)
  w = advanceStory(w, plan, tickOf(w), ev(id('m5'), tickOf(w), 'interaction', E.odysseus, E.circe))
  expect(w.teleportCue).toMatchObject({ entityId: E.sailor4, animation: { arrivalEffects: ['spark', 'fade'] } })
  expect(w.entities.find((e) => e.id === E.polites)?.definitionId).toBe('pikeman')
  expect(w.entities.find((e) => e.id === E.sailor4)?.definitionId).toBe('knight')

  if (options.saveElpenor) {
    w = advanceStory(w, plan, tickOf(w), ev(id('c2'), tickOf(w), 'interaction', E.odysseus, E.elpenor))
    expect(w.narrative.cluesByEntityId[E.odysseus]?.some((c) => c.id === 'od-clue-elpenor-safe')).toBe(true)
  }
  // 30s sail to Underworld
  w = advanceStory(w, plan, tickOf(w, 31))

  // m6: Underworld pit
  w = walkOdysseus(w, plan, -15, -1)
  if (!options.saveElpenor) {
    expect(w.hiddenTargets.some((t) => t.kind === 'entity' && t.id === E.elpenorShade)).toBe(false)
    expect(w.scenarios.find(sc => sc.id === 'od-main-nostos')?.graphState?.nodeRunCounts['od-m6-elp-say']).toBe(1)
  }
  // 30s sail to Siren Reef dock
  w = advanceStory(w, plan, tickOf(w, 31))

  // m7: Siren Reef (optional c3 bind mast -> parallel 12s restore + 15s sail!)
  if (options.bindMast) {
    w = advanceStory(w, plan, tickOf(w), ev(id('c3'), tickOf(w), 'interaction', E.odysseus, E.eurylochus))
    expect(w.narrative.cluesByEntityId[E.odysseus]?.some((c) => c.id === 'od-clue-bound-mast')).toBe(true)
  }
  // A point by the deck midpoint in the former broad singing circle no
  // longer starts the encounter. It starts only when we walk to the mast.
  w = walkOdysseus(w, plan, 10, 4)
  const mainStory = () => w.scenarios.find(sc => sc.id === 'od-main-nostos')?.graphState
  expect(mainStory()?.nodeRunCounts['od-m7']).toBeUndefined()
  w = walkOdysseus(w, plan, ODYSSEY_SIREN_MAST.x, ODYSSEY_SIREN_MAST.z)
  expect(mainStory()?.nodeRunCounts['od-m7']).toBe(1)
  if (options.bindMast) {
    expect(w.entities.find((e) => e.id === E.eurylochus)?.controller).toBe('player')
    expect(w.narrative.cluesByEntityId[E.odysseus]?.some((c) => c.id === 'od-clue-siren-lore')).toBe(true)
    w = advanceStory(w, plan, tickOf(w, 13))
    expect(w.entities.find((e) => e.id === E.odysseus)?.controller).toBe('player')
    w = advanceStory(w, plan, tickOf(w, 4))
  } else {
    w = advanceStory(w, plan, tickOf(w, 16))
  }

  // m8: Strait -> North (Scylla) or South (Charybdis) -> 8s sail to Thrinacia dock (suppressAreaEvents!)
  w = options.route === 'charybdis' ? walkOdysseus(w, plan, 46, 2) : walkOdysseus(w, plan, 46, -8)
  w = advanceStory(w, plan, tickOf(w, 9))

  return { world: w, id }
}

/** Completes Ithaca home storyline (t1 -> t2 -> t3 -> t4 -> m12) ready for m13 hall battle. */
const playIthacaToM13 = (
  initialWorld: WorldState,
  plan: ReturnType<typeof buildOdysseyMapPlan>,
  id: (p: string) => string,
) => {
  let w = initialWorld
  // Verify Odysseus is disguised as beggar after m11
  expect(w.entities.find((e) => e.id === E.odysseus)?.definitionId).toBe('wanderer-beggar')

  // t1: Eumaeus's hut -> 10s later Telemachus appears
  w = walkOdysseus(w, plan, 14, 37)
  w = advanceStory(w, plan, tickOf(w, 11))
  expect(w.hiddenTargets.some((t) => t.kind === 'entity' && t.id === E.telemachus)).toBe(false)

  // t2: Father-son reunion -> briefly turns hero, reverts to beggar after 8s!
  w = advanceStory(w, plan, tickOf(w), ev(id('t2'), tickOf(w), 'interaction', E.odysseus, E.telemachus))
  expect(w.entities.find((e) => e.id === E.odysseus)?.definitionId).toBe('wanderer-hero')
  w = advanceStory(w, plan, tickOf(w, 9))
  expect(w.entities.find((e) => e.id === E.odysseus)?.definitionId).toBe('wanderer-beggar')

  // t3: Nurse Eurycleia recognizes scar in Great Hall
  w = walkOdysseus(w, plan, 46, 33)
  w = advanceStory(w, plan, tickOf(w), ev(id('t3'), tickOf(w), 'interaction', E.odysseus, E.eurycleia))
  expect(w.narrative.cluesByEntityId[E.odysseus]?.some((c) => c.id === 'od-clue-scar')).toBe(true)

  // t4: Penelope chamber (requires beggar guise) -> reveals 12-axe line
  w = walkOdysseus(w, plan, 54, 38)
  w = advanceStory(w, plan, tickOf(w), ev(id('t4'), tickOf(w), 'interaction', E.odysseus, E.penelope))
  expect(w.hiddenTargets.some((t) => t.kind === 'structure' && t.id === 'struct-axe-line')).toBe(false)

  // m12: Bow dais -> Odysseus becomes wanderer-hero, suitors turn red, reserve crew (if any) recalled!
  w = walkOdysseus(w, plan, 31, 26)
  expect(w.entities.find((e) => e.id === E.odysseus)?.definitionId).toBe('wanderer-hero')
  expect(w.entities.find((e) => e.id === E.antinous)?.factionId).toBe('red')
  return w
}

describe('The Odyssey Stage 3: 37 characters, validation, registration, S12 oath matrix & all 5 endings', () => {
  it('registers in createDefaultWorldScenarios and starts cleanly via startWorldScenario', () => {
    const zhAsset = createDefaultWorldScenarios('zh-CN').find((item) => item.id === 'scenario-odyssey-nostos')
    const enAsset = createDefaultWorldScenarios('en-US').find((item) => item.id === 'scenario-odyssey-nostos')
    expect(zhAsset).toBeDefined()
    expect(enAsset).toBeDefined()
    expect(enAsset!.title).not.toBe(zhAsset!.title)

    let seq = 1
    const loaded = startWorldScenario(zhAsset!, (prefix) => `${prefix}-${seq++}`)
    expect(loaded).toBeDefined()
    expect(loaded!.world.entities).toHaveLength(37)
    expect(loaded!.world.scenarios).toHaveLength(5)
    expect(loaded!.world.hiddenTargets).toHaveLength(5)
    expect(loaded!.plan.structures).toHaveLength(19)

    // Exercise remapped ids, not just the authored plan. Only roof pieces
    // should disappear, leaving the floor and contest mechanism playable.
    const { plan, world } = loaded!
    const source = zhAsset!.plan.structures!.find((s) => s.id === 'struct-ithaca-palace')!
    const palace = plan.structures!.find((s) => s.name === source.name)!
    expect(palace.roofBrickIds).toHaveLength(source.roofBrickIds!.length)
    expect(palace.roofBrickIds!.every((id) => palace.brickIds.includes(id))).toBe(true)
    const hero = world.entities.find((entity) => entity.controller === 'player')!
    expect(getAutoHiddenRoofBrickIds(plan.structures, plan.bricks, world)).toEqual([])
    const nurse = world.entities.find((entity) => entity.autonomy.decisionKey === E.eurycleia)!
    const inside = { ...world, entities: [{ ...hero, transform: nurse.transform }] }
    expect(getAutoHiddenRoofBrickIds(plan.structures, plan.bricks, inside)).toEqual(palace.roofBrickIds)
    expect(getAutoHiddenRoofBrickIds(plan.structures, plan.bricks, inside, hero.id)).toEqual([])
  })

  it('plays departure and the wine interaction with the full crew, then walks the giant through the opened arch', () => {
    const asset = createOdysseyScenario()
    let seq = 1
    const { plan, world } = startWorldScenario(asset, prefix => `${prefix}-${seq++}`)!
    const options = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false }
    let state = advanceWorldScenarios({ ...world, paused: false }, { enableAi: false, plan })
    const actor = (key: string) => state.entities.find(entity => entity.autonomy.decisionKey === key)!
    const hero = actor(E.odysseus)
    const origin = asset.world.entities.find(entity => entity.id === E.odysseus)!.transform
    const dx = hero.transform.x - origin.x, dz = hero.transform.z - origin.z
    const giant = () => actor(E.polyphemus)
    const island = plan.structures!.find(s => s.name === asset.plan.structures!.find(t => t.id === 'struct-cyclops-island')!.name)!
    const stone = plan.structures!.find(s => s.name === asset.plan.structures!.find(t => t.id === 'struct-cyclops-boulder')!.name)!
    const opened = () => state.hiddenTargets.some(target => target.id === stone.id)
    const actions = () => getWorldStoryActions(state, plan.structures)
    const interact = (label: string) => {
      const action = actions().find(option => option.label.includes(label))!
      expect(action.command.type).toBe('interact')
      const issued = issueWorldEntityCommand(state, action.actorId, action.command, undefined, 'replace')
      expect(issued.ok).toBe(true)
      state = advanceWorldScenarios(issued.world, { enableAi: false, plan })
    }
    const tick = (n: number) => { state = advanceWorldSimulationSteps({ ...state, paused: false }, plan, n, options) }
    const until = (condition: () => boolean, seconds: number) => {
      const deadline = state.elapsedSeconds + seconds
      while (!condition() && state.elapsedSeconds < deadline) {
        const speaking = state.scenarios.find(s => s.graphState?.tokens.some(token => token.status === 'dialogue'))
        // Allow NPC rule movement and the dialogue lock to run, just like the player UI.
        tick(speaking ? 8 : 1)
        if (speaking) state = advanceWorldScenarioDialogue(state, speaking.id, { enableAi: false, plan })
      }
      expect(condition()).toBe(true)
    }

    interact('特洛伊')
    until(() => state.voyage?.phase === 'sailing', 12)
    expect(state.voyage!.passengerIds).toHaveLength(9)
    expect(opened()).toBe(false)
    until(() => state.voyage?.phase === 'docked', 8)
    expect(state.voyage?.walking).toBe('landing')
    expect(opened()).toBe(true)
    expect(actions().some(action => action.label.includes('献酒'))).toBe(false)
    until(() => !state.voyage?.walking && !opened(), 18)
    const crew = state.entities.filter(e => state.voyage!.passengerIds.includes(e.id))
    expect(crew).toHaveLength(9)
    expect(crew.every(e => e.areaIds?.includes('od-area-cyclops-cave'))).toBe(true)
    until(() => actions().some(action => action.label.includes('献酒')), 20)
    tick(50) // A late click must not strand the giant behind the crew.
    expect(opened()).toBe(false)
    expect(getAutoHiddenRoofBrickIds(plan.structures, plan.bricks, state)).toEqual(island.roofBrickIds)
    const roof = new Set(island.roofBrickIds)
    expect(createBuildGraph(plan.bricks.filter(brick => roof.has(brick.id))).components).toHaveLength(1)
    interact('献酒')
    until(opened, 8)
    expect(state.events).toContainEqual(expect.objectContaining({
      actorId: hero.id, targetId: giant().id, type: 'interaction',
    }))
    expect(giant().transform.x).toBeGreaterThan(dx - 15)
    // No event injection, forced visibility or actor relocation: finish before sailing.
    until(() => state.events.some(event => event.actorId === giant().id
      && event.type === 'command-complete' && event.commandType === 'move'), 25)
    const shore = ODYSSEY_WAYPOINTS.cyclopsShore
    expect(giant().transform).toMatchObject({ x: shore.x + dx, y: shore.y, z: shore.z + dz })
  })

  it('spawns all 37 characters on standable points with exact 12 essential flags and passes validateWorldScenario with 0 issues', () => {
    const { asset, world } = makePlayableOdysseyWorld()
    expect(world.entities).toHaveLength(37)
    expect(world.scenarios).toHaveLength(5)
    for (const scenario of world.scenarios) {
      expect(scenario.campaignId).toBe(ODYSSEY_CAMPAIGN_ID)
    }

    for (const entity of world.entities) {
      expect(
        isWorldEntityGroundPointBlockedByBricks(entity, entity.transform, asset.plan.bricks),
        `${entity.id} (${entity.definitionId}) at (${entity.transform.x}, ${entity.transform.y}, ${entity.transform.z}) must be standable`,
      ).toBe(false)
    }

    const essentialIds = world.entities.filter((e) => e.essential).map((e) => e.id).sort()
    expect(essentialIds).toEqual([
      E.aeolus, E.athena, E.calypso, E.circe, E.eumaeus, E.eurycleia,
      E.eurylochus, E.hermes, E.odysseus, E.penelope, E.telemachus, E.tiresias,
    ].sort())
    expect(world.entities.find((e) => e.id === E.athena)?.maxHealth).toBe(400)

    const entityIds = world.entities.map((e) => e.id)
    const structureIds = (asset.plan.structures ?? []).map((s) => s.id)
    const brickIds = asset.plan.bricks.map((b) => b.id)
    const essentialEntityIds = world.entities.filter((e) => e.essential).map((e) => e.id)
    const grantedClueIds = world.scenarios.flatMap((sc) => scenarioAuthoredActions(sc)
      .flatMap((a) => a.type === 'grant-clue' ? [a.clue.id] : []))
    const areaIds = world.scenarios.flatMap((sc) => (sc.areas ?? []).map((area) => area.id))

    for (const scenario of world.scenarios) {
      const issues = validateWorldScenario(scenario, {
        entityIds,
        structureIds,
        brickIds,
        essentialEntityIds,
        grantedClueIds,
        areaIds,
      })
      expect(issues, `validation issues in ${scenario.id}`).toEqual([])
    }
  })

  it('reaches od-ending-fallen via low health, downed alternative, and killing Polyphemus', () => {
    const { asset, world: initial } = makePlayableOdysseyWorld()
    const plan = asset.plan

    const reachM2 = () => {
      let w = advanceStory(initial, plan, 0)
      w = advanceStory(w, plan, 1, ev('f-m1', 1, 'interaction', E.odysseus, E.eurylochus))
      return w
    }

    // (a) Health below 0.25
    {
      let w = reachM2()
      w = advanceStory(w, plan, w.elapsedSeconds + 2, ev('f-hp', w.elapsedSeconds + 2, 'health-threshold', E.polyphemus, E.odysseus, { threshold: 0.25 }))
      expect(w.scenarios.find((s) => s.id === 'od-main-nostos')?.outcomeId).toBe('od-ending-fallen')
      expect(w.scenarios.find((s) => s.id === 'od-side-crew')?.haltedAtSeconds).toBeDefined()
    }
    // (b) Downed alternative
    {
      let w = reachM2()
      w = advanceStory(w, plan, w.elapsedSeconds + 2, ev('f-down', w.elapsedSeconds + 2, 'downed', E.polyphemus, E.odysseus))
      expect(w.scenarios.find((s) => s.id === 'od-main-nostos')?.outcomeId).toBe('od-ending-fallen')
    }
    // (c) Killing Polyphemus
    {
      let w = reachM2()
      w = advanceStory(w, plan, w.elapsedSeconds + 2, ev('f-kill', w.elapsedSeconds + 2, 'defeated', E.odysseus, E.polyphemus))
      expect(w.scenarios.find((s) => s.id === 'od-main-nostos')?.outcomeId).toBe('od-ending-fallen')
      expect(w.scenarios.find((s) => s.id === 'od-side-ithaca')?.haltedAtSeconds).toBeDefined()
    }
  })

  it('reaches od-ending-ogygia and od-ending-alone-revenge with strict 7-suitor alive-count gating and m14 epilogue', () => {
    const { asset, world: initial } = makePlayableOdysseyWorld()
    const plan = asset.plan

    // Shortest path: shipwreck after slaughtering cattle1 -> Ogygia (S1 fires h2!)
    const reachOgygia = () => {
      const run = sailToThrinacia(initial, plan, { guardBag: false, saveElpenor: false, route: 'scylla' })
      let w = run.world
      // Verify m8 suppressAreaEvents kept us on m9
      expect(w.scenarios.find((s) => s.id === 'od-main-nostos')?.graphState?.tokens.some((tok) => tok.nodeId === 'od-m9')).toBe(true)
      // Kill cattle1 -> alive-count <= 3 fires m9 slaughter -> teleports alone to Ogygia -> S1 auto-fires h2!
      w = { ...w, entities: w.entities.map((e) => e.id === E.cattle1 ? { ...e, health: 0, behaviorState: 'dead' as const } : e) }
      w = advanceStory(w, plan, tickOf(w), ev(run.id('cow'), tickOf(w), 'defeated', E.eurylochus, E.cattle1))
      expect(w.narrative.cluesByEntityId[E.odysseus]?.some((c) => c.id === 'od-clue-hermes-decree')).toBe(true)
      expect(w.entities.find((e) => e.id === E.odysseus)?.transform).toMatchObject({ x: -22, y: .4, z: 20 })
      // This helper drains all delays; the dedicated raft test samples the shipwreck before the messenger arrives.
      expect(w.teleportCue).toMatchObject({ entityId: E.hermes, animation: { durationSeconds: 1.2 } })
      expect(w.hiddenTargets.some((t) => t.kind === 'structure' && t.id === 'struct-ogygia-raft')).toBe(false)
      return { world: w, id: run.id }
    }

    // Ending 2: od-ending-ogygia
    {
      const ogy = reachOgygia()
      const w = walkOdysseus(ogy.world, plan, -10, 21)
      expect(w.scenarios.find((s) => s.id === 'od-main-nostos')?.outcomeId).toBe('od-ending-ogygia')
      expect(w.scenarios.find((s) => s.id === 'od-side-ithaca')?.haltedAtSeconds).toBeDefined()
    }

    // Ending 3: od-ending-alone-revenge (board raft -> Ithaca -> kill 6 suitors [still m13!] -> kill 7th -> m14!)
    {
      const ogy = reachOgygia()
      let w = walkOdysseus(ogy.world, plan, -22, 31)
      w = advanceStory(w, plan, tickOf(w, 4.1))
      w = playIthacaToM13(w, plan, ogy.id)

      const enemies = [E.antinous, E.eurymachus, E.amphinomus, E.ctesippus, E.agelaus, E.leodes, E.melanthius]
      // First 6 deaths must NOT complete m13
      for (const victimId of enemies.slice(0, 6)) {
        w = { ...w, entities: w.entities.map((e) => e.id === victimId ? { ...e, health: 0, behaviorState: 'dead' as const } : e) }
        w = advanceStory(w, plan, tickOf(w), ev(ogy.id('suit'), tickOf(w), 'defeated', E.odysseus, victimId))
      }
      expect(w.scenarios.find((s) => s.id === 'od-main-nostos')?.outcomeId).toBeUndefined()

      // 7th death finishes m13 -> locks od-ending-alone-revenge & transitions to m14
      w = { ...w, entities: w.entities.map((e) => e.id === E.melanthius ? { ...e, health: 0, behaviorState: 'dead' as const } : e) }
      w = advanceStory(w, plan, tickOf(w), ev(ogy.id('suit7'), tickOf(w), 'defeated', E.odysseus, E.melanthius))
      expect(w.scenarios.find((s) => s.id === 'od-main-nostos')?.outcomeId).toBe('od-ending-alone-revenge')
      expect(w.scenarios.find((s) => s.id === 'od-main-nostos')?.graphState?.tokens.some((tok) => tok.nodeId === 'od-m14')).toBe(true)

      // m14 epilogue plays and preserves locked outcomeId
      w = advanceStory(w, plan, tickOf(w), ev('alone-m14', tickOf(w), 'interaction', E.odysseus, E.penelope))
      expect(w.scenarios.find((s) => s.id === 'od-main-nostos')?.outcomeId).toBe('od-ending-alone-revenge')
      expect(w.scenarios.find((s) => s.id === 'od-main-nostos')?.graphState?.ended).toBe(true)
    }
  })

  it('reaches od-ending-crew-homecoming and od-ending-athena-peace while verifying S12 oath matrix and reserve crew recall', () => {
    const { asset, world: initial } = makePlayableOdysseyWorld()
    const plan = asset.plan

    // Ending 4: od-ending-crew-homecoming (clean route: c1 + c2 + c3 + no boast + north Scylla -> c4 oath -> skips m10 -> Ithaca!)
    {
      const run = sailToThrinacia(initial, plan, { guardBag: true, saveElpenor: true, bindMast: true, route: 'scylla' })
      let w = run.world
      // Move to pasture -> c4 cleanOath -> grants cattle-oath
      w = walkOdysseus(w, plan, -44, 28)
      w = advanceStory(w, plan, tickOf(w), ev('crew-c4', tickOf(w), 'interaction', E.odysseus, E.eurylochus))
      expect(w.narrative.cluesByEntityId[E.odysseus]?.some((c) => c.id === 'od-clue-cattle-oath')).toBe(true)

      // Return to dock -> m9 oathSail skips m10 directly to Ithaca (S1 triggers m11!)
      w = walkOdysseus(w, plan, -54, 18)
      expect(w.narrative.cluesByEntityId[E.odysseus]?.some((c) => c.id === 'od-clue-crew-home')).toBe(true)

      // Surviving crew (eurylochus, perimedes, elpenor, sailor4) are stashed as reserve; lost polites is NOT re-added!
      const party = w.parties.find((p) => p.leaderId === E.odysseus)!
      expect(party.members.find((m) => m.entityId === E.eurylochus)?.status).toBe('reserve')
      expect(party.members.find((m) => m.entityId === E.polites)).toBeUndefined()

      w = playIthacaToM13(w, plan, run.id)
      // m12 recalled surviving crew back to active in the Great Hall!
      const recalledParty = w.parties.find((p) => p.leaderId === E.odysseus)!
      expect(recalledParty.members.find((m) => m.entityId === E.eurylochus)?.status).toBe('active')
      expect(recalledParty.members.find((m) => m.entityId === E.polites)).toBeUndefined()

      const enemies = [E.antinous, E.eurymachus, E.amphinomus, E.ctesippus, E.agelaus, E.leodes, E.melanthius]
      w = { ...w, entities: w.entities.map((e) => enemies.includes(e.id as typeof enemies[number]) ? { ...e, health: 0, behaviorState: 'dead' as const } : e) }
      w = advanceStory(w, plan, tickOf(w), ev('crew-m13', tickOf(w), 'defeated', E.odysseus, E.melanthius))
      expect(w.scenarios.find((s) => s.id === 'od-main-nostos')?.outcomeId).toBe('od-ending-crew-homecoming')
      // Because m10 was skipped, od-side-gods (waiting at h2) must be halted by haltCampaign!
      expect(w.scenarios.find((s) => s.id === 'od-side-gods')?.haltedAtSeconds).toBeDefined()

      // m14 plays with Siren lore bonus and keeps outcome locked
      w = advanceStory(w, plan, tickOf(w), ev('crew-m14', tickOf(w), 'interaction', E.odysseus, E.penelope))
      expect(w.scenarios.find((s) => s.id === 'od-main-nostos')?.outcomeId).toBe('od-ending-crew-homecoming')
      expect(w.narrative.stories.filter((item) => item.title === 'Scenario command rejected')).toEqual([])
    }

    // Ending 5: od-ending-athena-peace (reaches m13 via redeemed oath: boast + c1 + c2 + north Scylla!)
    {
      const run = sailToThrinacia(initial, plan, { boast: true, guardBag: true, saveElpenor: true, route: 'scylla' })
      let w = run.world
      // Redeemed oath succeeds despite Poseidon's wrath because c1 + c2 were both completed!
      w = walkOdysseus(w, plan, -44, 28)
      w = advanceStory(w, plan, tickOf(w), ev('peace-c4', tickOf(w), 'interaction', E.odysseus, E.eurylochus))
      expect(w.narrative.cluesByEntityId[E.odysseus]?.some((c) => c.id === 'od-clue-cattle-oath')).toBe(true)

      w = walkOdysseus(w, plan, -54, 18)
      w = playIthacaToM13(w, plan, run.id)

      // Drop Odysseus low -> Athena intervenes, suitors turn neutral, Odysseus healed +100 HP, m14 playable
      w = { ...w, entities: w.entities.map((e) => e.id === E.odysseus ? { ...e, health: 40 } : e) }
      w = advanceStory(w, plan, tickOf(w), ev('peace-m13', tickOf(w), 'health-threshold', E.antinous, E.odysseus, { threshold: 0.3 }))
      expect(w.scenarios.find((s) => s.id === 'od-main-nostos')?.outcomeId).toBe('od-ending-athena-peace')
      expect(w.entities.find((e) => e.id === E.antinous)?.factionId).toBe('neutral')
      expect(w.teleportCue).toMatchObject({ entityId: E.athena, animation: { arrivalEffects: ['spark', 'mist', 'fade'] } })
      expect(w.entities.find((e) => e.id === E.odysseus)?.health).toBe(140)
      w = advanceStory(w, plan, tickOf(w), ev('peace-m14', tickOf(w), 'interaction', E.odysseus, E.penelope))
      expect(w.scenarios.find((s) => s.id === 'od-main-nostos')?.outcomeId).toBe('od-ending-athena-peace')
    }

    // S12 oath rejection check: Charybdis loss forces crew refusal even with c1 + c2!
    {
      const run = sailToThrinacia(initial, plan, { guardBag: true, saveElpenor: true, route: 'charybdis' })
      let w = walkOdysseus(run.world, plan, -44, 28)
      w = advanceStory(w, plan, tickOf(w), ev('char-c4', tickOf(w), 'interaction', E.odysseus, E.eurylochus))
      expect(w.narrative.cluesByEntityId[E.odysseus]?.some((c) => c.id === 'od-clue-cattle-oath')).toBeFalsy()
      const eurylochus = w.entities.find((e) => e.id === E.eurylochus)!
      expect(eurylochus.activeCommand ?? eurylochus.commandQueue[0]).toMatchObject({ type: 'attack', target: { kind: 'entity', id: E.cattle1 } })
    }
  })
})

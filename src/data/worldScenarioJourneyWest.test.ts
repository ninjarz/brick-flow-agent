import { beforeAll, describe, expect, it } from 'vitest'
import { brickById } from './basicBricks'
import { getAutoHiddenRoofBrickIds } from '../lib/brickArchitecture'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { getBlockingBuildPlanIssues, getBrickBounds, validateBuildPlan, validateBuildPlanBasics } from '../lib/planUtils'
import { createWorldObstacleIndex, getWorldGroundBounds, queryWorldObstacleBounds } from '../lib/worldObstacleIndex'
import { createSceneRouteValidator } from '../lib/sceneArchitectureRoutes'
import { parseStoredWorldState } from '../lib/worldEntity'
import { getWorldStoryDelay, getWorldStoryEnding } from '../lib/worldStoryActions'
import { parseStoredScenarioAreas, parseStoredScenarioExtensionAction, remapScenarioAreas } from '../lib/worldScenarioExtensions'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { applyScenarioSimulationPass } from '../lib/worldScenarioSimulation'
import { scenarioAuthoredActions, validateWorldScenario } from '../lib/worldScenarioValidation'
import { isWorldEntityGroundPointBlockedByBricks, stepWorldSimulation } from '../lib/worldSimulation'
import type { WorldEvent, WorldState } from '../types/world'
import { worldEntityDefinitionById } from './worldEntityDefinitions'
import {
  JOURNEY_WEST_CAMPAIGN_ID,
  JOURNEY_WEST_CELL_DOOR,
  JOURNEY_WEST_ENTITY_IDS,
  JOURNEY_WEST_EXPANDED_ROUTE,
  JOURNEY_WEST_MAP_BOUNDS,
  JOURNEY_WEST_MOONWELL_ROUTE,
  JOURNEY_WEST_STRUCTURE_SPECS,
  JOURNEY_WEST_WAYPOINTS,
  buildJourneyWestAreas,
  buildJourneyWestMapPlan,
  createJourneyWestScenario,
} from './worldScenarioJourneyWest'

it.each([
  ['zh-CN', 'classic', '大圣何以至此？莫非是被翠云山罗刹女的芭蕉扇扇过来的？', 4.5],
  ['zh-CN', 'expanded', '大圣，来山脚石坪歇歇。是罗刹女一扇把你吹来的？', 4.5],
  ['en-US', 'classic', 'Great Sage, what wind brings you here? Princess Iron Fan’s Banana Fan, no doubt?', 10],
  ['en-US', 'expanded', 'Catch your breath on the lower terrace, Great Sage. Did Princess Iron Fan blow you here?', 10],
] as const)('preserves Meru greeting timing and clarifies the meeting place in %s %s', (locale, edition, text, durationSeconds) => {
  const asset = createJourneyWestScenario(locale, edition)
  const meru = asset.additionalScenarios!.find(story => story.id === 'xy-side-xumi')!
  const greeting = meru.graph.nodes.find(node => node.id === 'xy-s4-1-say')
  expect(greeting).toMatchObject({ kind: 'dialogue', lines: [{ text, durationSeconds, speakerId: JOURNEY_WEST_ENTITY_IDS.lingji }] })
  if (greeting?.kind !== 'dialogue') throw new Error('Missing Lingji greeting')
  expect(greeting.lines[0].listenerId).toBe(edition === 'expanded' ? JOURNEY_WEST_ENTITY_IDS.wukong : undefined)
  const waypoint = meru.graph.nodes.find(node => node.id === 'xy-s4-2')
  const landmark = asset.plan.structures!.find(group => group.id === 'struct-xumi-mountain')
  if (edition === 'expanded') {
    const terrace = locale === 'zh-CN' ? '山脚石坪' : 'lower stone terrace'
    expect(waypoint?.description).toContain(terrace)
    expect(landmark?.description).toContain(terrace)
    expect(landmark?.description).toContain(locale === 'zh-CN' ? '天风亭' : 'Skywind Pavilion')
  } else {
    expect(waypoint?.description).toBe(locale === 'zh-CN' ? '与灵吉菩萨交谈领取定风丹，随后返回芭蕉洞再借扇。' : 'Talk to Lingji Bodhisattva to receive the Wind-Fixing Pearl and return to Banana-Leaf Cave.')
  }
})

const EPS = 1e-3

type Box2D = { minX: number; maxX: number; minZ: number; maxZ: number }

const structureBounds = (plan: ReturnType<typeof buildJourneyWestMapPlan>, structureId: string) => {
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
  bricks: ReturnType<typeof buildJourneyWestMapPlan>['bricks'],
  index: ReturnType<typeof createWorldObstacleIndex>,
) => {
  const def = worldEntityDefinitionById.get(definitionId)!
  const radius = def.body.shape === 'capsule' ? def.body.radiusStuds : Math.hypot(def.body.widthStuds, def.body.depthStuds) / 2
  let floorY = 0
  for (const b of queryWorldObstacleBounds(index, {
    minX: point.x - radius, maxX: point.x + radius, minZ: point.z - radius, maxZ: point.z + radius,
  })) {
    if (b.maxY <= 0.85 && point.x + radius > b.minX && point.x - radius < b.maxX && point.z + radius > b.minZ && point.z - radius < b.maxZ) {
      if (b.maxY > floorY) floorY = b.maxY
    }
  }
  return isWorldEntityGroundPointBlockedByBricks({ definitionId, transform: { y: floorY } }, point, bricks)
}

/** 1-stud BFS walkability check inside the authored map boundary. */
const canWalkWithinMap = (
  bricks: ReturnType<typeof buildJourneyWestMapPlan>['bricks'],
  from: { x: number; z: number },
  to: { x: number; z: number },
  definitionId = 'monkey-king',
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
      if (nx < JOURNEY_WEST_MAP_BOUNDS.minX || nx > JOURNEY_WEST_MAP_BOUNDS.maxX) continue
      if (nz < JOURNEY_WEST_MAP_BOUNDS.minZ || nz > JOURNEY_WEST_MAP_BOUNDS.maxZ) continue
      const k = key(nx, nz)
      if (visited.has(k)) continue
      if (isPointBlockedForActor(definitionId, { x: nx, z: nz }, bricks, index)) continue
      visited.add(k)
      queue.push({ x: nx, z: nz })
    }
  }
  return false
}

describe('Journey to the West deterministic LEGO map builder', () => {
  const plan = buildJourneyWestMapPlan('zh-CN')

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
    expect(plan.bricks.length).toBeGreaterThanOrEqual(1200)
    expect(plan.bricks.length).toBeLessThanOrEqual(8000)

    // Ancient Temple & Banana-Leaf Cave are fully roofed and wired for top-down roof cutaway
    const temple = plan.structures!.find((item) => item.id === 'struct-ancient-temple')!
    const bananaCave = plan.structures!.find((item) => item.id === 'struct-banana-cave')!
    expect(temple.roofBrickIds?.length ?? 0).toBeGreaterThan(80)
    expect(bananaCave.roofBrickIds?.length ?? 0).toBeGreaterThan(60)

    // Verify top-down auto-cutaway hides Temple roof when Wukong spawns inside, and restores full roof in 3rd person
    const started = startWorldScenario(createJourneyWestScenario('zh-CN'))!
    const wukong = started.world.entities.find((e) => e.autonomy.decisionKey === JOURNEY_WEST_ENTITY_IDS.wukong)!
    const hiddenTopDown = getAutoHiddenRoofBrickIds(started.plan.structures, started.plan.bricks, started.world)
    expect(hiddenTopDown.length).toBe(temple.roofBrickIds!.length)
    expect(getAutoHiddenRoofBrickIds(started.plan.structures, started.plan.bricks, started.world, wukong.id)).toEqual([])
  })

  it('is deterministic and provides localized structures and areas for both editions', () => {
    const second = buildJourneyWestMapPlan('zh-CN')
    expect(second).toEqual(plan)

    const enPlan = buildJourneyWestMapPlan('en-US')
    expect(enPlan.structures).toHaveLength(19)
    expect(enPlan.structures![0].name).not.toBe(plan.structures![0].name)

    const areasZh = buildJourneyWestAreas('zh-CN')
    const areasEn = buildJourneyWestAreas('en-US')
    expect(areasZh).toHaveLength(15)
    expect(areasEn).toHaveLength(15)
    expect(buildJourneyWestAreas('zh-CN', 'classic')).toHaveLength(14)
  })

  it('grounds every expanded box and circle waypoint on its deck, independently of trigger bounds', () => {
    const areas = buildJourneyWestAreas()
    const classic = buildJourneyWestAreas('zh-CN', 'classic')
    expect(classic.every(a => a.waypointY === undefined)).toBe(true)
    const floors = createWorldObstacleIndex(plan.bricks).bounds
    const parsed = parseStoredScenarioAreas(JSON.parse(JSON.stringify(areas)))
    expect(parsed).toEqual(areas)
    const lifted = remapScenarioAreas(parsed, {
      entity: {}, brick: {}, scenario: {}, structure: {}, offset: { x: 7, y: 2, z: 11 },
    })
    for (const { id, shape, waypointY } of areas) {
      if (shape.kind === 'structure') {
        expect(waypointY).toBeUndefined()
        continue
      }
      const classicShape = classic.find(a => a.id === id)?.shape
      if (id === 'xy-area-peach-grove') {
        expect(classicShape).toEqual({ kind: 'circle', x: 44, z: -14, radius: 3 })
        expect(shape).toEqual({ kind: 'circle', x: 98, z: 1, radius: 3 })
      } else {
        expect(shape).toEqual(classicShape)
      }
      const x = shape.kind === 'box' ? (shape.minX + shape.maxX) / 2 : shape.x
      const z = shape.kind === 'box' ? (shape.minZ + shape.maxZ) / 2 : shape.z
      const deck = floors.find(b => b.minX <= x && b.maxX >= x && b.minZ <= z && b.maxZ >= z && b.minY === 0)
      expect(deck?.maxY, id).toBeCloseTo(waypointY!)
      expect(lifted.find(a => a.id === id)?.waypointY, id).toBeCloseTo(2 + waypointY!)
    }
  })

  it('keeps every brick inside the expanded map bounds and above ground', () => {
    for (const brick of plan.bricks) {
      const b = getBrickBounds(brick)
      expect(b, `missing bounds for ${brick.id} (${brick.brickId})`).toBeDefined()
      expect(b!.minX, `${brick.id} minX`).toBeGreaterThanOrEqual(JOURNEY_WEST_MAP_BOUNDS.minX - EPS)
      expect(b!.maxX, `${brick.id} maxX`).toBeLessThanOrEqual(JOURNEY_WEST_MAP_BOUNDS.maxX + EPS)
      expect(b!.minZ, `${brick.id} minZ`).toBeGreaterThanOrEqual(JOURNEY_WEST_MAP_BOUNDS.minZ - EPS)
      expect(b!.maxZ, `${brick.id} maxZ`).toBeLessThanOrEqual(JOURNEY_WEST_MAP_BOUNDS.maxZ + EPS)
      expect(b!.minY, `${brick.id} minY`).toBeGreaterThanOrEqual(-EPS)
    }
  })

  it('matches all expanded structure bounding boxes with zero pairwise interior overlap', () => {
    expect(plan.structures).toHaveLength(JOURNEY_WEST_STRUCTURE_SPECS.length)

    const computed: Array<{ id: string; box: Box2D; maxY: number }> = []
    for (const spec of JOURNEY_WEST_STRUCTURE_SPECS) {
      const b = structureBounds(plan, spec.id)
      expect(b.minX, `${spec.id} minX`).toBeCloseTo(spec.bounds.minX, 2)
      expect(b.maxX, `${spec.id} maxX`).toBeCloseTo(spec.bounds.maxX, 2)
      expect(b.minZ, `${spec.id} minZ`).toBeCloseTo(spec.bounds.minZ, 2)
      expect(b.maxZ, `${spec.id} maxZ`).toBeCloseTo(spec.bounds.maxZ, 2)
      computed.push({ id: spec.id, box: b, maxY: b.maxY })
    }

    // Flaming Mountain North & South must both reach at least 7.2 studs height
    expect(computed.find((item) => item.id === 'struct-flaming-mountain-north')!.maxY).toBeGreaterThanOrEqual(7.2 - EPS)
    expect(computed.find((item) => item.id === 'struct-flaming-mountain-south')!.maxY).toBeGreaterThanOrEqual(7.2 - EPS)

    // Interiors cannot overlap, even when the eaves of adjacent buildings meet.
    for (let i = 0; i < computed.length; i += 1) {
      for (let j = i + 1; j < computed.length; j += 1) {
        const area = interiorOverlapArea2D(computed[i].box, computed[j].box)
        expect(area, `overlap between ${computed[i].id} and ${computed[j].id}`).toBe(0)
      }
    }
  })

  it('keeps the original campaign landmarks and opens the eastern portal only in expanded mode', () => {
    const classic = createJourneyWestScenario('zh-CN', 'classic')
    const expanded = createJourneyWestScenario('zh-CN')
    expect(classic.plan.bricks).toHaveLength(4688)
    expect(classic.plan.structures).toHaveLength(13)
    expect(classic.world.hiddenTargets).toHaveLength(10)
    const classicNodes = classic.additionalScenarios!.flatMap(s => s.graph.nodes)
    const classicWait = classicNodes.find(n => n.id === 'xy-s2-2')
    expect(classicWait?.kind === 'wait' && classicWait.cases.map(c => c.id)).toEqual(['direct', 'retreat'])
    expect(classicNodes.some(n => n.id === 'xy-s2-2-summon')).toBe(false)
    expect(expanded.plan.structures?.slice(0, 13).map(s => s.id)).toEqual(classic.plan.structures?.map(s => s.id))
    expect(expanded.world.entities.map(e => [e.id, e.transform])).toEqual(classic.world.entities.map(e => [e.id, e.transform]))
    expect(expanded.plan.bricks.length).toBeGreaterThan(classic.plan.bricks.length + 1500)
    expect(createSceneRouteValidator(classic.plan.bricks)(JOURNEY_WEST_EXPANDED_ROUTE).failure?.to).toBe('east-portal')
    const bounds = getWorldGroundBounds(plan.bricks)
    expect(bounds.maxX).toBeGreaterThan(116)
    expect(bounds.minZ).toBeLessThan(-62)
    for (const id of ['struct-xy-sutra-hall', 'struct-xy-tea-pavilion', 'struct-xy-mountain-gate']) {
      const structure = plan.structures!.find(s => s.id === id)!
      expect(structure.roofBrickIds?.length).toBeGreaterThan(20)
      expect(structure.roofBrickIds?.every(brickId => structure.brickIds.includes(brickId))).toBe(true)
    }
  })

  it('preserves the bilingual disguise and reveal action through graph serialization', () => {
    for (const [locale, alias, revealed] of [
      ['zh-CN', '寻亲老翁', '白骨夫人'], ['en-US', 'Old Man Looking for His Family', 'Lady White Bone'],
    ] as const) {
      const { world, scenario } = createJourneyWestScenario(locale)
      expect(world.entities.find(e => e.id === JOURNEY_WEST_ENTITY_IDS.boneDemon)?.name).toBe(alias)
      expect(world.entities.find(e => e.id === JOURNEY_WEST_ENTITY_IDS.boneDemon)?.description).not.toContain(revealed)
      const node = scenario?.graph.nodes.find(n => n.id === 'xy-m5-transform-1')
      expect(node?.kind).toBe('action')
      if (node?.kind !== 'action') throw new Error('Missing reveal action')
      const restored = parseStoredScenarioExtensionAction(JSON.parse(JSON.stringify(node.action)))
      expect(restored).toEqual(node.action)
      expect(restored).toMatchObject({ identity: { name: revealed } })
    }
  })

  it('connects the lotus bridge to both side buildings and the orchard loop in both directions', () => {
    const inspect = createSceneRouteValidator(plan.bricks)
    const route = JOURNEY_WEST_EXPANDED_ROUTE
    const cross = route.find(point => point.id === 'lotus-bridge')!
    const paths = [
      route,
      [cross, { id: 'sutra-hall', x: 84, z: -54 }],
      [cross, { id: 'pine-path', x: 112, z: -35 }, { id: 'tea-pavilion', x: 126, z: -35 }],
      [{ id: 'orchard', x: 84, z: 0 }, { id: 'south', x: 84, z: 15 }, { id: 'brook', x: 58, z: 15 }, { id: 'return', x: 58, z: 0 }],
    ]
    for (const path of paths) {
      for (const points of [path, [...path].reverse()]) {
        const report = inspect(points)
        expect(report.failure).toBeUndefined()
        expect(report.maxStepStuds).toBeLessThanOrEqual(0.4)
      }
    }
  })

  it('keeps the portal approaches clear, the brook path connected and both gables in the cutaway', () => {
    const walk = createSceneRouteValidator(plan.bricks)
    const porch = [{ id: 'inside', x: 59, z: -35 }, { id: 'outside', x: 67, z: -35 }]
    const shortcut = [JOURNEY_WEST_EXPANDED_ROUTE[0], { id: 'ridge', x: 42, z: -8 }]
    const brook = [{ id: 'brook', x: 58, z: 15 }, { id: 'cave-path', x: 40, z: 15 }]
    expect(walk(porch, { width: 6 })).toMatchObject({ valid: true, maxStepStuds: 0, minHeadroomStuds: 9.2 })
    expect(walk(shortcut, { width: 4 })).toMatchObject({ valid: true, maxStepStuds: 0, minHeadroomStuds: 6.8 })
    expect(walk(brook)).toMatchObject({ valid: true, maxStepStuds: 0.4 })

    const temple = plan.structures!.find(s => s.id === 'struct-ancient-temple')!
    const roof = new Set(temple.roofBrickIds)
    const upper = plan.bricks.filter(b => b.pose.yStud >= 12 && temple.brickIds.includes(b.id))
    expect(upper.filter(b => !roof.has(b.id))).toEqual([])
  })

  it('can guide Tang Sanzang from his actual spawn over the garden bridges to the ridge and back', () => {
    const { world } = createJourneyWestScenario()
    const tang = world.entities.find(entity => entity.id === E.tang)!
    let state: WorldState = { ...world, paused: false, entities: [tang] }
    const { checkpoints } = createSceneRouteValidator(plan.bricks)(JOURNEY_WEST_EXPANDED_ROUTE)
    expect(checkpoints).toHaveLength(JOURNEY_WEST_EXPANDED_ROUTE.length)
    for (const point of [...checkpoints, ...checkpoints.slice(0, -1).reverse()]) {
      const target = { kind: 'waypoint' as const, id: `point:${point.x},${point.y},${point.z}` }
      state = { ...state, entities: [{ ...state.entities[0], activeCommand: { type: 'move', target } }] }
      for (let i = 0; i < 180 && state.entities[0].activeCommand; i++) {
        state = stepWorldSimulation(state, plan.bricks, 0.1, plan.structures, { suspendAutomaticControllers: true })
      }
      const { transform, navigation } = state.entities[0]
      expect(navigation.status, point.id).toBe('idle')
      expect(transform.y, point.id).toBeCloseTo(point.y)
      expect(Math.hypot(point.x - transform.x, point.z - transform.z), point.id).toBeLessThan(0.36)
    }
  }, 15_000)

  it('has a level, four-stud rescue path under the moon arch from the pass to the cave fight', () => {
    const walk = createSceneRouteValidator(plan.bricks)
    const route = [
      { id: 'ridge', x: 40, z: 0 },
      { id: 'moon-arch', x: 40, z: 19 },
      { id: 'fight', x: JOURNEY_WEST_WAYPOINTS.bowlCaveFight.x, z: JOURNEY_WEST_WAYPOINTS.bowlCaveFight.z },
    ]
    for (const points of [route, [...route].reverse()]) {
      expect(walk(points, { width: 4 })).toMatchObject({ valid: true, minHeadroomStuds: 8, maxStepStuds: 0 })
    }
  })

  it('opens a level south path from the shrine to the Banana-Leaf gate and back', () => {
    const walk = createSceneRouteValidator(plan.bricks)
    const path = [{ id: 'shrine', x: 12, z: 0 }, { id: 'banana-road', x: 12, z: 13 }]
    for (const points of [path, [...path].reverse()]) {
      expect(walk(points)).toMatchObject({ valid: true, maxStepStuds: 0, minHeadroomStuds: 5.6 })
    }
    const classic = buildJourneyWestMapPlan('zh-CN', 'classic')
    expect(createSceneRouteValidator(classic.bricks)(path).valid).toBe(false)
  })

  it('links the guarded hall and the orchard detour to the well even with the cell locked', () => {
    const walk = createSceneRouteValidator(plan.bricks)
    const orchard = [{ id: 'brook', x: 58, z: 15 }, { id: 'bend', x: 58, z: 42 }, { id: 'well', x: 41, z: 42 }]
    for (const route of [JOURNEY_WEST_MOONWELL_ROUTE, orchard]) {
      for (const points of [route, [...route].reverse()]) {
        expect(walk(points)).toMatchObject({ valid: true, maxStepStuds: 0 })
      }
    }
    const doorway = [{ id: 'front', x: 43, z: 24 }, { id: 'cell', x: 43, z: 29 }]
    expect(walk(doorway).failure?.brickId).toBe(JOURNEY_WEST_CELL_DOOR.id)
    const open = createSceneRouteValidator(plan.bricks.filter(b => b.id !== JOURNEY_WEST_CELL_DOOR.id))
    expect(open(doorway, { width: 4 })).toMatchObject({ valid: true, maxStepStuds: 0, minHeadroomStuds: 6 })
  })

  it('has zero 3D bounding-box overlap between any two placed bricks across the entire map', () => {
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

  it('keeps all scenario waypoints standable and enforces gate / enclave connectivity rules', () => {
    const index = createWorldObstacleIndex(plan.bricks)
    for (const [name, point] of Object.entries(JOURNEY_WEST_WAYPOINTS)) {
      expect(
        isPointBlockedForActor('monkey-king', point, plan.bricks, index),
        `waypoint ${name} (${point.x},${point.z}) should be standable`,
      ).toBe(false)
    }

    const spawn = JOURNEY_WEST_WAYPOINTS.templeSpawn
    // With Fire Wall and Banana Gate visible: West Road & Banana Cave Inner are blocked
    expect(canWalkWithinMap(plan.bricks, spawn, JOURNEY_WEST_WAYPOINTS.earthGodCenter)).toBe(true)
    expect(canWalkWithinMap(plan.bricks, spawn, JOURNEY_WEST_WAYPOINTS.bowlCaveCell)).toBe(false)
    const unlocked = plan.bricks.filter(b => b.id !== JOURNEY_WEST_CELL_DOOR.id)
    expect(canWalkWithinMap(unlocked, spawn, JOURNEY_WEST_WAYPOINTS.bowlCaveCell)).toBe(true)
    expect(canWalkWithinMap(plan.bricks, spawn, JOURNEY_WEST_WAYPOINTS.moyunCenter)).toBe(true)
    expect(canWalkWithinMap(plan.bricks, spawn, JOURNEY_WEST_WAYPOINTS.westRoadCenter)).toBe(false)
    expect(canWalkWithinMap(plan.bricks, spawn, JOURNEY_WEST_WAYPOINTS.bananaCaveInner)).toBe(false)

    // Hide Fire Wall -> West Road becomes reachable
    const fireWallIds = new Set(plan.structures!.find((item) => item.id === 'struct-fire-wall')!.brickIds)
    const withoutFireWall = plan.bricks.filter((brick) => !fireWallIds.has(brick.id))
    expect(canWalkWithinMap(withoutFireWall, spawn, JOURNEY_WEST_WAYPOINTS.westRoadCenter)).toBe(true)

    // Hide Banana Gate -> Banana Cave Inner becomes reachable
    const bananaGateIds = new Set(plan.structures!.find((item) => item.id === 'struct-banana-gate')!.brickIds)
    const withoutBananaGate = plan.bricks.filter((brick) => !bananaGateIds.has(brick.id))
    expect(canWalkWithinMap(withoutBananaGate, spawn, JOURNEY_WEST_WAYPOINTS.bananaCaveInner)).toBe(true)

    // Enclaves (Huaguo Mountain & Xumi Mountain) remain unreachable on foot even with both gates hidden
    const withoutBothGates = plan.bricks.filter((brick) => !fireWallIds.has(brick.id) && !bananaGateIds.has(brick.id))
    expect(canWalkWithinMap(withoutBothGates, spawn, JOURNEY_WEST_WAYPOINTS.huaguoCenter)).toBe(false)
    expect(canWalkWithinMap(withoutBothGates, spawn, JOURNEY_WEST_WAYPOINTS.xumiCenter)).toBe(false)
  })
})

const E = JOURNEY_WEST_ENTITY_IDS

const makePlayableWorld = () => {
  const asset = createJourneyWestScenario('zh-CN')
  const scenarios = [asset.scenario!, ...(asset.additionalScenarios ?? [])]
  const world: WorldState = { ...asset.world, scenarios }
  return { asset, world }
}

const syncAreaEvents = (
  previousEntities: WorldState['entities'],
  state: WorldState,
  plan: ReturnType<typeof buildJourneyWestMapPlan>,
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
  plan: ReturnType<typeof buildJourneyWestMapPlan>,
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
  for (let i = 0; i < 12; i += 1) {
    const beforeEntities = current.entities
    current = advanceWorldScenarios(current, { plan })
    const synced = syncAreaEvents(beforeEntities, current, plan)
    current = synced.world
    if (synced.addedEvents > 0) continue
    const hasDialogue = current.scenarios.some((sc) => sc.graphState?.tokens.some((tok) => tok.status === 'dialogue'))
    if (!hasDialogue) break
    current = { ...current, elapsedSeconds: current.elapsedSeconds + 15 }
  }
  return current
}

// These routes feed authored signals directly. Supply matching positions for
// the wait's new spatial prerequisites; real navigation is tested separately.
const withPartyAtRidge = (world: WorldState): WorldState => ({
  ...world,
  entities: world.entities.map(entity => {
    if (entity.id !== E.tang && entity.id !== E.wukong) return entity
    return { ...entity, areaIds: ['xy-area-baihu-ridge'], transform: {
      ...entity.transform, x: entity.id === E.tang ? 38 : 40, y: 0.4, z: 0,
    } }
  }),
})
// Jump only the three authored travel beats in these event-driven whole-story
// routes. The imported campaign separately exercises them one live tick at a time.
const finishPeachTrip = (world: WorldState, plan: ReturnType<typeof buildJourneyWestMapPlan>) => {
  let next = world
  for (const nodeId of ['xy-m2-outbound', 'xy-m2-pick', 'xy-m2-inbound']) {
    const token = next.scenarios[0].graphState!.tokens.find(t => t.nodeId === nodeId)
    expect(token).toMatchObject({ status: 'delay', nodeId })
    next = advanceStory(next, plan, token!.readyAtSeconds! + .01)
  }
  return next
}
const finishMeruMotion = (
  world: WorldState, plan: ReturnType<typeof buildJourneyWestMapPlan>, scenarioId: string, nodeId: string, seconds: number,
) => {
  const active = (state: WorldState) => state.scenarios.find(s => s.id === scenarioId)?.graphState?.tokens.find(t => t.nodeId === nodeId)
  const token = active(world)
  expect(token).toMatchObject({ status: 'delay' })
  expect(token!.readyAtSeconds! - world.elapsedSeconds).toBeCloseTo(seconds)
  const beforeLanding = advanceStory(world, plan, token!.readyAtSeconds! - .01)
  expect(active(beforeLanding)).toMatchObject({ status: 'delay' })
  const arrived = advanceStory(beforeLanding, plan, token!.readyAtSeconds! + .01)
  expect(active(arrived)).toBeUndefined()
  // A delay hands the dialogue back to its scenario lane on the next
  // evaluation. Drain that lane before sending the next golden input.
  return advanceStory(arrived, plan, arrived.elapsedSeconds + .1)
}
const ev = (id: string, timeSeconds: number, type: WorldEvent['type'], actorId: string, targetId?: string, extra: Partial<WorldEvent> = {}): WorldEvent => ({
  id, timeSeconds, type, actorId, ...(targetId ? { targetId } : {}), ...extra,
})

describe('Journey to the West Stage 3: cast, validation, registration & end-to-end storylines', () => {
  it('imports the authored Journey core in both locales before it is expanded into Long Road', () => {
    const zhAsset = createJourneyWestScenario('zh-CN')
    const enAsset = createJourneyWestScenario('en-US')
    expect(zhAsset).toBeDefined()
    expect(enAsset).toBeDefined()
    expect(enAsset!.title).not.toBe(zhAsset!.title)

    let seq = 1
    const loaded = startWorldScenario(zhAsset!, (prefix) => `${prefix}-${seq++}`)
    expect(loaded).toBeDefined()
    expect(loaded!.world.entities).toHaveLength(20)
    expect(loaded!.world.scenarios).toHaveLength(6)
    expect(loaded!.world.hiddenTargets.filter(t => t.kind === 'entity')).toHaveLength(10)
    expect(loaded!.world.hiddenTargets.filter(t => t.kind === 'brick')).toHaveLength(1)
    expect(loaded!.plan.structures).toHaveLength(19)
  })

  it('spawns all 20 characters on standable points with exact essential/hidden/relationship seeds', () => {
    const { asset, world } = makePlayableWorld()
    expect(world.entities).toHaveLength(20)
    expect(world.hiddenTargets.filter(t => t.kind === 'entity')).toHaveLength(10)
    expect(world.hiddenTargets).toContainEqual(JOURNEY_WEST_CELL_DOOR)

    for (const entity of world.entities) {
      expect(
        isWorldEntityGroundPointBlockedByBricks(entity, entity.transform, asset.plan.bricks),
        `${entity.id} at (${entity.transform.x}, ${entity.transform.y}, ${entity.transform.z}) must be standable`,
      ).toBe(false)
    }

    const byId = new Map(world.entities.map((entity) => [entity.id, entity]))
    expect(byId.get(E.wukong)?.controller).toBe('player')
    expect(byId.get(E.tang)?.maxHealth).toBe(200)
    expect(byId.get(E.wujing)?.maxHealth).toBe(200)
    expect(byId.get(E.boneDemon)?.maxHealth).toBe(120)
    expect(byId.get(E.yellowRobe)?.maxHealth).toBe(300)
    expect(byId.get(E.nezha)?.maxHealth).toBe(180)
    expect(byId.get(E.liJing)?.maxHealth).toBe(220)

    // Essential protection: 11 protected characters; defeated targets (maiden, oldwoman, boneDemon) must NOT be essential
    const essentialIds = world.entities.filter((entity) => entity.essential).map((entity) => entity.id).sort()
    expect(essentialIds).toEqual([
      E.baihuSpirit, E.bajie, E.bullKing, E.earthGod, E.ironFan, E.lingji,
      E.tang, E.whiteHorse, E.wujing, E.wukong, E.yellowRobe,
    ].sort())

    // Initial relationship seeds
    expect(world.narrative.relationshipsByEntityId[E.tang]?.[E.wukong]).toMatchObject({ trust: 60, affinity: 40 })
    expect(world.narrative.relationshipsByEntityId[E.wukong]?.[E.tang]).toMatchObject({ affinity: 50 })
    expect(world.narrative.relationshipsByEntityId[E.bullKing]?.[E.wukong]).toMatchObject({ hostility: 60 })
  })

  it.each(['xy-m7-say', 'xy-m7-scattered-say'])('turns the Earth God to Tang Monk for the solo shrine line %s', nodeId => {
    const { world } = makePlayableWorld()
    const story = world.scenarios.find(scenario => scenario.graph?.nodes.some(node => node.id === nodeId))!
    const line = story.graph!.nodes.find(node => node.id === nodeId)!
    if (line.kind !== 'dialogue') throw new Error('Expected the Earth God’s dialogue')
    expect(line.lines).toHaveLength(1)
    expect(line.lines[0]).toMatchObject({ speakerId: E.earthGod, listenerId: E.tang })
    const actors = world.entities.filter(entity => entity.id === E.earthGod || entity.id === E.tang)
      .map(entity => ({ ...entity, transform: { ...entity.transform, x: entity.id === E.earthGod ? 0 : 7, z: 0, rotationRadians: 0 } }))
    const playing = advanceWorldScenarios({
      ...world, entities: actors, hiddenTargets: [],
      scenarios: [{ ...story, graphState: undefined, graph: {
        nodes: [{ id: 'start', kind: 'start', title: 'Start' }, line],
        edges: [{ id: 'start-line', from: { nodeId: 'start', port: 'out' }, to: line.id }],
      } }],
    })
    expect(playing.entities.find(entity => entity.id === E.earthGod)?.transform.rotationRadians).toBeCloseTo(Math.PI / 2)
    expect(playing.entities.find(entity => entity.id === E.tang)?.transform.rotationRadians).toBeCloseTo(-Math.PI / 2)
  })

  it('passes validateWorldScenario with zero errors and zero warnings across all 6 storylines', () => {
    const { asset, world } = makePlayableWorld()
    expect(world.scenarios).toHaveLength(6)
    for (const scenario of world.scenarios) {
      expect(scenario.campaignId).toBe(JOURNEY_WEST_CAMPAIGN_ID)
    }

    const entityIds = world.entities.map((entity) => entity.id)
    const structureIds = (asset.plan.structures ?? []).map((structure) => structure.id)
    const brickIds = asset.plan.bricks.map((brick) => brick.id)
    const essentialEntityIds = world.entities.filter((entity) => entity.essential).map((entity) => entity.id)
    const areaIds = world.scenarios.flatMap((item) => (item.areas ?? []).map((area) => area.id))
    const grantedClueIds = world.scenarios.flatMap((item) => scenarioAuthoredActions(item)
      .flatMap((action) => action.type === 'grant-clue' ? [action.clue.id] : []))

    for (const scenario of world.scenarios) {
      const issues = validateWorldScenario(scenario, {
        entityIds,
        structureIds,
        brickIds,
        essentialEntityIds,
        areaIds,
        grantedClueIds,
      })
      expect(issues, `validation issues in ${scenario.id}`).toEqual([])
    }
  })

  it.each(['downed', 'interrupted'] as const)('does not stage an absent maiden at the handoff (%s)', kind => {
    const { asset, world } = makePlayableWorld()
    let w = advanceStory(world, asset.plan, 0)
    w = advanceStory(w, asset.plan, 1, ev('leave-temple', 1, 'interaction', E.wukong, E.tang))
    w = advanceStory(withPartyAtRidge(w), asset.plan, w.elapsedSeconds + 1,
      ev('reach-ridge', w.elapsedSeconds + 1, 'area-enter', E.tang, 'xy-area-baihu-ridge'))
    expect(w.scenarios[0].graphState?.tokens[0].nodeId).toBe('xy-m2-outbound')
    const injured = kind === 'downed'
    w = { ...w, entities: w.entities.map(e => e.id !== E.maiden ? e : {
      ...e, transform: { ...e.transform, x: 74, z: 5 }, ...(injured ? { health: 0 } : {}),
    }) }
    if (injured) w = advanceStory(w, asset.plan, w.elapsedSeconds + .1,
      ev('other-strike', w.elapsedSeconds + .1, 'defeated', E.bajie, E.maiden))
    w = finishPeachTrip(w, asset.plan)
    const counts = w.scenarios[0].graphState!.nodeRunCounts
    expect(counts['xy-m3-arrival']).toBeUndefined()
    if (injured) {
      expect(counts['xy-m3-strike-say']).toBe(1)
      expect(w.narrative.cluesByEntityId[E.tang].find(c => c.id === 'xy-clue-struck-maiden')?.text).toBe('白虎岭上，送斋的村姑遇害；唐僧怪悟空没能护住她。')
      w = advanceStory(w, asset.plan, w.elapsedSeconds + 1.1) // existing hide-before-next-disguise delay
      expect(w.scenarios[0].graphState!.tokens.some(t => t.nodeId === 'xy-m4')).toBe(true)
    } else {
      expect(counts['xy-m2-late-visitor']).toBe(1)
      expect(w.scenarios[0].graphState!.tokens.some(t => t.nodeId === 'xy-m3')).toBe(true)
      // The player actually goes to meet her. Tang, who is still on the
      // ridge, must not deliver a response from outside conversation range.
      w = { ...w, entities: w.entities.map(e => e.id !== E.wukong ? e : { ...e, transform: { ...e.transform, x: 73, z: 5 } }) }
      w = advanceStory(w, asset.plan, w.elapsedSeconds + 1, ev('meet-on-trail', w.elapsedSeconds + 1, 'interaction', E.wukong, E.maiden))
      expect(w.scenarios[0].graphState!.nodeRunCounts['xy-m3-reveal-on-trail']).toBe(1)
      expect(w.scenarios[0].graphState!.nodeRunCounts['xy-m3-reveal-say']).toBeUndefined()
    }
  })

  it('plays the full golden route to xy-ending-root-extinguished and halts unfinished campaign lines', () => {
    const { asset, world: initial } = makePlayableWorld()
    const plan = asset.plan
    let w = advanceStory(initial, plan, 0)
    const tick = (dt = 1) => w.elapsedSeconds + dt

    // m1: Wukong <-> Tang in temple
    w = advanceStory(w, plan, tick(), ev('e-m1', tick(), 'interaction', E.wukong, E.tang))
    expect(w.parties.some((p) => p.leaderId === E.wukong && p.members.length === 5)).toBe(true)

    // m2: Tang enters Baihu Ridge
    w = advanceStory(withPartyAtRidge(w), plan, tick(), ev('e-m2', tick(), 'area-enter', E.tang, 'xy-area-baihu-ridge'))
    expect(w.teleportCue).toMatchObject({ entityId: E.wukong, to: JOURNEY_WEST_WAYPOINTS.peachGrove, animation: { path: 'arc' } })
    expect(w.hiddenTargets.some((t) => t.kind === 'entity' && t.id === E.maiden)).toBe(false)
    w = finishPeachTrip(w, plan)

    // m3 & m4: expose maiden & old woman (trust intact!)
    w = advanceStory(w, plan, tick(), ev('e-m3', tick(), 'interaction', E.wukong, E.maiden))
    w = advanceStory(w, plan, tick(5))
    w = advanceStory(w, plan, tick(), ev('e-m4', tick(), 'interaction', E.wukong, E.oldwoman))
    w = advanceStory(w, plan, tick(5))

    // The active interaction and nameplate still see the disguised profile before the reveal.
    expect(w.entities.find((e) => e.id === E.boneDemon)).toMatchObject({
      definitionId: 'disguise-villager', name: '寻亲老翁',
    })
    w = parseStoredWorldState(w, w.planId)!
    expect(w.entities.find((e) => e.id === E.boneDemon)?.name).toBe('寻亲老翁')

    // m5: expose old man -> transforms to bone-demon; m6: defeat bone-demon -> trust branch (NOT banished)
    w = advanceStory(w, plan, tick(), ev('e-m5', tick(), 'interaction', E.wukong, E.boneDemon))
    expect(w.entities.find((e) => e.id === E.boneDemon)).toMatchObject({ definitionId: 'bone-demon', name: '白骨夫人' })
    w = parseStoredWorldState(w, w.planId)!
    expect(w.entities.find((e) => e.id === E.boneDemon)?.name).toBe('白骨夫人')
    w = advanceStory(w, plan, tick(), ev('e-m6', tick(), 'defeated', E.wukong, E.boneDemon))
    expect(w.entities.find((e) => e.id === E.wukong)?.controller).toBe('player')
    expect(w.narrative.cluesByEntityId[E.tang]?.some((c) => c.id === 'xy-clue-banishment-letter')).toBeFalsy()

    // m7: Tang enters Earth-God Shrine -> fan-needed clue -> continues to m8
    w = advanceStory(w, plan, tick(), ev('e-m7', tick(), 'area-enter', E.tang, 'xy-area-earth-god-temple'))
    expect(w.narrative.cluesByEntityId[E.tang]?.some((c) => c.id === 'xy-clue-fan-needed')).toBe(true)

    // m8: The scripted setback lasts 2 + 8 seconds; save/load must keep the remaining time.
    w = advanceStory(w, plan, tick(), ev('e-m8', tick(), 'area-enter', E.wukong, 'xy-area-banana-gate-front'))
    expect(getWorldStoryDelay(w.scenarios[0], w.elapsedSeconds)).toMatchObject({ remainingSeconds: 2 })
    w = advanceStory(w, plan, tick(2))
    w = advanceStory(w, plan, tick(3))
    w = parseStoredWorldState(w, w.planId)!
    expect(getWorldStoryDelay(w.scenarios[0], w.elapsedSeconds)).toEqual({ label: '罗刹女正展开芭蕉扇', remainingSeconds: 5 })
    w = advanceStory(w, plan, tick(5))
    expect(w.teleportCue).toMatchObject({ entityId: E.wukong, animation: { path: 'arc', easing: 'ease-out', travelEffects: ['mist'] } })
    // The real teleport triggers the summit wait, but speech follows the visual landing.
    w = finishMeruMotion(w, plan, 'xy-side-xumi', 'xy-s4-1-touch-down', 5)
    expect(w.scenarios.find((s) => s.id === 'xy-side-xumi')?.graphState?.tokens.some((tok) => tok.nodeId === 'xy-s4-2')).toBe(true)

    // s4-2: Wukong talks to Lingji -> receives wind-pearl -> 2s later teleports to (12,13) -> auto-triggers m9 (S1)!
    w = advanceStory(w, plan, tick(), ev('e-s42', tick(), 'interaction', E.wukong, E.lingji))
    w = advanceStory(w, plan, tick(3))
    expect(w.narrative.cluesByEntityId[E.tang]?.some((c) => c.id === 'xy-clue-false-fan')).toBeFalsy()
    w = finishMeruMotion(w, plan, 'xy-main-journey', 'xy-m9-clear-mist', 2.2)
    expect(w.narrative.cluesByEntityId[E.tang]?.some((c) => c.id === 'xy-clue-false-fan')).toBe(true)
    expect(w.teleportCue).toMatchObject({ entityId: E.wukong, animation: { path: 'instant', travelEffects: [] } })
    // The return from Mount Meru is the only teleport; the fan exchange takes place at the gate.
    expect(w.scenarios.find((s) => s.id === 'xy-main-journey')?.graphState?.nodeRunCounts['xy-m9']).toBe(1)
    const atGate = w.entities.find((e) => e.id === E.wukong)!
    expect(atGate.areaIds).toContain('xy-area-banana-gate-front')
    expect(w.teleportCue?.to).toMatchObject({ x: atGate.transform.x, z: atGate.transform.z })

    // m10: Wukong enters fire-front -> false fan revoked, seek-bull & red-boy-story granted
    w = advanceStory(w, plan, tick(), ev('e-m10', tick(), 'area-enter', E.wukong, 'xy-area-fire-front'))
    expect(w.narrative.cluesByEntityId[E.tang]?.some((c) => c.id === 'xy-clue-false-fan')).toBeFalsy()
    expect(w.narrative.cluesByEntityId[E.tang]?.some((c) => c.id === 'xy-clue-red-boy-story')).toBe(true)

    // s5-1 -> s5-2 persuade -> s5-3 banquet -> m11 disguise & true fan
    w = advanceStory(w, plan, tick(), ev('e-s51', tick(), 'area-enter', E.wukong, 'xy-area-moyun'))
    w = advanceStory(w, plan, tick(), ev('e-s52', tick(), 'interaction', E.wukong, E.bullKing))
    expect(w.narrative.cluesByEntityId[E.tang]?.some((c) => c.id === 'xy-clue-red-boy-peace')).toBe(true)
    w = advanceStory(w, plan, tick(4))
    w = advanceStory(w, plan, tick(), ev('e-s53', tick(), 'health-threshold', E.wukong, E.bullKing, { threshold: 0.6 }))
    w = advanceStory(w, plan, tick(4))
    expect(w.narrative.cluesByEntityId[E.tang]?.some((c) => c.id === 'xy-clue-bull-away')).toBe(true)

    // m11: Wukong enters banana-gate-front -> gets true fan -> 2s reverts to monkey-king
    const beforeHandoff = w.entities.find((e) => e.id === E.wukong)!.transform
    const cueBeforeHandoff = w.teleportCue
    w = advanceStory(w, plan, tick(), ev('e-m11', tick(), 'area-enter', E.wukong, 'xy-area-banana-gate-front'))
    expect(w.entities.find((e) => e.id === E.wukong)?.transform).toMatchObject({
      x: beforeHandoff.x, y: beforeHandoff.y, z: beforeHandoff.z,
    })
    expect(w.teleportCue).toBe(cueBeforeHandoff)
    w = advanceStory(w, plan, tick(3))
    expect(w.entities.find((e) => e.id === E.wukong)?.definitionId).toBe('monkey-king')
    expect(w.scenarios.find((s) => s.id === 'xy-main-journey')?.graphState?.nodeRunCounts['xy-m11']).toBe(1)

    // s5-4: Wukong returns to Earth-God Shrine -> Bull King steals fan -> s5-5 subdued with red-boy-peace -> xy-bull-redeemed
    w = advanceStory(w, plan, tick(), ev('e-s54', tick(), 'area-enter', E.wukong, 'xy-area-earth-god-temple'))
    expect(w.narrative.cluesByEntityId[E.tang]?.some((c) => c.id === 'xy-clue-true-fan')).toBeFalsy()
    w = advanceStory(w, plan, tick(4))
    w = advanceStory(w, plan, tick(), ev('e-s55', tick(), 'health-threshold', E.wukong, E.bullKing, { threshold: 0.2 }))
    expect(w.scenarios.find((s) => s.id === 'xy-side-bull-king')?.outcomeId).toBe('xy-bull-redeemed')

    // m12: Wukong returns to fire-front -> Fire Wall hidden -> xy-ending-root-extinguished + campaign halted!
    w = advanceStory(w, plan, tick(), ev('e-m12', tick(), 'area-enter', E.wukong, 'xy-area-fire-front'))
    expect(w.hiddenTargets.some((t) => t.kind === 'structure' && t.id === 'struct-fire-wall')).toBe(true)
    const main = w.scenarios.find((s) => s.id === 'xy-main-journey')!
    expect(main.outcomeId).toBe('xy-ending-root-extinguished')
    expect(main.outcomeLocked).toBe(true)
    expect(w.scenarios.find((s) => s.id === 'xy-side-guard')?.haltedAtSeconds).toBeDefined()
    expect(w.scenarios.find((s) => s.id === 'xy-side-bull-king')?.outcomeId).toBe('xy-bull-redeemed')
    expect(w.narrative.stories.filter((item) => item.title === 'Scenario command rejected')).toEqual([])
  })

  it('plays the banishment + direct rescue route to xy-ending-scattered and tests guardian loop halt', () => {
    const { asset, world: initial } = makePlayableWorld()
    const plan = asset.plan
    let w = advanceStory(initial, plan, 0)
    const tick = (dt = 1) => w.elapsedSeconds + dt

    // m1 -> m2 -> m3 strike (Bajie kill-steal still triggers!) -> m4 reveal -> m5 -> m6 banish
    w = advanceStory(w, plan, tick(), ev('s-m1', tick(), 'interaction', E.wukong, E.tang))
    w = advanceStory(withPartyAtRidge(w), plan, tick(), ev('s-m2', tick(), 'area-enter', E.tang, 'xy-area-baihu-ridge'))
    w = finishPeachTrip(w, plan)
    w = advanceStory(w, plan, tick(), ev('s-m3', tick(), 'defeated', E.bajie, E.maiden))
    w = advanceStory(w, plan, tick(5))
    w = advanceStory(w, plan, tick(), ev('s-m4', tick(), 'interaction', E.wukong, E.oldwoman))
    w = advanceStory(w, plan, tick(5))
    w = advanceStory(w, plan, tick(), ev('s-m5', tick(), 'interaction', E.wukong, E.boneDemon))
    w = advanceStory(w, plan, tick(), ev('s-m6', tick(), 'defeated', E.wukong, E.boneDemon))

    // Banished: Bajie becomes player controller & receives camera focus
    expect(w.entities.find((e) => e.id === E.bajie)?.controller).toBe('player')
    expect(w.cameraFocusRequest?.entityId).toBe(E.bajie)

    // s2-1: Tang enters Black Pine -> captured with valid waypoint guard command; s2-2 direct rescue frees Tang
    w = advanceStory(w, plan, tick(), ev('s-s21', tick(), 'area-enter', E.tang, 'xy-area-black-pine'))
    expect(w.teleportCue).toMatchObject({ entityId: E.tang, animation: { path: 'instant', travelEffects: [] } })
    expect(w.entities.find((e) => e.id === E.tang)?.factionId).toBe('neutral')
    expect(w.narrative.stories.filter((item) => item.title === 'Scenario command rejected')).toEqual([])
    w = advanceStory(w, plan, tick(), ev('s-s22', tick(), 'health-threshold', E.bajie, E.yellowRobe, { threshold: 0.2 }))
    w = advanceStory(w, plan, tick(4))
    expect(w.scenarios.find((s) => s.id === 'xy-side-bowl-cave')?.outcomeId).toBe('xy-bowl-without-monkey')
    expect(w.entities.find((e) => e.id === E.tang)?.factionId).toBe('blue')

    // m7: Tang enters Earth-God Shrine without Wukong -> xy-ending-scattered!
    w = advanceStory(w, plan, tick(), ev('s-m7', tick(), 'area-enter', E.tang, 'xy-area-earth-god-temple'))
    expect(w.scenarios.find((s) => s.id === 'xy-main-journey')?.outcomeId).toBe('xy-ending-scattered')
    expect(w.scenarios.find((s) => s.id === 'xy-side-guard')?.haltedAtSeconds).toBeDefined()

    // Separate run: Guardian loop (3 heals + cooldown ignore + 4th downing halts campaign)
    let g = advanceStory(initial, plan, 0)
    for (const t of [10, 50, 90]) {
      g = advanceStory(g, plan, t, ev(`g-fall-${t}`, t, 'downed', E.tang, E.tang))
      g = advanceStory(g, plan, t + 9)
    }
    expect(g.scenarios.find((s) => s.id === 'xy-side-guard')?.graphState?.nodeRunCounts['xy-g1-heal']).toBe(3)
    // Downing within 20s cooldown does not increment or halt
    g = advanceStory(g, plan, 105, ev('g-fall-cd', 105, 'downed', E.tang, E.tang))
    expect(g.scenarios.find((s) => s.id === 'xy-side-guard')?.outcomeId).toBeUndefined()
    // 4th downing outside cooldown triggers xy-ending-halted & halts main campaign
    g = advanceStory(g, plan, 130, ev('g-fall-4', 130, 'downed', E.tang, E.tang))
    expect(g.scenarios.find((s) => s.id === 'xy-side-guard')?.outcomeId).toBe('xy-ending-halted')
    expect(g.scenarios.find((s) => s.id === 'xy-main-journey')?.haltedAtSeconds).toBe(130)
    expect(getWorldStoryEnding(parseStoredWorldState(g, g.planId)!)?.outcomeId).toBe('xy-ending-halted')
  })

  it('enforces xy-bajie-horse mutexGroup and completes the full reconciliation + heavenly troops route to xy-ending-united', () => {
    const { asset, world: initial } = makePlayableWorld()
    const plan = asset.plan
    let w = advanceStory(initial, plan, 0)
    const tick = (dt = 1) => w.elapsedSeconds + dt

    // Classic novel path: strike both maiden and oldwoman -> banished
    w = advanceStory(w, plan, tick(), ev('u-m1', tick(), 'interaction', E.wukong, E.tang))
    w = advanceStory(withPartyAtRidge(w), plan, tick(), ev('u-m2', tick(), 'area-enter', E.tang, 'xy-area-baihu-ridge'))
    w = finishPeachTrip(w, plan)
    w = advanceStory(w, plan, tick(), ev('u-m3', tick(), 'defeated', E.wukong, E.maiden))
    w = advanceStory(w, plan, tick(5))
    w = advanceStory(w, plan, tick(), ev('u-m4', tick(), 'defeated', E.wukong, E.oldwoman))
    w = advanceStory(w, plan, tick(5))
    w = advanceStory(w, plan, tick(), ev('u-m5', tick(), 'health-threshold', E.wukong, E.boneDemon, { threshold: 0.5 }))
    w = advanceStory(w, plan, tick(), ev('u-m6', tick(), 'defeated', E.wukong, E.boneDemon))

    // s2-1: ambush in Black Pine -> s2-2 waits on Bajie<->WhiteHorse (same mutexGroup as s3-1!)
    w = advanceStory(w, plan, tick(), ev('u-s21', tick(), 'area-enter', E.tang, 'xy-area-black-pine'))
    // First Bajie <-> WhiteHorse interaction fires s2-2 retreat ONLY (mutexGroup blocks s3-1 from firing on same event)
    w = advanceStory(w, plan, tick(), ev('u-horse-1', tick(), 'interaction', E.bajie, E.whiteHorse))
    expect(w.teleportCue).toMatchObject({ entityId: E.bajie, animation: { path: 'instant', arrivalEffects: ['fade'] } })
    expect(w.entities.find((e) => e.id === E.whiteHorse)?.definitionId).toBe('dragon')
    expect(w.narrative.cluesByEntityId[E.tang]?.some((c) => c.id === 'xy-clue-seek-monkey')).toBe(true)
    expect(w.scenarios.find((s) => s.id === 'xy-side-monkey-return')?.graphState?.tokens.some((tok) => tok.nodeId === 'xy-s3-1')).toBe(true)

    // Second Bajie <-> WhiteHorse interaction fires s3-1 -> flies to Huaguo Mountain -> s3-2 recalls Wukong
    w = advanceStory(w, plan, tick(), ev('u-horse-2', tick(), 'interaction', E.bajie, E.whiteHorse))
    expect(w.teleportCue).toMatchObject({ entityId: E.bajie, animation: { path: 'arc', durationSeconds: 4 } })
    expect(w.scenarios.find((s) => s.id === 'xy-side-monkey-return')?.graphState?.tokens.some((tok) => tok.nodeId === 'xy-s3-2')).toBe(true)
    const arrivedAtHuaguo = w
    w = advanceStory(w, plan, tick(), ev('u-s32', tick(), 'interaction', E.bajie, E.wukong))
    const report = (state: WorldState) => state.scenarios.find(s => s.id === 'xy-side-monkey-return')!.graphState!.nodeRunCounts
    expect(report(w)['xy-s3-2-report-captive']).toBe(1)
    expect(report(w)['xy-s3-2-report-safe']).toBeUndefined()
    const tangAlreadySafe = {
      ...arrivedAtHuaguo,
      entities: arrivedAtHuaguo.entities.map(entity => entity.id === E.tang ? { ...entity, factionId: 'blue' as const } : entity),
    }
    const safeBranch = advanceStory(tangAlreadySafe, plan, tick(), ev('u-s32-safe', tick(), 'interaction', E.bajie, E.wukong))
    expect(report(safeBranch)['xy-s3-2-report-safe']).toBe(1)
    expect(report(safeBranch)['xy-s3-2-report-captive']).toBeUndefined()
    expect(w.teleportCue).toMatchObject({ entityId: E.wukong, animation: { path: 'arc', durationSeconds: 5 } })
    expect(w.entities.find((e) => e.id === E.wukong)?.controller).toBe('player')
    expect(w.cameraFocusRequest?.entityId).toBe(E.wukong)

    // Parallel 25s timer reverts White Horse from dragon back to white-horse
    w = advanceStory(w, plan, tick(26))
    expect(w.entities.find((e) => e.id === E.whiteHorse)?.definitionId).toBe('white-horse')

    // s2-3: rescue Master with Wukong -> xy-bowl-with-monkey; s3-3: reconcile -> xy-return-reconciled
    w = advanceStory(w, plan, tick(), ev('u-s23', tick(), 'health-threshold', E.wukong, E.yellowRobe, { threshold: 0.2 }))
    w = advanceStory(w, plan, tick(4))
    expect(w.scenarios.find((s) => s.id === 'xy-side-bowl-cave')?.outcomeId).toBe('xy-bowl-with-monkey')
    w = advanceStory(w, plan, tick(), ev('u-s33', tick(), 'interaction', E.wukong, E.tang))
    expect(w.scenarios.find((s) => s.id === 'xy-side-monkey-return')?.outcomeId).toBe('xy-return-reconciled')
    expect(w.narrative.cluesByEntityId[E.tang]?.some((c) => c.id === 'xy-clue-banishment-letter')).toBeFalsy()
    expect(w.parties.some((p) => p.leaderId === E.wukong && p.members.length === 5)).toBe(true)

    // m7 -> m8 -> s4-1 -> s4-2 -> m9 -> m10
    w = advanceStory(w, plan, tick(), ev('u-m7', tick(), 'area-enter', E.tang, 'xy-area-earth-god-temple'))
    w = advanceStory(w, plan, tick(), ev('u-m8', tick(), 'area-enter', E.wukong, 'xy-area-banana-gate-front'))
    w = advanceStory(w, plan, tick(7))
    w = advanceStory(w, plan, tick(21))
    w = finishMeruMotion(w, plan, 'xy-side-xumi', 'xy-s4-1-touch-down', 5)
    w = advanceStory(w, plan, tick(), ev('u-s42', tick(), 'interaction', E.wukong, E.lingji))
    w = advanceStory(w, plan, tick(3))
    w = finishMeruMotion(w, plan, 'xy-main-journey', 'xy-m9-clear-mist', 2.2)
    w = advanceStory(w, plan, tick(), ev('u-m10', tick(), 'area-enter', E.wukong, 'xy-area-fire-front'))

    // s5-1 -> s5-2 anger (20s stage-timer, NO red-boy-peace) -> s5-3 -> m11 -> s5-4 (alt talk Tang) -> s5-5 heavenly troops
    w = advanceStory(w, plan, tick(), ev('u-s51', tick(), 'area-enter', E.wukong, 'xy-area-moyun'))
    w = advanceStory(w, plan, tick(21))
    w = advanceStory(w, plan, tick(4))
    expect(w.narrative.cluesByEntityId[E.tang]?.some((c) => c.id === 'xy-clue-red-boy-peace')).toBeFalsy()
    w = advanceStory(w, plan, tick(), ev('u-s53', tick(), 'health-threshold', E.wukong, E.bullKing, { threshold: 0.6 }))
    w = advanceStory(w, plan, tick(4))
    w = advanceStory(w, plan, tick(), ev('u-m11', tick(), 'area-enter', E.wukong, 'xy-area-banana-gate-front'))
    w = advanceStory(w, plan, tick(3))
    // v1.3 alternative trigger for s5-4: Wukong interacts directly with Tang instead of entering temple
    w = advanceStory(w, plan, tick(), ev('u-s54', tick(), 'interaction', E.wukong, E.tang))
    w = advanceStory(w, plan, tick(4))
    w = advanceStory(w, plan, tick(), ev('u-s55', tick(), 'health-threshold', E.wukong, E.bullKing, { threshold: 0.2 }))
    // Nezha & Li Jing appear to subdue Bull King, then hide after 8s and lock xy-bull-subdued
    expect(w.hiddenTargets.some((t) => t.kind === 'entity' && t.id === E.nezha)).toBe(false)
    w = advanceStory(w, plan, tick(9))
    expect(w.hiddenTargets.some((t) => t.kind === 'entity' && t.id === E.nezha)).toBe(true)
    expect(w.scenarios.find((s) => s.id === 'xy-side-bull-king')?.outcomeId).toBe('xy-bull-subdued')

    // m12 alternative trigger (move command-complete to struct-fire-wall) -> xy-ending-united
    w = advanceStory(w, plan, tick(), ev('u-m12', tick(), 'command-complete', E.wukong, 'struct-fire-wall', { commandType: 'move' }))
    expect(w.scenarios.find((s) => s.id === 'xy-main-journey')?.outcomeId).toBe('xy-ending-united')
    expect(w.scenarios.find((s) => s.id === 'xy-side-guard')?.haltedAtSeconds).toBeDefined()
    expect(w.narrative.stories.filter((item) => item.title === 'Scenario command rejected')).toEqual([])
  })
})

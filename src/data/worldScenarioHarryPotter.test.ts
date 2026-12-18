import { beforeAll, describe, expect, it } from 'vitest'
import { brickById } from './basicBricks'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { getAutoHiddenRoofBrickIds } from '../lib/brickArchitecture'
import { createSceneRouteValidator, validateSceneRoute } from '../lib/sceneArchitectureRoutes'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import { createBuildGraph, getBlockingBuildPlanIssues, getBrickBounds, validateBuildPlan, validateBuildPlanBasics } from '../lib/planUtils'
import { createWorldObstacleIndex } from '../lib/worldObstacleIndex'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { applyScenarioSimulationPass } from '../lib/worldScenarioSimulation'
import { scenarioAuthoredActions, validateWorldScenario } from '../lib/worldScenarioValidation'
import { isWorldEntityGroundPointBlockedByBricks } from '../lib/worldSimulation'
import type { WorldEvent, WorldState } from '../types/world'
import { worldEntityDefinitionById } from './worldEntityDefinitions'
import { createDefaultWorldScenarios } from './worldScenarios'
import {
  HP_CAMPAIGN_ID,
  HP_ENTITY_IDS,
  HP_MAP_BOUNDS,
  HP_STRUCTURE_SPECS,
  HP_WAYPOINTS,
  buildHarryPotterAreas,
  buildHarryPotterMapPlan,
  createHarryPotterScenario,
} from './worldScenarioHarryPotter'

const EPS = 1e-3

type Box2D = { minX: number; maxX: number; minZ: number; maxZ: number }

const structureBounds = (plan: ReturnType<typeof buildHarryPotterMapPlan>, structureId: string) => {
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
  bricks: ReturnType<typeof buildHarryPotterMapPlan>['bricks'],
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

/** 1-stud BFS walkability check inside the strict Hogwarts map boundary X[-44,+56] Z[-38,+38]. */
const canWalkWithinMap = (
  bricks: ReturnType<typeof buildHarryPotterMapPlan>['bricks'],
  from: { x: number; z: number },
  to: { x: number; z: number },
  definitionId = 'mage',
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
      if (nx < HP_MAP_BOUNDS.minX || nx > HP_MAP_BOUNDS.maxX) continue
      if (nz < HP_MAP_BOUNDS.minZ || nz > HP_MAP_BOUNDS.maxZ) continue
      const k = key(nx, nz)
      if (visited.has(k)) continue
      if (isPointBlockedForActor(definitionId, { x: nx, z: nz }, bricks, index)) continue
      visited.add(k)
      queue.push({ x: nx, z: nz })
    }
  }
  return false
}

describe('Harry Potter Hogwarts deterministic LEGO map builder (8 complexes + shaft + 3 mechanisms)', () => {
  const plan = buildHarryPotterMapPlan('zh-CN')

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
    expect(plan.bricks.length).toBeLessThanOrEqual(3600)
  })

  it('is 100% deterministic and exports localized zh-CN / en-US structures and 8 scenario areas', () => {
    expect(buildHarryPotterMapPlan('zh-CN')).toEqual(plan)

    const enPlan = buildHarryPotterMapPlan('en-US')
    expect(enPlan.structures).toHaveLength(12)
    expect(enPlan.structures![0].name).not.toBe(plan.structures![0].name)

    expect(buildHarryPotterAreas('zh-CN')).toHaveLength(8)
    expect(buildHarryPotterAreas('en-US')).toHaveLength(8)
  })

  it('keeps every brick inside the 100x76 map bounds and above ground', () => {
    for (const brick of plan.bricks) {
      const b = getBrickBounds(brick)
      expect(b, `missing bounds for ${brick.id} (${brick.brickId})`).toBeDefined()
      expect(b!.minX, `${brick.id} minX`).toBeGreaterThanOrEqual(HP_MAP_BOUNDS.minX - EPS)
      expect(b!.maxX, `${brick.id} maxX`).toBeLessThanOrEqual(HP_MAP_BOUNDS.maxX + EPS)
      expect(b!.minZ, `${brick.id} minZ`).toBeGreaterThanOrEqual(HP_MAP_BOUNDS.minZ - EPS)
      expect(b!.maxZ, `${brick.id} maxZ`).toBeLessThanOrEqual(HP_MAP_BOUNDS.maxZ + EPS)
      expect(b!.minY, `${brick.id} minY`).toBeGreaterThanOrEqual(-EPS)
    }
  })

  it('matches all 10 top-level bounding boxes with zero pairwise interior overlap and nests both corridor mechanisms cleanly', () => {
    expect(plan.structures).toHaveLength(12)

    const topSpecs = HP_STRUCTURE_SPECS.filter((spec) => !spec.parentId)
    const subSpecs = HP_STRUCTURE_SPECS.filter((spec) => Boolean(spec.parentId))
    expect(topSpecs).toHaveLength(10)
    expect(subSpecs).toHaveLength(2)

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
      expect(childBox.minX, `${sub.id} minX`).toBeCloseTo(sub.bounds.minX, 2)
      expect(childBox.maxX, `${sub.id} maxX`).toBeCloseTo(sub.bounds.maxX, 2)
      expect(childBox.minZ, `${sub.id} minZ`).toBeCloseTo(sub.bounds.minZ, 2)
      expect(childBox.maxZ, `${sub.id} maxZ`).toBeCloseTo(sub.bounds.maxZ, 2)
      expect(childBox.minX).toBeGreaterThanOrEqual(parentBox.minX - EPS)
      expect(childBox.maxX).toBeLessThanOrEqual(parentBox.maxX + EPS)
      expect(childBox.minZ).toBeGreaterThanOrEqual(parentBox.minZ - EPS)
      expect(childBox.maxZ).toBeLessThanOrEqual(parentBox.maxZ + EPS)
    }

    // Verify full 8x8 = 64 black/white chessboard tiles inside struct-wizard-chess
    const chessIds = new Set(plan.structures!.find((s) => s.id === 'struct-wizard-chess')!.brickIds)
    const boardTiles = plan.bricks.filter((b) => chessIds.has(b.id) && b.brickId === 'tile-2x2' && (b.color === 'white' || b.color === 'black'))
    expect(boardTiles).toHaveLength(64)
  })

  it('has zero 3D bounding-box overlap between any two placed bricks across the entire Hogwarts map', () => {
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

  it('keeps the slate shell connected, lifts it without its coloured windows, and leaves the hut untouched', () => {
    const hall = plan.structures!.find(s => s.id === 'struct-great-hall')!
    const roofIds = new Set(hall.roofBrickIds)
    const shell = plan.bricks.filter(b => roofIds.has(b.id))
    expect(shell).toHaveLength(roofIds.size)
    expect(createBuildGraph(shell).components).toHaveLength(1)
    expect(shell.every(b => hall.brickIds.includes(b.id) && b.pose.yStud >= 12.4)).toBe(true)
    const windows = plan.bricks.filter(b => hall.brickIds.includes(b.id) && !roofIds.has(b.id)
      && b.brickId === 'brick-1x4' && b.pose.yStud >= 7.2)
    expect(new Set(windows.map(b => b.color))).toEqual(new Set(['red', 'yellow', 'blue', 'green']))
    const { world } = createHarryPotterScenario()
    const hero = world.entities.find(e => e.id === HP_ENTITY_IDS.harry)!
    const hiddenAt = (x: number, z: number, controlled?: string) => getAutoHiddenRoofBrickIds(
      plan.structures, plan.bricks,
      { ...world, entities: [{ ...hero, transform: { ...hero.transform, x, z, y: .4 } }] }, controlled,
    )
    expect(hiddenAt(0, 2)).toEqual(hall.roofBrickIds)
    expect(hiddenAt(0, 2, hero.id)).toEqual([])
    for (const [x, z] of [[0, -10], [0, 10], [-12, 0], [12, 0]]) expect(hiddenAt(x, z)).toEqual([])
  })

  it('paves the missing road ends in both directions and clears each entrance only after its own seal opens', () => {
    const openWalks = [
      [[-26, -22], [8, -22]], // Library east entrance to the northern walk
      [[0, -6], [0, -22], [10, -22]], // Great Hall north entrance
      [[0, 2], [0, 22], [2, 22], [2, 24]], // Great Hall to the pitch
      [[-32, 0], [-32, 14], [-25, 14], [-25, 22]], // Dungeons to the hut yard
    ]
    const entrances = [
      { seal: 'struct-forbidden-gate', path: [[9, -22], [24, -22]] },
      { seal: 'struct-trapdoor-seal', path: [[24, -22], [24, 2]] },
      { seal: 'struct-flame-barrier', path: [[24, 2], [49, 2]] },
    ]
    const points = (path: number[][]) => path.map(([x, z], index) => ({ id: String(index), x, z, y: .4 }))
    const check = (walk: ReturnType<typeof createSceneRouteValidator>, path: number[][]) => {
      for (const direction of [path, [...path].reverse()]) {
        const report = walk(points(direction), { width: 2, height: 6.5 })
        expect(report.failure).toBeUndefined()
        expect(report.maxStepStuds).toBe(0)
        expect(report.minHeadroomStuds).toBeGreaterThanOrEqual(6.8)
      }
    }
    let remaining = plan.bricks
    let walk = createSceneRouteValidator(remaining)
    for (const path of openWalks) check(walk, path)
    for (const { seal, path } of entrances) {
      const locked = new Set(plan.structures!.find(s => s.id === seal)!.brickIds)
      expect(locked.has(walk(points(path)).failure?.brickId ?? ''), seal).toBe(true)
      remaining = remaining.filter(b => !locked.has(b.id))
      walk = createSceneRouteValidator(remaining)
      check(walk, path)
    }
  })

  it('walks the four-stud hut entrance both ways at hero and keeper scale, without jumping', () => {
    const collider = createThirdPersonCollider(plan.bricks)
    const { world } = createHarryPotterScenario()
    for (const id of [HP_ENTITY_IDS.harry, HP_ENTITY_IDS.hagrid]) {
      const actor = world.entities.find(e => e.id === id)!
      const visual = worldEntityDefinitionById.get(actor.definitionId)!.visual
      const height = visual.heightStuds * (actor.visualScale ?? 1)
      const outside = { id: 'yard', x: -21, z: 24, y: 0.4 }
      const inside = { id: 'hut', x: -21, z: 29, y: 0.4 }
      for (const [from, to] of [[outside, inside], [inside, outside]]) {
        const report = validateSceneRoute(plan.bricks, [from, to], { width: 4, height })
        expect(report.failure).toBeUndefined()
        expect(report.minHeadroomStuds).toBeGreaterThanOrEqual(7.2)
        const move = {
          forward: true, backward: false, left: false, right: false, sprint: false, jump: false,
          cameraForwardX: 0, cameraForwardZ: Math.sign(to.z - from.z),
        }
        let state = { x: from.x, z: from.z, y: from.y, vy: 0, grounded: true, moving: false, rotationRadians: 0 }
        for (let tick = 0; tick < 8 * Math.abs(to.z - from.z); tick++) {
          state = stepThirdPersonPhysics(state, move, collider, 1 / (8 * THIRD_PERSON_WALK_SPEED), height)
        }
        expect(state, id).toMatchObject({ x: to.x, z: to.z, y: to.y, grounded: true })
      }
    }
  })

  it('crosses the harvest arch and exits west to the forest at keeper scale without a step', () => {
    const route = [[-25, 22], [-25, 25], [-27, 25], [-27, 29], [-33, 29], [-33, 26], [-36, 26], [-36, 30]]
      .map(([x, z], i) => ({ x, z, y: 0.4, id: String(i) }))
    const collider = createThirdPersonCollider(plan.bricks)
    const walk = createSceneRouteValidator(plan.bricks)
    const height = 6.5
    for (const path of [route, [...route].reverse()]) {
      const report = walk(path, { width: 2, height })
      expect(report.failure).toBeUndefined()
      expect(report.maxStepStuds).toBe(0)
      expect(report.minHeadroomStuds).toBeGreaterThanOrEqual(7.2)
      let state = { x: path[0].x, z: path[0].z, y: 0.4, vy: 0, grounded: true, moving: false, rotationRadians: 0 }
      for (const to of path.slice(1)) {
        const dx = to.x - state.x
        const dz = to.z - state.z
        const move = {
          forward: true, backward: false, left: false, right: false, sprint: false, jump: false,
          cameraForwardX: Math.sign(dx), cameraForwardZ: Math.sign(dz),
        }
        for (let tick = 0; tick < 8 * Math.hypot(dx, dz); tick++) {
          state = stepThirdPersonPhysics(state, move, collider, 1 / (8 * THIRD_PERSON_WALK_SPEED), height)
        }
        expect(state).toMatchObject({ x: to.x, z: to.z, y: to.y, grounded: true })
      }
    }
  })

  it('lifts the joined cottage and shed roofs inside, not at the yard, forest or retreat anchors', () => {
    const hut = plan.structures!.find(s => s.id === 'struct-hagrid-hut')!
    const roof = plan.bricks.filter(b => hut.roofBrickIds?.includes(b.id))
    expect(createBuildGraph(roof).components).toHaveLength(1)
    expect(roof.every(b => hut.brickIds.includes(b.id) && b.pose.yStud >= 8.8)).toBe(true)
    const { world } = createHarryPotterScenario()
    const hero = world.entities.find(e => e.id === HP_ENTITY_IDS.harry)!
    const hiddenAt = (p: { x: number; z: number }, thirdPerson = false) => getAutoHiddenRoofBrickIds(
      plan.structures, plan.bricks,
      { ...world, entities: [{ ...hero, transform: { ...hero.transform, ...p, y: 0.4 } }] },
      thirdPerson ? hero.id : undefined,
    )
    for (const inside of [{ x: -21, z: 29 }, { x: -27, z: 29 }]) {
      expect(hiddenAt(inside)).toEqual(hut.roofBrickIds)
      expect(hiddenAt(inside, true)).toEqual([])
    }
    for (const p of [HP_WAYPOINTS.hagridYard, HP_WAYPOINTS.hagridRetreat, HP_WAYPOINTS.norbertPatch,
      HP_WAYPOINTS.forestClearing, { x: -21, z: 24 }]) {
      expect(hiddenAt(p)).toEqual([])
    }
  })

  it('keeps all waypoints & 21 roster spawn points standable and enforces strict sequential gating for all 3 gauntlet mechanisms', () => {
    const index = createWorldObstacleIndex(plan.bricks)
    for (const [name, point] of Object.entries(HP_WAYPOINTS)) {
      const defId = name === 'norbertPatch' ? 'dragon' : name === 'fluffyLair' || name === 'trollCorridor' ? 'golem' : 'mage'
      expect(
        isPointBlockedForActor(defId, point, plan.bricks, index),
        `waypoint ${name} (${point.x},${point.z}) should be standable`,
      ).toBe(false)
    }

    // All 21 roster coordinates from Section 4.3 using their exact Stage 1 definitions
    const rosterPoints: Array<[string, number, number, string]> = [
      ['hp-harry', 0, 2, 'gryffindor-wizard'],
      ['hp-ron', -4, 1, 'gryffindor-wizard'],
      ['hp-hermione', -26, -20, 'scholar-witch'],
      ['hp-dumbledore', 0, -6, 'archmage'],
      ['hp-mcgonagall', -4, -6, 'mage'],
      ['hp-snape', -31, 0, 'potions-master'],
      ['hp-quirrell', 6, -3, 'dark-wizard'],
      ['hp-hagrid', -25, 22, 'knight'],
      ['hp-malfoy', 2, 24, 'mage'],
      ['hp-crabbe', 5, 25, 'pikeman'],
      ['hp-neville', -5, 4, 'knight'],
      ['hp-fluffy', 24, -22, 'cerberus'],
      ['hp-troll', -16, -12, 'mountain-troll'],
      ['hp-norbert', -33, 26, 'dragon'],
      ['hp-chess-queen', 29, 2, 'golem'],
      ['hp-chess-knight-1', 24, -2, 'knight'],
      ['hp-chess-knight-2', 24, 6, 'knight'],
      ['hp-chess-archer', 30, -2, 'archer'],
      ['hp-shadow-1', 47, -2, 'skeleton'],
      ['hp-shadow-2', 47, 6, 'skeleton'],
      ['hp-forest-shadow', -36, 30, 'skeleton'],
    ]
    for (const [id, x, z, defId] of rosterPoints) {
      expect(
        isPointBlockedForActor(defId, { x, z }, plan.bricks, index),
        `roster ${id} (${x},${z}) should be standable`,
      ).toBe(false)
    }

    const spawn = HP_WAYPOINTS.greatHallSpawn
    // Public Hogwarts grounds are all freely reachable from Great Hall spawn
    expect(canWalkWithinMap(plan.bricks, spawn, HP_WAYPOINTS.libraryCenter)).toBe(true)
    expect(canWalkWithinMap(plan.bricks, spawn, HP_WAYPOINTS.potionsCenter)).toBe(true)
    expect(canWalkWithinMap(plan.bricks, spawn, HP_WAYPOINTS.quidditchCenter)).toBe(true)
    expect(canWalkWithinMap(plan.bricks, spawn, HP_WAYPOINTS.hagridYard)).toBe(true)
    expect(canWalkWithinMap(plan.bricks, spawn, HP_WAYPOINTS.forestClearing)).toBe(true)
    expect(canWalkWithinMap(plan.bricks, spawn, HP_WAYPOINTS.trollCorridor)).toBe(true)

    // Chapter 7 #3: With all 3 mechanisms closed, ALL three gauntlet rooms are unreachable!
    expect(canWalkWithinMap(plan.bricks, spawn, HP_WAYPOINTS.corridorWest)).toBe(false)
    expect(canWalkWithinMap(plan.bricks, spawn, HP_WAYPOINTS.chessEntry)).toBe(false)
    expect(canWalkWithinMap(plan.bricks, spawn, HP_WAYPOINTS.mirrorCenter)).toBe(false)

    const bricksWithout = (...hiddenStructureIds: string[]) => {
      const hidden = new Set(
        hiddenStructureIds.flatMap((id) => plan.structures!.find((s) => s.id === id)!.brickIds),
      )
      return plan.bricks.filter((b) => !hidden.has(b.id))
    }

    // Open Mechanism ① (Forbidden Gate): Corridor opens, Chess & Mirror stay sealed!
    const gate1Open = bricksWithout('struct-forbidden-gate')
    expect(canWalkWithinMap(gate1Open, spawn, HP_WAYPOINTS.corridorWest)).toBe(true)
    expect(canWalkWithinMap(gate1Open, spawn, HP_WAYPOINTS.fluffyLair)).toBe(true)
    expect(canWalkWithinMap(gate1Open, spawn, HP_WAYPOINTS.chessEntry)).toBe(false)
    expect(canWalkWithinMap(gate1Open, spawn, HP_WAYPOINTS.mirrorCenter)).toBe(false)

    // Open Mechanisms ① + ② (Trapdoor Seal): Trapdoor Shaft -> Chess Hall opens, Mirror stays sealed!
    const gate2Open = bricksWithout('struct-forbidden-gate', 'struct-trapdoor-seal')
    expect(canWalkWithinMap(gate2Open, spawn, HP_WAYPOINTS.chessEntry)).toBe(true)
    expect(canWalkWithinMap(gate2Open, spawn, HP_WAYPOINTS.chessCenter)).toBe(true)
    expect(canWalkWithinMap(gate2Open, spawn, HP_WAYPOINTS.flameFront)).toBe(true)
    expect(canWalkWithinMap(gate2Open, spawn, HP_WAYPOINTS.mirrorCenter)).toBe(false)

    // Open Mechanisms ① + ② + ③ (Flame Barrier): Mirror Chamber & Quirrell's Altar open!
    const allOpen = bricksWithout('struct-forbidden-gate', 'struct-trapdoor-seal', 'struct-flame-barrier')
    expect(canWalkWithinMap(allOpen, spawn, HP_WAYPOINTS.mirrorCenter)).toBe(true)
    expect(canWalkWithinMap(allOpen, spawn, HP_WAYPOINTS.mirrorAltar)).toBe(true)
  }, 15_000)
})

const E = HP_ENTITY_IDS

const makePlayableHpWorld = () => {
  const asset = createHarryPotterScenario('zh-CN')
  const scenarios = [asset.scenario!, ...(asset.additionalScenarios ?? [])]
  const world: WorldState = { ...asset.world, scenarios }
  return { asset, world }
}

const syncAreaEvents = (
  previousEntities: WorldState['entities'],
  state: WorldState,
  plan: ReturnType<typeof buildHarryPotterMapPlan>,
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
  plan: ReturnType<typeof buildHarryPotterMapPlan>,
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
  for (let i = 0; i < 24; i += 1) {
    const beforeEntities = current.entities
    current = advanceWorldScenarios(current, { plan })
    const synced = syncAreaEvents(beforeEntities, current, plan)
    current = synced.world
    if (synced.addedEvents > 0) continue
    const dialogueScenario = current.scenarios.find((sc) => sc.graphState?.tokens.some((tok) => tok.status === 'dialogue'))
    if (dialogueScenario) {
      current = advanceWorldScenarioDialogue(current, dialogueScenario.id, { plan })
      continue
    }
    if (current.scenarios.some((sc) => sc.graphState?.tokens.some((tok) => tok.status === 'queued'))) {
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

const tickOf = (state: WorldState, dt = 1) => state.elapsedSeconds + dt
const ev = (id: string, timeSeconds: number, type: WorldEvent['type'], actorId: string, targetId?: string, extra: Partial<WorldEvent> = {}): WorldEvent => ({
  id, timeSeconds, type, actorId, ...(targetId ? { targetId } : {}), ...extra,
})

const walkHarry = (
  state: WorldState,
  plan: ReturnType<typeof buildHarryPotterMapPlan>,
  x: number,
  z: number,
): WorldState => {
  const before = state.entities
  const moved: WorldState = {
    ...state,
    elapsedSeconds: tickOf(state),
    entities: state.entities.map((entity) => entity.id === E.harry ? { ...entity, transform: { ...entity.transform, x, z } } : entity),
  }
  const synced = syncAreaEvents(before, moved, plan).world
  return advanceStory(synced, plan, synced.elapsedSeconds)
}

describe('Harry Potter Stage 3: 21 characters, validation, registration, side failures & all 3 endings', () => {
  it('registers in createDefaultWorldScenarios and starts cleanly via startWorldScenario', () => {
    const zhAsset = createDefaultWorldScenarios('zh-CN').find((item) => item.id === 'scenario-harry-potter-philosophers-stone')
    const enAsset = createDefaultWorldScenarios('en-US').find((item) => item.id === 'scenario-harry-potter-philosophers-stone')
    expect(zhAsset).toBeDefined()
    expect(enAsset).toBeDefined()
    expect(enAsset!.title).not.toBe(zhAsset!.title)

    let seq = 1
    const loaded = startWorldScenario(zhAsset!, (prefix) => `${prefix}-${seq++}`)
    expect(loaded).toBeDefined()
    expect(loaded!.world.entities).toHaveLength(21)
    expect(loaded!.world.scenarios).toHaveLength(6)
    expect(loaded!.world.hiddenTargets).toHaveLength(10)
    expect(loaded!.plan.structures).toHaveLength(12)
  })

  it('spawns all 21 characters on standable points with Hagrid 220HP/1.3x scale, exact 10 essential flags, and 0 validateWorldScenario issues', () => {
    const { asset, world } = makePlayableHpWorld()
    expect(world.entities).toHaveLength(21)
    expect(world.scenarios).toHaveLength(6)
    for (const scenario of world.scenarios) {
      expect(scenario.campaignId).toBe(HP_CAMPAIGN_ID)
    }

    for (const entity of world.entities) {
      expect(
        isWorldEntityGroundPointBlockedByBricks(entity, entity.transform, asset.plan.bricks),
        `${entity.id} (${entity.definitionId}) at (${entity.transform.x}, ${entity.transform.y}, ${entity.transform.z}) must be standable`,
      ).toBe(false)
    }

    const hagrid = world.entities.find((e) => e.id === E.hagrid)!
    expect(hagrid.maxHealth).toBe(220)
    expect(hagrid.health).toBe(220)
    expect(hagrid.visualScale).toBe(1.3)

    const essentialIds = world.entities.filter((e) => e.essential).map((e) => e.id).sort()
    expect(essentialIds).toEqual([
      E.dumbledore, E.hagrid, E.harry, E.hermione, E.malfoy,
      E.mcgonagall, E.norbert, E.quirrell, E.ron, E.snape,
    ].sort())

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

  it('uses endpoint cuts across rooms, with one lead per rescue or party return', () => {
    const { world } = makePlayableHpWorld()
    const moves = world.scenarios.flatMap((sc) => scenarioAuthoredActions(sc))
      .filter((action) => action.type === 'teleport')
    expect(moves).toHaveLength(15)
    // Three office resets, one dais reset and a teacher setting up the corridor rescue.
    expect(moves.filter((move) => !move.animation).map((move) => move.entityId).sort())
      .toEqual([E.dumbledore, E.mcgonagall, E.snape, E.snape, E.snape].sort())
    for (const move of moves) {
      if (move.animation) expect(move.animation).toMatchObject({ path: 'instant', travelEffects: [] })
      if (move.includeParty) expect(move).toMatchObject({
        entityId: E.harry, suppressAreaEvents: true, animation: { path: 'instant' },
      })
    }
    expect(moves.find((move) => move.entityId === E.quirrell)?.animation)
      .toMatchObject({ departureEffects: ['fade'], arrivalEffects: ['fade'] })
  })

  it('verifies Ending A (solo), Ending B (all 3 triggers), Quirrell neutral->red, and locked outcome preservation through m10', () => {
    const { asset, world: initial } = makePlayableHpWorld()
    const plan = asset.plan

    // Drive solo path cleanly to m9 (entering Mirror Chamber)
    const reachSoloM9 = () => {
      let w = advanceStory(initial, plan, 0)
      w = advanceStory(w, plan, tickOf(w), ev('s-m1', tickOf(w), 'interaction', E.harry, E.dumbledore))
      w = advanceStory(w, plan, tickOf(w), ev('s-m2', tickOf(w), 'interaction', E.harry, E.hagrid))
      w = walkHarry(w, plan, -26, -20) // m3 library -> grants flamel & shows Fluffy
      expect(w.hiddenTargets.some((t) => t.kind === 'entity' && t.id === E.fluffy)).toBe(false)
      w = advanceStory(w, plan, tickOf(w), ev('s-m4', tickOf(w), 'interaction', E.harry, E.snape))
      expect(w.hiddenTargets.some((t) => t.kind === 'structure' && t.id === 'struct-forbidden-gate')).toBe(true)
      w = advanceStory(w, plan, tickOf(w), ev('s-m5', tickOf(w), 'defeated', E.harry, E.fluffy))
      expect(w.hiddenTargets.some((t) => t.kind === 'structure' && t.id === 'struct-trapdoor-seal')).toBe(true)
      w = advanceStory(w, plan, tickOf(w), ev('s-m6', tickOf(w), 'defeated', E.harry, E.chessQueen))
      // v3.2: defeating White Queen also hides residual chess pieces
      expect(w.hiddenTargets.some((t) => t.kind === 'entity' && t.id === E.chessKnight1)).toBe(true)
      expect(w.hiddenTargets.some((t) => t.kind === 'entity' && t.id === E.chessArcher)).toBe(true)

      // Approaching opens the flame barrier; the burn is paid only on crossing.
      const hpBeforeFire = w.entities.find((e) => e.id === E.harry)!.health
      w = walkHarry(w, plan, 32, 2)
      expect(w.entities.find((e) => e.id === E.harry)!.health).toBe(hpBeforeFire)
      expect(w.hiddenTargets.some((t) => t.kind === 'structure' && t.id === 'struct-flame-barrier')).toBe(true)
      expect(w.entities.find((e) => e.id === E.quirrell)!.factionId).toBe('neutral')
      expect(w.entities.find((e) => e.id === E.quirrell)!.essential).toBe(true)

      // Enter Mirror Chamber & trigger m8 -> Quirrell turns red & essential: false!
      w = walkHarry(w, plan, 46, 2)
      expect(w.entities.find((e) => e.id === E.harry)!.health).toBe(hpBeforeFire - 30)
      w = advanceStory(w, plan, tickOf(w), ev('s-m8', tickOf(w), 'interaction', E.harry, E.quirrell))
      expect(w.entities.find((e) => e.id === E.quirrell)!.factionId).toBe('red')
      expect(w.entities.find((e) => e.id === E.quirrell)!.essential).toBe(false)
      return w
    }

    // Ending A: Solo victory + m10 preserves locked outcome + unfinished sides halted
    {
      let w = reachSoloM9()
      w = advanceStory(w, plan, tickOf(w), ev('a-m9', tickOf(w), 'defeated', E.harry, E.quirrell))
      expect(w.teleportCue).toMatchObject({ entityId: E.harry, animation: { path: 'instant', travelEffects: [] } })
      expect(w.scenarios.find((s) => s.id === 'hp-main-stone')?.outcomeId).toBe('hp-ending-solo-victory')
      expect(w.scenarios.find((s) => s.id === 'hp-main-stone')?.outcomeLocked).toBe(true)
      expect(w.scenarios.find((s) => s.id === 'hp-side-trio')?.haltedAtSeconds).toBeDefined()
      w = advanceStory(w, plan, tickOf(w), ev('a-m10', tickOf(w), 'interaction', E.harry, E.dumbledore))
      expect(w.scenarios.find((s) => s.id === 'hp-main-stone')?.outcomeId).toBe('hp-ending-solo-victory')
      expect(w.scenarios.find((s) => s.id === 'hp-main-stone')?.graphState?.ended).toBe(true)
    }

    // Ending B trigger 1: health-threshold <= 0.35
    {
      let w = reachSoloM9()
      w = { ...w, entities: w.entities.map((e) => e.id === E.harry ? { ...e, health: 30 } : e) }
      w = advanceStory(w, plan, tickOf(w), ev('b1-hp', tickOf(w), 'health-threshold', E.quirrell, E.harry, { threshold: 0.35 }))
      expect(w.teleportCue).toMatchObject({ entityId: E.harry, animation: { path: 'instant', travelEffects: [] } })
      expect(w.scenarios.find((s) => s.id === 'hp-main-stone')?.outcomeId).toBe('hp-ending-phoenix-rescue')
      expect(w.hiddenTargets.some((t) => t.kind === 'entity' && t.id === E.quirrell)).toBe(true)
      expect(w.entities.find((e) => e.id === E.harry)!.health).toBeGreaterThanOrEqual(62)
      w = advanceStory(w, plan, tickOf(w), ev('b1-m10', tickOf(w), 'interaction', E.harry, E.dumbledore))
      expect(w.scenarios.find((s) => s.id === 'hp-main-stone')?.outcomeId).toBe('hp-ending-phoenix-rescue')
    }

    // Ending B trigger 2: area-exit Mirror Chamber
    {
      let w = reachSoloM9()
      w = walkHarry(w, plan, 32, 2)
      expect(w.scenarios.find((s) => s.id === 'hp-main-stone')?.outcomeId).toBe('hp-ending-phoenix-rescue')
    }

    // Ending B trigger 3: damage while already <= 0.35 HP
    {
      let w = reachSoloM9()
      w = { ...w, entities: w.entities.map((e) => e.id === E.harry ? { ...e, health: 25 } : e) }
      w = advanceStory(w, plan, tickOf(w), ev('b3-dmg', tickOf(w), 'damage', E.quirrell, E.harry, { amount: 5 }))
      expect(w.scenarios.find((s) => s.id === 'hp-main-stone')?.outcomeId).toBe('hp-ending-phoenix-rescue')
    }
  })

  it('verifies Ending C (trio victory), 6b Ron-downed downgrade, Fluffy pacification, Snape rescue, and side failure isolation', () => {
    const { asset, world: initial } = makePlayableHpWorld()
    const plan = asset.plan

    // Complete all helpful side quests & reach m9 with full Trio + Snape + weakened Quirrell
    const reachTrioM9 = () => {
      let w = advanceStory(initial, plan, 0)
      w = advanceStory(w, plan, tickOf(w), ev('c-m1', tickOf(w), 'interaction', E.harry, E.dumbledore))
      w = advanceStory(w, plan, tickOf(w), ev('c-s21', tickOf(w), 'interaction', E.harry, E.ron))
      w = advanceStory(w, plan, tickOf(w), ev('c-m2', tickOf(w), 'interaction', E.harry, E.hagrid))
      // Troll crisis -> save Hermione (+40 affinity) -> recruit Hermione -> Trio Oath
      w = advanceStory(w, plan, tickOf(w), ev('c-s31', tickOf(w), 'interaction', E.harry, E.mcgonagall))
      w = advanceStory(w, plan, tickOf(w), ev('c-s32', tickOf(w), 'defeated', E.harry, E.troll))
      w = advanceStory(w, plan, tickOf(w), ev('c-s22', tickOf(w), 'interaction', E.harry, E.hermione))
      w = advanceStory(w, plan, tickOf(w), ev('c-s23', tickOf(w), 'interaction', E.harry, E.ron))
      // Library -> Quidditch hex -> Norbert music -> Forest parasite
      w = walkHarry(w, plan, -26, -20)
      w = walkHarry(w, plan, 2, 24)
      w = advanceStory(w, plan, tickOf(w), ev('c-s41', tickOf(w), 'interaction', E.harry, E.malfoy))
      w = advanceStory(w, plan, tickOf(w), ev('c-s42', tickOf(w), 'interaction', E.harry, E.malfoy))
      const hasHex = (world: WorldState) => world.narrative.cluesByEntityId[E.harry]?.some(clue => clue.id === 'hp-clue-quidditch-hex') ?? false
      expect(hasHex(w)).toBe(false)
      w = walkHarry(w, plan, HP_WAYPOINTS.quidditchStands.x, HP_WAYPOINTS.quidditchStands.z)
      expect(hasHex(w)).toBe(true)
      w = walkHarry(w, plan, -25, 22) // s5-1 shows Norbert
      expect(w.hiddenTargets.some((t) => t.kind === 'entity' && t.id === E.norbert)).toBe(false)
      w = advanceStory(w, plan, tickOf(w), ev('c-s52', tickOf(w), 'interaction', E.harry, E.norbert))
      w = advanceStory(w, plan, tickOf(w), ev('c-s61', tickOf(w), 'interaction', E.harry, E.hagrid))
      w = advanceStory(w, plan, tickOf(w), ev('c-s62', tickOf(w), 'defeated', E.harry, E.forestShadow))

      // m4 trusted Snape -> m5 music pacifies Fluffy -> m6 Ron sacrifice -> m7 Hermione puzzle (0 burn!) -> m8 Snape arrives & Quirrell -48 HP!
      w = advanceStory(w, plan, tickOf(w), ev('c-m4', tickOf(w), 'interaction', E.harry, E.snape))
      expect(w.narrative.cluesByEntityId[E.harry]?.some((c) => c.id === 'hp-clue-snape-trusted')).toBe(true)
      w = walkHarry(w, plan, 14, -22)
      expect(w.entities.find((e) => e.id === E.fluffy)!.factionId).toBe('red') // Entering is not performing.
      w = walkHarry(w, plan, 23, -22)
      w = advanceStory(w, plan, tickOf(w), ev('c-m5-music', tickOf(w), 'interaction', E.harry, E.fluffy))
      expect(w.entities.find((e) => e.id === E.fluffy)!.factionId).toBe('neutral')
      w = walkHarry(w, plan, 24, -6)
      expect(w.hiddenTargets.some((t) => t.kind === 'entity' && t.id === E.chessQueen)).toBe(true)
      const hpBeforeFlame = w.entities.find((e) => e.id === E.harry)!.health
      w = walkHarry(w, plan, 32, 2)
      expect(w.entities.find((e) => e.id === E.harry)!.health).toBe(hpBeforeFlame)
      w = walkHarry(w, plan, 46, 2)
      w = advanceStory(w, plan, tickOf(w), ev('c-m8', tickOf(w), 'interaction', E.harry, E.quirrell))
      expect(w.teleportCue).toMatchObject({ entityId: E.snape, animation: { path: 'instant', travelEffects: [] } })
      expect(w.entities.find((e) => e.id === E.quirrell)!.health).toBe(240 - 48)
      expect(w.entities.find((e) => e.id === E.snape)!.factionId).toBe('blue')
      return w
    }

    // Ending C: Trio Victory when Ron & Hermione are upright
    {
      let w = reachTrioM9()
      w = advanceStory(w, plan, tickOf(w), ev('c-m9', tickOf(w), 'defeated', E.harry, E.quirrell))
      expect(w.teleportCue).toMatchObject({ entityId: E.harry, animation: { path: 'instant', travelEffects: [] } })
      expect(w.scenarios.find((s) => s.id === 'hp-main-stone')?.outcomeId).toBe('hp-ending-trio-victory')
      w = advanceStory(w, plan, tickOf(w), ev('c-m10', tickOf(w), 'interaction', E.harry, E.dumbledore))
      expect(w.scenarios.find((s) => s.id === 'hp-main-stone')?.outcomeId).toBe('hp-ending-trio-victory')
      expect(w.scenarios.find((s) => s.id === 'hp-main-stone')?.graphState?.ended).toBe(true)
    }

    // Chapter 7 #6b: If Ron is downed when Quirrell is defeated -> downgrades to Ending A!
    {
      let w = reachTrioM9()
      w = {
        ...w,
        entities: w.entities.map((e) => e.id === E.ron
          ? { ...e, health: 1, combat: { ...e.combat, downedUntilSeconds: w.elapsedSeconds + 8 } }
          : e),
      }
      w = advanceStory(w, plan, tickOf(w), ev('c6b-m9', tickOf(w), 'defeated', E.harry, E.quirrell))
      expect(w.scenarios.find((s) => s.id === 'hp-main-stone')?.outcomeId).toBe('hp-ending-solo-victory')
    }

    // Side failures: McGonagall troll rescue & Forest retreat (suppressAreaEvents must NOT trigger Norbert s5-1!)
    {
      let w = advanceStory(initial, plan, 0)
      w = advanceStory(w, plan, tickOf(w), ev('f-m1', tickOf(w), 'interaction', E.harry, E.dumbledore))
      w = advanceStory(w, plan, tickOf(w), ev('f-m2', tickOf(w), 'interaction', E.harry, E.hagrid))
      w = walkHarry(w, plan, -26, -20) // m3 library
      // Trigger Troll crisis -> Hermione <= 30% -> McGonagall saves & returns to (-4,-6)
      w = advanceStory(w, plan, tickOf(w), ev('f-s31', tickOf(w), 'interaction', E.harry, E.mcgonagall))
      expect(w.teleportCue).toMatchObject({ entityId: E.hermione, animation: { path: 'instant', travelEffects: [] } })
      w = advanceStory(w, plan, tickOf(w), ev('f-s32', tickOf(w), 'health-threshold', E.troll, E.hermione, { threshold: 0.3 }))
      expect(w.teleportCue).toMatchObject({ entityId: E.mcgonagall, animation: { path: 'instant', travelEffects: [] } })
      expect(w.scenarios.find((s) => s.id === 'hp-side-troll')?.outcomeId).toBe('hp-troll-teacher-saved')
      expect(w.entities.find((e) => e.id === E.mcgonagall)!.transform).toMatchObject({ x: -4, z: -6 })

      // Trigger Forest patrol -> Harry <= 30% -> retreat to (-25,20) with suppressAreaEvents -> Norbert remains hidden!
      w = advanceStory(w, plan, tickOf(w), ev('f-s61', tickOf(w), 'interaction', E.harry, E.hagrid))
      w = walkHarry(w, plan, -36, 30)
      w = { ...w, entities: w.entities.map(e => e.id === E.harry ? { ...e, health: Math.floor(e.maxHealth * 0.3) } : e) }
      w = advanceStory(w, plan, tickOf(w), ev('f-s62', tickOf(w), 'damage', E.forestShadow, E.harry, { amount: 16 }))
      expect(w.teleportCue).toMatchObject({ entityId: E.harry, animation: { path: 'instant', travelEffects: [] } })
      expect(w.scenarios.find((s) => s.id === 'hp-side-forest')?.outcomeId).toBe('hp-forest-retreat')
      expect(w.hiddenTargets.some((t) => t.kind === 'entity' && t.id === E.norbert)).toBe(true)
    }
  })
})

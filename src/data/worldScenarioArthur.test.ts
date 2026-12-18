import { beforeAll, describe, expect, it } from 'vitest'
import { sampleTeleportPath } from '../lib/teleportAnimation'
import { brickById } from './basicBricks'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { createSceneRouteValidator } from '../lib/sceneArchitectureRoutes'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import { createBuildGraph, getBlockingBuildPlanIssues, getBrickBounds, validateBuildPlan, validateBuildPlanBasics } from '../lib/planUtils'
import { createWorldObstacleIndex } from '../lib/worldObstacleIndex'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { applyScenarioSimulationPass } from '../lib/worldScenarioSimulation'
import { scenarioAuthoredActions, validateWorldScenario } from '../lib/worldScenarioValidation'
import { isWorldEntityGroundPointBlockedByBricks } from '../lib/worldSimulation'
import type { WorldEvent, WorldState } from '../types/world'
import { worldEntityDefinitionById } from './worldEntityDefinitions'
import { createDefaultWorldScenarios } from './worldScenarios'
import {
  ARTHUR_CAMPAIGN_ID,
  ARTHUR_ENTITY_IDS,
  ARTHUR_MAP_BOUNDS,
  ARTHUR_STRUCTURE_SPECS,
  ARTHUR_WAYPOINTS,
  buildArthurAreas,
  buildArthurMapPlan,
  createArthurScenario,
} from './worldScenarioArthur'

const EPS = 1e-3

type Box2D = { minX: number; maxX: number; minZ: number; maxZ: number }

const structureBounds = (plan: ReturnType<typeof buildArthurMapPlan>, structureId: string) => {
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
  bricks: ReturnType<typeof buildArthurMapPlan>['bricks'],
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

/** 1-stud BFS walkability check inside the strict map boundary X[-50,50] Z[-38,38]. */
const canWalkWithinMap = (
  bricks: ReturnType<typeof buildArthurMapPlan>['bricks'],
  from: { x: number; z: number },
  to: { x: number; z: number },
  definitionId = 'crowned-knight',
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
      if (nx < ARTHUR_MAP_BOUNDS.minX || nx > ARTHUR_MAP_BOUNDS.maxX) continue
      if (nz < ARTHUR_MAP_BOUNDS.minZ || nz > ARTHUR_MAP_BOUNDS.maxZ) continue
      const k = key(nx, nz)
      if (visited.has(k)) continue
      if (isPointBlockedForActor(definitionId, { x: nx, z: nz }, bricks, index)) continue
      visited.add(k)
      queue.push({ x: nx, z: nz })
    }
  }
  return false
}

describe('King Arthur deterministic LEGO map builder (9 complexes + 3 gates + 2 sub-structures)', () => {
  const plan = buildArthurMapPlan('zh-CN')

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
    expect(plan.bricks.length).toBeGreaterThanOrEqual(1000)
    expect(plan.bricks.length).toBeLessThanOrEqual(3600)
  })

  it('is 100% deterministic and exports localized zh-CN / en-US structures and 12 scenario areas', () => {
    expect(buildArthurMapPlan('zh-CN')).toEqual(plan)

    const enPlan = buildArthurMapPlan('en-US')
    expect(enPlan.structures).toHaveLength(14)
    expect(enPlan.structures![0].name).not.toBe(plan.structures![0].name)

    expect(buildArthurAreas('zh-CN')).toHaveLength(12)
    expect(buildArthurAreas('en-US')).toHaveLength(12)
  })

  it('keeps every brick inside the 100x76 map bounds and above ground', () => {
    for (const brick of plan.bricks) {
      const b = getBrickBounds(brick)
      expect(b, `missing bounds for ${brick.id} (${brick.brickId})`).toBeDefined()
      expect(b!.minX, `${brick.id} minX`).toBeGreaterThanOrEqual(ARTHUR_MAP_BOUNDS.minX - EPS)
      expect(b!.maxX, `${brick.id} maxX`).toBeLessThanOrEqual(ARTHUR_MAP_BOUNDS.maxX + EPS)
      expect(b!.minZ, `${brick.id} minZ`).toBeGreaterThanOrEqual(ARTHUR_MAP_BOUNDS.minZ - EPS)
      expect(b!.maxZ, `${brick.id} maxZ`).toBeLessThanOrEqual(ARTHUR_MAP_BOUNDS.maxZ + EPS)
      expect(b!.minY, `${brick.id} minY`).toBeGreaterThanOrEqual(-EPS)
    }
  })

  it('matches all 12 top-level structure bounding boxes with zero pairwise interior overlap and nests both sub-structures cleanly', () => {
    expect(plan.structures).toHaveLength(14)

    const topSpecs = ARTHUR_STRUCTURE_SPECS.filter((spec) => !spec.parentId)
    const subSpecs = ARTHUR_STRUCTURE_SPECS.filter((spec) => Boolean(spec.parentId))
    expect(topSpecs).toHaveLength(12)
    expect(subSpecs).toHaveLength(2)

    const computed: Array<{ id: string; box: Box2D }> = []
    for (const spec of topSpecs) {
      const b = structureBounds(plan, spec.id)
      expect(b.minX, `${spec.id} minX`).toBeCloseTo(spec.bounds!.minX, 2)
      expect(b.maxX, `${spec.id} maxX`).toBeCloseTo(spec.bounds!.maxX, 2)
      expect(b.minZ, `${spec.id} minZ`).toBeCloseTo(spec.bounds!.minZ, 2)
      expect(b.maxZ, `${spec.id} maxZ`).toBeCloseTo(spec.bounds!.maxZ, 2)
      computed.push({ id: spec.id, box: b })
    }

    for (let i = 0; i < computed.length; i += 1) {
      for (let j = i + 1; j < computed.length; j += 1) {
        const area = interiorOverlapArea2D(computed[i].box, computed[j].box)
        expect(area, `overlap between ${computed[i].id} and ${computed[j].id}`).toBe(0)
      }
    }

    // Both embedded sub-structures must lie strictly inside their parent bounds
    for (const sub of subSpecs) {
      const childBox = structureBounds(plan, sub.id)
      const parentBox = structureBounds(plan, sub.parentId!)
      expect(childBox.minX).toBeGreaterThanOrEqual(parentBox.minX - EPS)
      expect(childBox.maxX).toBeLessThanOrEqual(parentBox.maxX + EPS)
      expect(childBox.minZ).toBeGreaterThanOrEqual(parentBox.minZ - EPS)
      expect(childBox.maxZ).toBeLessThanOrEqual(parentBox.maxZ + EPS)
    }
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

  it('keeps the three seals independent and walks the actual approaches in both directions', () => {
    const paths = [
      { name: 'coronation', points: [[0, 12], [0, -13]] },
      { name: 'green chapel', points: [[0, -6], [-28, -6], [-28, -24], [-38, -24], [-38, -26]] },
      { name: 'lake', points: [[-4, 14], [-28, 14], [-28, 18], [-36, 18]] },
      { name: 'Camlann north lane', points: [[0, 18], [0, 31], [-10, 31]] },
      { name: 'Fisher King', points: [[10, 10], [10, 30], [21, 30], [21, 22], [22, 22]] },
      { name: 'Fisher north postern', points: [[17, 7], [17, 16], [17, 20]] },
    ]
    const sealed = [
      { name: 'struct-morgan-thorns', points: [[0, -6], [24, -6], [24, -26], [38, -26]] },
      { name: 'struct-perilous-door', points: [[0, -6], [24, -6], [24, 0], [40, 0]] },
      { name: 'struct-grail-bridge', points: [[22, 22], [22, 19], [40, 19]] },
    ]
    const height = Math.max(5.5, worldEntityDefinitionById.get('crowned-knight')!.visual.heightStuds)
    for (const open of [undefined, ...sealed]) {
      const hidden = new Set(plan.structures!.find(s => s.id === open?.name)?.brickIds)
      const visible = plan.bricks.filter(b => !hidden.has(b.id))
      const validate = createSceneRouteValidator(visible)
      const collider = createThirdPersonCollider(visible)
      for (const route of open ? sealed : [...paths, ...sealed]) {
        const points = route.points.map(([x, z]) => ({ x, z, id: `${x},${z}` }))
        for (const direction of [points, [...points].reverse()]) {
          const result = validate(direction, { width: 2, height })
          if (sealed.includes(route) && route !== open) {
            expect(result.failure?.reason, route.name).toBe('blocked')
            continue
          }
          expect(result.failure, route.name).toBeUndefined()
          expect(result.maxStepStuds).toBeLessThanOrEqual(0.4)
          const { x, y, z } = result.checkpoints[0]
          let state = { x, y, z, vy: 0, grounded: true, moving: false, rotationRadians: 0 }
          for (const stop of result.checkpoints.slice(1)) {
            const dx = stop.x - state.x, dz = stop.z - state.z
            const input = {
              forward: true, backward: false, left: false, right: false, sprint: false, jump: false,
              cameraForwardX: Math.sign(dx), cameraForwardZ: Math.sign(dz),
            }
            for (let tick = 0; tick < 8 * (Math.abs(dx) + Math.abs(dz)); tick++) {
              state = stepThirdPersonPhysics(state, input, collider, 1 / (8 * THIRD_PERSON_WALK_SPEED), height)
            }
            for (let tick = 0; !state.grounded && tick < 30; tick++) {
              state = stepThirdPersonPhysics(state, { ...input, forward: false }, collider, 1 / 60, height)
            }
            expect(state, route.name).toMatchObject({ x: stop.x, z: stop.z, grounded: true })
            expect(state.y, route.name).toBeCloseTo(stop.y)
          }
        }
      }
    }
  })

  it('retains the embedded props and their supports in every reveal state', () => {
    const ids = (name: string) => plan.structures!.find(s => s.id === name)!.brickIds
    const blade = ids('struct-stone-sword-blade')
    const relic = ids('struct-grail-relic')
    expect(blade).toHaveLength(5)
    expect(relic).toHaveLength(3)
    const staticIds = [...ids('struct-sword-square'), ...ids('struct-corbenic')]
    expect(staticIds.some(id => blade.includes(id) || relic.includes(id))).toBe(false)
    for (const reveal of [[], blade, relic, [...blade, ...relic]]) {
      const selected = new Set([...staticIds, ...reveal])
      const pieces = plan.bricks.filter(b => selected.has(b.id))
      expect(createBuildGraph(pieces).groundedIds.size).toBe(pieces.length)
    }
  })

  it('keeps all waypoints & 25 roster spawn points standable and enforces independent gating for all 3 mechanism gates', () => {
    const index = createWorldObstacleIndex(plan.bricks)
    for (const [name, point] of Object.entries(ARTHUR_WAYPOINTS)) {
      expect(
        isPointBlockedForActor('crowned-knight', point, plan.bricks, index),
        `waypoint ${name} (${point.x},${point.z}) should be standable`,
      ).toBe(false)
    }

    // Verify all 25 roster coordinates from Section 4.2 are standable
    const rosterPoints: Array<[string, number, number]> = [
      ['ar-arthur', 0, 12], ['ar-merlin', 3, 12], ['ar-kay', -3, 12], ['ar-guinevere', 2, -10],
      ['ar-lancelot', -24, 8], ['ar-gawain', -5, -6], ['ar-percival', -20, -4], ['ar-galahad', 0, -6],
      ['ar-bors', 5, -6], ['ar-mordred', 7, -2], ['ar-morgan', -6, -10], ['ar-green-knight', 0, -3],
      ['ar-lady-bertilak', -26, -14], ['ar-lady-lake', -36, 18], ['ar-fisher-king', 22, 22],
      ['ar-hermit', 41, 0], ['ar-black-knight-1', 38, -2], ['ar-black-knight-2', 38, 3],
      ['ar-wraith-1', 8, 30], ['ar-wraith-2', 14, 34], ['ar-wraith-3', 20, 32],
      ['ar-illusion-1', 38, -28], ['ar-illusion-2', 40, -24], ['ar-rebel-1', -14, 30], ['ar-rebel-2', -6, 32],
    ]
    for (const [id, x, z] of rosterPoints) {
      expect(
        isPointBlockedForActor('crowned-knight', { x, z }, plan.bricks, index),
        `roster spawn ${id} (${x},${z}) should be standable`,
      ).toBe(false)
    }

    const spawn = ARTHUR_WAYPOINTS.spawn
    // Open landmarks reachable from spawn with all 3 gates visible
    expect(canWalkWithinMap(plan.bricks, spawn, ARTHUR_WAYPOINTS.roundTable)).toBe(true)
    expect(canWalkWithinMap(plan.bricks, spawn, ARTHUR_WAYPOINTS.greenAltar)).toBe(true)
    expect(canWalkWithinMap(plan.bricks, spawn, ARTHUR_WAYPOINTS.lakeShore)).toBe(true)
    expect(canWalkWithinMap(plan.bricks, spawn, ARTHUR_WAYPOINTS.fisherHall)).toBe(true)
    expect(canWalkWithinMap(plan.bricks, spawn, ARTHUR_WAYPOINTS.camlann)).toBe(true)

    // Chapter 7 test #3: all 3 gated interiors must be UNREACHABLE when all 3 gates are visible
    expect(canWalkWithinMap(plan.bricks, spawn, ARTHUR_WAYPOINTS.morganHall)).toBe(false)
    expect(canWalkWithinMap(plan.bricks, spawn, ARTHUR_WAYPOINTS.perilousNave)).toBe(false)
    expect(canWalkWithinMap(plan.bricks, spawn, ARTHUR_WAYPOINTS.grailAltar)).toBe(false)

    // Chapter 7 test #4: hiding each gate unlocks ONLY its corresponding sanctuary
    const idsOf = (id: string) => new Set(plan.structures!.find((item) => item.id === id)!.brickIds)
    const thornsIds = idsOf('struct-morgan-thorns')
    const doorIds = idsOf('struct-perilous-door')
    const bridgeIds = idsOf('struct-grail-bridge')

    const noThorns = plan.bricks.filter((b) => !thornsIds.has(b.id))
    expect(canWalkWithinMap(noThorns, spawn, ARTHUR_WAYPOINTS.morganHall)).toBe(true)
    expect(canWalkWithinMap(noThorns, spawn, ARTHUR_WAYPOINTS.perilousNave)).toBe(false)
    expect(canWalkWithinMap(noThorns, spawn, ARTHUR_WAYPOINTS.grailAltar)).toBe(false)

    const noDoor = plan.bricks.filter((b) => !doorIds.has(b.id))
    expect(canWalkWithinMap(noDoor, spawn, ARTHUR_WAYPOINTS.perilousNave)).toBe(true)
    expect(canWalkWithinMap(noDoor, spawn, ARTHUR_WAYPOINTS.morganHall)).toBe(false)
    expect(canWalkWithinMap(noDoor, spawn, ARTHUR_WAYPOINTS.grailAltar)).toBe(false)

    const noBridge = plan.bricks.filter((b) => !bridgeIds.has(b.id))
    expect(canWalkWithinMap(noBridge, spawn, ARTHUR_WAYPOINTS.grailAltar)).toBe(true)
    expect(canWalkWithinMap(noBridge, spawn, ARTHUR_WAYPOINTS.morganHall)).toBe(false)
    expect(canWalkWithinMap(noBridge, spawn, ARTHUR_WAYPOINTS.perilousNave)).toBe(false)
  })
})

const E = ARTHUR_ENTITY_IDS

const makePlayableArthurWorld = () => {
  const asset = createArthurScenario('zh-CN')
  const scenarios = [asset.scenario!, ...(asset.additionalScenarios ?? [])]
  const world: WorldState = { ...asset.world, scenarios }
  return { asset, world }
}

const syncAreaEvents = (
  previousEntities: WorldState['entities'],
  state: WorldState,
  plan: ReturnType<typeof buildArthurMapPlan>,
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
  plan: ReturnType<typeof buildArthurMapPlan>,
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
    const hasPendingDialogue = current.scenarios.some((sc) => sc.graphState?.tokens.some((tok) => tok.status === 'dialogue' || tok.status === 'queued'))
    if (!hasPendingDialogue) break
    current = { ...current, elapsedSeconds: current.elapsedSeconds + 15 }
  }
  return current
}

const ev = (id: string, timeSeconds: number, type: WorldEvent['type'], actorId: string, targetId?: string, extra: Partial<WorldEvent> = {}): WorldEvent => ({
  id, timeSeconds, type, actorId, ...(targetId ? { targetId } : {}), ...extra,
})

/** Advances main quest cleanly from m1 through m9 (stopping right before entering ar-area-grail-altar). */
const playToM10 = (
  initial: WorldState,
  plan: ReturnType<typeof buildArthurMapPlan>,
  options: {
    recruitAll?: boolean
    doGreenKnight?: boolean
    doLancelot?: 'loyal' | 'exposed'
    doExcalibur?: boolean
    exileMordred?: boolean
    rebelMordred?: boolean
    killGalahad?: boolean
    killPercival?: boolean
    percivalAsks?: boolean
  } = {},
) => {
  let w = advanceStory(initial, plan, 0)
  const tick = (dt = 1) => w.elapsedSeconds + dt
  let seq = 1
  const nextId = (prefix: string) => `${prefix}-${seq++}`

  // m1 -> m2 -> m3
  w = advanceStory(w, plan, tick(), ev(nextId('m1'), tick(), 'interaction', E.arthur, E.merlin))
  w = advanceStory(w, plan, tick(), ev(nextId('m2'), tick(), 'area-enter', E.arthur, 'ar-area-sword-stone'))
  w = advanceStory(w, plan, tick(), ev(nextId('m3'), tick(), 'area-enter', E.arthur, 'ar-area-throne'))

  if (options.doExcalibur) {
    w = advanceStory(w, plan, tick(), ev(nextId('s51'), tick(), 'area-enter', E.arthur, 'ar-area-lake-shore'))
    w = advanceStory(w, plan, tick(), ev(nextId('s52'), tick(), 'interaction', E.arthur, E.morgan))
    w = advanceStory(w, plan, tick(3))
    w = advanceStory(w, plan, tick(), ev(nextId('s53'), tick(), 'area-enter', E.arthur, 'ar-area-morgan-thorns'))
    w = advanceStory(w, plan, tick(), ev(nextId('s54'), tick(), 'area-enter', E.arthur, 'ar-area-morgan-hall'))
    w = advanceStory(w, plan, tick(7))
    w = advanceStory(w, plan, tick(), ev(nextId('s55'), tick(), 'health-threshold', E.arthur, E.morgan, { threshold: 0.3 }))
  }

  if (options.recruitAll) {
    w = advanceStory(w, plan, tick(), ev(nextId('s11'), tick(), 'interaction', E.arthur, E.gawain))
    w = advanceStory(w, plan, tick(), ev(nextId('s12'), tick(), 'interaction', E.arthur, E.lancelot))
    w = advanceStory(w, plan, tick(), ev(nextId('s13'), tick(), 'interaction', E.arthur, E.percival))
  }

  if (options.doGreenKnight) {
    w = advanceStory(w, plan, tick(), ev(nextId('s21'), tick(), 'area-enter', E.arthur, 'ar-area-round-table'))
    w = advanceStory(w, plan, tick(5))
    w = advanceStory(w, plan, tick(3))
    w = advanceStory(w, plan, tick(4))
    w = advanceStory(w, plan, tick(), ev(nextId('s22'), tick(), 'interaction', E.arthur, E.ladyBertilak))
    w = advanceStory(w, plan, tick(), ev(nextId('s23'), tick(), 'area-enter', E.arthur, 'ar-area-green-altar'))
    w = advanceStory(w, plan, tick(), ev(nextId('s24'), tick(), 'interaction', E.arthur, E.greenKnight))
    w = advanceStory(w, plan, tick(3))
  }

  if (options.doLancelot) {
    w = advanceStory(w, plan, tick(), ev(nextId('s31'), tick(), 'interaction', E.arthur, E.guinevere))
    if (options.doLancelot === 'loyal') {
      w = advanceStory(w, plan, tick(), ev(nextId('s32l'), tick(), 'interaction', E.arthur, E.lancelot))
    } else {
      w = advanceStory(w, plan, tick(), ev(nextId('s32e'), tick(), 'interaction', E.arthur, E.guinevere))
    }
  }

  // m4 -> m5 (6s timer) -> m6 (wasteland, also starts s4-1 regency!)
  w = advanceStory(w, plan, tick(), ev(nextId('m4'), tick(), 'interaction', E.arthur, E.merlin))
  w = advanceStory(w, plan, tick(7))
  w = advanceStory(w, plan, tick(), ev(nextId('m6'), tick(), 'area-enter', E.arthur, 'ar-area-wasteland'))

  if (options.exileMordred) {
    w = advanceStory(w, plan, tick(), ev(nextId('s42ex'), tick(), 'interaction', E.arthur, E.mordred))
  } else if (options.rebelMordred) {
    w = advanceStory(w, plan, tick(options.doLancelot === 'exposed' ? 12 : 365))
  }

  // m7 -> m8 -> m9
  w = advanceStory(w, plan, tick(), ev(nextId('m7'), tick(), 'interaction', E.arthur, E.fisherKing))
  w = advanceStory(w, plan, tick(), ev(nextId('m8'), tick(), 'area-enter', E.arthur, 'ar-area-perilous-nave'))
  if (!options.doGreenKnight) w = advanceStory(w, plan, tick(4))

  if (options.killGalahad) {
    w = { ...w, entities: w.entities.map((e) => e.id === E.galahad ? { ...e, health: 0, behaviorState: 'dead' as const } : e) }
  }
  if (options.killPercival) {
    w = { ...w, entities: w.entities.map((e) => e.id === E.percival ? { ...e, health: 0, behaviorState: 'dead' as const } : e) }
  }

  if (options.percivalAsks) {
    w = advanceStory(w, plan, tick(), ev(nextId('m9p'), tick(), 'interaction', E.arthur, E.fisherKing))
  } else {
    // If percival is in party and alive, temporarily make percival non-active only if percivalAsks === false was requested
    w = advanceStory(w, plan, tick(), ev(nextId('m9'), tick(), 'interaction', E.arthur, E.fisherKing))
  }

  return { world: w, tick, nextId }
}

describe('King Arthur Stage 3: cast, validation, registration, 7 main endings & Avalon guard loop', () => {
  it('registers in createDefaultWorldScenarios and starts cleanly via startWorldScenario', () => {
    const zhAsset = createDefaultWorldScenarios('zh-CN').find((item) => item.id === 'scenario-arthur-holy-grail')
    const enAsset = createDefaultWorldScenarios('en-US').find((item) => item.id === 'scenario-arthur-holy-grail')
    expect(zhAsset).toBeDefined()
    expect(enAsset).toBeDefined()
    expect(enAsset!.title).not.toBe(zhAsset!.title)

    let seq = 1
    const loaded = startWorldScenario(zhAsset!, (prefix) => `${prefix}-${seq++}`)
    expect(loaded).toBeDefined()
    expect(loaded!.world.entities).toHaveLength(25)
    expect(loaded!.world.scenarios).toHaveLength(7)
    expect(loaded!.world.hiddenTargets).toHaveLength(12)
    expect(loaded!.plan.structures).toHaveLength(14)
  })

  it('seeds all 25 characters with exact 14 essential flags, hidden targets, and passes validateWorldScenario with 0 issues', () => {
    const { asset, world } = makePlayableArthurWorld()
    expect(world.entities).toHaveLength(25)
    expect(world.scenarios).toHaveLength(7)
    for (const scenario of world.scenarios) {
      expect(scenario.campaignId).toBe(ARTHUR_CAMPAIGN_ID)
    }

    const essentialIds = world.entities.filter((e) => e.essential).map((e) => e.id).sort()
    expect(essentialIds).toEqual([
      E.arthur, E.bors, E.fisherKing, E.gawain, E.greenKnight, E.guinevere, E.hermit,
      E.kay, E.ladyBertilak, E.ladyLake, E.lancelot, E.merlin, E.mordred, E.morgan,
    ].sort())

    // Galahad & Percival must intentionally NOT be essential
    expect(world.entities.find((e) => e.id === E.galahad)?.essential).toBeFalsy()
    expect(world.entities.find((e) => e.id === E.percival)?.essential).toBeFalsy()

    const entityIds = world.entities.map((e) => e.id)
    const structureIds = (asset.plan.structures ?? []).map((s) => s.id)
    const brickIds = asset.plan.bricks.map((b) => b.id)
    const essentialEntityIds = world.entities.filter((e) => e.essential).map((e) => e.id)
    const allActions = world.scenarios.flatMap((sc) => scenarioAuthoredActions(sc))
    const releasedEssentialIds = allActions.flatMap((a) => a.type === 'set-essential' && !a.essential ? [a.entityId] : [])
    const grantedClueIds = allActions.flatMap((a) => a.type === 'grant-clue' ? [a.clue.id] : [])
    const areaIds = world.scenarios.flatMap((sc) => (sc.areas ?? []).map((area) => area.id))

    expect(releasedEssentialIds.sort()).toEqual([E.mordred, E.morgan].sort())

    for (const scenario of world.scenarios) {
      const issues = validateWorldScenario(scenario, {
        entityIds,
        structureIds,
        brickIds,
        essentialEntityIds,
        releasedEssentialIds,
        grantedClueIds,
        areaIds,
      })
      expect(issues, `validation issues in ${scenario.id}`).toEqual([])
    }
  })

  it('directs each relocation without magic trails on marches or hidden staging', () => {
    for (const locale of ['zh-CN', 'en-US'] as const) {
      const asset = createArthurScenario(locale)
      const relocations = [asset.scenario!, ...(asset.additionalScenarios ?? [])]
        .flatMap(scenario => scenario.graph.nodes.flatMap(node =>
          node.kind === 'action' && node.action.type === 'teleport' ? [{ id: node.id, ...node.action }] : []))
      expect(relocations).toHaveLength(18)
      const retreat = relocations.filter(action => action.id.startsWith('ar-m11-tragedy-retreat-'))
      expect(retreat).toMatchObject([
        {
          id: 'ar-m11-tragedy-retreat-1',
          entityId: E.arthur,
          target: { kind: 'waypoint', id: 'point:-28,0,18' },
          suppressAreaEvents: true,
          focusCamera: true,
          animation: { path: 'instant', durationSeconds: 2, departureEffects: ['mist', 'fade'], arrivalEffects: ['mist', 'fade', 'spark'] },
        },
        {
          id: 'ar-m11-tragedy-retreat-2',
          entityId: E.ladyLake,
          target: { kind: 'waypoint', id: 'point:-28,0,20' },
          suppressAreaEvents: true,
        },
      ])
      expect(retreat[1]?.animation).toBeUndefined()
      expect(retreat[1]?.focusCamera).toBeUndefined()
      const moves = relocations.filter(action => !retreat.includes(action))
      expect(moves).toHaveLength(16)
      expect(moves.filter(action => !action.animation).map(action => action.entityId).sort())
        .toEqual([E.galahad, E.greenKnight, E.greenKnight, E.ladyLake].sort())
      expect(moves.filter(action => action.animation?.path === 'arc').map(action => action.entityId)).toEqual([E.arthur])
      expect(moves.filter(action => action.focusCamera).map(action => action.entityId)).toEqual(Array(3).fill(E.arthur))
      for (const move of moves.filter(action => action.entityId === E.mordred)) {
        expect(move.animation).toMatchObject({ path: 'instant', departureEffects: ['fade'], arrivalEffects: ['fade'] })
      }
      for (const move of moves.filter(action => action.target.kind === 'entity')) {
        expect(move).toMatchObject({ entityId: E.ladyLake, animation: { path: 'instant', departureEffects: ['mist', 'fade'] } })
      }
    }
  })

  it('reaches all 4 Grail endings with Plan A narrow halt (halts ar-side-mordred only)', () => {
    const { asset, world: initial } = makePlayableArthurWorld()
    const plan = asset.plan

    // Ending 1: ar-ending-golden-age
    {
      const run = playToM10(initial, plan, {
        recruitAll: true,
        doGreenKnight: true,
        doLancelot: 'loyal',
        doExcalibur: true,
        exileMordred: true,
        percivalAsks: true,
      })
      const w = advanceStory(run.world, plan, run.tick(), ev('e1', run.tick(), 'area-enter', E.arthur, 'ar-area-grail-altar'))
      expect(w.scenarios.find((s) => s.id === 'ar-main-grail')?.outcomeId).toBe('ar-ending-golden-age')
      expect(w.scenarios.find((s) => s.id === 'ar-side-mordred')?.haltedAtSeconds).toBeDefined()
      expect(w.scenarios.find((s) => s.id === 'ar-side-avalon')?.haltedAtSeconds).toBeUndefined()
      expect(w.entities.find((e) => e.id === E.galahad)?.controller).toBe('player')
      expect(w.hiddenTargets.some((t) => t.kind === 'structure' && t.id === 'struct-grail-relic')).toBe(false)
      expect(w.narrative.stories.filter((item) => item.title === 'Scenario command rejected')).toEqual([])
    }

    // Ending 2: ar-ending-galahad-grail (no Round Table / no Mordred exile -> skips goldenAge, lands on galahad, halts mordred!)
    {
      const run = playToM10(initial, plan, {})
      const w = advanceStory(run.world, plan, run.tick(), ev('e2', run.tick(), 'area-enter', E.arthur, 'ar-area-grail-altar'))
      expect(w.scenarios.find((s) => s.id === 'ar-main-grail')?.outcomeId).toBe('ar-ending-galahad-grail')
      expect(w.scenarios.find((s) => s.id === 'ar-side-mordred')?.haltedAtSeconds).toBeDefined()
      // Unfinished side stories remain playable (Plan A narrow halt)
      expect(w.scenarios.find((s) => s.id === 'ar-side-green-knight')?.haltedAtSeconds).toBeUndefined()
    }

    // Ending 3: ar-ending-wasteland-renewed (Galahad dead, Percival alive & asked)
    {
      const run = playToM10(initial, plan, { recruitAll: true, killGalahad: true, percivalAsks: true })
      const w = advanceStory(run.world, plan, run.tick(), ev('e3', run.tick(), 'area-enter', E.arthur, 'ar-area-grail-altar'))
      expect(w.scenarios.find((s) => s.id === 'ar-main-grail')?.outcomeId).toBe('ar-ending-wasteland-renewed')
      expect(w.scenarios.find((s) => s.id === 'ar-side-mordred')?.haltedAtSeconds).toBeDefined()
    }

    // Ending 4: ar-ending-grail-veiled (Galahad dead, Percival never recruited / silent)
    {
      const run = playToM10(initial, plan, { killGalahad: true })
      const w = advanceStory(run.world, plan, run.tick(), ev('e4', run.tick(), 'area-enter', E.arthur, 'ar-area-grail-altar'))
      expect(w.scenarios.find((s) => s.id === 'ar-main-grail')?.outcomeId).toBe('ar-ending-grail-veiled')
      expect(w.scenarios.find((s) => s.id === 'ar-side-mordred')?.haltedAtSeconds).toBeDefined()
    }
  })

  it('reaches all 3 Camlann endings with full haltCampaign and verifies suppressAreaEvents on Avalon teleport', () => {
    const { asset, world: initial } = makePlayableArthurWorld()
    const plan = asset.plan

    // Ending 5: ar-ending-camlann-survived (Mordred rebels via exposed secret, Arthur recovered scabbard, defeats Mordred)
    {
      const run = playToM10(initial, plan, { recruitAll: true, doLancelot: 'exposed', doExcalibur: true, rebelMordred: true })
      let w = advanceStory(run.world, plan, run.tick(), ev('c5-m10', run.tick(), 'area-enter', E.arthur, 'ar-area-grail-altar'))
      expect(w.entities.find((e) => e.id === E.mordred)?.essential).toBe(false)
      w = advanceStory(w, plan, w.elapsedSeconds + 2, ev('c5-m11', w.elapsedSeconds + 2, 'defeated', E.arthur, E.mordred))
      expect(w.scenarios.find((s) => s.id === 'ar-main-grail')?.outcomeId).toBe('ar-ending-camlann-survived')
      expect(w.scenarios.find((s) => s.id === 'ar-side-green-knight')?.haltedAtSeconds).toBeDefined()
      expect(w.scenarios.find((s) => s.id === 'ar-side-avalon')?.haltedAtSeconds).toBeDefined()
    }

    // Ending 6: ar-ending-camlann-avalon (never visited lake -> Arthur downed in m11 -> teleported to lake shore with suppressAreaEvents so s5-1 stays locked!)
    {
      const run = playToM10(initial, plan, { rebelMordred: true })
      let w = advanceStory(run.world, plan, run.tick(), ev('c6-m10', run.tick(), 'area-enter', E.arthur, 'ar-area-grail-altar'))
      w = advanceStory(w, plan, w.elapsedSeconds + 2, ev('c6-down', w.elapsedSeconds + 2, 'downed', E.mordred, E.arthur))
      expect(w.teleportCue?.entityId).toBe(E.ladyLake)
      w = advanceStory(w, plan, w.elapsedSeconds + 2)
      expect(w.scenarios.find((s) => s.id === 'ar-main-grail')?.outcomeId).toBeUndefined()
      w = advanceStory(w, plan, w.elapsedSeconds + 3.6)
      expect(w.scenarios.find((s) => s.id === 'ar-main-grail')?.outcomeId).toBe('ar-ending-camlann-avalon')
      expect(w.teleportCue).toMatchObject({ entityId: E.arthur, animation: { path: 'arc', travelEffects: ['mist'] } })
      // Validate the rendered crossing, not just the logical destination.
      const cue = w.teleportCue!
      // Ignore the low shore plates forming the landing surface.
      const bounds = plan.bricks.map(brick => getBrickBounds(brick)!).filter(b => b.maxY > 0.6 + EPS)
      for (let frame = 1; frame < 60; frame++) {
        const p = sampleTeleportPath(cue.from, cue.to, cue.animation!, frame / 60)
        const blocker = bounds.find(b => b.minX < p.x + 0.8 && b.maxX > p.x - 0.8 &&
          b.minZ < p.z + 0.8 && b.maxZ > p.z - 0.8 && b.maxY > p.y + EPS && b.minY < p.y + 5)
        expect(blocker, JSON.stringify(p)).toBeUndefined()
      }
      // Because of suppressAreaEvents + haltCampaign, s5-1 must NOT have fired!
      expect(w.narrative.cluesByEntityId[E.arthur]?.some((c) => c.id === 'ar-clue-excalibur')).toBeFalsy()
      expect(w.scenarios.find((s) => s.id === 'ar-side-excalibur')?.haltedAtSeconds).toBeDefined()
    }

    // Ending 7: ar-ending-camlann (tragedy without scabbard)
    {
      const run = playToM10(initial, plan, { rebelMordred: true })
      let w = advanceStory(run.world, plan, run.tick(), ev('c7-m10', run.tick(), 'area-enter', E.arthur, 'ar-area-grail-altar'))
      w = advanceStory(w, plan, w.elapsedSeconds + 2, ev('c7-def', w.elapsedSeconds + 2, 'defeated', E.arthur, E.mordred))
      expect(w.teleportCue).toMatchObject({ entityId: E.arthur, animation: { path: 'instant', departureEffects: ['mist', 'fade'] } })
      expect(w.scenarios.find((s) => s.id === 'ar-main-grail')?.outcomeId).toBeUndefined()
      w = advanceStory(w, plan, w.elapsedSeconds + 2.1)
      expect(w.scenarios.find((s) => s.id === 'ar-main-grail')?.outcomeId).toBe('ar-ending-camlann')
      expect(w.entities.find((e) => e.id === E.arthur)?.health).toBe(1)
      expect(w.scenarios.find((s) => s.id === 'ar-side-avalon')?.haltedAtSeconds).toBeDefined()
    }
  })

  it('runs Lady of the Lake Shelter loop (ar-s6-1) up to 3 times with 60s cooldown and silent lake teleport', () => {
    const { asset, world: initial } = makePlayableArthurWorld()
    const plan = asset.plan
    let w = advanceStory(initial, plan, 0)
    const tick = (dt = 1) => w.elapsedSeconds + dt

    // Complete m1 -> m2 -> s5-1 so Shelter of Avalon activates
    w = advanceStory(w, plan, tick(), ev('a-m1', tick(), 'interaction', E.arthur, E.merlin))
    w = advanceStory(w, plan, tick(), ev('a-m2', tick(), 'area-enter', E.arthur, 'ar-area-sword-stone'))
    w = advanceStory(w, plan, tick(), ev('a-s51', tick(), 'area-enter', E.arthur, 'ar-area-lake-shore'))

    // Each rescue must finish the Lady's entrance before her first words and
    // Arthur's return effect before rearming the trigger or exhausting it.
    const moveBackIntoDanger = () => {
      w = { ...w, entities: w.entities.map(e => e.id === E.arthur
        ? { ...e, health: 1, transform: { ...e.transform, x: -6, z: 16 } } : e) }
    }
    const finishRescue = (charge: number) => {
      const guard = () => w.scenarios.find(s => s.id === 'ar-side-avalon')!.graphState!
      const entrance = w.teleportCue!
      expect(entrance.entityId).toBe(E.ladyLake)
      expect(guard().nodeRunCounts['ar-s6-1-say'] ?? 0).toBe(charge - 1)
      w = advanceStory(w, plan, entrance.atSeconds + 1.9)
      expect(guard().nodeRunCounts['ar-s6-1-say'] ?? 0).toBe(charge - 1)
      w = advanceStory(w, plan, entrance.atSeconds + 2.1)
      expect(guard().nodeRunCounts['ar-s6-1-say']).toBe(charge)
      w = advanceStory(w, plan, tick(2.1))
      const passage = w.teleportCue!
      expect(passage.entityId).toBe(E.arthur)
      w = advanceStory(w, plan, passage.atSeconds + 1.9)
      expect(guard().nodeRunCounts['ar-s6-1-check'] ?? 0).toBe(charge - 1)
      w = advanceStory(w, plan, passage.atSeconds + 2.1)
      expect(guard().nodeRunCounts['ar-s6-1-check']).toBe(charge)
    }

    // Rescue #1
    moveBackIntoDanger()
    w = advanceStory(w, plan, tick(10), ev('a-down-1', tick(10), 'downed', E.wraith1, E.arthur))
    finishRescue(1)
    expect(w.scenarios.find((s) => s.id === 'ar-side-avalon')?.graphState?.nodeRunCounts['ar-s6-1']).toBe(1)
    expect(w.teleportCue).toMatchObject({ entityId: E.arthur, animation: { path: 'instant', arrivalEffects: ['mist', 'fade', 'spark'] } })
    expect(w.entities.find((e) => e.id === E.ladyLake)?.transform).toMatchObject({ x: -36, z: 18 })
    expect(w.entities.find((e) => e.id === E.arthur)?.health).toBe(Math.round(w.entities.find((e) => e.id === E.arthur)!.maxHealth * 0.6))

    // Downing inside 60s cooldown is ignored
    w = advanceStory(w, plan, tick(20), ev('a-down-cd', tick(20), 'downed', E.wraith1, E.arthur))
    expect(w.scenarios.find((s) => s.id === 'ar-side-avalon')?.graphState?.nodeRunCounts['ar-s6-1']).toBe(1)

    // Rescue #2 (after 60s cooldown)
    moveBackIntoDanger()
    w = advanceStory(w, plan, tick(70), ev('a-down-2', tick(70), 'downed', E.wraith1, E.arthur))
    finishRescue(2)
    expect(w.scenarios.find((s) => s.id === 'ar-side-avalon')?.graphState?.nodeRunCounts['ar-s6-1']).toBe(2)

    // Rescue #3 -> locks ar-avalon-spent and ends storyline
    moveBackIntoDanger()
    w = advanceStory(w, plan, tick(70), ev('a-down-3', tick(70), 'downed', E.wraith1, E.arthur))
    finishRescue(3)
    expect(w.scenarios.find((s) => s.id === 'ar-side-avalon')?.graphState?.nodeRunCounts['ar-s6-1']).toBe(3)
    expect(w.scenarios.find((s) => s.id === 'ar-side-avalon')?.outcomeId).toBe('ar-avalon-spent')

    // 4th downing does not increment run count
    w = advanceStory(w, plan, tick(80), ev('a-down-4', tick(80), 'downed', E.wraith1, E.arthur))
    expect(w.scenarios.find((s) => s.id === 'ar-side-avalon')?.graphState?.nodeRunCounts['ar-s6-1']).toBe(3)
  })
})

import { describe, expect, it } from 'vitest'
import { getBrickBounds, validateBuildPlanBasics } from '../lib/planUtils'
import { createWorldObstacleIndex } from '../lib/worldObstacleIndex'
import { isWorldEntityGroundPointBlockedByBricks } from '../lib/worldSimulation'
import { worldEntityDefinitionById } from './worldEntityDefinitions'
import {
  ODYSSEY_MAP_BOUNDS,
  ODYSSEY_STRUCTURE_SPECS,
  ODYSSEY_WAYPOINTS,
  buildOdysseyAreas,
  buildOdysseyMapPlan,
} from './worldScenarioOdyssey'

const EPS = 1e-4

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

/** 1-stud BFS walkability check inside the strict map boundary X[-60,60] Z[-45,45]. */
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

describe('The Odyssey deterministic LEGO archipelago builder (12 islands + 3 mechanisms)', () => {
  const plan = buildOdysseyMapPlan('zh-CN')

  it('passes validateBuildPlanBasics with zero unknown bricks, invalid colors, invalid poses, or step issues', () => {
    const issues = validateBuildPlanBasics(plan)
    expect(issues).toEqual([])
    expect(plan.bricks.length).toBeGreaterThanOrEqual(900)
    expect(plan.bricks.length).toBeLessThanOrEqual(2600)
  })

  it('is 100% deterministic and exports localized zh-CN / en-US structures and 25 scenario areas', () => {
    expect(buildOdysseyMapPlan('zh-CN')).toEqual(plan)

    const enPlan = buildOdysseyMapPlan('en-US')
    expect(enPlan.structures).toHaveLength(15)
    expect(enPlan.structures![0].name).not.toBe(plan.structures![0].name)

    expect(buildOdysseyAreas('zh-CN')).toHaveLength(25)
    expect(buildOdysseyAreas('en-US')).toHaveLength(25)
  })

  it('keeps every brick inside the 120x90 map bounds and above ground', () => {
    for (const brick of plan.bricks) {
      const b = getBrickBounds(brick)
      expect(b, `missing bounds for ${brick.id} (${brick.brickId})`).toBeDefined()
      expect(b!.minX, `${brick.id} minX`).toBeGreaterThanOrEqual(ODYSSEY_MAP_BOUNDS.minX - EPS)
      expect(b!.maxX, `${brick.id} maxX`).toBeLessThanOrEqual(ODYSSEY_MAP_BOUNDS.maxX + EPS)
      expect(b!.minZ, `${brick.id} minZ`).toBeGreaterThanOrEqual(ODYSSEY_MAP_BOUNDS.minZ - EPS)
      expect(b!.maxZ, `${brick.id} maxZ`).toBeLessThanOrEqual(ODYSSEY_MAP_BOUNDS.maxZ + EPS)
      expect(b!.minY, `${brick.id} minY`).toBeGreaterThanOrEqual(-EPS)
    }
  })

  it('matches all 12 top-level island boxes with zero pairwise overlap and nests all 3 mechanisms strictly inside their parents', () => {
    expect(plan.structures).toHaveLength(15)

    const topSpecs = ODYSSEY_STRUCTURE_SPECS.filter((spec) => !spec.parentId)
    const subSpecs = ODYSSEY_STRUCTURE_SPECS.filter((spec) => Boolean(spec.parentId))
    expect(topSpecs).toHaveLength(12)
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
        if (oy <= EPS) continue
        throw new Error(`3D brick overlap between ${a.id} (${a.brickId}) and ${c.id} (${c.brickId}): ${ox.toFixed(2)}x${oy.toFixed(2)}x${oz.toFixed(2)}`)
      }
    }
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
  })
})

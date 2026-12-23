import { longRoadCoreX as X } from './journeyWestTravelLayout'
import { beforeAll, describe, expect, it } from 'vitest'
import { createBuildGraph } from '../lib/planUtils'
import { getBrickFootprintWorldBounds } from '../lib/ldrawBounds'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { createSceneRouteValidator } from '../lib/sceneArchitectureRoutes'
import { createThirdPersonCollider, stepThirdPersonPhysics, type ThirdPersonState } from '../lib/thirdPersonPhysics'
import { brickById, colorOpacity } from './basicBricks'
import { LONG_ROAD_ID } from './journeyWestLongRoad'
import { createDefaultWorldScenario } from './worldScenarios'
import { createJourneyWestScenario } from './worldScenarioJourneyWest'

const underHeight = 5.5
const before = createJourneyWestScenario('zh-CN')
const after = createDefaultWorldScenario('zh-CN', LONG_ROAD_ID)!
const structure = (asset: typeof after, id: string) => asset.plan.structures!.find(s => s.id === id)!
const id = 'struct-xy-cuiyun-rain-court'
const group = structure(after, id)
const cave = structure(after, 'struct-banana-cave')
const oldCave = structure(before, cave.id)
const gate = structure(after, 'struct-banana-gate')
const courtIds = new Set(group.brickIds)
const near = after.plan.bricks.filter(b => {
  const { xStud: x, zStud: z } = b.pose
  return x >= X(-12) && x < X(26) + 8 && z >= 24 && z < 110
})
const innerAreas = new Set(['xy-area-banana-gate-front', 'xy-area-banana-inner', 'xy-area-earth-god-temple'])
const court = after.plan.bricks.filter(b => courtIds.has(b.id))
const changedWall = after.plan.bricks.filter(b => b.id.startsWith('xy-cuiyun-arches-'))
const gateIds = new Set(gate.brickIds)

const localPts = (coordinates: ReadonlyArray<readonly [number, number, number]>) =>
  coordinates.map(([x, z, y]) => ({ id: [x, z, y].join(','), x, z, y }))
const pts = (coords: Parameters<typeof localPts>[0]) => localPts(coords).map(p => ({ ...p, x: X(p.x), z: p.z + 24 }))
const basin = [
  [8,42,2], [8,53,.4], [6,53,.4], [6,62,.4], [22,62,.4], [22,53,.4], [20,53,.4], [20,42,2], [8,42,2],
] as const
const through = pts([[12,13,.4],[12,23,.4],[12,35,.4],[12,43,2],[8,43,2],[8,53,.4],[6,53,.4],[6,62,.4]])

// Runtime physics, not just decorative footprint. The player's body must
// be grounded and aligned at each bend in either direction.
function walk(path: ReturnType<typeof pts>, collider: ReturnType<typeof createThirdPersonCollider>) {
  const [{ x, y, z }, ...stops] = path
  let state: ThirdPersonState = { x, y, z, vy: 0, grounded: true, moving: false, rotationRadians: 0 }
  for (const next of stops) {
    const dx = next.x - state.x, dz = next.z - state.z
    const move = { forward: true, backward: false, right: false, left: false, sprint: false, jump: false,
      cameraForwardX: Math.sign(dx), cameraForwardZ: Math.sign(dz) }
    for (let i = 0; i < 8 * (Math.abs(dx) + Math.abs(dz)); i++) state = stepThirdPersonPhysics(state, move, collider, 1 / 60, underHeight, 1)
    for (let i = 0; !state.grounded && i < 16; i++) state = stepThirdPersonPhysics(state, { ...move, forward: false }, collider, 1 / 60, underHeight, 1)
    expect(state, next.id).toMatchObject({ x: next.x, z: next.z, grounded: true })
    expect(state.y, next.id).toBeCloseTo(next.y)
  }
}
describe('Long Road Cuiyun Rain Court: an interior daylight loop behind the still-sealed gate', () => {
  beforeAll(async () => {
    const defs = new Set([...near, ...before.plan.bricks.filter(b => b.id.startsWith('banana-'))].map(b => b.brickId))
    await prepareAnalysisGeometry([...defs].map(id => brickById.get(id)!), [])
  }, 30_000)

  it('keeps the original gate, cutaway and staged areas; all new work is opaque grounded stone', () => {
    expect(before.plan.structures!.some(s => s.id === id)).toBe(false)
    expect(gate).toEqual(structure(before, gate.id))
    expect(cave.roofBrickIds).toEqual(oldCave.roofBrickIds)
    expect(group.roofBrickIds ?? []).toEqual([])
    for (const a of before.scenario!.areas!.filter(a => innerAreas.has(a.id))) {
      const dz = a.id.startsWith('xy-area-banana-') ? 24 : 0
      const f = a.shape
      const shape = f.kind === 'box' ? {...f, minX: X(f.minX), maxX: X(f.maxX), minZ: f.minZ+dz,maxZ:f.maxZ+dz} : f
      expect(after.scenario!.areas!.find(s => s.id === a.id)?.shape).toEqual(shape)
    }
    const candidateIds = new Set(cave.brickIds)
    const assetIds = new Set(oldCave.brickIds)
    const blocksOnly = before.plan.bricks.filter(b => assetIds.has(b.id) && (b.pose.zStud < 47 || b.pose.zStud >= 49 || b.pose.yStud >= 8.4 || oldCave.roofBrickIds!.includes(b.id)))
    const byId = new Map(after.plan.bricks.map(b => [b.id, b]))
    const movedRoof = new Set(oldCave.roofBrickIds)
    for (const b of blocksOnly) {
      const expected = movedRoof.has(b.id) ? { ...b, pose: { ...b.pose, yStud: Math.round((b.pose.yStud + 4.8) * 10) / 10 } } : b
      expect(candidateIds.has(b.id)).toBe(true)
      expect(byId.get(b.id), b.id).toEqual({...expected, pose: {...expected.pose,xStud: X(b.pose.xStud),zStud: b.pose.zStud+24}})
    }
    const delta = [...court, ...changedWall]
    expect(court.length).toBeLessThan(320)
    const oldMoulds = new Set(before.plan.bricks.map(b => b.brickId))
    expect(delta.every(b => oldMoulds.has(b.brickId) && colorOpacity[b.color] === 1)).toBe(true)
    expect(delta.every(b => brickById.get(b.brickId)?.colors.includes(b.color))).toBe(true)
    expect(court.some(b => b.color === 'red')).toBe(false)
    const shell = (part: string, x: number, y: number, z: number) => court.find(b =>
      b.brickId === part && b.pose.xStud === X(x) && Math.abs(b.pose.yStud - y) < .001 && b.pose.zStud === z+24)?.color
    // Guard the two incompatible catalogue slots that previously defaulted to red.
    expect(shell('brick-2x4', 24, 0, 77)).toBe('black')
    expect(shell('brick-2x8', 0, 0, 77)).toBe('lego-72')
    expect(shell('brick-2x8', 0, 4.8, 77)).toBe('tan')
    const allCavePieces = after.plan.bricks.filter(b => candidateIds.has(b.id))
    const grounded = createBuildGraph([...court, ...allCavePieces]).groundedIds
    expect([...court, ...allCavePieces].filter(b => !grounded.has(b.id)).map(b => b.id)).toEqual([])
    const targetIds = new Set(delta.map(b => b.id))
    // Use nominal solid bounds here: real stud pins intentionally overlap the mating tube.
    const box = (b: typeof after.plan.bricks[number]) => getBrickFootprintWorldBounds(brickById.get(b.brickId)!, b.pose)
    // A full west and east aisle, and the northern face of the approach,
    // still read as open sky: nothing new hangs above these camera lines.
    const newBounds = delta.map(box)
    for (const x of [6,22]) for (const z of [53,55,57,59,62]) {
      expect(newBounds.some(a => a.minX < X(x) && a.maxX > X(x) && a.minZ < z+24 && a.maxZ > z+24 && a.maxY > 2.4)).toBe(false)
    }
    expect(newBounds.every(a => a.minZ >= 71 - .001)).toBe(true)
    const neighbourhood = near.filter(b => !targetIds.has(b.id)).map(b => ({ box: box(b), id: b.id }))
    for (const brick of delta) {
      const a = box(brick)
      expect(neighbourhood.find(({box:q}) => a.minX < q.maxX - .001 && a.maxX > q.minX + .001 &&
        a.minZ < q.maxZ - .001 && a.maxZ > q.minZ + .001 && a.minY < q.maxY - .001 && a.maxY > q.minY + .001), brick.id).toBeUndefined()
    }
  })

  it('joins the court to both sides of the dais and only reaches it after the original gate disappears', () => {
    const closed = createSceneRouteValidator(after.plan.bricks)
    const openBricks = after.plan.bricks.filter(b => !gateIds.has(b.id))
    const open = createSceneRouteValidator(openBricks)
    const route = pts(basin)
    const previous = createSceneRouteValidator(before.plan.bricks)
    const formerWall = previous(localPts(basin), { width: 2, height: underHeight })
    expect(formerWall.failure?.reason).toBe('blocked')
    expect(before.plan.bricks.find(b => b.id === formerWall.failure?.brickId)?.pose.zStud).toBeGreaterThanOrEqual(47)
    const blocked = closed(through, { width: 2, height: underHeight })
    expect(blocked.failure?.reason).toBe('blocked')
    expect(gate.brickIds).toContain(blocked.failure?.brickId)
    for (const path of [through, [...through].reverse(), route, [...route].reverse()]) {
      const r = open(path, { width: 2, height: underHeight })
      expect(r.failure, JSON.stringify(r)).toBeUndefined()
      expect(r.maxStepStuds).toBeLessThanOrEqual(.8)
      expect(r.minHeadroomStuds).toBeGreaterThanOrEqual(6.4)
    }
    const farGarden = pts([[6,62,.4],[6,74,.4],[22,74,.4],[22,62,.4]])
    const collider = createThirdPersonCollider(openBricks)
    for (const path of [route, [...route].reverse(), farGarden, [...farGarden].reverse()]) {
      expect(open(path, { width: 2, height: underHeight }).failure).toBeUndefined()
      walk(path, collider)
    }
    // Count usable one-stud body centers on this newly attached floor, not
    // the catchment itself, decorative shell, or the open ground it replaced.
    const frontier = [[6, 53]]
    const seen = new Set<string>()
    while (frontier.length) {
      const [x,z] = frontier.pop()!, key = [x,z].join(',')
      if (seen.has(key)) continue
      seen.add(key)
      for (const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]) {
        const nx = x + dx, nz = z + dz
        if (nx < 3 || nx > 25 || nz < 50 || nz > 76 || (nx >= 9 && nx <= 21 && nz >= 54 && nz <= 61)) continue
        if (open(pts([[x,z,.4],[nx,nz,.4]]), { height: underHeight }).valid) frontier.push([nx,nz])
      }
    }
    expect(seen.size).toBeGreaterThanOrEqual(380)
    // A body outside cannot sprint+jump over the wall from any of the
    // three direct low rear lines, or through either side of the court.
    const coll = createThirdPersonCollider(after.plan.bricks)
    for (const [x,z,forwardX,forwardZ,axis,limit,sign] of [
      [8, 84, 0, -1, 'z', 77, 1], [14,84,0,-1,'z',77,1], [20,84,0,-1,'z',77,1],
      [32,54,-1,0,'x',26,1], [32,62,-1,0,'x',26,1], [-1,56,1,0,'x',2,-1],
    ] as const) {
      let body: ThirdPersonState = { x: X(0)+x, y: 0, z: z+24, moving: false, grounded: true, vy: 0, rotationRadians: 0 }
      for (let i = 0; i < 140; i++) {
        body = stepThirdPersonPhysics(body, { forward: true, backward: false, left: false, right: false,
          sprint: true, jump: i % 40 === 0, cameraForwardX: forwardX, cameraForwardZ: forwardZ }, coll, 1 / 60, underHeight, 1)
        expect((body[axis] - limit - (axis === 'x' ? X(0) : 24)) * sign, JSON.stringify({ body, x,z })).toBeGreaterThan(.35)
      }
    }
  })
})

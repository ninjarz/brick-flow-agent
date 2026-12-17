import { beforeAll, describe, expect, it } from 'vitest'
import { getAutoHiddenRoofBrickIds } from '../lib/brickArchitecture'
import { createBuildGraph, getBrickBounds } from '../lib/planUtils'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { type SceneCheckpoint, validateSceneRoute } from '../lib/sceneArchitectureRoutes'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import type { PlacedBrick } from '../types/bricks'
import { brickById } from './basicBricks'
import { createJourneyWestScenario, JOURNEY_WEST_CELL_DOOR, JOURNEY_WEST_MOONWELL_ROUTE } from './worldScenarioJourneyWest'

// Reversing the physical walk catches stair drops and low lintels that a
// top-down check of just the scripted interaction points would miss.
function walkBothWays(bricks: PlacedBrick[], path: readonly SceneCheckpoint[]) {
  const collider = createThirdPersonCollider(bricks)
  for (const route of [path, [...path].reverse()]) {
    const report = validateSceneRoute(bricks, route)
    expect(report.failure).toBeUndefined()
    const [{ x, y, z }, ...stops] = report.checkpoints
    let body = { x, y, z, vy: 0, rotationRadians: 0, moving: false, grounded: true }
    for (const stop of stops) {
      const dx = stop.x - body.x, dz = stop.z - body.z
      const move = {
        forward: true, backward: false, left: false, right: false, jump: false, sprint: false,
        cameraForwardX: Math.sign(dx), cameraForwardZ: Math.sign(dz),
      }
      // The removed timber door leaves a two-stud recess. The collision
      // solver needs to land on the ground before it can step out again.
      const frames = 8 * (Math.abs(dx) + Math.abs(dz)) + 8
      for (let i = 0; i < frames && (body.x !== stop.x || body.z !== stop.z); i++) {
        body = stepThirdPersonPhysics(body, move, collider, 1 / (8 * THIRD_PERSON_WALK_SPEED), 5.5)
      }
      expect(body, stop.id).toMatchObject({ x: stop.x, z: stop.z, grounded: true })
      expect(body.y, stop.id).toBeCloseTo(stop.y)
    }
  }
}

describe('Journey West: usable rooms and open crags', () => {
  const { plan, world } = createJourneyWestScenario()
  const structure = (id: string) => plan.structures!.find(s => s.id === id)!
  const player = world.entities.find(e => e.controller === 'player')!
  const roofAt = (x: number, z: number, thirdPersonId?: string) =>
    getAutoHiddenRoofBrickIds(plan.structures, plan.bricks, {
      entities: [{ ...player, transform: { ...player.transform, x, z } }], hiddenTargets: [],
    }, thirdPersonId)

  beforeAll(async () => {
    const moulds = new Set(plan.bricks.map(p => p.brickId))
    await prepareAnalysisGeometry([...moulds].map(id => brickById.get(id)!), [])
  }, 60_000)

  it('lifts the shrine cap as one without removing the altar, door arches or incense burner', () => {
    const shrine = structure('struct-earth-god-temple')
    const shrineBricks = plan.bricks.filter(b => shrine.brickIds.includes(b.id))
    const upper = shrineBricks.filter(b => b.pose.yStud >= 7.2)
    expect(createBuildGraph(upper).components).toHaveLength(1)
    expect(createBuildGraph(shrineBricks).groundedIds.size).toBe(shrineBricks.length)
    expect(shrineBricks.length).toBeLessThanOrEqual(162)
    expect(shrineBricks.filter(b => b.brickId === 'hogwarts-ldraw-92950' && b.pose.yStud === 6)).toHaveLength(3)
    expect(upper.every(b => getBrickBounds(b)!.maxY <= 11.8)).toBe(true)
    expect(roofAt(8, 2)).toEqual(upper.map(b => b.id))
    expect(roofAt(8, 2, player.id)).toEqual([])
    expect(roofAt(12, 13)).toEqual([])
  })

  it('can cross the shrine’s three flush thresholds forward and back at third-person height', () => {
    const east = { id: 'east-road', x: 22, y: .4, z: 0 }
    const west = { id: 'west-road', x: 1, y: .4, z: 0 }
    const inside = { id: 'shrine', x: 12, y: .4, z: 0 }
    const south = { id: 'banana-road', x: 12, y: .4, z: 13 }
    const walks: { path: SceneCheckpoint[]; width: number }[] = [
      { path: [east, inside, west], width: 4 },
      // The shoulder of the shallow south arch rounds off the lintel;
      // the existing two-stud central lane remains level and tall enough.
      { path: [east, inside, south], width: 2 },
      { path: [west, inside, south], width: 2 },
    ]
    for (const { path, width } of walks) {
      const report = validateSceneRoute(plan.bricks, path, { width, height: 5.5 })
      expect(report, JSON.stringify(report)).toMatchObject({ valid: true, minHeadroomStuds: 5.6, maxStepStuds: 0 })
      walkBothWays(plan.bricks, path)
    }
  })

  it('reaches the north reading room from the lotus bridge with both visitor aisles clear', () => {
    const hidden = roofAt(84, -54)
    expect(hidden).toEqual(structure('struct-xy-sutra-hall').roofBrickIds)
    expect(hidden.some(id => id.startsWith('xy-study-'))).toBe(false)
    walkBothWays(plan.bricks, [
      { id: 'lotus', x: 84, z: -35, y: .8 }, { id: 'study', x: 84, z: -54, y: .8 },
      { id: 'case', x: 80, z: -54, y: .8 }, { id: 'desk', x: 88, z: -54, y: .8 },
    ])
  })

  it('walks both moonlit bypasses with the barred door closed or withdrawn', () => {
    const doorId = JOURNEY_WEST_CELL_DOOR.id
    const open = plan.bricks.filter(b => b.id !== doorId)
    walkBothWays(plan.bricks, JOURNEY_WEST_MOONWELL_ROUTE)
    walkBothWays(open, JOURNEY_WEST_MOONWELL_ROUTE)
    const threshold = [
      { id: 'approach', x: 43, z: 24, y: .4 },
      { id: 'prison-floor', x: 43, z: 29, y: .4 },
    ]
    expect(validateSceneRoute(plan.bricks, threshold).failure?.brickId).toBe(doorId)
    walkBothWays(open, threshold)
  })

  it('keeps the western rock shelf supported and removes it independently of the cell door', () => {
    const cave = structure('struct-bowl-cave')
    const group = plan.bricks.filter(b => cave.brickIds.includes(b.id))
    const roof = new Set(cave.roofBrickIds)
    expect(roof.size).toBeGreaterThan(0)
    expect(group.length).toBeLessThan(285)
    expect(roof.has(JOURNEY_WEST_CELL_DOOR.id)).toBe(false)
    expect(createBuildGraph(group.filter(b => roof.has(b.id))).components).toHaveLength(1)
    // Rear arch springers, including the full-height east bank, stay
    // attached even when the player captures the hall without its roof.
    const box = group.map(b => getBrickBounds(b)!)
    for (const x of [35, 40, 45, 50]) {
      for (const z of [34, 35]) {
        // LDraw studs rise above the nominal 8.4-stud course.
        expect(box.some(a => a.minX < x + .5 && x + .5 < a.maxX && a.minZ < z + .5 && z + .5 < a.maxZ
          && a.minY < 8 && Math.abs(a.maxY - 8.4) < .25), `springer at ${x},${z}`).toBe(true)
      }
    }
    expect(createBuildGraph(group).groundedIds.size).toBe(group.length)
    expect(roofAt(33, 23)).toEqual(cave.roofBrickIds)
    expect(roofAt(33, 23, player.id)).toEqual([])
    expect(roofAt(43, 29)).toEqual([])
  })

  it('lifts the entire Cuiyun ridge, including its underside, only inside the cave', () => {
    const cave = structure('struct-banana-cave')
    const roof = new Set(cave.roofBrickIds)
    const all = plan.bricks.filter(b => cave.brickIds.includes(b.id))
    const upper = all.filter(b => roof.has(b.id))
    // The two round lanterns are the only bright red elements. An invalid
    // rock colour silently falls back to the first (usually red) swatch.
    expect(all.filter(b => b.color === 'red').map(b => b.brickId)).toEqual(['brick-round-1x1', 'brick-round-1x1'])
    expect(upper.filter(b => b.pose.yStud < 10.8 && b.brickId.startsWith('brick-'))).toHaveLength(14)
    expect(createBuildGraph(upper).components).toHaveLength(1)
    expect(cave.brickIds.length).toBeLessThanOrEqual(968)
    expect(roofAt(12, 17)).toEqual([])
    expect(roofAt(12, 27)).toEqual(upper.map(b => b.id))
    expect(roofAt(12, 42, player.id)).toEqual([])
    const remaining = all.filter(b => !roof.has(b.id))
    expect(remaining.every(b => b.pose.yStud < 10.8)).toBe(true)
    expect(createBuildGraph(remaining).groundedIds.size).toBe(remaining.length)
  })

  it('only reaches the tall dais through the unlocked north gate, then walks back to the shrine', () => {
    const gate = new Set(structure('struct-banana-gate').brickIds)
    const route = [
      { id: 'shrine', x: 12, y: .4, z: 0 }, { id: 'approach', x: 12, y: .4, z: 13 },
      { id: 'iron-fan', x: 12, y: .4, z: 27 }, { id: 'dais', x: 12, y: 2, z: 42 },
    ]
    const closed = validateSceneRoute(plan.bricks, route)
    expect(closed.failure?.reason).toBe('blocked')
    expect(gate.has(closed.failure!.brickId!)).toBe(true)
    walkBothWays(plan.bricks.filter(b => !gate.has(b.id)), route)
  })
})

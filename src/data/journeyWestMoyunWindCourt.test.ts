import { longRoadCoreX as X } from './journeyWestTravelLayout'
import { beforeAll, describe, expect, it } from 'vitest'
import { getAutoHiddenRoofBrickIds } from '../lib/brickArchitecture'
import { createBuildGraph, getBrickBounds } from '../lib/planUtils'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { createSceneRouteValidator } from '../lib/sceneArchitectureRoutes'
import { createThirdPersonCollider, stepThirdPersonPhysics, type ThirdPersonState } from '../lib/thirdPersonPhysics'
import { brickById } from './basicBricks'
import { LONG_ROAD_ID } from './journeyWestTrailGuide'
import { createDefaultWorldScenario } from './worldScenarios'

describe('Moyun: inhabited wind court beyond the western cleft', () => {
  const { plan, world, scenario } = createDefaultWorldScenario('zh-CN', LONG_ROAD_ID)!
  const court = plan.structures!.find(s => s.id === 'struct-xy-moyun-wind-court')!
  const ids = new Set(court.brickIds)
  const added = plan.bricks.filter(b => ids.has(b.id))
  const ordinary = plan.bricks.filter(b => !ids.has(b.id))
  beforeAll(async () => {
    const relevant = plan.bricks.filter(b => b.pose.xStud >= X(-16) && b.pose.xStud < X(26) && b.pose.zStud >= -85 && b.pose.zStud < -40)
    const moulds = new Set(relevant.map(b => b.brickId))
    await prepareAnalysisGeometry([...moulds].map(id => brickById.get(id)!), [])
  }, 30_000)

  it('reuses grounded opaque masonry, stays off its neighbours and keeps the audience gate separate', () => {
    const existing = new Set(ordinary.map(b => b.brickId))
    expect(added.length).toBeLessThan(220)
    expect(added.every(b => existing.has(b.brickId) && !b.color.startsWith('trans'))).toBe(true)
    expect(createBuildGraph(added).groundedIds.size).toBe(added.length)
    expect(court.roofBrickIds?.length ?? 0).toBe(0)
    expect(scenario!.areas!.find(a => a.id === 'xy-area-moyun')?.shape)
      .toEqual({ kind: 'structure', structureId: 'struct-moyun-cave', padding: 2 })
    const neighbours = ordinary.map(b => getBrickBounds(b)!).filter(q =>
      q.minX < X(24) && q.maxX > X(-4) && q.minZ < -45 && q.maxZ > -91)
    for (const part of added) {
      const a = getBrickBounds(part)!
      expect(neighbours.some(q => a.minX < q.maxX - .001 && a.maxX > q.minX + .001 &&
        a.minZ < q.maxZ - .001 && a.maxZ > q.minZ + .001 &&
        a.minY < q.maxY - .001 && a.maxY > q.minY + .001), part.id).toBe(false)
    }
  })
  it('keeps the visible gallery materials out of mould palette fallbacks', () => {
    const shafts = added.filter(brick => brick.brickId === 'brick-2x2' && brick.pose.zStud <= -75)
    expect(shafts).toHaveLength(36)
    expect(shafts.filter(brick => brick.pose.yStud === .4).map(brick => brick.color))
      .toEqual(Array.from({ length: 6 }, () => 'lego-28'))
    expect(shafts.filter(brick => brick.pose.yStud > .4 && brick.pose.yStud < 6.4).map(brick => brick.color))
      .toEqual(Array.from({ length: 24 }, () => 'gray'))
    expect(shafts.filter(brick => brick.pose.yStud === 6.4).map(brick => brick.color))
      .toEqual(Array.from({ length: 6 }, () => 'brown'))
    const longstone = added.filter(brick => brick.brickId === 'plate-2x8' &&
      brick.pose.yStud === 8 && brick.pose.zStud === -81 && [X(12), X(16)].includes(brick.pose.xStud))
    expect(longstone.map(brick => brick.color)).toEqual(['lego-28', 'lego-28'])
    expect(added.some(brick => brick.color === 'red')).toBe(false)
    expect(added.every(brick => brickById.get(brick.brickId)?.colors.includes(brick.color))).toBe(true)
  })
  it('walks the original vault exit and both gallery levels in both directions at 60 Hz', () => {
    const collider = createThirdPersonCollider(plan.bricks)
    const validate = createSceneRouteValidator(plan.bricks)
    for (const [width, route] of [
      [4, [[6, -48, .4], [0, -48, 0], [0, -61, 1.2], [12, -61, 1.2]]],
      [2, [[12, -61, 1.2], [12, -77, 8.4], [16, -77, 8.4], [16, -86, 8.4]]],
      [2, [[12, -61, 1.2], [19, -61, 1.2], [19, -77, .4], [12, -77, .4]]],
    ] as const) {
      for (const path of [route, [...route].reverse()]) {
        const points = path.map(([x, z, y]) => ({ x: X(x), y, z, id: [x, y, z].join(',') }))
        const report = validate(points, { width, height: 5.5 })
        expect(report.valid).toBe(true)
        expect(report.maxStepStuds).toBeLessThanOrEqual(.8)
        expect(report.minHeadroomStuds ?? Infinity).toBeGreaterThanOrEqual(7.2)
        const [{ x, y, z }, ...stops] = points
        let body: ThirdPersonState = { x, y, z, vy: 0, grounded: true, moving: false, rotationRadians: 0 }
        for (const stop of stops) {
          const dx = stop.x - body.x, dz = stop.z - body.z
          const move = { forward: true, backward: false, left: false, right: false, jump: false, sprint: false,
            cameraForwardX: Math.sign(dx), cameraForwardZ: Math.sign(dz) }
          for (let i = 0; i < 8 * (Math.abs(dx) + Math.abs(dz)); i++) body = stepThirdPersonPhysics(body, move, collider, 1 / 60, 5.5, 1)
          for (let i = 0; !body.grounded && i < 16; i++) body = stepThirdPersonPhysics(body, { ...move, forward: false }, collider, 1 / 60, 5.5, 1)
          expect(body, stop.id).toMatchObject({ x: stop.x, z: stop.z, grounded: true })
          expect(body.y).toBeCloseTo(stop.y)
        }
      }
    }
  })
  it('preserves the upper walk underfoot and does not create a jump over the fire ridge', () => {
    const hero = world.entities.find(e => e.controller === 'player')!
    const cutaway = (y: number) => getAutoHiddenRoofBrickIds(plan.structures, plan.bricks, {
      ...world, entities: [{ ...hero, transform: { ...hero.transform, x: X(16), y, z: -77 } }],
    }, undefined, hero.id)
    const below = cutaway(.4)
    expect(below.length).toBeGreaterThan(0)
    expect(below.every(b => ids.has(b))).toBe(true)
    expect(cutaway(8.4)).toEqual([])
    // The middle of the actual gap, not the view through a hidden deck.
    expect(added.some(part => {
      const box = getBrickBounds(part)!
      return box.minX < X(19) && box.maxX > X(19) && box.minZ < -77 && box.maxZ > -77 && box.maxY > 5.9
    })).toBe(false)
    const coll = createThirdPersonCollider(plan.bricks)
    let body = { x: X(10.5), y: 8.4, z: -77, vy: 0, grounded: true, moving: false, rotationRadians: 0 }
    for (let t = 0; t < 160; t++) body = stepThirdPersonPhysics(body, {
      forward: true, backward: false, left: false, right: false, jump: t === 0, sprint: true,
      cameraForwardX: -1, cameraForwardZ: 0,
    }, coll, 1 / 60, 5.5, 1)
    expect(body.x).toBeGreaterThan(X(-4))
    expect(body.y).toBeCloseTo(0)
  })
})

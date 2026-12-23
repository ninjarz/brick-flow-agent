import { beforeAll, describe, expect, it } from 'vitest'
import { getAutoHiddenRoofBrickIds } from '../lib/brickArchitecture'
import { createBuildGraph, getBrickBounds } from '../lib/planUtils'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { createSceneRouteValidator } from '../lib/sceneArchitectureRoutes'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import { brickById } from './basicBricks'
import { buildPilgrimMarket, PILGRIM_MARKET_SEAMS } from './journeyWestPilgrimMarket'
import { createJourneyWestScenario } from './worldScenarioJourneyWest'

describe('Bell Market: temple-side pilgrimage district', () => {
  const { bricks, structures, steps, routes, anchors } = buildPilgrimMarket()
  const { world, plan } = createJourneyWestScenario()
  const moulds = [...new Set(bricks.map(p => p.brickId))]

  beforeAll(async () => {
    await prepareAnalysisGeometry(moulds.map(id => brickById.get(id)!), [])
  }, 30_000)

  it('keeps its seams clear, ownership exact and assets within the existing Journey palette', () => {
    const ids = bricks.map(p => p.id)
    expect(bricks.length).toBeLessThan(2400)
    expect(new Set(ids).size).toBe(bricks.length)
    expect(structures.flatMap(s => s.brickIds)).toEqual(ids)
    expect(steps.flatMap(s => s.brickIds)).toEqual(ids)
    expect(new Set(anchors.map(a => a.id)).size).toBe(anchors.length)
    expect(anchors.slice(0, 4)).toEqual(PILGRIM_MARKET_SEAMS)
    const base = new Set(plan.bricks.map(p => p.brickId))
    expect(moulds.filter(id => !base.has(id))).toEqual([])
    const bounds = bricks.map(p => getBrickBounds(p)!)
    expect(bounds.every(p => p.minX >= 0 && p.maxX <= 80 && p.minZ >= -28 && p.maxZ <= 28 && p.minY >= 0)).toBe(true)
    const en = buildPilgrimMarket(false)
    expect(en.bricks).toEqual(bricks)
    expect(en.structures.map(s => s.id)).toEqual(structures.map(s => s.id))
    expect(en.structures.every((s, i) => s.name !== structures[i].name)).toBe(true)
  })

  const hero = world.entities.find(e => e.controller === 'player')!
  const roofAt = (p: { x: number; z: number }, third?: string) => getAutoHiddenRoofBrickIds(structures, bricks, {
    hiddenTargets: [], entities: [{ ...hero, transform: { ...hero.transform, x: p.x, z: p.z } }],
  }, third)
  const parts = new Map(bricks.map(p => [p.id, p]))
  const roofs = structures.filter(s => s.roofBrickIds)
  it.each(roofs)('$name: one connected cutaway in overview, solid in third person', structure => {
    const roof = structure.roofBrickIds!.map(id => parts.get(id)!)
    const inside = anchors.find(a => 'struct-' + a.id === structure.id ||
      (a.id.endsWith('-light') && structure.id.endsWith('-lights')))!
    expect(createBuildGraph(roof).components).toHaveLength(1)
    expect(roofAt(inside)).toEqual(structure.roofBrickIds)
    expect(roofAt(inside, hero.id)).toEqual([])
  })

  it('distinguishes the low stay, orange rain cover and two street-facing lamps', () => {
    const named = (key: string) => structures.find(s => s.id === 'struct-xy-atlas-market-' + key)!
    const assembly = (key: string) => named(key).brickIds.map(id => parts.get(id)!)
    const cap = (key: string) => named(key).roofBrickIds!.map(id => parts.get(id)!)
    expect(assembly('hostel').length + assembly('fruit').length + assembly('lights').length)
      .toBeLessThanOrEqual(378) // includes the hostel room extension and taller market canopies
    expect(Math.max(...cap('hostel').map(b => getBrickBounds(b)!.maxY))).toBeLessThan(14.6)
    expect(cap('fruit').filter(b => b.brickId === 'slope-2x2').map(b => b.pose.zStud)).toEqual([5, 5, 5, 5])
    expect(cap('lights').filter(b => b.color === 'trans-orange').map(b => [b.pose.xStud, b.pose.zStud]))
      .toEqual([[71, 5], [76, 5]])
    expect(cap('lights').some(b => b.brickId.startsWith('slope'))).toBe(false)
  })

  it('keeps all eight roofs in place from the open crossing and the four yards', () => {
    expect(roofs).toHaveLength(8)
    for (const p of anchors.filter(a => a.id.endsWith('-yard') || a.id.endsWith('-crossing'))) {
      expect(roofAt(p), p.id).toEqual([])
    }
  })

  it('walks the lanes, house shortcuts, bell stairs, well and stalls in both directions with solid roofs', () => {
    const validate = createSceneRouteValidator(bricks)
    const collider = createThirdPersonCollider(bricks)
    const dt = 1 / (8 * THIRD_PERSON_WALK_SPEED)
    expect(routes).toHaveLength(11)
    for (const [i, path] of routes.entries()) {
      for (const route of [path, [...path].reverse()]) {
        const report = validate(route, { width: i < 2 ? 6 : 2, height: 5.5 })
        expect(report.failure, route[0].id).toBeUndefined()
        expect(report.maxStepStuds).toBeLessThanOrEqual(.4)
        const [{ x, y, z }, ...next] = report.checkpoints
        let body = { x, y, z, vy: 0, rotationRadians: 0, grounded: true, moving: false }
        for (const stop of next) {
          const dx = stop.x - body.x, dz = stop.z - body.z
          const move = {
            forward: true, backward: false, left: false, right: false, sprint: false, jump: false,
            cameraForwardX: Math.sign(dx), cameraForwardZ: Math.sign(dz),
          }
          for (let j = 0; j < 8 * (Math.abs(dx) + Math.abs(dz)); j++) {
            body = stepThirdPersonPhysics(body, move, collider, dt, 5.5)
          }
          expect(body, stop.id).toMatchObject({ x: stop.x, z: stop.z, grounded: true })
          expect(body.y, stop.id).toBeCloseTo(stop.y)
        }
      }
    }
  })
})

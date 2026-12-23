import { describe, expect, it } from 'vitest'
import { createBuildGraph, getBrickBounds } from '../lib/planUtils'
import { createSceneRouteValidator } from '../lib/sceneArchitectureRoutes'
import { buildStoneMarket } from './journeyWestStoneMarket'
import { buildJourneyWestRefuge } from './journeyWestRefuge'
import { buildTerminus } from './journeyWestTerminus'
import { buildSunsetGorge } from './journeyWestSunsetGorge'
import { buildCloudPost } from './journeyWestCloudPost'
import { buildHighPass } from './journeyWestHighPass'
import { expandWesternDistrict } from './journeyWestWesternExpansion'
import { createDefaultWorldScenario } from './worldScenarios'

describe('expanded western road', () => {
  for (const [slot, build] of [['stone', buildStoneMarket], ['cloud', buildCloudPost], ['sunset', buildSunsetGorge], ['terminus', buildTerminus], ['refuge', buildJourneyWestRefuge], ['pass', buildHighPass]] as const) {
    it(slot + ' retains the old parts, leaves routes open and adds no intersecting bricks', () => {
      const before = build(), next = expandWesternDistrict(slot, before)
      const occupied = new Map<string, string>()
      for (const p of next.bricks) {
        const a = getBrickBounds(p)!
        for (let x = a.minX; x < a.maxX - .001; x++) for (let z = a.minZ; z < a.maxZ - .001; z++)
          for (let y = Math.round(a.minY * 2.5); y < Math.round(a.maxY * 2.5); y++) {
            const cell = x + ',' + y + ',' + z, other = occupied.get(cell)
            if (other) throw Error('overlap ' + cell + ' ' + p.id + ' ' + other)
            occupied.set(cell, p.id)
          }
      }
      const additions = next.bricks.slice(before.bricks.length)
      const grounded = createBuildGraph(next.bricks).groundedIds
      expect(additions.filter(p => !grounded.has(p.id)).map(p => p.id)).toEqual([])
      const formerlyGrounded = createBuildGraph(before.bricks).groundedIds
      expect([...formerlyGrounded].filter(id => !grounded.has(id))).toEqual([])
      expect(next.bricks.slice(0, before.bricks.length).map(p => p.id)).toEqual(before.bricks.map(p => p.id))
      // Scale is measured in studs (Wukong is about five), not brick counts.
      const target = { stone: ['struct-xy-stone-inn', 24.4], cloud: ['struct-xy-cloud-relay-hall', 24.4], sunset: ['struct-xy-atlas-sunset-weather', 33.6], pass: ['struct-xy-pass-approach', 26] } as const
      if (slot in target) {
        const [id, height] = target[slot as keyof typeof target]
        const group = next.structures.find(s => s.id === id)!
        const set = new Set(group.brickIds)
        expect(Math.max(...next.bricks.filter(p => set.has(p.id)).map(p => getBrickBounds(p)!.maxY))).toBeCloseTo(height)
      }
      if (slot === 'stone') {
        expect(next.anchors.find(p => p.id === 'xy-stone-mason')?.z).toBe(-60)
        const roofIds = new Set(next.structures.find(s => s.id === 'struct-xy-stone-inn')!.roofBrickIds)
        const boxes = next.bricks.filter(p => roofIds.has(p.id)).map(p => getBrickBounds(p)!)
        expect(Math.max(...boxes.map(b => b.maxZ)) - Math.min(...boxes.map(b => b.minZ))).toBe(24)
      }
      const routeCheck = createSceneRouteValidator(next.bricks)
      const probes: Record<string, number[][]> = { stone: [[-73, 25, -73, 34, .4], [-37, 0, -37, 7, 4]], cloud: [[-72, 24, -72, 29, .4], [-37, -32, -37, -38, 4.4], [-59, -32, -59, -40, 4.4]], sunset: [[-49, 25, -49, 28, 5.2]], terminus: [[-32, 0, -32, 4, 1.2]], pass: [[-95, 0, -87, 0, .4]] }
      for (const [x1, z1, x2, z2, y] of probes[slot] ?? []) {
        const line = [{ id: 'in', x: x1, z: z1, y }, { id: 'out', x: x2, z: z2, y }]
        for (const path of [line, [...line].reverse()]) expect(routeCheck(path, { width: 2, height: 5.5 }).failure, slot + ':' + x1 + ',' + z1).toBeUndefined()
      }
      for (const [i, route] of next.routes.entries()) {
        const report = routeCheck(route, { width: slot === 'terminus' || slot === 'sunset' ? (i === 0 ? 6 : 2) : 3, height: 5.5 })
        expect(report.failure, route.at(-1)?.id).toBeUndefined()
      }
    })
  }
  it('ships the expanded inn in the playable scenario catalogue', () => {
    const asset = createDefaultWorldScenario('zh-CN', 'scenario-journey-west-long-road')
    if (!asset) throw Error('Long Road is missing from the scenario catalogue')
    expect(asset.plan.bricks.some(p => p.id.includes('xy-stone-long-inn-'))).toBe(true)
    expect(asset.plan.structures?.some(s => s.id === 'struct-xy-cloud-relay-hall' && s.brickIds.some(id => id.includes('cloud-long-relay')))).toBe(true)
  }, 30_000)
})

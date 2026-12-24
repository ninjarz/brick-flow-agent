import { describe, expect, it } from 'vitest'
import { createBuildGraph, getBrickBounds, validateBuildPlan } from '../lib/planUtils'
import { createSceneRouteValidator } from '../lib/sceneArchitectureRoutes'
import { buildCanalDistrict } from './journeyWestCanalDistrict'
import { buildCourierGarden } from './journeyWestCourierGarden'
import { expandEasternDistrict, type EastSlot } from './journeyWestEasternExpansion'
import { buildLanternForest } from './journeyWestLanternForest'
import { buildPilgrimMarket } from './journeyWestPilgrimMarket'
import { buildPilgrimageWetland } from './journeyWestPilgrimageWetland'
import { buildReedFerry } from './journeyWestReedFerry'
import { buildScriptorium } from './journeyWestScriptorium'
import type { LongRoadDistrict } from './journeyWestLongRoad'
import { createDefaultWorldScenario } from './worldScenarios'

function assertCleanDistrictExpansion(slot: EastSlot, before: LongRoadDistrict, routeWidth = 2) {
  const next = expandEasternDistrict(slot, before)
  const occupied = new Map<string, string>()
  for (const p of next.bricks) {
    const a = getBrickBounds(p)!
    for (let x = a.minX; x < a.maxX - 0.001; x++) {
      for (let z = a.minZ; z < a.maxZ - 0.001; z++) {
        for (let y = Math.round(a.minY * 2.5); y < Math.round(a.maxY * 2.5); y++) {
          const cell = `${x},${y},${z}`
          const other = occupied.get(cell)
          if (other) throw new Error(`overlap ${slot} @ ${cell}: ${p.id} vs ${other}`)
          occupied.set(cell, p.id)
        }
      }
    }
  }
  const additions = next.bricks.slice(before.bricks.length)
  expect(additions.length).toBeGreaterThan(0)
  const grounded = createBuildGraph([...next.bricks]).groundedIds
  expect(additions.filter(p => !grounded.has(p.id)).map(p => p.id)).toEqual([])
  const formerlyGrounded = createBuildGraph([...before.bricks]).groundedIds
  expect([...formerlyGrounded].filter(id => !grounded.has(id))).toEqual([])
  expect(next.bricks.slice(0, before.bricks.length).map(p => p.id)).toEqual(before.bricks.map(p => p.id))

  const routeCheck = createSceneRouteValidator([...next.bricks])
  for (const route of next.routes) {
    for (const seq of [route, [...route].reverse()]) {
      const report = routeCheck(seq, { width: routeWidth, height: 5.5 })
      expect(report.failure, `${slot}:${route.at(-1)?.id}`).toBeUndefined()
    }
  }
  return next
}

describe('expanded eastern & southern road districts', () => {
  const cases: readonly [EastSlot, () => LongRoadDistrict, number][] = [
    ['canal', () => buildCanalDistrict(true, true), 2.5],
    ['scriptorium', () => buildScriptorium(true), 2],
    ['market', () => buildPilgrimMarket(true), 2],
    ['courierGarden', () => buildCourierGarden(true), 2],
    ['pilgrimageWetland', () => buildPilgrimageWetland(true), 2],
    ['reedFerry', () => buildReedFerry(true), 2],
    ['lanternForest', () => buildLanternForest(true), 2],
  ]

  for (const [slot, build, routeWidth] of cases) {
    it(`${slot} retains existing parts, adds zero overlaps or floating bricks, and keeps all routes open`, () => {
      const next = assertCleanDistrictExpansion(slot, build(), routeWidth)
      if (slot === 'scriptorium') {
        const library = next.structures.find(s => s.id === 'struct-xy-atlas-script-library')!
        const libIds = new Set(library.brickIds)
        const maxY = Math.max(...next.bricks.filter(p => libIds.has(p.id)).map(p => getBrickBounds(p)!.maxY))
        expect(maxY).toBeCloseTo(39.2, 1)
      }
      if (slot === 'market') {
        const bell = next.structures.find(s => s.id === 'struct-xy-atlas-market-bell')!
        const bellIds = new Set(bell.brickIds)
        const maxY = Math.max(...next.bricks.filter(p => bellIds.has(p.id)).map(p => getBrickBounds(p)!.maxY))
        expect(maxY).toBeCloseTo(34.4, 1)
      }
    })
  }

  it('ships all seven eastern & southern expansions inside the playable Long Road catalogue', () => {
    const asset = createDefaultWorldScenario('zh-CN', 'scenario-journey-west-long-road')
    if (!asset) throw new Error('Long Road is missing from the scenario catalogue')
    for (const marker of [
      'xy-atlas-canal-long-bridge-',
      'xy-atlas-script-long-library-',
      'xy-atlas-market-long-east-',
      'xy-courier-long-gate-',
      'xy-atlas-wetland-long-pavilion-',
      'xy-reed-long-quays-',
      'xy-atlas-lantern-long-exit-',
    ]) {
      expect(asset.plan.bricks.some(p => p.id.includes(marker)), marker).toBe(true)
    }
    const issues = validateBuildPlan(asset.plan)
    const blocking = issues.filter(i => i.type !== 'disconnected-island')
    expect(blocking).toEqual([])
  }, 30_000)
})

import { expect, it } from 'vitest'
import { createSceneRouteValidator } from '../lib/sceneArchitectureRoutes'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { LONG_ROAD_ID } from './journeyWestLongRoad'
import { buildReedFerry } from './journeyWestReedFerry'
import { createDefaultWorldScenario } from './worldScenarios'

it('walks the 58-stud marked levee both ways in the imported full game, with at most 18 new parts', () => {
  const local = buildReedFerry()
  const source = createDefaultWorldScenario('zh-CN', LONG_ROAD_ID)!
  const { plan } = startWorldScenario(source)!
  const indexed = new Map(plan.bricks.map(b => [b.id, b]))
  // Scenario import remaps every brick/group ID. Match the existing cottage
  // by catalogue name and use its first preserved brick to measure translation.
  const cottage = local.structures.find(s => s.id === 'struct-xy-reed-lodge')!
  const root = local.bricks.find(b => b.id === cottage.brickIds[0])!
  const installed = indexed.get(plan.structures!.find(s => s.name === cottage.name)!.brickIds[0])!.pose
  const dx = installed.xStud - root.pose.xStud, dz = installed.zStud - root.pose.zStud
  const r = local.routes.find(p => p.at(-1)?.id === 'xy-reed-lodge')!
    .map(p => ({ ...p, x: p.x + dx, z: p.z + dz }))
  const walk = createSceneRouteValidator(plan.bricks)
  for (const route of [r, [...r].reverse()]) {
    const result = walk(route, { width: 3, height: 5.5 })
    expect(result.failure).toBeUndefined()
    expect(result.lengthStuds).toBe(58)
    expect(result.maxStepStuds).toBeLessThanOrEqual(.4)
  }
  const authoredSigns = local.structures.find(s => s.id === 'struct-xy-reed-levee-signs')!
  const signs = plan.structures!.find(s => s.name === authoredSigns.name)!.brickIds.map(id => indexed.get(id)!)
  expect(signs.length).toBeLessThanOrEqual(18)
  // Three different silhouettes; the light hangs west of its post,
  // on the side on which the last leg turns, not out over open water.
  for (const [part, color, x, z] of [
    ['brick-round-2x2-axle', 'brown', -24, 73],
    ['slope-2x2', 'green', -25, 85],
    ['brick-round-1x1', 'yellow', -19, 103],
  ] as const) expect(signs.some(b => b.brickId === part && b.color === color &&
    b.pose.xStud === dx + x && b.pose.zStud === dz + z)).toBe(true)
  const existingMoulds = new Set(local.bricks.filter(b => !authoredSigns.brickIds.includes(b.id)).map(b => b.brickId))
  expect(signs.every(b => existingMoulds.has(b.brickId))).toBe(true)
}, 30_000)

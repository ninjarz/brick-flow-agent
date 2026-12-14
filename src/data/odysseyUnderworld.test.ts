import { beforeAll, describe, expect, it } from 'vitest'
import { brickById } from './basicBricks'
import { buildOdysseyMapPlan, ODYSSEY_WAYPOINTS } from './worldScenarioOdyssey'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { validateSceneRoute } from '../lib/sceneArchitectureRoutes'
import { validateBuildPlanStructural } from '../lib/planUtils'
import { createThirdPersonCollider, stepThirdPersonPhysics } from '../lib/thirdPersonPhysics'

const id = 'struct-underworld-gate'
const expanded = buildOdysseyMapPlan()
const classic = buildOdysseyMapPlan('zh-CN', 'classic')
const bricksFor = (plan: typeof expanded) => {
  const memberIds = new Set(plan.structures!.find(s => s.id === id)!.brickIds)
  return plan.bricks.filter(brick => memberIds.has(brick.id))
}
const bricks = bricksFor(expanded)

beforeAll(async () => {
  const moulds = new Set([...bricks, ...bricksFor(classic)].map(p => p.brickId))
  await prepareAnalysisGeometry([...moulds].map(part => brickById.get(part)!), [])
}, 30_000)

describe('Odyssey Underworld shore', () => {
  it('marks the pit and river in flat geometry and limits tall scenery to the cliff side', () => {
    const floor = bricks.filter(p => p.id.startsWith('od-underworld-shore-') && p.brickId.startsWith('tile-'))
    expect(floor.every(p => p.pose.yStud === 0)).toBe(true)
    expect(new Set(floor.map(p => p.color))).toEqual(new Set(['gray', 'black', 'blue', 'cyan']))
    expect(bricks.length).toBeLessThan(bricksFor(classic).length * 1.35)
    expect(bricks.filter(b => b.pose.zStud === 7).every(b => b.pose.yStud < 3.6)).toBe(true)
    const newCliff = bricks.filter(b => b.id.startsWith('od-underworld-shore-') && b.pose.yStud > 0)
    expect(newCliff.every(b => b.pose.zStud === -10)).toBe(true)
    expect(validateBuildPlanStructural({ ...expanded, bricks }).filter(i => i.type !== 'disconnected-island')).toEqual([])
  })

  it('lets a tall avatar approach the unchanged pit and meet each shade, without opening a shortcut out', () => {
    const start = { id: 'landing', ...ODYSSEY_WAYPOINTS.underworld }
    const pit = { id: 'tiresias', x: -15, z: -1 }
    const routes = [
      [start, { id: 'shore', x: -15, z: -6 }, pit],
      [pit, { id: 'east-turn', x: -15, z: 3 }, { id: 'anticleia', x: -10, z: 3 }],
      [pit, { id: 'west-turn', x: -15, z: 3 }, { id: 'elpenor', x: -19, z: 3 }],
    ]
    for (const route of routes) {
      for (const order of [route, [...route].reverse()]) {
        const result = validateSceneRoute(bricks, order, { width: 2, height: 5.5 })
        expect(result.valid, JSON.stringify(result)).toBe(true)
        expect(result.maxStepStuds).toBeLessThanOrEqual(.4)
      }
    }
    const collider = createThirdPersonCollider(bricks)
    let p = { x: -15, y: 0, z: 5, grounded: true, vy: 0, rotationRadians: 0, moving: false }
    for (let frame = 0; frame < 65; frame++) {
      p = stepThirdPersonPhysics(p, {
        forward: true, backward: false, left: false, right: false,
        jump: frame === 0, sprint: true, cameraForwardX: 0, cameraForwardZ: 1,
      }, collider, 1 / 60, 5.5)
    }
    expect(p.z).toBeLessThan(7)
  })
})

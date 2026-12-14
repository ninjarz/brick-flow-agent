import { beforeAll, describe, expect, it } from 'vitest'
import { brickById } from './basicBricks'
import { buildOdysseyMapPlan } from './worldScenarioOdyssey'
import { validateBuildPlanStructural } from '../lib/planUtils'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { validateSceneRoute } from '../lib/sceneArchitectureRoutes'
import { createThirdPersonCollider, stepThirdPersonPhysics } from '../lib/thirdPersonPhysics'

const id = 'struct-strait'
const expanded = buildOdysseyMapPlan()
const classic = buildOdysseyMapPlan('zh-CN', 'classic')
const pieces = (plan: typeof expanded) => {
  const members = new Set(plan.structures!.find(s => s.id === id)!.brickIds)
  return plan.bricks.filter(b => members.has(b.id))
}

beforeAll(async () => {
  const moulds = new Set([...pieces(classic), ...pieces(expanded)].map(p => p.brickId))
  await prepareAnalysisGeometry([...moulds].map(id => brickById.get(id)!), [])
}, 30_000)

describe('Scylla and Charybdis landmark', () => {
  it('keeps classic geometry, preserves northern flooring, and keeps the new foam and curl flat', () => {
    const old = pieces(classic)
    const updated = pieces(expanded)
    expect(old).toHaveLength(168)
    expect(updated.length).toBeLessThan(185)
    expect(updated.filter(b => b.id.startsWith('od-strait-relief-')).every(b => b.color !== 'red')).toBe(true)
    const preservedFloor = old.filter(p => p.brickId.startsWith('plate-') && p.pose.zStud < -5)
    expect(updated.filter(p => preservedFloor.some(b => b.id === p.id))).toEqual(preservedFloor)
    const south = updated.filter(p => p.brickId.startsWith('plate-') && p.pose.zStud >= -1)
    expect(new Set(south.map(p => p.color))).toEqual(new Set(['blue', 'cyan', 'white', 'lego-272']))
    const cells = new Set<string>()
    for (const p of south) {
      expect(p.pose.yStud).toBe(0)
      for (let x = p.pose.xStud; x < p.pose.xStud + brickById.get(p.brickId)!.footprint.widthStuds; x++) {
        const cell = `${x},${p.pose.zStud}`
        expect(cells.has(cell)).toBe(false)
        cells.add(cell)
      }
    }
    expect(cells.size).toBe(24 * 6)
    expect(validateBuildPlanStructural({ ...expanded, bricks: updated }).filter(i => i.type !== 'disconnected-island')).toEqual([])
  })

  it('preserves both routes from the west and does not let a walker switch through the central reef', () => {
    const updated = pieces(expanded)
    for (const [label, z] of [['scylla', -8], ['charybdis', 1]] as const) {
      const route = [
        { id: 'west', x: 35, z: -3 },
        { id: 'turn', x: 35, z },
        { id: label, x: 48, z },
      ]
      for (const direction of [route, [...route].reverse()]) {
        expect(validateSceneRoute(updated, direction, { width: 3, height: 5.5 })).toMatchObject({
          valid: true, maxStepStuds: .4,
        })
      }
    }
    const collider = createThirdPersonCollider(updated)
    let p = { x: 45, y: .4, z: -7, grounded: true, vy: 0, rotationRadians: 0, moving: false }
    for (let frame = 0; frame < 60; frame++) {
      p = stepThirdPersonPhysics(p, {
        forward: true, backward: false, left: false, right: false,
        jump: frame === 0, sprint: false, cameraForwardX: 0, cameraForwardZ: 1,
      }, collider, 1 / 60, 5.5)
    }
    expect(p.z).toBeLessThan(-4)
  })
})

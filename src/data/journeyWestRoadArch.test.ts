import { beforeAll, describe, expect, it } from 'vitest'
import { validateBuildPlanBasics } from '../lib/planUtils'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { validateSceneRoute } from '../lib/sceneArchitectureRoutes'
import { createThirdPersonCollider, stepThirdPersonPhysics } from '../lib/thirdPersonPhysics'
import { getScenarioStructureBounds } from '../lib/worldScenarioExtensions'
import { brickById } from './basicBricks'
import { buildJourneyWestMapPlan } from './worldScenarioJourneyWest'

describe('Great Road West: side arch', () => {
  const id = 'struct-west-road'
  const classic = buildJourneyWestMapPlan('zh-CN', 'classic')
  const expanded = buildJourneyWestMapPlan()
  const road = (plan: typeof classic) => {
    const ids = new Set(plan.structures!.find(s => s.id === id)!.brickIds)
    return plan.bricks.filter(p => ids.has(p.id))
  }
  const route = [
    { id: 'verge', x: -44, y: .4, z: 4 },
    { id: 'sill', x: -44, y: .4, z: 8 },
    { id: 'meadow', x: -44, y: 0, z: 12 },
  ]

  beforeAll(async () => {
    const moulds = new Set(road(expanded).map(p => p.brickId))
    await prepareAnalysisGeometry([...moulds].map(id => brickById.get(id)!), [])
  }, 30_000)

  it('keeps the old footprint, ground and pavilion; only the crest moves up one course', () => {
    expect(validateBuildPlanBasics(expanded)).toEqual([])
    expect(getScenarioStructureBounds(expanded, id)).toEqual(getScenarioStructureBounds(classic, id))
    const revised = new Map(road(expanded).map(p => [p.id, p]))
    for (const old of road(classic)) {
      const next = revised.get(old.id)
      if (old.id === 'xy-westroad-31') {
        expect(next).toEqual({ ...old, color: 'tan' })
      } else if (old.pose.zStud >= 7 && old.pose.zStud < 9 && old.pose.xStud < -40 && old.pose.yStud >= 5.2) {
        expect(next).toEqual({ ...old, pose: { ...old.pose, yStud: expect.closeTo(old.pose.yStud + 1.2) } })
      } else {
        expect(next).toEqual(old)
      }
      revised.delete(old.id)
    }
    expect([...revised.keys()]).toEqual(['xy-westroad-cap-1', 'xy-westroad-cap-2'])
  })

  it('clears the two-stud-wide threshold in both directions without disabling collision', () => {
    const collider = createThirdPersonCollider(expanded.bricks)
    for (const path of [route, [...route].reverse()]) {
      expect(validateSceneRoute(classic.bricks, path)).toMatchObject({
        valid: false, minHeadroomStuds: 4.8, failure: { reason: 'headroom' },
      })
      expect(validateSceneRoute(expanded.bricks, path)).toMatchObject({
        valid: true, minHeadroomStuds: 6, maxStepStuds: .4, lengthStuds: 8,
      })
      const [from, , to] = path
      for (const height of [4.8, 5.5, 6, 6.1]) {
        let body = { x: from.x, y: from.y, z: from.z, vy: 0, grounded: true, moving: false, rotationRadians: 0 }
        const direction = Math.sign(to.z - from.z)
        for (let frame = 0; frame < 64; frame++) {
          body = stepThirdPersonPhysics(body, {
            forward: true, backward: false, left: false, right: false, jump: false,
            sprint: false, cameraForwardX: 0, cameraForwardZ: direction,
          }, collider, 1 / 60, height)
        }
        if (height <= 6) expect(body).toMatchObject({ x: to.x, y: to.y, z: to.z, grounded: true })
        else expect(body.z).toBeCloseTo(direction === 1 ? 6.5 : 9.5)
      }
    }
  })
})

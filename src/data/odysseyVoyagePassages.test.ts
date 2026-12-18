import { beforeAll, describe, expect, it } from 'vitest'
import { getAutoHiddenRoofBrickIds } from '../lib/brickArchitecture'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { createSceneRouteValidator } from '../lib/sceneArchitectureRoutes'
import { createThirdPersonCollider, stepThirdPersonPhysics } from '../lib/thirdPersonPhysics'
import { brickById } from './basicBricks'
import { ODYSSEY_BLACK_SHIP_ROUTE } from './odysseyBlackShip'
import { ODYSSEY_SIREN_MAST } from './odysseyIslandShores'
import { buildOdysseyMapPlan, createOdysseyScenario } from './worldScenarioOdyssey'

const { plan, world } = createOdysseyScenario()
const classic = buildOdysseyMapPlan('zh-CN', 'classic')
const shape = (asset: typeof plan, id: string) => {
  const ids = new Set(asset.structures!.find(s => s.id === id)!.brickIds)
  return asset.bricks.filter(b => ids.has(b.id))
}

const legs = (points: [number, number][]) => points.map(([x, z], i) => ({ id: String(i), x, z }))
const routes = [
  { label: 'Black Ship watch and bag', path: ODYSSEY_BLACK_SHIP_ROUTE },
  { label: 'Siren passage', path: [
    { id: 'dock', x: 4, y: .4, z: 4 },
    { id: 'mast', ...ODYSSEY_SIREN_MAST },
    { id: 'exit', x: 24, y: .4, z: 4 },
  ] },
  { label: 'dock to pasture', path: legs([[-54, 18], [-54, 21], [-48, 21], [-48, 24], [-43, 24], [-43, 28]]) },
  { label: 'spring to Calypso', path: legs([[-22, 20], [-22, 22], [-10, 22]]) },
  { label: 'raft centre', path: legs([[-22, 20], [-22, 31]]) },
  // The reverse trip starts on top of all six risers, not below them.
  { label: 'theatre aisle', path: [
    { id: 'court', x: 42, y: .4, z: 63 }, { id: 'upper seats', x: 42, y: 2.8, z: 70 },
  ] },
]

beforeAll(async () => {
  const moulds = new Set(plan.bricks.map(b => b.brickId))
  await prepareAnalysisGeometry([...moulds].map(id => brickById.get(id)!), [])
}, 60_000)

describe('Odyssey: late voyage and Ithaca passages', () => {
  it('keeps the original deck and mast under the new sail with a confined watch area', () => {
    const old = shape(classic, 'struct-black-ship')
    const ship = shape(plan, 'struct-black-ship')
    const deck = old.filter(b => (b.pose.yStud === 0 && b.brickId.startsWith('plate-')) ||
      (b.pose.xStud === -46 && b.pose.zStud === -6 && b.brickId === 'brick-2x2'))
    expect(deck).toHaveLength(12)
    expect(ship.filter(b => deck.some(p => p.id === b.id))).toEqual(deck)
    const course = createSceneRouteValidator(ship)(ODYSSEY_BLACK_SHIP_ROUTE)
    expect(course).toMatchObject({ valid: true, maxStepStuds: 0, lengthStuds: 37, minHeadroomStuds: 6.8 })
    const hull = createThirdPersonCollider(ship)
    for (const direction of [1, -1]) {
      let p = { x: -49, y: .4, z: -1, vy: 0, rotationRadians: 0, grounded: true, moving: false }
      for (let frame = 0; frame < 65; frame++) {
        p = stepThirdPersonPhysics(p, {
          forward: true, backward: false, left: false, right: false, jump: frame === 0,
          sprint: true, cameraForwardX: 0, cameraForwardZ: direction,
        }, hull, 1 / 60, 5.5)
      }
      expect(p.z).toBeGreaterThan(-6)
      expect(p.z).toBeLessThan(4)
    }
  })

  it('keeps the reef dock, mast and east deck on the same planks', () => {
    const reef = shape(plan, 'struct-siren-reef')
    expect(reef.filter(b => b.brickId === 'brick-round-1x1' && b.pose.xStud === ODYSSEY_SIREN_MAST.x)).toHaveLength(5)
    expect(reef.filter(b => b.pose.yStud === 0 && b.pose.zStud === 1).map(b => b.color)).toEqual(['brown', 'tan', 'brown'])
    const route = createSceneRouteValidator(reef)(routes[1].path, { width: 2, height: 5.5 })
    expect(route).toMatchObject({ valid: true, maxStepStuds: 0, lengthStuds: 20 })
    expect(route.checkpoints.map(p => p.y)).toEqual([.4, .4, .4])
  })

  it.each(routes)('walks $label and back at 60 Hz, no jump', ({ path }) => {
    const verify = createSceneRouteValidator(plan.bricks)
    const collider = createThirdPersonCollider(plan.bricks)
    for (const direction of [path, [...path].reverse()]) {
      const route = verify(direction, { width: 2, height: 5.5 })
      expect(route.failure).toBeUndefined()
      expect(route.maxStepStuds).toBeLessThanOrEqual(.4)
      const { x, y, z } = route.checkpoints[0]
      let p = { x, y, z, vy: 0, rotationRadians: 0, grounded: true, moving: false }
      for (const next of route.checkpoints.slice(1)) {
        const dx = next.x - p.x, dz = next.z - p.z
        const motion = {
          forward: true, backward: false, left: false, right: false, jump: false,
          sprint: false, cameraForwardX: Math.sign(dx), cameraForwardZ: Math.sign(dz),
        }
        for (let i = 0; i < 8 * (Math.abs(dx) + Math.abs(dz)); i++) {
          p = stepThirdPersonPhysics(p, motion, collider, 1 / 60, 5.5)
        }
        for (let i = 0; !p.grounded && i < 20; i++) {
          p = stepThirdPersonPhysics(p, { ...motion, forward: false }, collider, 1 / 60, 5.5)
        }
        expect(p, next.id).toMatchObject({ x: next.x, z: next.z, grounded: true })
        expect(p.y).toBeCloseTo(next.y)
      }
    }
  })

  it('cuts away the cave only at the eastern choice, not the separate landing or raft', () => {
    const hero = world.entities.find(e => e.controller === 'player')!
    const roof = plan.structures!.find(s => s.id === 'struct-ogygia')!.roofBrickIds!
    const at = (x: number, z: number) => getAutoHiddenRoofBrickIds(plan.structures, plan.bricks, {
      ...world, entities: [{ ...hero, transform: { ...hero.transform, x, z, y: .4 } }],
    })
    expect(roof.length).toBeGreaterThan(0)
    expect(at(-10, 22)).toEqual(roof)
    expect(at(-22, 20)).toEqual([])
    expect(at(-22, 31)).toEqual([])
    const withoutRaft = createSceneRouteValidator(shape(plan, 'struct-ogygia'))
    const landing = withoutRaft(legs([[-22, 20], [-22, 31]]))
    expect(landing.checkpoints.at(-1)?.y).toBe(0)
    expect(createSceneRouteValidator(shape(plan, 'struct-ogygia-raft'))(legs([[-22, 29], [-22, 31]])).checkpoints.at(-1)?.y).toBe(.4)
  })
})

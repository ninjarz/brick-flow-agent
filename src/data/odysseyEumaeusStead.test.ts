import { expect, it } from 'vitest'
import { getAutoHiddenRoofBrickIds } from '../lib/brickArchitecture'
import { validateSceneRoute } from '../lib/sceneArchitectureRoutes'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import { createOdysseyScenario } from './worldScenarioOdyssey'

const { plan, world } = createOdysseyScenario()
const shore = plan.structures!.find(s => s.id === 'struct-ithaca-shore')!

it('walks between the hearth and guest room through the reunion yard without jumping', () => {
  const walk = [
    { id: 'hearth', x: 6, y: .8, z: 31 },
    { id: 'outside', x: 14, y: .4, z: 31 },
    { id: 'reunion', x: 14, y: .4, z: 37 },
    { id: 'arbour', x: 10, y: .4, z: 37 },
    { id: 'cottage', x: 5, y: .4, z: 37 },
  ]
  const collider = createThirdPersonCollider(plan.bricks)
  for (const route of [walk, [...walk].reverse()]) {
    const report = validateSceneRoute(plan.bricks, route)
    expect(report.failure).toBeUndefined()
    expect(report.minHeadroomStuds).toBeCloseTo(5.6)
    expect(report.maxStepStuds).toBeCloseTo(.4)
    const { x, y, z } = route[0]
    let player = { x, y, z, vy: 0, rotationRadians: 0, moving: false, grounded: true }
    for (const next of route.slice(1)) {
      const dx = next.x - player.x, dz = next.z - player.z
      const move = {
        forward: true, backward: false, left: false, right: false, sprint: false, jump: false,
        cameraForwardX: Math.sign(dx), cameraForwardZ: Math.sign(dz),
      }
      for (let tick = 0; tick < 8 * (Math.abs(dx) + Math.abs(dz)); tick++) {
        player = stepThirdPersonPhysics(player, move, collider, 1 / (8 * THIRD_PERSON_WALK_SPEED), 5.5)
      }
      expect(player).toMatchObject({ x: next.x, z: next.z, grounded: true })
      expect(player.y).toBeCloseTo(next.y)
    }
  }
})

it('cuts the flue and grape arbour away in the rooms but never over the open yard', () => {
  const hero = world.entities.find(e => e.controller === 'player')!
  const cutaway = (x: number, z: number) => getAutoHiddenRoofBrickIds(plan.structures, plan.bricks, {
    ...world, entities: [{ ...hero, transform: { ...hero.transform, x, z } }],
  })
  const members = new Set(shore.brickIds)
  const shelter = plan.bricks.filter(b => members.has(b.id) && b.pose.yStud >= 6 && b.pose.xStud >= 2
    && b.pose.xStud < 12 && b.pose.zStud >= 28 && b.pose.zStud < 40)
  expect(shelter.some(b => b.pose.yStud >= 14)).toBe(true)
  expect(shelter.every(b => shore.roofBrickIds!.includes(b.id))).toBe(true)
  expect(cutaway(6, 31)).toEqual(shore.roofBrickIds)
  expect(cutaway(10, 37)).toEqual(shore.roofBrickIds)
  expect(cutaway(14, 31)).toEqual([])
  expect(cutaway(14, 37)).toEqual([])
})

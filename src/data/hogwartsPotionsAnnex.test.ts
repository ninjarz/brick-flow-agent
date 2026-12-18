import { Box3, PerspectiveCamera, Ray, Vector3 } from 'three'
import { beforeAll, expect, it } from 'vitest'
import { getAutoHiddenRoofBrickIds } from '../lib/brickArchitecture'
import { createBuildGraph, getBrickBounds } from '../lib/planUtils'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { createSceneRouteValidator } from '../lib/sceneArchitectureRoutes'
import { getFocusCameraPosition } from '../lib/sceneCamera'
import { frameSceneLandmark, getSceneLandmarks } from '../lib/sceneLandmarks'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { createWorldObstacleIndex } from '../lib/worldObstacleIndex'
import { issueWorldEntityCommand } from '../lib/worldEntity'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { brickById } from './basicBricks'
import { createHarryPotterScenario, HP_ENTITY_IDS as E } from './worldScenarioHarryPotter'

const asset = createHarryPotterScenario()
const { plan, world } = asset
const group = plan.structures!.find(s => s.id === 'struct-potions-dungeon')!
const ids = new Set(group.brickIds)
const potions = plan.bricks.filter(b => ids.has(b.id))
const path = (stops: [number, number][]) => stops.map(([x, z], i) => ({ id: String(i), x, y: .4, z }))

beforeAll(async () => {
  const used = new Set(plan.bricks.map(b => b.brickId))
  await prepareAnalysisGeometry([...used].map(id => brickById.get(id)!), [])
}, 60_000)

it('adds sixty connected clear floor cells instead of filling the west wall with ornaments', () => {
  const rooms = [{ x: -43, z: -7, width: 4, length: 13 }, { x: -43, z: -11, width: 5, length: 4 },
    { x: -39, z: -2, width: 2, length: 4 }]
  const boxes = createWorldObstacleIndex(potions).bounds
  const open = new Set<string>()
  for (const { x, z, width, length } of rooms) {
    for (let i = 0; i < width; i++) for (let j = 0; j < length; j++) {
      const u = x + i + .5, v = z + j + .5
      const stack = boxes.filter(b => b.minX < u && u < b.maxX && b.minZ < v && v < b.maxZ)
      if (stack.some(b => Math.abs(b.minY) < 1e-4 && Math.abs(b.maxY - .4) < 1e-4) && !stack.some(b => b.maxY > .41 && b.minY < 5.9)) {
        open.add(`${x + i},${z + j}`)
      }
    }
  }
  const entered = new Set(['-38,0']), queue = [[-38, 0]]
  expect(open.has('-38,0')).toBe(true)
  for (let i = 0; i < queue.length; i++) {
    const [x, z] = queue[i]
    for (const [dx, dz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      const key = `${x + dx},${z + dz}`
      if (open.has(key) && !entered.has(key)) { entered.add(key); queue.push([x + dx, z + dz]) }
    }
  }
  expect(entered.size).toBeGreaterThanOrEqual(60)
})

it('walks from the original east door round Snape to the north workroom and back at 60 Hz', () => {
  const checkpoints = path([[-25, 0], [-29, 0], [-29, 2], [-36, 2], [-36, 0], [-41, 0], [-41, -9]])
  const verify = createSceneRouteValidator(plan.bricks), collider = createThirdPersonCollider(plan.bricks)
  for (const route of [checkpoints, [...checkpoints].reverse()]) {
    const report = verify(route, { width: 2, height: 5.5 })
    expect(report.failure).toBeUndefined()
    expect(report).toMatchObject({ maxStepStuds: 0, lengthStuds: 29, minHeadroomStuds: 6.8 })
    const { x, y, z } = route[0]
    let body = { x, y, z, vy: 0, moving: false, grounded: true, rotationRadians: 0 }
    for (const stop of route.slice(1)) {
      const dx = stop.x - body.x, dz = stop.z - body.z
      for (let n = 0; n < 8 * Math.hypot(dx, dz); n++) {
        body = stepThirdPersonPhysics(body, {
          forward: true, backward: false, left: false, right: false, sprint: false, jump: false,
          cameraForwardX: Math.sign(dx), cameraForwardZ: Math.sign(dz),
        }, collider, 1 / (8 * THIRD_PERSON_WALK_SPEED), 5.5)
      }
      expect(body).toMatchObject({ x: stop.x, y: stop.y, z: stop.z, grounded: true })
    }
  }
})

it('runs a normal move order into the annex with Snape still at the lecture mark', () => {
  const harry = world.entities.find(e => e.id === E.harry)!
  const snape = world.entities.find(e => e.id === E.snape)!
  expect(snape.transform).toMatchObject({ x: -31, z: 0 })
  const target = { kind: 'waypoint', id: 'point:-41,0.4,-9' } as const
  const ordered = issueWorldEntityCommand({
    ...world, paused: false, scenarios: [],
    entities: [
      { ...harry, transform: { ...harry.transform, x: -25, y: .4, z: 0 } },
      snape,
    ],
  }, harry.id, { type: 'move', target }, ref => ref.id === target.id, 'replace')
  expect(ordered.ok).toBe(true)
  const visited = advanceWorldSimulationSteps(ordered.world, plan, 300, {
    enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false, suspendAutomaticControllers: true,
  })
  const arrival = visited.entities.find(e => e.id === harry.id)!.transform
  expect(Math.hypot(arrival.x + 41, arrival.z + 9)).toBeLessThan(.85)
  expect(arrival.y).toBe(.4)
  expect(visited.teleportCue).toBeUndefined()
  expect(visited.entities.find(e => e.id === snape.id)?.transform).toEqual(snape.transform)
})

it('cuts only the annex roof in overhead mode, not the open Snape room or regular character view', () => {
  const roof = new Set(group.roofBrickIds!)
  expect(roof.size).toBeGreaterThan(0)
  const parts = potions.filter(p => roof.has(p.id))
  expect(createBuildGraph(parts).components).toHaveLength(1)
  const harry = world.entities.find(e => e.id === E.harry)!
  const at = (x: number, z: number, firstPerson = false) => getAutoHiddenRoofBrickIds(plan.structures, plan.bricks, {
    ...world, entities: [{ ...harry, transform: { ...harry.transform, x, y: .4, z } }],
  }, firstPerson ? harry.id : undefined)
  for (const z of [0, -9]) {
    expect(at(-41, z)).toEqual(group.roofBrickIds)
    expect(at(-41, z, true)).toEqual([])
  }
  expect(at(-31, 0)).toEqual([])
  expect(at(-25, 0)).toEqual([])
  expect(at(-32, 9)).toEqual([])
})

it('keeps both approaches and the high vent visible from the real imported guide in landscape and portrait', () => {
  let next = 0
  const imported = startWorldScenario(asset, tag => `${tag}-${++next}`)!.plan
  const landmark = getSceneLandmarks(asset.id, imported.structures, plan.structures, new Set())
    .find(item => item.canonicalId === group.id)!
  expect(landmark.id).not.toBe(group.id)
  const frame = frameSceneLandmark(imported, landmark.id, new Set(), landmark.canonicalId)!
  const first = plan.bricks[0].pose, moved = imported.bricks[0].pose
  const shift = new Vector3(moved.xStud - first.xStud, moved.yStud - first.yStud, moved.zStud - first.zStud)
  const target = new Vector3(frame.x, frame.y, frame.z).sub(shift)
  const allBoxes = plan.bricks.map(b => {
    const extent = getBrickBounds(b)!
    return { id: b.id, box: new Box3(new Vector3(extent.minX, extent.minY, extent.minZ), new Vector3(extent.maxX, extent.maxY, extent.maxZ)) }
  })
  const cap = potions.find(b => b.id.startsWith('hp-potions-annex-') && b.brickId === 'round-1x1-plate'
    && b.pose.xStud === -41 && b.pose.yStud > 14)!
  const capBox = allBoxes.find(item => item.id === cap.id)!.box
  const ventTip = capBox.getCenter(new Vector3())
  ventTip.y = capBox.max.y - .01
  // Include the complete map: the wrong camera angle may see the Great
  // Hall or Hagrid's roof before a door, even if the door is in the frame.
  for (const aspect of [16 / 9, 3 / 4]) {
    const camera = new PerspectiveCamera(42, aspect, .1, 250)
    camera.position.copy(getFocusCameraPosition({ ...frame, azimuthDegrees: landmark.azimuthDegrees }, { x: 1, z: 0 }, 42, aspect)).sub(shift)
    camera.lookAt(target)
    camera.updateMatrixWorld()
    for (const [label, point, ignore] of [
      ['east gate', new Vector3(-25.5, 3.8, 0), undefined],
      ['south gate', new Vector3(-32, 3.8, 6.5), undefined],
      ['west-wing vent', ventTip, cap.id],
    ] as const) {
      const ndc = point.clone().project(camera)
      expect(Math.max(Math.abs(ndc.x), Math.abs(ndc.y)), label).toBeLessThan(.94)
      const delta = point.clone().sub(camera.position)
      const length = delta.length()
      const ray = new Ray(camera.position, delta.normalize()), hit = new Vector3()
      expect(allBoxes.some(({ id, box }) => id !== ignore && ray.intersectBox(box, hit) && camera.position.distanceTo(hit) < length - .04), label).toBe(false)
    }
  }
})

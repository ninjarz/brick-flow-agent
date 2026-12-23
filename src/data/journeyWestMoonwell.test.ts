import { Box3, PerspectiveCamera, Ray, Vector3 } from 'three'
import { beforeAll, describe, expect, it } from 'vitest'
import { getBrickBounds } from '../lib/planUtils'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { createSceneRouteValidator } from '../lib/sceneArchitectureRoutes'
import { getFocusCameraPosition } from '../lib/sceneCamera'
import { frameSceneLandmark, getSceneLandmarks } from '../lib/sceneLandmarks'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { applyScenarioSimulationPass } from '../lib/worldScenarioSimulation'
import type { WorldEvent } from '../types/world'
import { brickById } from './basicBricks'
import { LONG_ROAD_ID } from './journeyWestTrailGuide'
import { createDefaultWorldScenario } from './worldScenarios'
import { createJourneyWestScenario, JOURNEY_WEST_ENTITY_IDS as E } from './worldScenarioJourneyWest'

const core = createJourneyWestScenario()
const wellId = 'struct-xy-moonwell'
const areaId = 'xy-area-moonwell'
const asset = createDefaultWorldScenario('zh-CN', LONG_ROAD_ID)!
const wellSouth = 32 // The cave and the well travel together; the brook entrance does not.
const island = asset.plan.structures!.find(s => s.id === wellId)!
const wellBricks = asset.plan.bricks.filter(b => island.brickIds.includes(b.id))
const relevant = asset.plan.bricks.filter(b => b.pose.xStud >= 16 && b.pose.xStud <= 81 && b.pose.zStud >= 14 && b.pose.zStud <= 70 + wellSouth)
const point = (id: string, x: number, z: number) => ({ id, x, y: .4, z })

beforeAll(async () => {
  const used = new Set(core.plan.bricks.map(b => b.brickId))
  await prepareAnalysisGeometry([...used].map(id => brickById.get(id)!), [])
}, 60_000)

describe('The Long Road: reading the Moonwell', () => {
  it('keeps the dry landing and the full eastern detour walkable at 60 Hz', () => {
    const path = [point('brook', 58, 15), point('bend', 58, 42 + wellSouth), point('gaze', 41, 42 + wellSouth), point('landing', 41, 43 + wellSouth)]
    const collider = createThirdPersonCollider(asset.plan.bricks)
    const verify = createSceneRouteValidator(asset.plan.bricks)
    for (const way of [path, [...path].reverse()]) {
      const report = verify(way, { width: 2, height: 5.5 })
      expect(report).toMatchObject({ valid: true, maxStepStuds: 0, lengthStuds: 77 })
      const { x, y, z } = way[0]
      let body = { x, y, z, vy: 0, grounded: true, moving: false, rotationRadians: 0 }
      for (const stop of way.slice(1)) {
        const dx = stop.x - body.x, dz = stop.z - body.z
        for (let i = 0; i < 8 * Math.hypot(dx, dz); i++) {
          body = stepThirdPersonPhysics(body, {
            forward: true, backward: false, left: false, right: false, sprint: false, jump: false,
            cameraForwardX: Math.sign(dx), cameraForwardZ: Math.sign(dz),
          }, collider, 1 / (8 * THIRD_PERSON_WALK_SPEED), 5.5)
        }
        expect(body).toMatchObject({ x: stop.x, y: stop.y, z: stop.z, grounded: true })
      }
    }
  })

  it('remaps the existing area, emits one eastern entry and one exit, and keeps the clue gate', () => {
    let index = 0
    const scene = startWorldScenario(asset, tag => `${tag}-${++index}`)!
    const side = scene.world.scenarios.find(sc => sc.graph.nodes.some(n => n.id === 'xy-s2-2-reflection'))!
    const areas = scene.world.scenarios.flatMap(sc => sc.areas ?? [])
    const guide = getSceneLandmarks(asset.id, scene.plan.structures, asset.plan.structures, new Set())
    const well = guide.find(item => item.canonicalId === wellId)!
    expect(well.id).not.toBe(wellId)
    expect(areas.filter(a => a.id === areaId)).toEqual([expect.objectContaining({
      shape: { kind: 'structure', structureId: well.id },
    })])
    const reflection = side.graph.nodes.find(n => n.id === 'xy-s2-2-reflection')
    const clue = side.graph.nodes.find(n => n.id === 'xy-s2-2-read-star')
    expect(reflection?.kind === 'dialogue' && reflection.lines[0].text).toContain('二十七颗星')
    expect(clue?.kind === 'action' && clue.action.type === 'grant-clue' && clue.action.clue.id).toBe('xy-clue-moonwell')
    expect(side.graph.edges.find(e => e.to === 'xy-s2-2-read-star')?.from.nodeId).toBe('xy-s2-2-reflection')

    const original = asset.plan.bricks[0].pose, imported = scene.plan.bricks[0].pose
    const bajie = scene.world.entities.find(e => e.autonomy.decisionKey === E.bajie)!
    const at = (x: number, z: number) => ({
      ...bajie,
      transform: { ...bajie.transform, x: imported.xStud - original.xStud + x, z: imported.zStud - original.zStud + wellSouth + z, y: .4 },
    })
    let current = { ...at(58, 42), areaIds: [] as string[] | undefined }
    const events: WorldEvent[] = []
    let seconds = 0
    for (const x of [53, 52, 51, 48, 41, 41, 48, 52, 53]) {
      const next = [{ ...at(x, x === 41 ? 43 : 42), areaIds: current.areaIds }]
      applyScenarioSimulationPass([current], next, events, ++seconds, scene.world.scenarios, scene.plan)
      current = next[0]
    }
    expect(events.filter(e => e.targetId === areaId).map(e => [e.type, e.timeSeconds])).toEqual([
      ['area-enter', 2], ['area-exit', 9],
    ])
    expect(scene.world.narrative.cluesByEntityId[bajie.id]?.some(item => item.id === 'xy-clue-moonwell')).toBeFalsy()
  })

  it('shows all 27 reflections and the one blank from a dry eye point and both guide aspect ratios', () => {
    const wellIds = new Set(wellBricks.map(brick => brick.id))
    const boxes = relevant.map(brick => {
      const b = getBrickBounds(brick)!
      return { brick, box: new Box3(new Vector3(b.minX, b.minY, b.minZ), new Vector3(b.maxX, b.maxY, b.maxZ)) }
    })
    const inWater = boxes.filter(({ brick, box }) => wellIds.has(brick.id)
      && box.min.x >= 38 && box.max.x <= 45 && box.min.z >= 44 + wellSouth && box.max.z <= 48 + wellSouth && brick.pose.yStud === .4)
    expect(inWater).toHaveLength(28)
    expect(inWater.filter(({ brick }) => brick.brickId === 'round-1x1-plate')).toHaveLength(27)
    const blank = inWater.find(({ brick }) => brick.brickId === 'tile-1x1')!
    expect(blank.brick).toMatchObject({ color: 'black', pose: { xStud: 44, zStud: 44 + wellSouth } })
    const moon = boxes.filter(({ brick, box }) => wellIds.has(brick.id) && box.min.z >= 48 + wellSouth && box.min.y >= 6
      && ['white', 'trans-cyan'].includes(brick.color))
    const visible = (eye: Vector3, piece: (typeof boxes)[number], camera?: PerspectiveCamera, face?: 'north') => {
      const target = piece.box.getCenter(new Vector3())
      if (face) target.z = piece.box.min.z + .02
      else target.y = piece.box.max.y - .02
      if (camera) {
        const clip = target.clone().project(camera)
        if (Math.max(Math.abs(clip.x), Math.abs(clip.y)) >= .94 || Math.abs(clip.z) > 1) return false
      }
      const ray = new Ray(eye, target.clone().sub(eye).normalize())
      const hit = new Vector3()
      const first = eye.distanceTo(ray.intersectBox(piece.box, hit)!)
      return !boxes.some(other => other !== piece && ray.intersectBox(other.box, hit) && eye.distanceTo(hit) < first - .02)
    }
    const dryEye = new Vector3(41, 4.8, 43 + wellSouth)
    expect(inWater.filter(piece => visible(dryEye, piece))).toHaveLength(28)

    const original = frameSceneLandmark(asset.plan, wellId, new Set())!
    let next = 0
    const scene = startWorldScenario(asset, tag => `${tag}-${++next}`)!
    const guide = getSceneLandmarks(asset.id, scene.plan.structures, asset.plan.structures, new Set())
    const well = guide.find(item => item.canonicalId === wellId)!
    const shot = frameSceneLandmark(scene.plan, well.id, new Set(), well.canonicalId)!
    const initialBrick = asset.plan.bricks[0].pose, importedBrick = scene.plan.bricks[0].pose
    const offset = new Vector3(importedBrick.xStud - initialBrick.xStud, importedBrick.yStud - initialBrick.yStud, importedBrick.zStud - initialBrick.zStud)
    expect(new Vector3(shot.x, shot.y, shot.z).sub(offset)).toEqual(new Vector3(original.x, original.y, original.z))
    for (const aspect of [16 / 9, 3 / 4]) {
      const camera = new PerspectiveCamera(42, aspect, .1, 250)
      camera.position.copy(getFocusCameraPosition({ ...shot, azimuthDegrees: well.azimuthDegrees }, { x: 0, z: -1 }, 42, aspect)).sub(offset)
      camera.lookAt(original.x, original.y, original.z)
      camera.updateMatrixWorld()
      expect(inWater.filter(piece => visible(camera.position, piece, camera))).toHaveLength(28)
      expect(moon.filter(piece => visible(camera.position, piece, camera, 'north')).length).toBeGreaterThanOrEqual(4)
    }
  })
})

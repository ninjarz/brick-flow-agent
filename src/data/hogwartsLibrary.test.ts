import { Box3, PerspectiveCamera, Ray, Vector3 } from 'three'
import { beforeAll, describe, expect, it } from 'vitest'
import { createSceneRouteValidator } from '../lib/sceneArchitectureRoutes'
import { getFocusCameraPosition } from '../lib/sceneCamera'
import { frameSceneLandmark, getSceneLandmarks } from '../lib/sceneLandmarks'
import { getBrickBounds } from '../lib/planUtils'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { brickById } from './basicBricks'
import { createHarryPotterScenario } from './worldScenarioHarryPotter'

const asset = createHarryPotterScenario()
const plan = asset.plan
const libraryId = 'struct-library-tower'

beforeAll(async () => {
  const used = new Set(plan.bricks.map(b => b.brickId))
  await prepareAnalysisGeometry([...used].map(id => brickById.get(id)!), [])
}, 60_000)

const path = (points: [number, number][]) => points.map(([x, z], i) => ({ id: String(i), x, y: .4, z }))
const gateRoutes = [
  { from: 'south reading aisle', checkpoints: path([[-26, -13], [-26, -18], [-29, -18]]) },
  { from: 'east to the other door', checkpoints: path([[-18, -22], [-26, -22], [-26, -13]]) },
]

describe('Hogwarts Library reading room', () => {
  it.each(gateRoutes)('walks the $from and back at 60 Hz without a jump', ({ checkpoints }) => {
    const verify = createSceneRouteValidator(plan.bricks)
    const collider = createThirdPersonCollider(plan.bricks)
    for (const direction of [checkpoints, [...checkpoints].reverse()]) {
      const route = verify(direction, { width: 2, height: 6.5 })
      expect(route.failure).toBeUndefined()
      expect(route).toMatchObject({ maxStepStuds: 0, minHeadroomStuds: 6.8 })
      const { x, y, z } = direction[0]
      let position = { x, y, z, vy: 0, rotationRadians: 0, grounded: true, moving: false }
      for (const to of direction.slice(1)) {
        const dx = to.x - position.x, dz = to.z - position.z
        const move = {
          forward: true, backward: false, left: false, right: false, jump: false, sprint: false,
          cameraForwardX: Math.sign(dx), cameraForwardZ: Math.sign(dz),
        }
        for (let tick = 0; tick < 8 * Math.hypot(dx, dz); tick++) {
          position = stepThirdPersonPhysics(position, move, collider, 1 / (8 * THIRD_PERSON_WALK_SPEED), 6.5)
        }
        expect(position).toMatchObject({ x: to.x, y: to.y, z: to.z, grounded: true })
      }
    }
  })

  it('keeps an open folio and upright book spines visible from the south gate and the imported landmark', () => {
    const library = plan.structures!.find(s => s.id === libraryId)!
    const ids = new Set(library.brickIds)
    const geometry = plan.bricks.map(brick => {
      const b = getBrickBounds(brick)!
      return { brick, box: new Box3(new Vector3(b.minX, b.minY, b.minZ), new Vector3(b.maxX, b.maxY, b.maxZ)) }
    })
    const pages = geometry.filter(({ brick }) => brick.id.startsWith('hp-lib-folio-') && brick.brickId === 'slope-cheese-1x1')
    const spines = geometry.filter(({ brick }) => brick.id.startsWith('hp-lib-stacks-') && brick.brickId === 'brick-1x1' && ['red', 'blue', 'green', 'yellow', 'tan'].includes(brick.color))
    expect(pages).toHaveLength(2)
    expect(spines).toHaveLength(10)
    const target = new Vector3(), hit = new Vector3()
    const canSee = (eye: Vector3, piece: (typeof geometry)[number], camera?: PerspectiveCamera) => {
      piece.box.getCenter(target)
      // Aim at the face of a book that a reader sees, not its buried center
      // (which would mistake the shelf board above it for an occluder).
      if (spines.includes(piece)) {
        if (piece.box.min.x < -33) target.x = piece.box.max.x - .015
        else target.z = piece.box.max.z - .015
      }
      if (camera) {
        const { x, y, z } = target.clone().project(camera)
        if (Math.max(Math.abs(x), Math.abs(y)) > .94 || Math.abs(z) > 1) return false
      }
      const dir = target.clone().sub(eye)
      const ray = new Ray(eye, dir.clone().normalize())
      const ownHit = ray.intersectBox(piece.box, new Vector3())!
      const first = eye.distanceTo(ownHit)
      return !geometry.some(other => other !== piece && ray.intersectBox(other.box, hit) && eye.distanceTo(hit) < first - .02)
    }

    const southGate = new Vector3(-26, 4.6, -16)
    expect(pages.some(piece => canSee(southGate, piece))).toBe(true)
    expect(spines.filter(piece => canSee(southGate, piece)).length).toBeGreaterThanOrEqual(2)

    let n = 0
    const imported = startWorldScenario(asset, tag => `${tag}-${++n}`)!.plan
    const guides = getSceneLandmarks(asset.id, imported.structures, plan.structures, new Set())
    const item = guides.find(item => item.canonicalId === libraryId)!
    expect(item.id).not.toBe(libraryId)
    const frame = frameSceneLandmark(imported, item.id, new Set(), item.canonicalId)!
    const original = frameSceneLandmark(plan, libraryId, new Set())!
    expect(frame.elevationDegrees).toBe(58)
    const first = plan.bricks[0].pose, translated = imported.bricks[0].pose
    const offset = new Vector3(translated.xStud - first.xStud, translated.yStud - first.yStud, translated.zStud - first.zStud)
    expect(new Vector3(frame.x, frame.y, frame.z).sub(offset)).toEqual(new Vector3(original.x, original.y, original.z))
    for (const aspect of [16 / 9, 3 / 4]) {
      const camera = new PerspectiveCamera(42, aspect, .1, 250)
      camera.position.copy(getFocusCameraPosition({ ...frame, azimuthDegrees: item.azimuthDegrees }, { x: 0, z: 1 }, 42, aspect)).sub(offset)
      camera.lookAt(original.x, original.y, original.z)
      camera.updateMatrixWorld()
      expect(pages.some(piece => canSee(camera.position, piece, camera))).toBe(true)
      expect(spines.filter(piece => canSee(camera.position, piece, camera)).length).toBeGreaterThanOrEqual(4)
      const cap = geometry.find(({ brick }) => ids.has(brick.id) && brick.brickId === 'hogwarts-ldraw-4742')!
      expect(canSee(camera.position, cap, camera)).toBe(true)
    }
  })
})

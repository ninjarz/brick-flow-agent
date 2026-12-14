import { describe, expect, it } from 'vitest'
import { brickById } from '../data/basicBricks'
import { buildJourneyWestMapPlan, JOURNEY_WEST_EXPANDED_ROUTE } from '../data/worldScenarioJourneyWest'
import { buildOdysseyMapPlan, ODYSSEY_ITHACA_ROUTE } from '../data/worldScenarioOdyssey'
import { ArchitectureBuilder } from './brickArchitecture'
import { prepareAnalysisGeometry } from './prepareAnalysisGeometry'
import { createSceneRouteValidator, validateSceneRoute } from './sceneArchitectureRoutes'
import { compileArchitecture } from './semanticArchitecture'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from './thirdPersonPhysics'

describe('authored walking corridors', () => {
  it('measures a real gate, preserving named checkpoints and refusing to detour around obstructions', () => {
    const gate = compileArchitecture({ intent: 'gate', scale: 'compact' })
    const walk = createSceneRouteValidator(gate.bricks)
    const route = [
      { id: 'front', x: 10, z: 10 },
      { id: 'portal', x: 10, z: 4, nameZh: '山门', nameEn: 'Gate' },
      { id: 'back', x: 10, z: -2 },
    ] as const
    const open = walk(route, { width: 6 })
    expect(open).toMatchObject({
      valid: true, lengthStuds: 12, maxStepStuds: 0.8, minHeadroomStuds: 9.6,
      checkpoints: [{ ...route[0], y: 0 }, { ...route[1], y: 0.8 }, { ...route[2], y: 0 }],
    })
    expect(gate.structures![0].roofBrickIds).toContain(open.bottleneck?.brickId)
    expect(walk(route, { height: 10 }).failure?.reason).toBe('headroom')
    expect(walk(route, { width: 7 }).failure).toMatchObject({ from: 'front', to: 'portal', reason: 'blocked' })
    expect(walk(route, { width: 6 })).toEqual(open)
  })

  it('walks a turn and stairs in both directions, rejecting unsupported heights and steep drops', () => {
    const b = new ArchitectureBuilder('steps')
    b.stairs({ x0: -2, z0: 0, width: 4, steps: 4, climbDirection: '+z', color: 'tan' })
    for (let layer = 0; layer < 4; layer++) b.plateFloor(-2, 2, 4, 7, layer * 0.4, 'gray')
    const walk = createSceneRouteValidator(b.bricks)
    const start = { id: 'road', x: -3, z: -2, y: 0 }
    const turn = { id: 'turn', x: 0, z: -2, y: 0 }
    const deck = { id: 'landing', x: 0, z: 5, y: 1.6 }
    for (const route of [[start, turn, deck], [deck, turn, start]]) {
      expect(walk(route)).toMatchObject({
        valid: true, lengthStuds: 10, maxStepStuds: 0.4, minHeadroomStuds: null, checkpoints: route,
      })
    }
    expect(walk([turn, { ...deck, y: 0 }]).failure).toMatchObject({ reason: 'floor-mismatch', y: 1.6 })
    expect(walk([deck, { id: 'cliff', x: 0, z: 8 }]).failure?.reason).toBe('drop')
    expect(walk([turn, deck], { width: 5 }).failure?.reason).toBe('drop')
  })

  it('uses world navigation visibility for open versus closed voxel doors', () => {
    const b = new ArchitectureBuilder('door')
    const door = b.place('minecraft-oak-door', 'brown', 0, 0, 0)!
    const route = [{ id: 'start', x: 0, z: 3 }, { id: 'end', x: 0, z: -3 }]
    expect(validateSceneRoute([door], route).failure).toMatchObject({ reason: 'blocked', brickId: door.id })
    expect(validateSceneRoute([{ ...door, voxelState: { open: true } }], route).valid).toBe(true)
  })

  it('bounds work up front and never interpolates diagonals or guesses omitted turns', () => {
    const walk = createSceneRouteValidator([])
    const a = { id: 'start', x: 0, z: 0 }
    const b = { id: 'end', x: 0, z: 2 }
    expect(walk([a, { ...b, x: 1 }]).failure?.reason).toBe('diagonal')
    expect(walk([a, { ...b, z: 10000 }]).failure?.reason).toBe('too-long')
    for (const points of [[], [a], [a, a], [a, { ...b, z: NaN }], [a, { ...b, x: 1.5 }], Array(129).fill(a)]) {
      expect(walk(points).valid).toBe(false)
    }
    expect(walk([a, b], { width: Infinity }).valid).toBe(false)
    expect(walk([a, b], { height: 0 }).valid).toBe(false)
  })

  it.each([
    { name: 'Journey West', build: buildJourneyWestMapPlan, route: JOURNEY_WEST_EXPANDED_ROUTE },
    { name: 'Odyssey', build: buildOdysseyMapPlan, route: ODYSSEY_ITHACA_ROUTE },
  ])('replays the expanded $name corridor both ways with third-person physics', async ({ build, route }) => {
    const { bricks } = build('zh-CN', 'expanded')
    const partIds = new Set(bricks.map(brick => brick.brickId))
    await prepareAnalysisGeometry([...partIds].map(id => brickById.get(id)!), [])
    const report = validateSceneRoute(bricks, route)
    expect(report.failure).toBeUndefined()
    expect(report.checkpoints).toHaveLength(route.length)
    const collider = createThirdPersonCollider(bricks)
    // Eight frames per stud at walking speed. No teleports, sprint or jumps.
    const dt = 1 / (8 * THIRD_PERSON_WALK_SPEED)
    for (const path of [report.checkpoints, [...report.checkpoints].reverse()]) {
      const { x, y, z } = path[0]
      let state = { x, y, z, vy: 0, grounded: true, moving: false, rotationRadians: 0 }
      for (let i = 1; i < path.length; i++) {
        const next = path[i]
        const dx = next.x - path[i - 1].x
        const dz = next.z - path[i - 1].z
        const move = {
          forward: true, backward: false, left: false, right: false, sprint: false, jump: false,
          cameraForwardX: Math.sign(dx), cameraForwardZ: Math.sign(dz),
        }
        for (let frame = 0; frame < 8 * (Math.abs(dx) + Math.abs(dz)); frame++) {
          state = stepThirdPersonPhysics(state, move, collider, dt, 5.5)
        }
        expect(state, next.id).toMatchObject({ x: next.x, z: next.z })
      }
    }
  }, 30_000)
})

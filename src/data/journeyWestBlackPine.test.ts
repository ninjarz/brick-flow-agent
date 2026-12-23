import { longRoadCoreX } from './journeyWestTravelLayout'
import { spaceLongRoadCore } from './journeyWestCoreSpacing'
import { describe, expect, it } from 'vitest'
import { createBuildGraph, getBlockingBuildPlanIssues, getBrickBounds, validateBuildPlan } from '../lib/planUtils'
import { createSceneRouteValidator, type SceneCheckpoint } from '../lib/sceneArchitectureRoutes'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import { issueWorldEntityCommand } from '../lib/worldEntity'
import { createWorldObstacleIndex, queryWorldObstacleBounds } from '../lib/worldObstacleIndex'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import type { WorldState } from '../types/world'
import { LONG_ROAD_BLACK_PINE_PATH as compactPath } from './journeyWestBlackPine'
import { LONG_ROAD_ID } from './journeyWestLongRoad'
import { createJourneyWestScenario, JOURNEY_WEST_ENTITY_IDS as E } from './worldScenarioJourneyWest'
import { createDefaultWorldScenario } from './worldScenarios'

describe('Long Road: the southern Black Pine glade', () => {
  const original = createJourneyWestScenario()
  const spatialOriginal = structuredClone(original)
  spaceLongRoadCore(spatialOriginal, [], true)
  const atScale = (p: SceneCheckpoint) => ({...p, x: longRoadCoreX(p.x)})
  const path = compactPath.map(atScale)
  const asset = createDefaultWorldScenario('zh-CN', LONG_ROAD_ID)!
  const { plan } = asset
  const grove = plan.structures!.find(structure => structure.id === 'struct-xy-black-pine')!
  const ids = new Set(grove.brickIds)
  const parts = plan.bricks.filter(part => ids.has(part.id))

  const namedPath = (points: [number, number][]): SceneCheckpoint[] =>
    points.map(([x, z], i) => ({ id: String(i), x, y: .4, z }))
  const shrine = namedPath([[27, 0], [25, 0], [22, 0], [20, 0], [18, 0], [14, 0]])
  const moyun = namedPath([[27, 0], [20, 0], [20, -6], [20, -10]])

  it('reuses supported moulds and opens a four-stud understory without closing existing approaches', () => {
    const moulds = new Set(plan.bricks.filter(part => !ids.has(part.id)).map(part => part.brickId))
    expect(parts.every(part => moulds.has(part.brickId) && !part.color.startsWith('trans-'))).toBe(true)
    const step = plan.steps.find(item => item.id === 'step-xy-black-pine')!
    expect(new Set(step.brickIds)).toEqual(ids)
    expect(plan.steps.find(item => item.id === 'step-xy-roads')!.brickIds.some(id => ids.has(id))).toBe(false)
    expect(getBlockingBuildPlanIssues(validateBuildPlan({ ...plan, structures: [grove], bricks: parts, steps: [step] }))).toEqual([])
    expect(createBuildGraph(parts).groundedIds.size).toBe(parts.length)
    const neighbours = createWorldObstacleIndex(plan.bricks.filter(part => !ids.has(part.id)))
    for (const part of parts) {
      const a = getBrickBounds(part)!
      expect(queryWorldObstacleBounds(neighbours, a).filter(b =>
        a.minX < b.maxX - .001 && a.maxX > b.minX + .001 && a.minY < b.maxY - .001 && a.maxY > b.minY + .001
        && a.minZ < b.maxZ - .001 && a.maxZ > b.minZ + .001), part.id).toEqual([])
    }

    const before = createSceneRouteValidator(original.plan.bricks)
    const after = createSceneRouteValidator(plan.bricks)
    const width4 = { width: 4, height: 5.5 }
    expect(before(compactPath, width4).failure).toMatchObject({ reason: 'headroom', x: 22, z: 3 })
    for (const route of [shrine, moyun]) {
      expect(before(route, { width: 2, height: 5.5 }).failure).toBeUndefined()
      const report = after(route.map(atScale), { width: 2, height: 5.5 })
      expect(report.valid).toBe(true)
      expect(report.lengthStuds).toBe(before(route, { width: 2, height: 5.5 }).lengthStuds)
      expect(report.maxStepStuds).toBe(0)
    }
    const shoulder = namedPath([[26, 1], [26, 4], [22, 4]])
    expect(after(shoulder.map(atScale), { width: 2, height: 5.5 })).toMatchObject({ valid: true, maxStepStuds: 0 })
    const collider = createThirdPersonCollider(plan.bricks)
    for (const route of [path, [...path].reverse()]) {
      const report = after(route, width4)
      expect(report).toMatchObject({ valid: true, lengthStuds: 66, maxStepStuds: 0 })
      expect(report.minHeadroomStuds ?? Infinity).toBeGreaterThanOrEqual(6.8)
      const [{ x, y = .4, z }, ...stops] = route
      let actor = { x, y, z, grounded: true, vy: 0, rotationRadians: 0, moving: false }
      for (const stop of stops) {
        const dx = stop.x - actor.x, dz = stop.z - actor.z
        for (let frame = 0; frame < 8 * (Math.abs(dx) + Math.abs(dz)); frame++) {
          actor = stepThirdPersonPhysics(actor, {
            forward: true, backward: false, left: false, right: false, jump: false, sprint: false,
            cameraForwardX: Math.sign(dx), cameraForwardZ: Math.sign(dz),
          }, collider, 1 / (8 * THIRD_PERSON_WALK_SPEED), 5.5)
        }
        expect(actor, stop.id).toMatchObject({ x: stop.x, y: stop.y ?? .4, z: stop.z, grounded: true })
      }
    }
  })

  it('moves Tang through the imported glade in both directions using real orders, without changing the old capture and return cues', () => {
    const oldAmbush = spatialOriginal.additionalScenarios!.find(sc => sc.id === 'xy-side-bowl-cave')!
    const newAmbush = asset.additionalScenarios!.find(sc => sc.id === oldAmbush.id)!
    // The built-in catalog arranges nodes for editing. Scene construction
    // must preserve the authored logic, regardless of canvas positions.
    const graphLogic = (graph: typeof oldAmbush.graph) => ({
      ...graph, nodes: graph.nodes.map(node => ({ ...node, position: undefined })),
    })
    expect(graphLogic(newAmbush.graph)).toEqual(graphLogic(oldAmbush.graph))
    const pineIn = ({ scenario }: typeof asset) => scenario!.areas!.find(area => area.id === 'xy-area-black-pine')!
    expect(pineIn(original).shape).toEqual({ kind: 'box', minX: 19, maxX: 26, minZ: -6, maxZ: 6 })
    expect(pineIn(asset)).toEqual({ ...pineIn(spatialOriginal),
      shape: { kind: 'box', minX: -12, maxX: -7, minZ: 10, maxZ: 15 },
    })
    expect(pineIn(asset).waypointY).toBe(.4)
    expect(asset.scenario!.areas!.filter(area => area.id !== 'xy-area-black-pine')).toEqual(
      spatialOriginal.scenario!.areas!.filter(area => area.id !== 'xy-area-black-pine'),
    )
    const returnCue = (data: typeof asset) => data.additionalScenarios!.flatMap(sc => sc.graph.nodes)
      .filter(node => node.id.startsWith('xy-s3-2') && node.kind === 'action' && node.action.type === 'teleport')
      .map(node => ({ ...node, position: undefined }))
    const previousCues = returnCue(spatialOriginal)
    const currentCues = returnCue(asset)
    const originalIds = previousCues.map(n => n.id)
    expect(currentCues.filter(n => originalIds.includes(n.id))).toEqual(previousCues)
    const newDestinations = currentCues.filter(n => !originalIds.includes(n.id)).map(n => [
      n.id, n.kind === 'action' && n.action.type === 'teleport' && n.action.target,
    ])
    expect(newDestinations).toHaveLength(2)
    expect(Object.fromEntries(newDestinations)).toEqual({
      'xy-s3-2-act-3-cave': { kind: 'waypoint', id: 'point:40,0.4,40' },
      'xy-s3-2-act-10-cave': { kind: 'waypoint', id: 'point:40,0.4,37' },
    })
    const returnGraph = asset.additionalScenarios!.find(sc => sc.graph.nodes.some(n => n.id === 'xy-return-start'))!.graph
    const next = (id: string) => returnGraph.edges.filter(e => e.from.nodeId === id).map(e => e.to)
    expect(next('xy-s3-2-report-safe')).toEqual(['xy-s3-2-say'])
    expect(next('xy-s3-2-report-captive')).toEqual(['xy-s3-2-say-cave'])

    let seq = 0
    const { plan: imported, world } = startWorldScenario(asset, prefix => `${prefix}-black-pine-${++seq}`)!
    const hero = world.entities.find(entity => entity.autonomy.decisionKey === E.tang)!
    const authored = asset.world.entities.find(entity => entity.id === E.tang)!
    const dx = hero.transform.x - authored.transform.x, dz = hero.transform.z - authored.transform.z
    // Start an ordinary move rehearsal at the known crossroads checkpoint.
    // Observe actual path/command events, not authored plot events or forced arrivals.
    let state: WorldState = { ...world, paused: false, scenarios: [], entities: [{ ...hero, controller: 'player',
      transform: { ...hero.transform, x: dx + path[0].x, y: path[0].y ?? .4, z: dz + path[0].z } }] }
    const options = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false, suspendAutomaticControllers: true }
    for (const stop of [...path.slice(1), ...[...path].reverse().slice(1), ...shrine.slice(3).map(atScale)]) {
      const y = stop.y ?? .4
      const target = { kind: 'waypoint' as const, id: `point:${dx + stop.x},${y},${dz + stop.z}` }
      const order = issueWorldEntityCommand(state, hero.id, { type: 'move', target }, t => t.kind === 'waypoint', 'replace')
      expect(order.ok).toBe(true)
      // Advance the real simulation, including arrival tolerance and stair checks.
      const startedAt = state.elapsedSeconds
      const arrived = () => state.events.some(e => e.timeSeconds > startedAt && e.actorId === hero.id
        && e.type === 'command-complete' && e.commandType === 'move' && e.targetId === target.id)
      let tick = 0
      state = order.world
      const loc = state.entities[0].transform
      const distance = Math.hypot(loc.x - dx - stop.x, loc.z - dz - stop.z)
      const tickBudget = 130 + Math.ceil(distance * 8)
      while (!arrived() && tick++ < tickBudget) state = advanceWorldSimulationSteps(state, imported, 1, options)
      expect(arrived(), stop.id).toBe(true)
      expect(state.entities[0].navigation.status, stop.id).toBe('idle')
      expect(state.entities[0].transform.y, stop.id).toBeCloseTo(y)
      expect(Math.hypot(state.entities[0].transform.x - dx - stop.x, state.entities[0].transform.z - dz - stop.z), stop.id).toBeLessThan(.36)
    }
  }, 20_000)
})

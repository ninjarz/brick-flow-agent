import { describe, expect, it } from 'vitest'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import { createWorldObstacleIndex, queryWorldObstacleBounds } from '../lib/worldObstacleIndex'
import { buildCanalDistrict } from './journeyWestCanalDistrict'
import { buildScriptorium } from './journeyWestScriptorium'
import { buildLanternForest } from './journeyWestLanternForest'
import { buildTerminus } from './journeyWestTerminus'
import { buildReedFerry } from './journeyWestReedFerry'
import { buildCloudPost } from './journeyWestCloudPost'
import { buildSunsetGorge } from './journeyWestSunsetGorge'
import { buildPilgrimageWetland } from './journeyWestPilgrimageWetland'
import { buildCourierGarden } from './journeyWestCourierGarden'
import { buildHighPass } from './journeyWestHighPass'
import { buildStoneMarket } from './journeyWestStoneMarket'
import { brickById } from './basicBricks'
import { buildPilgrimMarket } from './journeyWestPilgrimMarket'
import { buildJourneyWestRefuge } from './journeyWestRefuge'
import { getBrickBounds, validateBuildPlanBasics } from '../lib/planUtils'
import { createSceneRouteValidator } from '../lib/sceneArchitectureRoutes'
import { issueWorldEntityCommand, parseStoredWorldState } from '../lib/worldEntity'
import { createScenarioGraphState } from '../lib/worldScenarioGraph'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import type { WorldState } from '../types/world'
import {
  createJourneyWestLongRoadScenario, LONG_ROAD_APPROACHES, LONG_ROAD_EXTENSION_APPROACHES, LONG_ROAD_ID, placeLongRoadDistrict,
} from './journeyWestLongRoad'
import { createJourneyWestScenario, JOURNEY_WEST_ENTITY_IDS as E, JOURNEY_WEST_FIRE_ROUTE } from './worldScenarioJourneyWest'

describe('Long Road opt-in: joins and scenario import', () => {
  const market = buildPilgrimMarket()
  const refuge = buildJourneyWestRefuge()
  const spurs = { canal: buildCanalDistrict, scriptorium: buildScriptorium, stoneMarket: buildStoneMarket, highPass: buildHighPass, courierGarden: buildCourierGarden, pilgrimageWetland: buildPilgrimageWetland, sunsetGorge: buildSunsetGorge, reedFerry: buildReedFerry, cloudPost: buildCloudPost, lanternForest: buildLanternForest, terminus: buildTerminus }
  const builders = { market: () => market, refuge: () => refuge, ...spurs }
  const approaches = { ...LONG_ROAD_APPROACHES, ...LONG_ROAD_EXTENSION_APPROACHES }
  const slots = Object.keys(builders) as (keyof typeof builders)[]
  const base = createJourneyWestScenario('zh-CN', 'expanded', 'expanded', { rainCourt: true })
  const asset = createJourneyWestLongRoadScenario('zh-CN', builders)
  let seq = 0
  const { plan, world } = startWorldScenario(asset, prefix => prefix + '-' + ++seq)!
  const actor = (id: string) => world.entities.find(e => e.autonomy.decisionKey === id)!
  const dx = actor(E.wukong).transform.x - 40
  const dz = actor(E.wukong).transform.z + 24

  it('does not expose an empty duplicate, mutate local pieces or change existing story anchors', () => {
    expect(() => createJourneyWestLongRoadScenario('zh-CN', {})).toThrow(/one district/)
    const standalone = createJourneyWestScenario()
    expect(asset.id).not.toBe(base.id)
    expect(asset.world.planId).toBe(asset.plan.id)
    expect(asset.plan.bricks.slice(0, base.plan.bricks.length)).toEqual(base.plan.bricks)
    // The new layout is a Long Road option, not a rewrite of the standalone scene.
    expect(asset.world.entities.map(e => e.transform)).toEqual(base.world.entities.map(e => e.transform))
    expect(asset.world.entities.map(e => e.transform)).toEqual(standalone.world.entities.map(e => e.transform))
    expect(market.anchors[0].x).toBe(0)
    expect(refuge.anchors[0].x).toBe(0)
    expect(asset.plan.bricks).toEqual(createJourneyWestLongRoadScenario('en-US', {
      market: buildPilgrimMarket, refuge: buildJourneyWestRefuge, ...spurs,
    }).plan.bricks)
    expect(validateBuildPlanBasics(asset.plan)).toEqual([])
    expect(createJourneyWestLongRoadScenario('en-US', { refuge: builders.refuge }).plan.bricks)
      .toHaveLength(base.plan.bricks.length + refuge.bricks.length)
  })

  it('plays Bajie’s cloud flight to Huaguo before opening the next story interaction, without replaying it on restore', () => {
    const returnPlot = world.scenarios.find(scenario => scenario.graph.nodes.some(node => node.id === 'xy-s3-1-tp'))!
    const graphState = createScenarioGraphState(returnPlot.graph, 0)
    graphState.tokens = [{ id: 'token-1', nodeId: 'xy-s3-1-tp', status: 'running', activatedAtSeconds: 0 }]
    const initial = { ...world, scenarios: [{ ...returnPlot, graphState }], elapsedSeconds: 0 }
    const inFlight = advanceWorldScenarios(initial, { plan })
    const cue = inFlight.teleportCue!
    expect(cue).toMatchObject({ entityId: actor(E.bajie).id, animation: { path: 'arc', durationSeconds: 6, travelEffects: expect.arrayContaining(['mist']) } })
    expect(cue.to).not.toEqual(cue.from)
    expect(inFlight.cameraFocusRequest).toMatchObject({ entityId: actor(E.bajie).id, kind: 'arrival' })
    expect(inFlight.scenarios[0].graphState?.tokens[0]?.status).toBe('delay')
    const stillFlying = advanceWorldScenarios({ ...inFlight, elapsedSeconds: cue.animation!.durationSeconds / 2 }, { plan })
    expect(stillFlying.scenarios[0].graphState?.tokens[0]).toMatchObject({ nodeId: 'xy-s3-1-flight-arrival', status: 'delay', readyAtSeconds: 6 })
    const restored = parseStoredWorldState(JSON.parse(JSON.stringify(stillFlying)), plan.id)!
    expect(restored).not.toHaveProperty('teleportCue')
    const landed = advanceWorldScenarios({ ...restored, elapsedSeconds: cue.animation!.durationSeconds + .2 }, { plan })
    expect(landed.scenarios[0].graphState?.tokens[0]).toMatchObject({ nodeId: 'xy-s3-2', status: 'waiting' })
    expect(landed.teleportCue).toBeUndefined()
  })

  it('keeps all districts and approaches clear in both directions, also after whole-plan offset', () => {
    const local = createSceneRouteValidator(asset.plan.bricks)
    const imported = createSceneRouteValidator(plan.bricks)
    for (const slot of slots) {
      const district = placeLongRoadDistrict(slot, builders[slot]())
      for (const route of [approaches[slot], ...district.routes]) {
        for (const path of [route, [...route].reverse()]) {
          expect(local(path).failure).toBeUndefined()
          expect(imported(path.map(p => ({ ...p, x: p.x + dx, z: p.z + dz }))).failure).toBeUndefined()
        }
      }
    }
  })

  it('preserves every remapped group and cutaway independently of the districts’ order', () => {
    const remap = new Map(asset.plan.bricks.map((b, i) => [b.id, plan.bricks[i].id]))
    expect(plan.structures).toHaveLength(asset.plan.structures!.length)
    for (const [i, source] of asset.plan.structures!.entries()) {
      const group = plan.structures![i]
      expect(group.brickIds).toEqual(source.brickIds.map(id => remap.get(id)))
      expect(group.roofBrickIds).toEqual(source.roofBrickIds?.map(id => remap.get(id)))
    }
  })

  it('keeps new districts clear of the core, connecting roads and one another', () => {
    const core = base.plan
    const index = createWorldObstacleIndex(asset.plan.bricks)
    const owners = new Map<string, string>()
    for (const brick of core.bricks) owners.set(brick.id, 'core')
    for (const slot of slots) {
      for (const brick of builders[slot]().bricks) owners.set(brick.id, slot)
    }
    for (const brick of asset.plan.bricks.slice(core.bricks.length)) {
      const a = getBrickBounds(brick)!
      const obstruction = queryWorldObstacleBounds(index, a).find(b =>
        owners.get(brick.id) !== owners.get(b.brickId ?? '') &&
        a.minX < b.maxX && b.minX < a.maxX && a.minZ < b.maxZ && b.minZ < a.maxZ &&
        a.minY < b.maxY && b.minY < a.maxY)
      if (obstruction) throw new Error(`${brick.id} clips ${obstruction.brickId}`)
    }
  })

  it('walks on the actual paving through every join and back without jumping', async () => {
    const moulds = new Set(plan.bricks.map(b => b.brickId))
    await prepareAnalysisGeometry([...moulds].map(id => brickById.get(id)!), [])
    const collider = createThirdPersonCollider(plan.bricks)
    for (const slot of slots) {
      const route = approaches[slot]
      for (const path of [route, [...route].reverse()]) {
        for (const height of [4.8, 5.5]) {
          const [first, ...stops] = path
          let body: ReturnType<typeof stepThirdPersonPhysics> = { x: first.x + dx, y: first.y, z: first.z + dz, vy: 0, grounded: true, moving: false, rotationRadians: 0 }
          for (const stop of stops) {
            const x = stop.x + dx, z = stop.z + dz
            const input = {
              forward: true, backward: false, left: false, right: false, jump: false, sprint: false,
              cameraForwardX: Math.sign(x - body.x), cameraForwardZ: Math.sign(z - body.z),
            }
            const frames = 8 * (Math.abs(x - body.x) + Math.abs(z - body.z)) + 8
            for (let i = 0; i < frames && (body.x !== x || body.z !== z); i++) {
              body = stepThirdPersonPhysics(body, input, collider, 1 / (8 * THIRD_PERSON_WALK_SPEED), height)
              if (body.y < .399) throw new Error(`Missing paving before ${stop.id}`)
            }
            expect(body, stop.id).toMatchObject({ x, z, grounded: true })
            expect(body.y).toBeCloseTo(stop.y)
          }
        }
      }
    }
  }, 30_000)

  it('retains all imported graph and structure references after save/load', () => {
    const saved = parseStoredWorldState(JSON.parse(JSON.stringify(world)), plan.id)!
    expect(saved.scenarioAssetId).toBe(LONG_ROAD_ID)
    expect(saved.scenarios).toHaveLength(6)
    expect(saved.scenarios.every(s => s.assetId === LONG_ROAD_ID)).toBe(true)
    for (const entity of asset.world.entities) {
      expect(actor(entity.id).transform).toMatchObject({
        x: entity.transform.x + dx, z: entity.transform.z + dz, y: entity.transform.y,
      })
    }
    expect(saved.scenarios[0].graph.nodes.find(n => n.id === 'xy-m12-march')).toMatchObject({
      kind: 'action', action: {
        entityId: actor(E.tang).id,
        command: { target: { id: `point:${dx - 35},0.4,${dz + 5}` } },
      },
    })
    expect(saved.scenarios[0].graph.nodes.find(n => n.id === 'xy-m12-march-escort')).toMatchObject({
      kind: 'action', action: {
        entityId: actor(E.wukong).id,
        command: { target: { id: `point:${dx - 32},0.4,${dz + 2}` } },
      },
    })
  })

  // Seed the two final prerequisites, not an arrival event. Walk into the
  // real remapped area and let the runtime decide if the wall should clear.
  it.each([[false, false], [true, false], [false, true], [true, true]])(
    'guards the imported fire crossing: true fan=%s, Bull King subdued=%s',
    (fan, subdued) => {
      const hero = actor(E.wukong).id
      const monk = actor(E.tang).id
      const wall = plan.structures![asset.plan.structures!.findIndex(s => s.id === 'struct-fire-wall')]
      const initial: WorldState = {
        ...world, paused: false,
        entities: world.entities.map(e => e.id !== hero ? e : {
          ...e, transform: { ...e.transform, x: dx + 5, y: .4, z: dz },
        }),
        narrative: { ...world.narrative, cluesByEntityId: { [monk]: fan ? [{
          id: 'xy-clue-true-fan', holderId: monk, text: '真扇', confidence: 1, tags: [], kind: 'fact', learnedAtSeconds: 0,
        }] : [] } },
        scenarios: world.scenarios.map(s => {
          const graphState = createScenarioGraphState(s.graph, 0)
          if (s.graph.nodes.some(n => n.id === 'xy-m12')) {
            graphState.tokens = [{ id: 'token-1', nodeId: 'xy-m12', status: 'waiting', activatedAtSeconds: 0 }]
          } else if (s.graph.nodes.some(n => n.id === 'xy-s5-5')) {
            graphState.tokens = []
            graphState.ended = true
            if (subdued) graphState.nodeRunCounts['xy-s5-5'] = 1
          } else return s
          return { ...s, graphState }
        }),
      }
      const order = issueWorldEntityCommand(initial, hero, {
        type: 'move', target: { kind: 'waypoint', id: `point:${dx},0.4,${dz}` },
      }, () => true, 'replace')
      expect(order.ok).toBe(true)
      const next = advanceWorldSimulationSteps(order.world, plan, 30, {
        enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false,
      })
      expect(next.events.some(e => e.type === 'area-enter' && e.actorId === hero && e.targetId === 'xy-area-fire-front')).toBe(true)
      const unlocked = next.hiddenTargets.some(t => t.kind === 'structure' && t.id === wall.id)
      expect(unlocked).toBe(fan && subdued)
      const hidden = new Set(unlocked ? wall.brickIds : [])
      const validate = createSceneRouteValidator(plan.bricks.filter(b => !hidden.has(b.id)))
      const crossing = [...JOURNEY_WEST_FIRE_ROUTE.slice(7), ...LONG_ROAD_APPROACHES.refuge.slice(1)]
        .map(p => ({ ...p, x: p.x + dx, z: p.z + dz }))
      const report = validate(crossing)
      if (fan && subdued) expect(report.failure).toBeUndefined()
      else expect(wall.brickIds).toContain(report.failure?.brickId)
    },
  )
})

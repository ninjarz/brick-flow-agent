import { beforeAll, describe, expect, it } from 'vitest'
import { getAutoHiddenRoofBrickIds } from '../lib/brickArchitecture'
import { createBuildGraph } from '../lib/planUtils'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { validateSceneRoute } from '../lib/sceneArchitectureRoutes'
import { createThirdPersonCollider, stepThirdPersonPhysics } from '../lib/thirdPersonPhysics'
import { issueWorldEntityCommand } from '../lib/worldEntity'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { stepWorldSimulation } from '../lib/worldSimulation'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getWorldStoryActions } from '../lib/worldStoryActions'
import { brickById } from './basicBricks'
import {
  createOdysseyScenario, ODYSSEY_ENTITY_IDS as E, ODYSSEY_TROY_ROUTE as route,
} from './worldScenarioOdyssey'

describe('Troy: ruined gate, beach and two-way galley landing', () => {
  const asset = createOdysseyScenario()
  const { plan, world } = asset
  const ids = new Set(plan.structures!.find(s => s.id === 'struct-troy-shore')!.brickIds)
  const troy = plan.bricks.filter(b => ids.has(b.id))
  const deputy = world.entities.find(e => e.id === E.eurylochus)!
  const prow = route.at(-1)!
  const east = [prow, { ...prow, id: 'east', x: -44 }, { id: 'deputy', ...deputy.transform }]
  const stores = [
    route[3],
    { id: 'west-store', x: -58, y: .4, z: -32 },
    { id: 'awning', x: -58, y: .4, z: -28 },
    { id: 'return', x: -52, y: .4, z: -28 },
    route[5],
  ]
  const bondedHall = [
    stores[1],
    { id: 'entry', x: -58, y: .4, z: -33 },
    { id: 'inward', x: -64, y: .4, z: -33 },
    { id: 'north', x: -64, y: .4, z: -35 },
    { id: 'west', x: -72, y: .4, z: -35 },
    { id: 'awning-west', x: -72, y: .4, z: -29 },
    { id: 'outward', x: -58, y: .4, z: -29 },
    ...stores.slice(2),
  ]
  const lodging = [
    { id: 'tally-west', x: -72, y: .4, z: -35 },
    { id: 'door-approach', x: -68, y: .4, z: -35 },
    { id: 'lintel', x: -68, y: .4, z: -42 },
    { id: 'lodging-crossing', x: -68, y: .4, z: -43 },
    { id: 'bunk-bay', x: -72, y: .4, z: -43 },
    { id: 'lodging-return', x: -68, y: .4, z: -43 },
    { id: 'chart-bay', x: -66, y: .4, z: -43 },
  ]
  const court = [
    route[2], // Enter through the arch, not through the back wall.
    { id: 'court-entry', x: -52, y: .4, z: -41 },
    { id: 'broken-colonnade', x: -48, y: .4, z: -41 },
  ]

  beforeAll(async () => {
    const moulds = new Set(troy.map(b => b.brickId))
    await prepareAnalysisGeometry([...moulds].map(id => brickById.get(id)!), [])
  }, 30_000)

  it('ties ship and tower to the shore while keeping the later Black Ship independent', () => {
    const graph = createBuildGraph(troy)
    expect(graph.components).toHaveLength(1)
    expect(graph.groundedIds.size).toBe(troy.length)
    expect(troy).toHaveLength(503)
    // Large roof plates don't offer the catalogue's dark-brown slot.
    const lodgingColors = [
      ['plate-6x12', -75, 7.6, -47, 'brown'],
      ['brick-2x4', -75, 8, -45, 'gray'],
    ] as const
    for (const [mould, x, y, z, color] of lodgingColors) {
      const fitted = troy.find(brick => brick.brickId === mould && brick.pose.xStud === x && Math.abs(brick.pose.yStud - y) < .001 && brick.pose.zStud === z)
      expect(fitted?.color).toBe(color)
    }
    const classic = createOdysseyScenario('zh-CN', 'classic')
    const ship = (scene: typeof asset) => {
      const deck = new Set(scene.plan.structures!.find(s => s.id === 'struct-black-ship')!.brickIds)
      return scene.plan.bricks.filter(b => deck.has(b.id))
    }
    // An independent deck variant must not change when the slipway alone
    // is replaced through the scene compiler.
    expect(ship(asset)).toEqual(ship(createOdysseyScenario('zh-CN', 'expanded', 'classic')))
    expect(ship(classic)).toEqual(ship(createOdysseyScenario('zh-CN', 'classic', 'expanded')))
    expect(validateSceneRoute(classic.plan.bricks, route).valid).toBe(false)
    expect(validateSceneRoute(plan.bricks, [prow, { id: 'water', x: prow.x, z: -14 }]).valid).toBe(false)
  })

  it('walks both lodging bays, courtyard, stores, gangways and the upper deck at 60 Hz', () => {
    const collider = createThirdPersonCollider(plan.bricks)
    for (const path of [lodging, [...lodging].reverse(), bondedHall, [...bondedHall].reverse(), route, [...route].reverse(), east, [...east].reverse(), court, [...court].reverse(), stores, [...stores].reverse()]) {
      const report = validateSceneRoute(plan.bricks, path)
      expect(report.failure).toBeUndefined()
      expect(report.maxStepStuds).toBeLessThanOrEqual(.4)
      const { x, y, z } = report.checkpoints[0]
      let state = { x, y, z, vy: 0, grounded: true, moving: false, rotationRadians: 0 }
      for (const next of report.checkpoints.slice(1)) {
        const dx = next.x - state.x, dz = next.z - state.z
        const move = {
          forward: true, backward: false, left: false, right: false, jump: false, sprint: false,
          cameraForwardX: Math.sign(dx), cameraForwardZ: Math.sign(dz),
        }
        for (let i = 0; i < 8 * (Math.abs(dx) + Math.abs(dz)); i++) {
          state = stepThirdPersonPhysics(state, move, collider, 1 / 60, 5.5)
        }
        // At full walking speed the capsule clears the last tread just before
        // the quay mark. Let gravity finish the descent without moving it.
        for (let tick = 0; !state.grounded && tick < 12; tick++) {
          state = stepThirdPersonPhysics(state, { ...move, forward: false }, collider, 1 / 60, 5.5)
        }
        expect(state, next.id).toMatchObject({ x: next.x, z: next.z, grounded: true })
        expect(state.y).toBeCloseTo(next.y)
      }
    }
  })

  it('opens both bays on foot, peeling only the store roof in overhead view', () => {
    const roof = plan.structures!.find(s => s.id === 'struct-troy-shore')!.roofBrickIds!
    expect(roof.length).toBeGreaterThan(0)
    expect(roof.some(id => world.voyage!.brickIds.includes(id))).toBe(false)
    const walk = validateSceneRoute(plan.bricks, stores)
    expect(walk.valid).toBe(true)
    expect(walk.minHeadroomStuds).toBeGreaterThanOrEqual(6)
    const hero = world.entities.find(e => e.id === E.odysseus)!
    const walkLodging = validateSceneRoute(plan.bricks, lodging)
    expect(walkLodging.failure).toBeUndefined()
    expect(walkLodging.minHeadroomStuds).toBeGreaterThanOrEqual(6)
    for (const point of [...stores, lodging[3]]) {
      const inside = { ...world, entities: [{ ...hero, transform: { ...hero.transform, ...point } }] }
      const hidden = getAutoHiddenRoofBrickIds(plan.structures, plan.bricks, inside)
      expect(hidden).toEqual(point.x === -58 || point.id === 'lodging-crossing' ? roof : [])
      expect(getAutoHiddenRoofBrickIds(plan.structures, plan.bricks, inside, hero.id)).toEqual([])
    }
  })

  it('keeps a wide gate and an open courtyard rather than creating another enclosed room', () => {
    const threshold = validateSceneRoute(plan.bricks, court.slice(0, 2).map(point => ({ ...point, x: -51 })), { width: 4, height: 5.5 })
    expect(threshold.failure).toBeUndefined()
    expect(threshold.minHeadroomStuds).toBeGreaterThanOrEqual(6)
    const open = validateSceneRoute(plan.bricks, court.slice(1))
    expect(open.failure).toBeUndefined()
    expect(open.minHeadroomStuds).toBeNull()
    const bailOut = validateSceneRoute(plan.bricks, [
      ...court, { id: 'outside-the-court', x: -48, z: -47 },
    ])
    expect(bailOut.valid).toBe(false)
  })

  it('keeps the supported stone colors distinct from the red pier marker', () => {
    const at = (x: number, y: number, z: number) => troy.find(b =>
      b.pose.xStud === x && b.pose.yStud === y && b.pose.zStud === z)?.color
    expect(at(-56, 2.8, -39)).toBe('gray')
    expect(at(-44, 5.2, -39)).toBe('lego-71')
    expect([-55, -45].map(x => at(x, .8, -43))).toEqual(['lego-19', 'lego-19'])
    expect([2, 3.2, 4.4].map(y => at(-57, y, -37))).toEqual(['red', 'red', 'red'])
  })

  it('lets Eurylochus navigate from his original mark to the prow and back through the crew', () => {
    let state = { ...world, paused: false }
    for (const { x, y, z } of [prow, deputy.transform]) {
      const issued = issueWorldEntityCommand(state, deputy.id, {
        type: 'move', target: { kind: 'waypoint', id: `point:${x},${y},${z}` },
      }, target => target.kind === 'waypoint', 'replace')
      expect(issued.ok).toBe(true)
      state = issued.world
      const actor = () => state.entities.find(e => e.id === deputy.id)!
      for (let tick = 0; tick < 80; tick++) {
        state = stepWorldSimulation(state, plan.bricks, .1, plan.structures, { suspendAutomaticControllers: true })
        if (!actor().activeCommand && !actor().commandQueue.length) break
      }
      expect(actor().transform).toMatchObject({ x, y, z })
    }
  })

  it.each([false, true])('starts the real imported departure promptly (prow detour: %s)', detour => {
    let seq = 0
    const loaded = startWorldScenario(asset, prefix => prefix + ++seq)!
    const options = { enableAi: false, plan: loaded.plan }
    const engine = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false }
    let state = advanceWorldScenarios({ ...loaded.world, paused: false }, options)
    const actor = (key: string) => state.entities.find(e => e.autonomy.decisionKey === key)!
    const hero = actor(E.odysseus), officer = actor(E.eurylochus)
    const until = (ready: () => boolean, ticks: number) => {
      for (let i = 0; !ready() && i < ticks; i++) state = advanceWorldSimulationSteps(state, loaded.plan, 1, engine)
      expect(ready()).toBe(true)
    }
    if (detour) {
      const x = hero.transform.x - route[0].x + prow.x, z = hero.transform.z - route[0].z + prow.z
      const move = issueWorldEntityCommand(state, hero.id, {
        type: 'move', target: { kind: 'waypoint', id: `point:${x},${prow.y},${z}` },
      }, target => target.kind === 'waypoint', 'replace')
      expect(move.ok).toBe(true)
      state = move.world
      until(() => {
        const point = actor(E.odysseus).transform
        return point.x === x && point.y === prow.y && point.z === z
      }, 100)
    }
    const action = getWorldStoryActions(state, loaded.plan.structures).find(a => a.label === '特洛伊整军出航')!
    expect(action.command).toMatchObject({ type: 'interact', target: { kind: 'entity', id: officer.id } })
    const issued = issueWorldEntityCommand(state, action.actorId, action.command, undefined, 'replace')
    expect(issued.ok).toBe(true)
    state = advanceWorldScenarios(issued.world, options)
    until(() => state.events.some(event => event.type === 'interaction' &&
      event.actorId === hero.id && event.targetId === officer.id), detour ? 80 : 10)
    expect(state.narrative.cluesByEntityId[hero.id].some(c => c.id === 'od-clue-maron-wine')).toBe(true)
  })
})

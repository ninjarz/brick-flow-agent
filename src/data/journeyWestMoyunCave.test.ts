import { beforeAll, describe, expect, it } from 'vitest'
import { getAutoHiddenRoofBrickIds } from '../lib/brickArchitecture'
import { createBuildGraph } from '../lib/planUtils'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { validateSceneRoute, type SceneCheckpoint } from '../lib/sceneArchitectureRoutes'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import { issueWorldEntityCommand } from '../lib/worldEntity'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { stepWorldSimulation } from '../lib/worldSimulation'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getWorldStoryActions } from '../lib/worldStoryActions'
import type { WorldState } from '../types/world'
import { brickById } from './basicBricks'
import { buildMoyunApproach } from './journeyWestMoyunCave'
import { worldEntityDefinitionById } from './worldEntityDefinitions'
import {
  createJourneyWestScenario, JOURNEY_WEST_ENTITY_IDS as E, JOURNEY_WEST_MOYUN_ROUTE as route,
} from './worldScenarioJourneyWest'

describe('Moyun: rock cleft, staggered lanterns and audience cavern', () => {
  const asset = createJourneyWestScenario()
  const { plan, world } = asset
  const cave = plan.structures!.find(s => s.id === 'struct-moyun-cave')!
  const members = new Set(cave.brickIds)
  const chamber = plan.bricks.filter(b => members.has(b.id))
  const spring = plan.bricks.filter(b => b.id.startsWith('xy-cloud-path-spring-'))
  const king = world.entities.find(e => e.id === E.bullKing)!
  const jade = world.entities.find(e => e.id === E.yumian)!

  beforeAll(async () => {
    const moulds = new Set([...chamber, ...spring].map(b => b.brickId))
    await prepareAnalysisGeometry([...moulds].map(id => brickById.get(id)!), [])
  }, 30_000)

  it('marks the walk with two staggered lights without adding approach geometry', () => {
    const approach = buildMoyunApproach()
    const lights = approach.filter(brick => brick.color === 'trans-orange')
    expect(lights).toHaveLength(2)
    expect(lights[0].pose.yStud).toBeGreaterThan(lights[1].pose.yStud)
    expect(approach.length).toBeLessThanOrEqual(15)
    // Unsupported mold colors silently fall back to the first available color.
    // Red is intentional only in the two hearth coals, never in a stone course.
    expect(approach.some(brick => brick.color === 'red')).toBe(false)
    expect(chamber.filter(brick => brick.color === 'red').map(brick => brick.brickId))
      .toEqual(['cone-1x1-stop', 'cone-1x1-stop'])
  })

  it('keeps the open spring beyond the audience trigger and reuses the scene moulds', () => {
    const sharedMoulds = new Set(plan.bricks.filter(b => !b.id.startsWith('xy-cloud-path-spring-')).map(b => b.brickId))
    expect(spring.length).toBeGreaterThan(0)
    expect(spring.every(b => sharedMoulds.has(b.brickId) && !members.has(b.id))).toBe(true)
    expect(spring.some(b => b.color === 'red')).toBe(false)
    const classic = createJourneyWestScenario('zh-CN', 'classic')
    expect(classic.plan.bricks.some(b => b.id.startsWith('xy-cloud-path-spring-'))).toBe(false)
    const hero = world.entities.find(e => e.id === E.wukong)!
    expect(getAutoHiddenRoofBrickIds(plan.structures, plan.bricks, {
      ...world, entities: [{ ...hero, transform: { ...hero.transform, x: 9, y: 0.4, z: -13 } }],
    })).toEqual([])
  })

  it('keeps the original cast and trigger and lifts the smoke roof only at the threshold', () => {
    const classic = createJourneyWestScenario('zh-CN', 'classic')
    const area = (scene: typeof asset) => scene.scenario!.areas!.find(a => a.id === 'xy-area-moyun')
    expect(area(asset)).toEqual(area(classic))
    expect(classic.plan.structures!.find(s => s.id === cave.id)!.roofBrickIds).toBeUndefined()
    expect(king.transform).toMatchObject({ x: 20, y: 0.4, z: -14 })
    expect(jade.transform).toMatchObject({ x: 18, y: 0.4, z: -12 })
    const roof = chamber.filter(b => cave.roofBrickIds!.includes(b.id))
    expect(createBuildGraph(roof).components).toHaveLength(1)
    const hero = world.entities.find(e => e.id === E.wukong)!
    const cutaway = (z: number, firstPerson?: string) => getAutoHiddenRoofBrickIds(plan.structures, plan.bricks, {
      ...world, entities: [{ ...hero, transform: { ...hero.transform, x: 20, y: 0.4, z } }],
    }, firstPerson)
    expect(cutaway(-7)).toEqual([])
    expect(cutaway(-10)).toEqual(cave.roofBrickIds)
    expect(cutaway(-14, hero.id)).toEqual([])
  })

  it('walks the circuit and admits the full visual width and height of the king in both directions', () => {
    const collider = createThirdPersonCollider(plan.bricks)
    const walk = (path: readonly SceneCheckpoint[], width: number, height: number) => {
      const report = validateSceneRoute(plan.bricks, path, { width, height })
      expect(report.failure).toBeUndefined()
      expect(report.minHeadroomStuds).toBeCloseTo(6.8)
      const { x, y, z } = report.checkpoints[0]
      let state = { x, y, z, vy: 0, grounded: true, moving: false, rotationRadians: 0 }
      for (const next of report.checkpoints.slice(1)) {
        const dx = next.x - state.x, dz = next.z - state.z
        const move = {
          forward: true, backward: false, left: false, right: false, jump: false, sprint: false,
          cameraForwardX: Math.sign(dx), cameraForwardZ: Math.sign(dz),
        }
        for (let i = 0; i < 8 * (Math.abs(dx) + Math.abs(dz)); i++) {
          state = stepThirdPersonPhysics(state, move, collider, 1 / (8 * THIRD_PERSON_WALK_SPEED), height, width / 2)
        }
        expect(state, next.id).toMatchObject({ x: next.x, y: next.y, z: next.z, grounded: true })
      }
    }
    const { visual } = worldEntityDefinitionById.get(king.definitionId)!
    const doorway = [route[1], route[2], route[3], { id: 'bull-king', ...king.transform }]
    const springWalk = [
      ...route.slice(0, -1),
      { id: 'spring-turn', x: 9, y: 0.4, z: -17 },
      { id: 'wine-terrace', x: 9, y: 0.4, z: -13 },
    ]
    for (const path of [route, [...route].reverse(), springWalk, [...springWalk].reverse()]) walk(path, 2, 5.5)
    for (const path of [doorway, [...doorway].reverse()]) walk(path, Math.ceil(visual.widthStuds), visual.heightStuds)
  })

  it('also navigates the real king out to the crossroads and back with Jade still on her mark', () => {
    let state: WorldState = {
      ...world, paused: false, entities: [king, jade], hiddenTargets: world.hiddenTargets.filter(t => t.id !== king.id),
    }
    for (const z of [0, king.transform.z]) {
      const target = { kind: 'waypoint' as const, id: `point:20,0.4,${z}` }
      state = { ...state, entities: [{ ...state.entities[0], activeCommand: { type: 'move', target } }, state.entities[1]] }
      for (let i = 0; i < 170 && state.entities[0].activeCommand; i++) {
        state = stepWorldSimulation(state, plan.bricks, 0.1, plan.structures, { suspendAutomaticControllers: true })
      }
      const { transform, navigation } = state.entities[0]
      expect(navigation.status).toBe('idle')
      expect(Math.hypot(transform.x - 20, transform.z - z)).toBeLessThan(0.36)
      expect(transform.y).toBeCloseTo(0.4)
    }
  })

  it.each([
    ['转告红孩儿近况', 'xy-s5-2-persuade-say'],
    ['向玉面公主强索芭蕉扇', 'xy-s5-2-press-say'],
  ])('replays the imported S5 audience via %s before the silence timer', (label, dialogue) => {
    let seq = 1
    const { world: loaded, plan } = startWorldScenario(asset, prefix => `${prefix}-${seq++}`)!
    const side = loaded.scenarios.find(s => s.graph.nodes.some(n => n.id === 'xy-s5-1'))!
    const actor = (id: string) => loaded.entities.find(e => e.autonomy.decisionKey === id)!
    const hero = actor(E.wukong), bull = actor(E.bullKing), monk = actor(E.tang)
    // Restore the clues and the approach, not the interactions or area events.
    const fork = { ...hero.transform, x: bull.transform.x, y: 0.4, z: bull.transform.z + 14 }
    const options = { plan, enableAi: false }
    const engine = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false, suspendAutomaticControllers: true }
    let state = advanceWorldScenarios({
      ...loaded, paused: false,
      entities: [{ ...hero, transform: fork }, bull, actor(E.yumian), monk],
      scenarios: [{ ...loaded.scenarios[0], enabled: false }, side],
      narrative: {
        ...loaded.narrative, cluesByEntityId: {
          [monk.id]: ['xy-clue-seek-bull', 'xy-clue-red-boy-story'].map(id => ({
            id, holderId: monk.id, text: id, kind: 'fact', confidence: 1, tags: [], learnedAtSeconds: 0,
          })),
        },
      },
    }, options)
    const click = (text: string) => {
      const action = getWorldStoryActions(state, plan.structures).find(a => a.label === text)!
      const issued = issueWorldEntityCommand(state, action.actorId, action.command, target =>
        target.kind === 'entity' || target.kind === 'structure', 'replace')
      expect(issued.ok).toBe(true)
      state = advanceWorldScenarios(issued.world, options)
    }
    const until = (node: string) => {
      const arrived = () => state.scenarios[1].graphState?.tokens.some(t => t.nodeId === node)
      for (let tick = 0; !arrived() && tick < 90; tick++) {
        state = advanceWorldSimulationSteps({ ...state, paused: false }, plan, 1, engine)
        if (!arrived()) state = advanceWorldScenarioDialogue(state, side.id, options)
      }
      expect(arrived(), node).toBe(true)
    }
    click('访摩云洞')
    until('xy-s5-2')
    expect(state.hiddenTargets.some(t => t.id === bull.id)).toBe(false)
    click(label)
    until(dialogue)
    expect(getAutoHiddenRoofBrickIds(plan.structures, plan.bricks, state)).toHaveLength(cave.roofBrickIds!.length)
  }, 15_000)
})

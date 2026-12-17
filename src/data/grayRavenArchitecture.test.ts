import { beforeAll, describe, expect, it } from 'vitest'
import { getAutoHiddenRoofBrickIds } from '../lib/brickArchitecture'
import {
  createBuildGraph, createSingleBrickSteps, getBlockingBuildPlanIssues, getBrickBounds, validateBuildPlan,
} from '../lib/planUtils'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { validateSceneRoute } from '../lib/sceneArchitectureRoutes'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import { issueWorldEntityCommand } from '../lib/worldEntity'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getWorldStoryActions } from '../lib/worldStoryActions'
import { createWorldVisibilityIndex } from '../lib/worldVisibility'
import { brickById } from './basicBricks'
import { createDefaultWorldScenario } from './worldScenarios'

describe('Gray Raven: tavern, stable, quarry and ruined lookout', () => {
  const asset = createDefaultWorldScenario('zh-CN', 'scenario-border-tavern')!
  const { plan, world } = asset
  const [inn, yard, quarry, lookout, gallery] = plan.structures!

  beforeAll(async () => {
    const parts = new Set(plan.bricks.map(b => b.brickId))
    await prepareAnalysisGeometry([...parts].map(id => brickById.get(id)!), [])
  }, 30_000)

  it('keeps all four original target centres and independently supported models', () => {
    expect(getBlockingBuildPlanIssues(validateBuildPlan(plan))).toEqual([])
    expect(plan.structures!.map(s => s.id)).toEqual([
      'scenario-border-tavern-structure', 'scenario-border-tavern-courtyard',
      'scenario-border-tavern-quarry-entrance', 'scenario-border-tavern-blackrock-outpost',
      'scenario-border-tavern-ledger-gallery',
    ])
    const joined = plan.bricks.filter(b => inn.brickIds.includes(b.id) || gallery.brickIds.includes(b.id))
    expect(createBuildGraph(joined).components).toHaveLength(1)
    for (const [structure, cx, cz] of [[inn, 3, 2], [yard, 11, 2.5], [quarry, 20, 7.5], [lookout, 5, 10], [gallery, -5.5, 1.5]] as const) {
      const bricks = plan.bricks.filter(b => structure.brickIds.includes(b.id))
      const boxes = bricks.map(b => getBrickBounds(b)!)
      expect(Math.min(...boxes.map(b => b.minX)) + Math.max(...boxes.map(b => b.maxX))).toBeCloseTo(2 * cx)
      expect(Math.min(...boxes.map(b => b.minZ)) + Math.max(...boxes.map(b => b.maxZ))).toBeCloseTo(2 * cz)
      const graph = createBuildGraph(bricks)
      expect(graph.components).toHaveLength(1)
      expect(graph.groundedIds.size).toBe(bricks.length)
      expect(validateBuildPlan({ ...plan, bricks, steps: createSingleBrickSteps(bricks), structures: [structure] })).toEqual([])
    }
  })

  it('lifts just the occupied roof in overhead view, never during first-person control', () => {
    const hero = world.entities.find(e => e.controller === 'player')!
    expect(getAutoHiddenRoofBrickIds(plan.structures, plan.bricks, world)).toEqual([])
    for (const [structure, x, z] of [[inn, 3, 2], [yard, 11, 2], [quarry, 20, 7], [gallery, -7, 2]] as const) {
      const roof = plan.bricks.filter(b => structure.roofBrickIds?.includes(b.id))
      expect(createBuildGraph(roof).components).toHaveLength(1)
      const inside = { hiddenTargets: [], entities: [{ ...hero, transform: { ...hero.transform, x, z, y: structure === inn || structure === gallery ? 0.4 : 0 } }] }
      expect(getAutoHiddenRoofBrickIds(plan.structures, plan.bricks, inside)).toEqual(structure.roofBrickIds)
      expect(getAutoHiddenRoofBrickIds(plan.structures, plan.bricks, inside, hero.id)).toEqual([])
    }
  })

  it('walks both directions through the taproom, ledger gallery, stable yard, two quarry arches, rear alley and stores without jumping', () => {
    const collider = createThirdPersonCollider(plan.bricks)
    for (const points of [
      [[6, -3], [3, -3], [3, 2]],
      [[3, -3], [3, 2], [-8, 2], [-8, -4], [3, -4], [3, -3]],
      [[13, 10], [13, 7], [6, 7], [6, 9]],
      [[3, 6], [13, 6], [13, 10]],
      [[10, -3], [11, -3], [11, 2], [11, 7], [15, 7], [20, 7]],
      [[15, 7], [15, 3], [20, 3], [20, 8]],
    ]) {
      const path = points.map(([x, z]) => ({ x, z, id: `${x},${z}` }))
      for (const route of [path, [...path].reverse()]) {
        const report = validateSceneRoute(plan.bricks, route)
        expect(report.failure).toBeUndefined()
        expect(report.maxStepStuds).toBeLessThanOrEqual(0.4)
        expect(report.minHeadroomStuds ?? Infinity).toBeGreaterThanOrEqual(5.5)
        const { x, z, y } = report.checkpoints[0]
        let state = { x, z, y, vy: 0, grounded: true, moving: false, rotationRadians: 0 }
        for (const stop of report.checkpoints.slice(1)) {
          const dx = stop.x - state.x, dz = stop.z - state.z
          const input = {
            forward: true, backward: false, left: false, right: false, sprint: false, jump: false,
            cameraForwardX: Math.sign(dx), cameraForwardZ: Math.sign(dz),
          }
          for (let tick = 0; tick < 8 * (Math.abs(dx) + Math.abs(dz)); tick++) {
            state = stepThirdPersonPhysics(state, input, collider, 1 / (8 * THIRD_PERSON_WALK_SPEED), 5.5)
          }
          for (let i = 0; !state.grounded && i < 30; i++) {
            state = stepThirdPersonPhysics(state, { ...input, forward: false }, collider, 1 / 60, 5.5)
          }
          expect(state, stop.id).toMatchObject({ x: stop.x, z: stop.z, grounded: true })
          expect(state.y).toBeCloseTo(stop.y)
        }
      }
    }
  })

  it.each([false, true])('reveals the two hidden structures in order and walks both branches (recruit Eileen: %s)', recruit => {
    let seq = 0
    const loaded = startWorldScenario(asset, prefix => `${prefix}-${++seq}`)!
    const opts = { enableAi: false, plan: loaded.plan }
    const engine = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false }
    let state = advanceWorldScenarios({ ...loaded.world, paused: false }, opts)
    const [, , door, outpost] = loaded.plan.structures!
    const dx = loaded.plan.bricks[0].pose.xStud - plan.bricks[0].pose.xStud
    const dz = loaded.plan.bricks[0].pose.zStud - plan.bricks[0].pose.zStud
    for (const [i, actor] of loaded.world.entities.entries()) {
      const original = world.entities[i].transform
      expect(actor.transform).toMatchObject({ x: original.x + dx, z: original.z + dz })
    }
    const near = (x: number, z: number) => {
      const here = state.entities.find(e => e.controller === 'player')!.transform
      expect(Math.hypot(here.x - dx - x, here.z - dz - z)).toBeLessThan(1)
    }
    const expectHidden = (...hidden: typeof door[]) => {
      const index = createWorldVisibilityIndex(state, loaded.plan.bricks, loaded.plan.structures!)
      expect(index.hiddenStructureIds).toEqual(new Set(hidden.map(s => s.id)))
      expect(index.hiddenBrickIds).toEqual(new Set(hidden.flatMap(s => s.brickIds)))
    }
    const button = (label: string) => getWorldStoryActions(state, loaded.plan.structures).find(a => a.label === label)
    const until = (label: string, ready: () => boolean) => {
      const limit = state.elapsedSeconds + 40
      while (!ready() && state.elapsedSeconds < limit) {
        const speaker = state.scenarios.find(s => s.graphState?.tokens.some(t => t.status === 'dialogue'))
        state = advanceWorldSimulationSteps({ ...state, paused: false }, loaded.plan, speaker ? 3 : 1, engine)
        if (speaker) state = advanceWorldScenarioDialogue(state, speaker.id, opts)
      }
      expect(ready(), label).toBe(true)
    }
    const click = (label: string) => {
      until(label, () => !!button(label))
      const { actorId, command } = button(label)!
      const issued = issueWorldEntityCommand(state, actorId, command, target =>
        target.kind === 'waypoint' || state.entities.some(e => e.id === target.id)
        || loaded.plan.structures!.some(s => s.id === target.id), 'replace')
      expect(issued.ok, label).toBe(true)
      state = advanceWorldScenarios(issued.world, opts)
    }
    expectHidden(door, outpost)
    click('询问北路斥候')
    until('quarry clue', () => !!button('前往采石场查证'))
    expectHidden(outpost)
    if (recruit) {
      click('邀请艾琳同行')
      until('Eileen joined', () => state.parties.some(p => p.members.length >= 2) && !!button('前往采石场查证'))
    }
    click('前往采石场查证')
    until('cargo seal', () => !!button('对质黑岩使者'))
    near(20, 7.5)
    expectHidden(outpost)
    click('对质黑岩使者')
    until('standoff', () => !!button('退到庭院'))
    expectHidden()
    const fork = state
    for (const [label, outcome] of [['退到庭院', 'gray-raven-fall-back'], ['奇袭黑岩前哨', 'gray-raven-raid-outpost']]) {
      state = fork
      click(label)
      until(outcome, () => state.scenarios.some(s => s.outcomeId === outcome))
      if (label === '退到庭院') near(11, 2.5)
      else near(6, 9)
      expect(button('守住灰鸦酒馆')).toBeDefined()
    }
  }, 30_000)
})

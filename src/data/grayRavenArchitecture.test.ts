import { stepWorldSimulation } from '../lib/worldSimulation'
import { beforeAll, describe, expect, it } from 'vitest'
import { getAutoHiddenRoofBrickIds } from '../lib/brickArchitecture'
import {
  createBuildGraph, createSingleBrickSteps, getBlockingBuildPlanIssues, getBrickBounds, validateBuildPlan,
} from '../lib/planUtils'
import { prepareAnalysisGeometry } from '../lib/prepareAnalysisGeometry'
import { validateSceneRoute } from '../lib/sceneArchitectureRoutes'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import { issueWorldEntityCommand, parseStoredWorldState } from '../lib/worldEntity'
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

  it('repositions for a melee strike when the stable table blocks the preferred slot', () => {
    const roland = world.entities.find(e => e.name === '罗兰')!
    const envoy = world.entities.find(e => e.name === '黑岩使者')!
    const target = { kind: 'entity' as const, id: envoy.id }
    let state: typeof world = { ...world, paused: false, scenarios: [], entities: [
      { ...roland, transform: { ...roland.transform, x: 11, z: 2.28 },
        activeCommand: { type: 'attack', target }, commandQueue: [],
        navigation: { status: 'idle', target, path: [], pathIndex: 0 } },
      { ...envoy, controller: 'player', factionId: 'red', commandQueue: [],
        transform: { ...envoy.transform, x: 14.98, z: .876 } },
    ] }
    for (let i = 0; i < 100 && state.entities[1].health === envoy.health; i++) {
      state = stepWorldSimulation(state, plan.bricks)
    }
    expect(state.entities[1].health).toBeLessThan(envoy.health)
  })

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
    // The clue is a lead, not an offscreen trip to the quarry. The physical
    // visit and its recovered cargo seal must still belong to the next beat.
    const hero = () => state.entities.find(e => e.controller === 'player')!
    expect(Math.hypot(hero().transform.x - dx - 20, hero().transform.z - dz - 7.5)).toBeGreaterThan(5)
    expect(state.narrative.stories.some(ch => ch.title === '证据 · 商队货封')).toBe(false)
    if (recruit) {
      click('邀请艾琳同行')
      until('Eileen joined', () => state.parties.some(p => p.members.length >= 2) && !!button('前往采石场查证'))
      const guestbook = () => state.narrative.cluesByEntityId[hero().id]?.filter(clue => clue.id === 'gray-raven-mara-ledger') ?? []
      click('向玛拉打听使者来历')
      until('Mara points to the ledger table', () => Boolean(button('去西廊读账本')))
      expect(guestbook()).toHaveLength(0)
      expectHidden(outpost)
      expect(button('去西廊读账本')?.command).toEqual({
        type: 'move', target: { kind: 'waypoint', id: ['point:', dx - 8, ',0.4,', dz + 2].join('') },
      })
      click('去西廊读账本')
      until('walks through the inn on the way to the gallery', () => hero().transform.x < dx + 1 && hero().transform.z > dz)
      expect(guestbook()).toHaveLength(0)
      state = parseStoredWorldState(JSON.parse(JSON.stringify(state)), state.planId)!
      until('reaches the table and reads once', () => guestbook().length === 1 && !hero().activeCommand)
      near(-8, 2)
      expect(hero().transform.y).toBeCloseTo(.4)
      expectHidden(outpost)

      // Round trip through the west doorway; returning does not re-award.
      for (const [y, z] of [[0, -3], [.4, 2]]) {
        const cmd = issueWorldEntityCommand(state, hero().id, {
          type: 'move', target: { kind: 'waypoint', id: ['point:', dx - 8, ',', y, ',', dz + z].join('') },
        }, target => target.kind === 'waypoint', 'replace')
        expect(cmd.ok).toBe(true)
        state = cmd.world
        until('walks through the original west doorway', () => {
          const { x, y: foot, z: depth } = hero().transform
          return Math.hypot(x - dx + 8, depth - dz - z) < .36 && Math.abs(foot - y) < .05
        })
        expect(guestbook()).toHaveLength(1)
      }
      expect(state.narrative.stories.filter(story => story.title === '支线 · 玛拉的宿客名录')).toHaveLength(1)
      expect(button('前往采石场查证')).toBeDefined()
    }
    click('前往采石场查证')
    until('cargo seal', () => !!button('对质黑岩使者'))
    near(20, 7.5)
    expect(state.narrative.stories.some(ch => ch.title === '证据 · 商队货封')).toBe(true)
    expectHidden(outpost)
    click('对质黑岩使者')
    until('standoff', () => !!button('退到庭院'))
    expectHidden()
    const sourceFlames = asset.scenario!.graph.nodes.flatMap(node =>
      node.kind === 'action' && node.id.startsWith('raid-snuff-signal-')
        && node.action.type === 'set-visibility' && node.action.target.kind === 'brick'
        ? [node.action.target.id] : [])
    const flameIds = loaded.plan.bricks.filter((_, i) => sourceFlames.includes(plan.bricks[i].id)).map(brick => brick.id)
    const sentry = () => state.entities.find(actor => actor.name === '黑岩哨兵')!
    const visible = () => createWorldVisibilityIndex(state, loaded.plan.bricks, loaded.plan.structures!)
    const lit = () => flameIds.filter(id => !visible().hiddenBrickIds.has(id))
    expect(flameIds.length).toBeGreaterThanOrEqual(2)
    expect(lit()).toEqual(flameIds)
    const fork = state
    for (const [label, outcome] of [['退到庭院', 'gray-raven-fall-back'], ['奇袭黑岩前哨', 'gray-raven-raid-outpost']]) {
      state = fork
      click(label)
      if (label === '奇袭黑岩前哨') {
        until('Roland says the lamp is out', () => state.scenarios[0].graphState?.tokens
          .some(t => t.nodeId === 'raid-say' && t.status === 'dialogue') ?? false)
        // The visible flame is out before Roland announces it. The fire bed
        // and supply crates are still in place; nothing else is hidden.
        expect(lit()).toEqual([])
        expect(visible().hiddenBrickIds).toEqual(new Set(flameIds))
        near(6, 9)
        for (const id of flameIds) {
          const pose = loaded.plan.bricks.find(b => b.id === id)!.pose
          expect(pose.yStud).toBeLessThanOrEqual(5.5)
          expect(Math.hypot(pose.xStud - dx - 6, pose.zStud - dz - 9)).toBeLessThan(3)
        }
      }
      until(outcome, () => state.scenarios.some(s => s.outcomeId === outcome))
      expect(button('守住灰鸦酒馆')).toBeDefined()
      if (label === '退到庭院') {
        near(11, 2.5)
        expect(lit()).toEqual(flameIds)
        expect(sentry().factionId).toBe('red')
      } else {
        const start = { ...sentry().transform }
        let witnessedSteps = 0
        until('sentry reaches the rear track', () => {
          const { x, z } = sentry().transform
          expect(visible().hiddenEntityIds.has(sentry().id)).toBe(false)
          if (Math.hypot(x - start.x, z - start.z) > 1 && z < dz + 17) witnessedSteps++
          return Math.hypot(x - dx - 5, z - dz - 19) < 1
        })
        expect(witnessedSteps).toBeGreaterThan(1)
        expect(sentry().factionId).toBe('neutral')
        expect(lit()).toEqual([])
      }
    }
  }, 30_000)

  it.each([
    { tactic: '奇袭黑岩前哨', win: true }, { tactic: '退到庭院', win: true }, { tactic: '原地迎战', win: false },
  ])('gates quarry rescue on the real $tactic result (victory: $win)', ({ tactic, win }) => {
    let seq = 0
    const { plan: imported, world: loaded } = startWorldScenario(asset, prefix => `${prefix}-rescue-${++seq}`)!
    const dx = imported.bricks[0].pose.xStud - plan.bricks[0].pose.xStud
    const dz = imported.bricks[0].pose.zStud - plan.bricks[0].pose.zStud
    const opts = { enableAi: false, plan: imported }
    const engine = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false }
    let state = advanceWorldScenarios({ ...loaded, paused: false }, opts)
    const gareth = () => state.entities.find(e => e.name === '加雷斯')!
    const visible = () => createWorldVisibilityIndex(state, imported.bricks, imported.structures!)
    const action = (label: string) => getWorldStoryActions(state, imported.structures).find(a => a.label === label)
    const until = (ready: () => boolean, label: string) => {
      const deadline = state.elapsedSeconds + 45
      while (!ready() && state.elapsedSeconds < deadline) {
        const dialogue = state.scenarios.find(s => s.graphState?.tokens.some(t => t.status === 'dialogue'))
        if (dialogue) state = advanceWorldScenarioDialogue(state, dialogue.id, opts)
        state = advanceWorldSimulationSteps({ ...state, paused: false }, imported, 1, engine)
      }
      expect(ready(), label).toBe(true)
    }
    const click = (label: string) => {
      until(() => Boolean(action(label)), label)
      const selected = action(label)!
      const issued = issueWorldEntityCommand(state, selected.actorId, selected.command,
        target => target.kind === 'waypoint' || state.entities.some(e => e.id === target.id)
          || Boolean(imported.structures?.some(s => s.id === target.id)), 'replace')
      expect(issued.ok).toBe(true)
      state = issued.world
    }

    expect(visible().hiddenEntityIds.has(gareth().id)).toBe(true)
    click('询问北路斥候')
    if (win) {
      click('邀请艾琳同行')
      // A replacement order before the dialogue completes cancels recruitment.
      const scout = state.entities.find(e => e.name === '艾琳')!
      until(() => state.parties.some(p => p.members.some(m => m.entityId === scout.id && m.status === 'active')),
        'Eileen joined before leaving for the quarry')
    }
    click('前往采石场查证')
    const doorPath = [8, 11].map(z => ({ id: `door-${z}`, x: 20 + dx, z: z + dz }))
    expect(validateSceneRoute(visible().visibleBricks, doorPath).failure).toBeDefined()
    click('对质黑岩使者')
    click(tactic)
    if (!win) {
      // Issue the real attack order to draw out the envoy, then stop
      // Roland in the open rather than completing the fight with support.
      until(() => Boolean(action('守住灰鸦酒馆')), 'fight starts')
      const roland = state.entities.find(actor => actor.name === '罗兰')!
      const stopped = issueWorldEntityCommand(state, roland.id, { type: 'stop' }, () => true, 'replace')
      expect(stopped.ok).toBe(true)
      state = stopped.world
      until(() => state.scenarios[0].outcomeId === 'gray-raven-retreat', 'fight lost')
      expect(visible().hiddenEntityIds.has(gareth().id)).toBe(true)
      expect(validateSceneRoute(visible().visibleBricks, doorPath).failure).toBeDefined()
      expect(action('解救采石场幸存者')).toBeUndefined()
      return
    }
    click('守住灰鸦酒馆')

    until(() => !visible().hiddenEntityIds.has(gareth().id), 'the victorious rescue begins')
    const route = validateSceneRoute(visible().visibleBricks, doorPath)
    expect(route).toMatchObject({ valid: true, maxStepStuds: 0.4, minHeadroomStuds: 6 })
    const sourceDoor = plan.structures![2]
    const liveDoor = imported.structures![2]
    const originalPaneIds = asset.scenario!.graph.nodes.flatMap(node =>
      node.kind === 'action' && node.id.startsWith('defend-open-quarry-')
        && node.action.type === 'set-visibility' && node.action.target.kind === 'brick' ? [node.action.target.id] : [])
    const opened = liveDoor.brickIds.filter(id => visible().hiddenBrickIds.has(id))
    expect(opened).toEqual(liveDoor.brickIds.filter((_, index) => originalPaneIds.includes(sourceDoor.brickIds[index])))
    expect(opened).toHaveLength(11)
    const frameIds = new Set(liveDoor.brickIds)
    const openFrame = visible().visibleBricks.filter(brick => frameIds.has(brick.id))
    const connectivity = createBuildGraph(openFrame)
    expect(connectivity.components).toHaveLength(1)
    expect(connectivity.groundedIds.size).toBe(openFrame.length)
    const beforeWalk = { ...gareth().transform }
    expect(beforeWalk.z - dz).toBeGreaterThan(9.75)
    state = parseStoredWorldState(JSON.parse(JSON.stringify(state)), state.planId)!
    expect(gareth().transform).toEqual(beforeWalk)
    expect(liveDoor.brickIds.filter(id => visible().hiddenBrickIds.has(id))).toEqual(opened)
    until(() => gareth().transform.z - dz < 10.6, 'Gareth takes his first steps behind the threshold')
    expect(gareth().transform.z - dz).toBeGreaterThan(9)
    until(() => gareth().transform.z - dz < 9, 'Gareth walks out through the released gate')
    click('解救采石场幸存者')
    until(() => state.scenarios[0].outcomeId === 'completed', 'the unchanged successful ending')
    const roland = state.entities.find(e => e.controller === 'player')!
    expect(state.narrative.cluesByEntityId[roland.id]?.some(c => c.id === 'gray-raven-blackrock-ledger')).toBe(true)
  }, 30_000)

})

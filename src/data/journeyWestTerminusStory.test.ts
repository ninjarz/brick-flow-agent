import { describe, expect, it } from 'vitest'
import { issueWorldEntityCommand, joinWorldParty, parseStoredWorldState } from '../lib/worldEntity'
import { createScenarioGraphState } from '../lib/worldScenarioGraph'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { validateWorldScenario } from '../lib/worldScenarioValidation'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getWorldStoryActions, getWorldStoryEnding } from '../lib/worldStoryActions'
import type { WorldState } from '../types/world'
import { type LongRoadDistrict, LONG_ROAD_ID } from './journeyWestLongRoad'
import { buildCloudPost } from './journeyWestCloudPost'
import { buildTerminus } from './journeyWestTerminus'
import { buildJourneyWestTerminusStory } from './journeyWestTerminusStory'
import { createJourneyWestScenario, JOURNEY_WEST_ENTITY_IDS as E } from './worldScenarioJourneyWest'

describe('A quiet conclusion at the end of the Long Road', () => {
  // This test uses the real shared plans, not a controller-only flat fixture.
  // Mount without calling the built-in catalogue, which already supplies the epilogue.
  const at = (local: LongRoadDistrict, x: number, z: number): LongRoadDistrict => {
    const point = <T extends { x: number; z: number }>(p: T): T => ({ ...p, x: p.x + x, z: p.z + z })
    return {
      bricks: local.bricks.map(b => ({ ...b, pose: { ...b.pose, xStud: b.pose.xStud + x, zStud: b.pose.zStud + z } })),
      structures: local.structures, steps: local.steps,
      anchors: local.anchors.map(point), routes: local.routes.map(r => r.map(point)),
    }
  }
  const cloud = at(buildCloudPost(), -422, -1)
  const mounted = at(buildTerminus(), -518, -1)
  const story = buildJourneyWestTerminusStory('zh-CN', mounted)
  const core = createJourneyWestScenario('zh-CN')
  const asset = {
    ...core, id: LONG_ROAD_ID,
    plan: {
      ...core.plan, bricks: [...core.plan.bricks, ...cloud.bricks, ...mounted.bricks],
      structures: [...core.plan.structures ?? [], ...cloud.structures, ...mounted.structures],
      steps: [...core.plan.steps, ...cloud.steps, ...mounted.steps],
    },
    scenario: { ...core.scenario!, assetId: LONG_ROAD_ID },
    additionalScenarios: [...core.additionalScenarios!.map(s => ({ ...s, assetId: LONG_ROAD_ID })), story],
  }
  const { world, plan } = startWorldScenario(asset)!
  const live = world.scenarios.at(-1)!
  const main = world.scenarios[0]
  const hero = world.entities.find(e => e.autonomy.decisionKey === E.wukong)!
  const monk = world.entities.find(e => e.autonomy.decisionKey === E.tang)!
  const wall = plan.structures![asset.plan.structures!.findIndex(s => s.id === 'struct-fire-wall')]
  const dx = hero.transform.x - 40, dz = hero.transform.z + 24
  const opts = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false, suspendAutomaticControllers: true }
  const actions = (s: WorldState) => getWorldStoryActions(s, plan.structures).filter(a => a.scenarioId === live.id)
  const relay = (s: WorldState) => s.scenarios.find(v => v.id === live.id)!
  const actor = (s: WorldState) => s.entities.find(e => e.id === hero.id)!
  const issue = (s: WorldState, command: Parameters<typeof issueWorldEntityCommand>[2]) => {
    const result = issueWorldEntityCommand(s, hero.id, command, () => true, 'replace')
    expect(result.ok).toBe(true)
    return result.world
  }
  const move = (s: WorldState, x: number, y: number, z: number) => issue(s, {
    type: 'move', target: { kind: 'waypoint', id: `point:${x + dx},${y},${z + dz}` },
  })
  const clue = (holderId: string, id: string) => ({
    id, holderId, text: id, kind: 'fact' as const, confidence: 1, learnedAtSeconds: 0, tags: [],
  })
  const restore = (s: WorldState) => parseStoredWorldState(JSON.parse(JSON.stringify(s)), plan.id)!
  const run = (s: WorldState, next: (state: WorldState) => boolean, label: string) => {
    for (let i = 0; i < 600 && !next(s); i++) s = advanceWorldSimulationSteps(s, plan, 1, opts)
    expect(next(s), `${label}: ${JSON.stringify(actor(s).transform)} / ${actor(s).navigation.status}`).toBe(true)
    return s
  }
  const walk = (s: WorldState, label: string, node: string) => {
    const action = actions(s).find(a => a.label === label)
    expect(action, label).toBeDefined()
    return run(issue(s, action!.command), n => relay(n).graphState?.nodeRunCounts[node] === 1, label)
  }

  // Seed only the last canonical wait, the earned fan and the prior
  // opponent resolution. The actual engine must raise the fire-pass entry,
  // clear the wall and complete one of the two original endings.
  function finishFire(redeemed: boolean, remembered: boolean) {
    let state: WorldState = {
      ...world, paused: false,
      narrative: { ...world.narrative, cluesByEntityId: {
        [monk.id]: [clue(monk.id, 'xy-clue-true-fan')],
        ...(remembered ? { [hero.id]: [clue(hero.id, 'xy-clue-sunset-stars')] } : {}),
      } },
      entities: world.entities.map(e => e.id === hero.id
        ? { ...e, health: 100, transform: { ...e.transform, x: dx + 5, y: .4, z: dz } } : e),
      scenarios: world.scenarios.map(s => {
        if (s.id !== main.id && !s.graph.nodes.some(n => n.id === 'xy-s5-5')) return s
        const graphState = createScenarioGraphState(s.graph, 0)
        if (s.id === main.id) {
          graphState.tokens = [{ id: 'token-1', nodeId: 'xy-m12', status: 'waiting', activatedAtSeconds: 0 }]
          return { ...s, graphState }
        }
        graphState.tokens = []
        graphState.ended = true
        graphState.nodeRunCounts['xy-s5-5'] = 1
        return { ...s, graphState, ...(redeemed ? { outcomeId: 'xy-bull-redeemed', outcomeLocked: true } : {}) }
      }),
    }
    if (redeemed) {
      for (const key of [E.tang, E.bajie, E.wujing, E.whiteHorse]) {
        state = joinWorldParty(state, state.entities.find(e => e.autonomy.decisionKey === key)!.id, hero.id)
      }
    }
    state = advanceWorldSimulationSteps(move(state, 0, .4, 0), plan, 30, opts)
    for (let i = 0; i < 6 && !getWorldStoryEnding(state); i++) {
      state = advanceWorldScenarioDialogue(state, main.id, { plan, enableAi: false })
    }
    expect(state.hiddenTargets).toContainEqual({ id: wall.id, kind: 'structure' })
    expect(getWorldStoryEnding(state)?.outcomeId).toBe(redeemed ? 'xy-ending-root-extinguished' : 'xy-ending-united')
    expect(relay(state).haltedAtSeconds).toBeUndefined()
    return state
  }

  it('validates translated, height-gated areas and misses none of the tested route positions', () => {
    const issues = validateWorldScenario(live, {
      entityIds: world.entities.map(e => e.id), structureIds: plan.structures!.map(s => s.id),
    })
    expect(issues).toEqual([])
    for (const area of live.areas!.filter(a => a.id !== 'xy-terminus-story-close')) {
      const key = area.id.replace('xy-terminus-story-', 'xy-atlas-terminus-')
      const p = mounted.routes.flat().find(p => p.id === key)!
      expect(area).toMatchObject({
        waypointY: p.y,
        shape: {
          minX: p.x + dx - 1, maxX: p.x + dx + 1, minZ: p.z + dz - 1, maxZ: p.z + dz + 1,
          minY: p.y! - .16, maxY: p.y! + .16,
        },
      })
    }
  })

  it('does not accept a pre-fire walk to the entrance, even with a manually hidden wall and the true fan', () => {
    const base = advanceWorldScenarios({
      ...world, paused: false,
      hiddenTargets: [...world.hiddenTargets, { id: wall.id, kind: 'structure' }],
      narrative: { ...world.narrative, cluesByEntityId: { [monk.id]: [clue(monk.id, 'xy-clue-true-fan')] } },
      entities: world.entities.map(e => e.id !== hero.id ? e : {
        ...e, transform: { ...e.transform, x: dx - 520, y: .4, z: dz - 1 },
      }),
    }, { plan, enableAi: false })
    const stepped = advanceWorldSimulationSteps(move(base, -530, .4, -1), plan, 50, opts)
    expect(stepped.events).toContainEqual(expect.objectContaining({ type: 'area-enter', actorId: hero.id, targetId: 'xy-terminus-story-entrance' }))
    expect(actions(stepped)).toEqual([])
    expect(relay(stepped).graphState?.nodeRunCounts['terminus-begin']).toBeUndefined()
  })

  it.each([
    { directions: true, remembered: true, redeemed: false },
    { directions: true, remembered: false, redeemed: false },
    { directions: false, remembered: false, redeemed: true },
  ])('keeps the original outcome through the chosen ending and reload: %j', ({ directions, remembered, redeemed }) => {
    const canonical = finishFire(redeemed, remembered)
    // Reload at the end of White Cloud Post; arrival and all later waits
    // come from normal player move commands, not injected events.
    let state: WorldState = restore({
      ...canonical,
      entities: canonical.entities.map(e => e.id !== hero.id ? e : {
        ...e, activeCommand: undefined, commandQueue: [],
        transform: { ...e.transform, x: dx - 514, y: .4, z: dz - 1 },
      }),
    })
    expect(actions(state)).toEqual([])
    state = run(move(state, -520, .4, -1), s => actions(s).some(a => a.label === '尾声 · 到归坪路口'), 'cross the White Cloud Post seam')
    state = walk(state, '尾声 · 到归坪路口', 'terminus-begin')
    state = walk(state, '走上听雨桥', 'terminus-bridge')
    expect(actor(state).transform.y).toBeCloseTo(1.2)
    state = restore(walk(state, '过桥，到庭前岔路', 'terminus-fork'))
    expect(actions(state).map(a => a.label)).toEqual(['上题名坪，为后来人留路线', '走北折廊，给行路人留一席'])

    if (directions) {
      state = walk(state, '上题名坪，为后来人留路线', 'terminus-choice')
      expect(actor(state).transform.y).toBeCloseTo(2.4)
      expect(state.narrative.stories.at(-1)?.body).toContain(remembered ? '三颗星同山鞍成线' : '没亲眼看过的岔路')
      state = restore(state)
      state = walk(state, '把路信留好，上望霞台', 'terminus-sky')
      expect(actor(state).transform.y).toBeCloseTo(3.6)
      expect(state.narrative.stories.at(-1)?.title).toBe('望霞台 · 后来的人还在路上')
    } else {
      state = restore(walk(state, '走北折廊，给行路人留一席', 'terminus-choice'))
      state = walk(state, '循廊到歇风阁', 'terminus-hall')
      expect(actor(state).transform.y).toBeCloseTo(1.2)
      expect(state.narrative.stories.at(-1)?.title).toBe('歇风阁 · 留一张空凳')
      expect(state.narrative.stories.at(-1)?.body).toContain('火根断了，旧怨也能放下')
    }
    state = restore(state)
    expect(relay(state).outcomeId).toBe(directions ? 'xy-terminus-directions-left' : 'xy-terminus-shelter-left')
    expect(getWorldStoryEnding(state)?.outcomeId).toBe(redeemed ? 'xy-ending-root-extinguished' : 'xy-ending-united')
    expect(actions(state)).toEqual([])
    expect(state.teleportCue).toBeUndefined()
    const stories = state.narrative.stories
    const later = advanceWorldSimulationSteps(state, plan, 10, opts)
    expect(later.narrative.stories).toEqual(stories)
    expect(relay(later).outcomeId).toBe(relay(state).outcomeId)
  }, 25_000)
})

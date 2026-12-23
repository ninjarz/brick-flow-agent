import { describe, expect, it } from 'vitest'
import { issueWorldEntityCommand, joinWorldParty, parseStoredWorldState } from '../lib/worldEntity'
import { createScenarioGraphState } from '../lib/worldScenarioGraph'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { validateWorldScenario } from '../lib/worldScenarioValidation'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getWorldStoryActions, getWorldStoryEnding } from '../lib/worldStoryActions'
import type { WorldState } from '../types/world'
import { createJourneyWestLongRoadScenario, placeLongRoadDistrict } from './journeyWestLongRoad'
import { buildJourneyWestRefuge } from './journeyWestRefuge'
import { buildStoneMarket } from './journeyWestStoneMarket'
import { buildHighPass } from './journeyWestHighPass'
import { buildJourneyWestHighPassStory } from './journeyWestHighPassStory'
import { JOURNEY_WEST_ENTITY_IDS as E } from './worldScenarioJourneyWest'

describe('High Pass Relay', () => {
  const highPass = buildHighPass()
  const mounted = placeLongRoadDistrict('highPass', highPass)
  const story = buildJourneyWestHighPassStory('zh-CN', mounted)
  const asset = createJourneyWestLongRoadScenario('zh-CN', {
    refuge: buildJourneyWestRefuge, stoneMarket: buildStoneMarket, highPass: () => highPass,
  })
  const { world, plan } = startWorldScenario({ ...asset, additionalScenarios: [...asset.additionalScenarios!, story] })!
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
  function finishFire(ridge: boolean) {
    let state: WorldState = {
      ...world, paused: false,
      narrative: { ...world.narrative, cluesByEntityId: {
        [monk.id]: [clue(monk.id, 'xy-clue-true-fan')],
        ...(ridge ? { [hero.id]: [clue(hero.id, 'xy-clue-stone-weights')] } : {}),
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
        return { ...s, graphState, ...(ridge ? { outcomeId: 'xy-bull-redeemed', outcomeLocked: true } : {}) }
      }),
    }
    if (ridge) {
      for (const key of [E.tang, E.bajie, E.wujing, E.whiteHorse]) {
        state = joinWorldParty(state, state.entities.find(e => e.autonomy.decisionKey === key)!.id, hero.id)
      }
    }
    state = advanceWorldSimulationSteps(move(state, 0, .4, 0), plan, 30, opts)
    for (let i = 0; i < 6 && !getWorldStoryEnding(state); i++) {
      state = advanceWorldScenarioDialogue(state, main.id, { plan, enableAi: false })
    }
    expect(state.hiddenTargets).toContainEqual({ id: wall.id, kind: 'structure' })
    // The expanded route waits for the party to cross the pass after dialogue.
    for (let i = 0; i < 1250 && !getWorldStoryEnding(state); i++) {
      state = advanceWorldSimulationSteps(state, plan, 1, opts)
    }
    expect(state.entities.find(e => e.id === hero.id)?.areaIds).toContain('xy-area-west-road')
    expect(getWorldStoryEnding(state)?.outcomeId).toBe(ridge ? 'xy-ending-root-extinguished' : 'xy-ending-united')
    expect(relay(state).haltedAtSeconds).toBeUndefined()
    return state
  }

  it('validates translated, height-gated areas and misses none of the tested route positions', () => {
    const issues = validateWorldScenario(live, {
      entityIds: world.entities.map(e => e.id), structureIds: plan.structures!.map(s => s.id),
    })
    expect(issues).toEqual([])
    for (const area of live.areas!.filter(a => a.id !== 'xy-pass-story-district')) {
      const key = area.id.replace('xy-pass-story-', 'xy-pass-')
      const p = mounted.routes.flat().find(p => p.id === key)!
      expect(area).toMatchObject({
        waypointY: p.y,
        shape: { minX: p.x + dx - 1, maxX: p.x + dx + 1, minZ: p.z + dz - 1, maxZ: p.z + dz + 1 },
      })
    }
  })

  it('does not accept a pre-fire walk into the fork, even with a manually hidden wall and the true fan', () => {
    const base = advanceWorldScenarios({
      ...world, paused: false,
      hiddenTargets: [...world.hiddenTargets, { id: wall.id, kind: 'structure' }],
      narrative: { ...world.narrative, cluesByEntityId: { [monk.id]: [clue(monk.id, 'xy-clue-true-fan')] } },
      entities: world.entities.map(e => e.id !== hero.id ? e : {
        ...e, transform: { ...e.transform, x: dx - 238, y: .4, z: dz - 1 },
      }),
    }, { plan, enableAi: false })
    const stepped = advanceWorldSimulationSteps(move(base, -246, .4, -1), plan, 50, opts)
    expect(stepped.events).toContainEqual(expect.objectContaining({ type: 'area-enter', actorId: hero.id, targetId: 'xy-pass-story-east-fork' }))
    expect(actions(stepped)).toEqual([])
    expect(relay(stepped).graphState?.nodeRunCounts['pass-meet']).toBeUndefined()
  })

  it.each([true, false])('walks the chosen route (ridge=%s) and restores actual arrival, evidence, and the original ending', ridge => {
    const canonical = finishFire(ridge)
    // Start this focused travel fixture on the last paved span of Stone
    // Market, not in the relay district. Walk the seam; no injected events.
    let state: WorldState = restore({
      ...canonical,
      entities: canonical.entities.map(e => e.id !== hero.id ? e : {
        ...e, activeCommand: undefined, commandQueue: [],
        transform: { ...e.transform, x: dx - 228, y: .4, z: dz - 1 },
      }),
    })
    expect(actions(state)).toEqual([])
    state = run(move(state, -234, .4, -1), s => actions(s).some(a => a.label === '支线 · 看岔路木牌'), 'walk the western Stone Market seam')
    state = walk(state, '支线 · 看岔路木牌', 'pass-meet')
    expect(state.narrative.stories.at(-1)?.body).toContain(ridge ? '石桥义仓的印' : '雨停了，两条路都能走')
    state = restore(state)
    expect(actions(state).map(a => a.label).sort()).toEqual(['走低路，先到东峡口', '走高路，登垭口看风灯'])

    const steps = ridge ? [
      ['走高路，登垭口看风灯', 'pass-choice'],
      ['沿脊往北读风灯', 'pass-read-wind'],
      ['从风灯回到垭口', 'pass-saddle-return'],
      ['沿脊到望崖石', 'pass-rim'],
      ['下石阶，到西坡合路', 'pass-high-down'],
    ] : [
      ['走低路，先到东峡口', 'pass-choice'],
      ['上峡桥看墩上的水痕', 'pass-read-water'],
      ['过窄桥，走到西峡口', 'pass-lower-cross'],
      ['沿西峡道回合路处', 'pass-low-return'],
    ]
    for (const [i, [label, id]] of steps.entries()) {
      state = walk(state, label, id)
      if (i === 1) {
        expect(actor(state).transform.y).toBeCloseTo(ridge ? 6.8 : 2.8)
        state = restore(state)
        const ids = state.narrative.cluesByEntityId[hero.id].map(c => c.id)
        expect(ids).toContain(ridge ? 'xy-clue-high-pass-wind' : 'xy-clue-high-pass-water')
        expect(ids).not.toContain(ridge ? 'xy-clue-high-pass-water' : 'xy-clue-high-pass-wind')
      }
    }
    expect(actor(state).transform.y).toBeCloseTo(.4)
    state = restore(walk(state, '到云门西路留一张实况', 'pass-deliver'))
    const result = relay(state)
    expect(result.outcomeId).toBe(ridge ? 'xy-high-pass-ridge-checked' : 'xy-high-pass-gorge-checked')
    expect(state.narrative.stories.at(-1)?.body).toContain(ridge ? '低路未查' : '高路未查')
    expect(state.narrative.cluesByEntityId[hero.id].filter(c => c.id === 'xy-clue-high-pass-relay')).toHaveLength(1)
    expect(getWorldStoryEnding(state)?.outcomeId).toBe(ridge ? 'xy-ending-root-extinguished' : 'xy-ending-united')
    expect(actions(state)).toEqual([])
    expect(state.teleportCue).toBeUndefined()
  }, 25_000)
})

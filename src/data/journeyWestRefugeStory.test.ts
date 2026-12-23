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
import { buildCanalDistrict } from './journeyWestCanalDistrict'
import { buildScriptorium } from './journeyWestScriptorium'
import { buildStoneMarket } from './journeyWestStoneMarket'
import { buildPilgrimMarket } from './journeyWestPilgrimMarket'
import { buildJourneyWestRefuge } from './journeyWestRefuge'
import { buildJourneyWestRefugeStory } from './journeyWestRefugeStory'
import { JOURNEY_WEST_ENTITY_IDS as E } from './worldScenarioJourneyWest'

describe('First Rain Refuge is a playable epilogue, not a second campaign ending', () => {
  const refuge = buildJourneyWestRefuge()
  const asset = createJourneyWestLongRoadScenario('zh-CN', {
    refuge: () => refuge, market: buildPilgrimMarket,
    canal: buildCanalDistrict, scriptorium: buildScriptorium, stoneMarket: buildStoneMarket,
  })
  const side = buildJourneyWestRefugeStory('zh-CN', placeLongRoadDistrict('refuge', refuge).anchors)
  const { world, plan } = startWorldScenario({
    ...asset, additionalScenarios: [...asset.additionalScenarios!, side],
  })!
  const live = world.scenarios.at(-1)!
  const hero = world.entities.find(e => e.autonomy.decisionKey === E.wukong)!
  const monk = world.entities.find(e => e.autonomy.decisionKey === E.tang)!
  const main = world.scenarios[0]
  const wall = plan.structures![asset.plan.structures!.findIndex(s => s.id === 'struct-fire-wall')]
  const dx = hero.transform.x - 40, dz = hero.transform.z + 24
  const opts = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false, suspendAutomaticControllers: true }
  const actions = (state: WorldState) => getWorldStoryActions(state, plan.structures).filter(a => a.scenarioId === live.id)
  const actor = (state: WorldState) => state.entities.find(e => e.id === hero.id)!
  const seq = (state: WorldState) => state.scenarios.find(s => s.id === live.id)!
  const order = (state: WorldState, command: Parameters<typeof issueWorldEntityCommand>[2]) => {
    const result = issueWorldEntityCommand(state, hero.id, command, () => true, 'replace')
    expect(result.ok).toBe(true)
    return result.world
  }
  const go = (state: WorldState, x: number, y: number, z: number) => order(state,
    { type: 'move', target: { kind: 'waypoint', id: `point:${dx + x},${y},${dz + z}` } })
  const walk = (state: WorldState, label: string, node: string) => {
    const action = actions(state).find(a => a.label === label)
    expect(action, label).toBeDefined()
    let current = order(state, action!.command)
    for (let i = 0; i < 400 && !seq(current).graphState?.nodeRunCounts[node]; i++) {
      current = advanceWorldSimulationSteps(current, plan, 1, opts)
    }
    expect(seq(current).graphState?.nodeRunCounts[node], `${label} ${JSON.stringify(actor(current).transform)} ${actor(current).navigation.status}`).toBe(1)
    return current
  }

  it('keeps imported gate and floor references exact', () => {
    expect(validateWorldScenario(live, {
      entityIds: world.entities.map(e => e.id), structureIds: plan.structures!.map(s => s.id),
    })).toEqual([])
    expect(live.areas?.find(a => a.id === 'xy-refuge-story-spring')).toMatchObject({
      shape: { minX: dx - 99.25, minZ: dz - 34.25, minY: 3.85, maxY: 4.15 },
      waypointY: 4,
    })
  })

  it('does not award the quest or offer any action when the player visits before the fire gate', () => {
    const state = advanceWorldScenarios({ ...world, paused: false, entities: world.entities.map(e =>
      e.id !== hero.id ? e : { ...e, transform: { ...e.transform, x: dx - 69, z: dz - 1 } }) }, { plan, enableAi: false })
    const walked = advanceWorldSimulationSteps(go(state, -74, .4, -1), plan, 30, opts)
    expect(walked.events).toContainEqual(expect.objectContaining({
      actorId: hero.id, type: 'area-enter', targetId: 'xy-refuge-story-eastern-fork',
    }))
    expect(actions(walked)).toHaveLength(0)
    expect(seq(walked).graphState?.nodeRunCounts['refuge-find']).toBeUndefined()
  })

  // Loading a manually edited world with only the fire wall hidden should
  // not impersonate completion of the true fan plot.
  it('does not confuse a manually hidden wall with having earned passage', () => {
    const hidden = [...world.hiddenTargets, { id: wall.id, kind: 'structure' as const }]
    const stopped = advanceWorldScenarios({ ...world, hiddenTargets: hidden }, { plan, enableAi: false })
    expect(actions(stopped)).toEqual([])
  })

  function afterFire(redeemed: boolean, expected: string) {
    // Seed only the last wait and its two prerequisites. Runtime must raise
    // the area entry, hide the actual wall and halt its original campaign.
    let state: WorldState = {
      ...world, paused: false,
      narrative: { ...world.narrative, cluesByEntityId: { [monk.id]: [{
        id: 'xy-clue-true-fan', holderId: monk.id, text: '真扇', confidence: 1, tags: [], kind: 'fact', learnedAtSeconds: 0,
      }] } },
      entities: world.entities.map(e => e.id !== hero.id ? e : {
        ...e, health: 100, transform: { ...e.transform, x: dx + 5, y: .4, z: dz },
      }),
      scenarios: world.scenarios.map(s => {
        if (s.id !== main.id && !s.graph.nodes.some(n => n.id === 'xy-s5-5')) return s
        const graphState = createScenarioGraphState(s.graph, 0)
        if (s.id === main.id) {
          graphState.tokens = [{ id: 'token-1', nodeId: 'xy-m12', status: 'waiting', activatedAtSeconds: 0 }]
        } else {
          graphState.tokens = []
          graphState.ended = true
          graphState.nodeRunCounts['xy-s5-5'] = 1
        }
        return { ...s, graphState, ...(redeemed && s.id !== main.id ? {
          outcomeId: 'xy-bull-redeemed', outcomeLocked: true,
        } : {}) }
      }),
    }
    if (redeemed) {
      for (const key of [E.tang, E.bajie, E.wujing, E.whiteHorse]) {
        const id = state.entities.find(e => e.autonomy.decisionKey === key)!.id
        state = joinWorldParty(state, id, hero.id)
      }
    }
    state = advanceWorldSimulationSteps(go(state, 0, .4, 0), plan, 30, opts)
    for (let i = 0; i < 6 && !getWorldStoryEnding(state); i++) {
      state = advanceWorldScenarioDialogue(state, main.id, { plan, enableAi: false })
    }
    expect(state.hiddenTargets).toContainEqual({ id: wall.id, kind: 'structure' })
    // The expanded route waits for the party to cross the pass after dialogue.
    for (let i = 0; i < 1250 && !getWorldStoryEnding(state); i++) {
      state = advanceWorldSimulationSteps(state, plan, 1, opts)
    }
    expect(state.entities.find(e => e.id === hero.id)?.areaIds).toContain('xy-area-west-road')
    expect(getWorldStoryEnding(state)?.outcomeId).toBe(expected)
    expect(state.scenarios.find(s => s.id !== main.id && s.campaignId === main.campaignId)?.haltedAtSeconds).toBeDefined()
    expect(seq(state).haltedAtSeconds).toBeUndefined()
    return state
  }

  it.each([
    ['沿田埂到泉眼汲水', 'water', 'water-left', 4, 30, true, 'xy-ending-root-extinguished'],
    ['到茶寮取一份热饭', 'meal', 'meal-left', .4, 15, false, 'xy-ending-united'],
  ])('walks to %s and preserves the main ending through reload', (label, port, outcome, y, heal, redeemed, expected) => {
    let state = afterFire(redeemed, expected)
    state = walk(state, '支线 · 到茶旗路口歇脚', 'refuge-find')
    state = parseStoredWorldState(JSON.parse(JSON.stringify(state)), plan.id)!
    expect(actions(state).map(a => a.label)).toEqual(['沿田埂到泉眼汲水', '到茶寮取一份热饭'])
    const beforeHeal = actor(state).health
    state = walk(state, label, 'refuge-choose')
    expect(actor(state).transform.y).toBeCloseTo(y)
    expect(state.narrative.cluesByEntityId[hero.id].map(c => c.id)).toEqual(['xy-clue-refuge-' + port])
    expect(actor(state).health).toBe(beforeHeal + heal)
    state = parseStoredWorldState(JSON.parse(JSON.stringify(state)), plan.id)!
    if (port === 'meal') state = walk(state, '带着热饭回茶旗路口', 'refuge-return-road')
    state = walk(state, '走到送行石，给后来人留一份', 'refuge-farewell-wait')
    expect(state.narrative.stories.at(-1)?.title).toBe(port === 'water' ? '甘霖驿 · 石下清泉' : '甘霖驿 · 叶包热饭')
    expect(seq(state).outcomeId).toBe('xy-refuge-' + outcome)
    expect(getWorldStoryEnding(state)?.outcomeId).toBe(expected)
    expect(actions(state)).toEqual([])
    expect(state.teleportCue).toBeUndefined()
  }, 25_000)
})

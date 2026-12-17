import { describe, expect, it } from 'vitest'
import { issueWorldEntityCommand, parseStoredWorldState } from '../lib/worldEntity'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { validateWorldScenario } from '../lib/worldScenarioValidation'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getWorldStoryActions, getWorldStoryEnding } from '../lib/worldStoryActions'
import type { WorldState } from '../types/world'
import { buildJourneyWestCanalStory } from './journeyWestCanalStory'
import { createJourneyWestLongRoadScenario, placeLongRoadDistrict } from './journeyWestLongRoad'
import { buildCanalDistrict } from './journeyWestCanalDistrict'
import { buildPilgrimMarket } from './journeyWestPilgrimMarket'

describe('Canal story on the connected, imported district', () => {
  const market = buildPilgrimMarket()
  const canal = buildCanalDistrict()
  const mounted = placeLongRoadDistrict('canal', canal)
  const story = buildJourneyWestCanalStory('zh-CN', mounted.anchors)
  const asset = createJourneyWestLongRoadScenario('zh-CN', { market: () => market, canal: () => canal })
  const { world, plan } = startWorldScenario({ ...asset, additionalScenarios: [...asset.additionalScenarios!, story] })!
  const options = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false }
  const initial = advanceWorldScenarios({ ...world, paused: false }, { plan, enableAi: false })
  const live = initial.scenarios.at(-1)!
  const hero = initial.entities.find(e => e.controller === 'player')!
  const dx = hero.transform.x - 40, dz = hero.transform.z + 24
  const actions = (state: WorldState) => getWorldStoryActions(state, plan.structures).filter(a => a.scenarioId === live.id)
  const seed = (clueId?: string): WorldState => advanceWorldSimulationSteps({
    ...initial,
    entities: initial.entities.map(e => e.id === hero.id
      ? { ...e, transform: { ...e.transform, x: dx + 172, z: dz + 10 } } : e),
    narrative: { ...initial.narrative, cluesByEntityId: clueId ? {
      [hero.id]: [{ id: clueId, holderId: hero.id, text: 'Previously learned', kind: 'fact', confidence: 1, tags: [], learnedAtSeconds: 0 }],
    } : {} },
  }, plan, 1, options)
  function walk(state: WorldState, label: string, finished: (next: WorldState) => boolean) {
    const action = actions(state).find(item => item.label === label)
    expect(action, label).toBeDefined()
    const move = issueWorldEntityCommand(state, hero.id, action!.command, () => true, 'replace')
    expect(move.ok).toBe(true)
    state = move.world
    const didRun = () => finished(state)
    for (let i = 0; i < 260 && !didRun(); i++) state = advanceWorldSimulationSteps(state, plan, 1, options)
    expect(didRun(), label).toBe(true)
    return state
  }

  it('stays hidden off site and requires the bridge deck, not the space below it', () => {
    expect(actions(initial)).toEqual([])
    expect(validateWorldScenario(live, { entityIds: [hero.id], structureIds: [] })).toEqual([])
    expect(live.areas?.find(a => a.id === 'xy-canal-story-bridge')).toMatchObject({
      shape: { minX: dx + 171, maxX: dx + 173, minZ: dz + 25, maxZ: dz + 27 }, waypointY: 1.6,
    })
  })

  it.each([
    [undefined, '渡口放水'],
    ['xy-clue-bell-listen', '第三响果然'],
    ['xy-clue-bell-inspect', '也打着那个红结'],
  ])('connects the market clue to the board (%s) without gating the route', (clue, passage) => {
    const after = walk(seed(clue), '支线 · 看北岸水牌', next => actions(next).some(a => a.label === '从桥面读水尺'))
    expect(after.narrative.stories.at(-1)?.body).toContain(passage)
    expect(actions(after).map(a => a.label)).toEqual(['从桥面读水尺'])
  }, 15_000)

  it('walks to an elevated gauge, saves the reading and finishes without a campaign ending', () => {
    let state = walk(seed(), '支线 · 看北岸水牌', next => actions(next).some(a => a.label === '从桥面读水尺'))
    state = walk(state, '从桥面读水尺', next => actions(next).some(a => a.label === '沿廊桥下到南岸'))
    expect(state.entities.find(e => e.id === hero.id)?.transform.y).toBeCloseTo(1.6)
    expect(state.narrative.cluesByEntityId[hero.id].map(c => c.id)).toEqual(['xy-clue-canal-gauge'])
    state = parseStoredWorldState(JSON.parse(JSON.stringify(state)), plan.id)!
    state = walk(state, '沿廊桥下到南岸', next => actions(next).some(a => a.label === '过桥，把水情报给义灶'))
    state = walk(state, '过桥，把水情报给义灶', next => next.scenarios.at(-1)?.outcomeId === 'xy-canal-relief-ready')
    expect(state.narrative.stories.at(-1)?.title).toBe('通济渠 · 把桶挪高一阶')
    expect(state.scenarios.at(-1)?.outcomeId).toBe('xy-canal-relief-ready')
    expect(getWorldStoryEnding(state)).toBeUndefined()
    expect(state.teleportCue).toBeUndefined()
  }, 15_000)
})

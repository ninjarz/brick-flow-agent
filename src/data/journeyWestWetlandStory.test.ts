import { describe, expect, it } from 'vitest'
import { issueWorldEntityCommand, parseStoredWorldState } from '../lib/worldEntity'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getWorldStoryActions, getWorldStoryEnding } from '../lib/worldStoryActions'
import type { WorldState } from '../types/world'
import { buildCanalDistrict } from './journeyWestCanalDistrict'
import { createJourneyWestLongRoadScenario, placeLongRoadDistrict } from './journeyWestLongRoad'
import { buildPilgrimMarket } from './journeyWestPilgrimMarket'
import { buildPilgrimageWetland } from './journeyWestPilgrimageWetland'
import { buildJourneyWestWetlandStory } from './journeyWestWetlandStory'

describe('Wetland story while walking the connected raised decks', () => {
  const wetland = buildPilgrimageWetland()
  const mounted = placeLongRoadDistrict('pilgrimageWetland', wetland)
  const side = buildJourneyWestWetlandStory('zh-CN', mounted.anchors)
  const asset = createJourneyWestLongRoadScenario('zh-CN', {
    market: buildPilgrimMarket, canal: buildCanalDistrict, pilgrimageWetland: () => wetland,
  })
  const { world, plan } = startWorldScenario({ ...asset, additionalScenarios: [...asset.additionalScenarios!, side] })!
  const hero = world.entities.find(e => e.controller === 'player')!
  const live = world.scenarios.at(-1)!
  const dx = hero.transform.x - 40, dz = hero.transform.z + 24
  const options = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false, suspendAutomaticControllers: true }
  const init = advanceWorldScenarios({ ...world, paused: false }, { plan, enableAi: false })
  const actions = (state: WorldState) => getWorldStoryActions(state, plan.structures).filter(action => action.scenarioId === live.id)
  const seed = (hasReading: boolean) => advanceWorldSimulationSteps({
    ...init,
    entities: init.entities.map(e => e.id === hero.id
      ? { ...e, transform: { ...e.transform, x: dx + 172, y: .4, z: dz + 52 } } : e),
    narrative: { ...init.narrative, cluesByEntityId: hasReading ? {
      [hero.id]: [{ id: 'xy-clue-canal-gauge', holderId: hero.id, text: '第二道水线', kind: 'fact', confidence: 1, tags: [], learnedAtSeconds: 0 }],
    } : {} },
  }, plan, 1, options)
  function walk(state: WorldState, label: string, complete: (s: WorldState) => boolean) {
    const action = actions(state).find(a => a.label === label)
    expect(action, label).toBeDefined()
    const result = issueWorldEntityCommand(state, hero.id, action!.command, () => true, 'replace')
    expect(result.ok).toBe(true)
    state = result.world
    for (let i = 0; i < 340 && !complete(state); i++) state = advanceWorldSimulationSteps(state, plan, 1, options)
    expect(complete(state), label).toBe(true)
    return state
  }

  it('does not insert a Wetland action on the original starting action bar', () => {
    expect(actions(init)).toEqual([])
  })

  it.each([
    [['西行到栈道柳荫', '从柳荫沿西栈道查水痕'], 'marks', true, '上游水尺已过第二道'],
    [['沿高埂转到东岸', '沿东岸高埂走到棚角', '沿东埂到棚下补路签'], 'shelter', false, '北埂的木牌上画着两条路'],
  ] as const)('walks every raised turn and saves the %s branch', (labels, key, knowsLevel, passage) => {
    const ready = (label: string) => (state: WorldState) => actions(state).some(a => a.label === label)
    let state = walk(seed(knowsLevel), '支线 · 登高埂看指路木牌', ready(labels[0]))
    expect(state.narrative.stories.at(-1)?.body).toContain(passage)
    for (let i = 0; i < labels.length; i++) {
      state = walk(state, labels[i], i + 1 < labels.length
        ? ready(labels[i + 1]) : s => s.scenarios.at(-1)?.outcomeId === 'xy-wetland-' + key)
      expect(state.entities.find(e => e.id === hero.id)?.transform.y).toBeCloseTo(2)
      if (i === 0) state = parseStoredWorldState(JSON.parse(JSON.stringify(state)), plan.id)!
    }
    expect(state.narrative.cluesByEntityId[hero.id].some(c => c.id === 'xy-clue-wetland-' + key)).toBe(true)
    expect(getWorldStoryEnding(state)).toBeUndefined()
    expect(state.teleportCue).toBeUndefined()
  }, 20_000)
})

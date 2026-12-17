import { describe, expect, it } from 'vitest'
import { issueWorldEntityCommand, parseStoredWorldState } from '../lib/worldEntity'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getWorldStoryActions, getWorldStoryEnding } from '../lib/worldStoryActions'
import type { WorldState } from '../types/world'
import { createJourneyWestLongRoadScenario, placeLongRoadDistrict } from './journeyWestLongRoad'
import { buildPilgrimMarket } from './journeyWestPilgrimMarket'
import { buildScriptorium } from './journeyWestScriptorium'
import { buildJourneyWestScriptoriumStory } from './journeyWestScriptoriumStory'

describe('Two authored reading routes in the connected Scriptorium', () => {
  const district = buildScriptorium()
  const side = buildJourneyWestScriptoriumStory('zh-CN', placeLongRoadDistrict('scriptorium', district).anchors)
  const asset = createJourneyWestLongRoadScenario('zh-CN', { market: buildPilgrimMarket, scriptorium: () => district })
  const { world, plan } = startWorldScenario({
    ...asset, additionalScenarios: [...asset.additionalScenarios!, side],
  })!
  const hero = world.entities.find(e => e.controller === 'player')!
  const live = world.scenarios.at(-1)!
  const dx = hero.transform.x - 40, dz = hero.transform.z + 24
  const options = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false, suspendAutomaticControllers: true }
  const initial = advanceWorldScenarios({ ...world, paused: false }, { plan, enableAi: false })
  const get = (state: WorldState) => getWorldStoryActions(state, plan.structures).filter(a => a.scenarioId === live.id)
  const walk = (state: WorldState, text: string, finished: (s: WorldState) => boolean) => {
    const a = get(state).find(action => action.label === text)
    expect(a, text).toBeDefined()
    const issue = issueWorldEntityCommand(state, hero.id, a!.command, () => true, 'replace')
    expect(issue.ok).toBe(true)
    state = issue.world
    for (let i = 0; i < 260 && !finished(state); i++) state = advanceWorldSimulationSteps(state, plan, 1, options)
    expect(finished(state), text).toBe(true)
    return state
  }
  const nextCue = (text: string) => (state: WorldState) => get(state).some(a => a.label === text)

  it('leaves the original action bar unchanged away from the archive', () => {
    expect(get(initial)).toEqual([])
  })

  it.each([
    ['去经楼阶口，查旧路图', '到书案核对路图', 'archive', 2.4],
    ['从西廊去印坊，补半页', '到印坊补印缺角', 'print', .8],
  ] as const)('walks each landing, reloads its choice, and completes %s', (branch, action, key, y) => {
    let state = advanceWorldSimulationSteps({
      ...initial, entities: initial.entities.map(e => e.id === hero.id
        ? { ...e, transform: { ...e.transform, x: dx + 172, y: .4, z: dz - 53 } } : e),
    }, plan, 1, options)
    state = walk(state, '支线 · 到经院台阶前', nextCue('上洗墨庭看残页'))
    state = walk(state, '上洗墨庭看残页', nextCue(branch))
    state = parseStoredWorldState(JSON.parse(JSON.stringify(state)), plan.id)!
    state = walk(state, branch, nextCue(action))
    state = walk(state, action, next => next.scenarios.at(-1)?.outcomeId === 'xy-script-' + key)
    expect(state.entities.find(e => e.id === hero.id)?.transform.y).toBeCloseTo(y)
    expect(state.narrative.cluesByEntityId[hero.id].map(clue => clue.id)).toEqual(['xy-clue-script-' + key])
    expect(getWorldStoryEnding(state)).toBeUndefined()
    expect(state.teleportCue).toBeUndefined()
  }, 20_000)
})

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
import { buildReedFerry } from './journeyWestReedFerry'
import { buildJourneyWestReedFerryStory } from './journeyWestReedFerryStory'

describe('Reed Ferry real crossing through both channels', () => {
  const reed = buildReedFerry()
  const side = buildJourneyWestReedFerryStory('zh-CN', placeLongRoadDistrict('reedFerry', reed).anchors)
  const asset = createJourneyWestLongRoadScenario('zh-CN', {
    market: buildPilgrimMarket, canal: buildCanalDistrict, pilgrimageWetland: buildPilgrimageWetland, reedFerry: () => reed,
  })
  const { world, plan } = startWorldScenario({ ...asset, additionalScenarios: [...asset.additionalScenarios!, side] })!
  const hero = world.entities.find(e => e.controller === 'player')!
  const live = world.scenarios.at(-1)!
  const dx = hero.transform.x - 40, dz = hero.transform.z + 24
  const options = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false, suspendAutomaticControllers: true }
  const init = advanceWorldScenarios({ ...world, paused: false }, { plan, enableAi: false })
  const actions = (state: WorldState) => getWorldStoryActions(state, plan.structures).filter(a => a.scenarioId === live.id)
  it('keeps the cargo slips off the original action bar from outside the ferry', () => {
    expect(actions(init)).toEqual([])
  })
  it.each([['到鱼栈核对鱼篓', 'fish'], ['到签筹房核对木签', 'tally']] as const)(
    'carries the %s receipt across both bridges, saving on the island',
    (choice, key) => {
      const labels = [
        '支线 · 看验货路口的空签', choice, '回验货路口', '上鱼梁渡桥',
        '下桥到柳湾中洲', '上双桩桥', '到南埠把签送还',
      ]
      let state = advanceWorldSimulationSteps({
        ...init, entities: init.entities.map(e => e.id === hero.id
          ? { ...e, transform: { ...e.transform, x: dx + 172, y: .4, z: dz + 114 } } : e),
      }, plan, 1, options)
      for (const [i, label] of labels.entries()) {
        const action = actions(state).find(a => a.label === label)
        expect(action, label).toBeDefined()
        const move = issueWorldEntityCommand(state, hero.id, action!.command, () => true, 'replace')
        expect(move.ok).toBe(true)
        state = move.world
        const finished = () => i + 1 === labels.length ? state.scenarios.at(-1)?.outcomeId === 'xy-reed-ferry-accounted'
          : actions(state).some(a => a.label === labels[i + 1])
        for (let n = 0; n < 400 && !finished(); n++) state = advanceWorldSimulationSteps(state, plan, 1, options)
        expect(finished(), label).toBe(true)
        if (i === 3 || i === 5) expect(state.entities.find(e => e.id === hero.id)?.transform.y).toBeCloseTo(2.4)
        if (i === 4) state = parseStoredWorldState(JSON.parse(JSON.stringify(state)), plan.id)!
      }
      expect(state.narrative.cluesByEntityId[hero.id].some(c => c.id === 'xy-clue-reed-' + key)).toBe(true)
      expect(state.narrative.stories.at(-1)?.title).toBe('芦浜渡 · 两桥之后')
      expect(getWorldStoryEnding(state)).toBeUndefined()
      expect(state.teleportCue).toBeUndefined()
    }, 25_000,
  )
})

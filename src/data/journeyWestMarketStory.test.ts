import { describe, expect, it } from 'vitest'
import { issueWorldEntityCommand, parseStoredWorldState } from '../lib/worldEntity'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { validateWorldScenario } from '../lib/worldScenarioValidation'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getWorldStoryActions, getWorldStoryEnding } from '../lib/worldStoryActions'
import { createJourneyWestLongRoadScenario, placeLongRoadDistrict } from './journeyWestLongRoad'
import { buildJourneyWestMarketStory } from './journeyWestMarketStory'
import { buildPilgrimMarket } from './journeyWestPilgrimMarket'

describe('Bell Market: optional clue on either side of the high street', () => {
  const asset = createJourneyWestLongRoadScenario('zh-CN', { market: buildPilgrimMarket })
  const { anchors } = placeLongRoadDistrict('market', buildPilgrimMarket())
  const side = buildJourneyWestMarketStory('zh-CN', anchors)
  const { world, plan } = startWorldScenario({
    ...asset, additionalScenarios: [...asset.additionalScenarios!, side],
  })!
  const options = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false }
  const initial = advanceWorldScenarios({ ...world, paused: false }, { plan, enableAi: false })
  const live = initial.scenarios.at(-1)!
  const hero = initial.entities.find(e => e.controller === 'player')!
  const dx = hero.transform.x - 40, dz = hero.transform.z + 24

  it('stays off the original action bar and survives reference remapping', () => {
    expect(validateWorldScenario(live, { entityIds: [hero.id], structureIds: [] })).toEqual([])
    expect(getWorldStoryActions(initial, plan.structures).map(a => a.label)).toEqual(['古寺启程'])
    expect(live.areas?.find(a => a.id === 'xy-market-bell')).toMatchObject({
      shape: { x: dx + 182, z: dz - 40 }, waypointY: 2,
    })
  })

  it.each([['登台听钟', 'listen'], ['去井边辨绳结', 'inspect']])(
    'walks from the west street, resumes at the fork and resolves only %s',
    (label, port) => {
      // Start on the high street near the notice. No scripted arrival events.
      let state = {
        ...initial, entities: initial.entities.map(e => e.id === hero.id
          ? { ...hero, transform: { ...hero.transform, x: dx + 164, z: dz - 24 } } : e),
      }
      const tick = () => { state = advanceWorldSimulationSteps(state, plan, 1, options) }
      const choices = () => getWorldStoryActions(state, plan.structures).filter(a => a.scenarioId === live.id)
      const walk = (text: string) => {
        const action = choices().find(a => a.label === text)!
        expect(action, text).toBeDefined()
        const issued = issueWorldEntityCommand(state, hero.id, action.command, () => true, 'replace')
        expect(issued.ok).toBe(true)
        state = issued.world
        const talking = () => state.scenarios.at(-1)?.graphState?.tokens.some(t => t.status === 'dialogue')
        for (let i = 0; i < 240 && !talking(); i++) tick()
        expect(talking(), text).toBe(true)
        state = advanceWorldScenarioDialogue(state, live.id, { plan, enableAi: false })
        tick()
      }
      tick()
      walk('支线 · 看十字街残榜')
      state = parseStoredWorldState(JSON.parse(JSON.stringify(state)), plan.id)!
      expect(choices().map(a => a.label)).toEqual(['登台听钟', '去井边辨绳结'])
      walk(label)
      expect(state.entities.find(e => e.id === hero.id)?.transform.y).toBeCloseTo(port === 'listen' ? 2 : .4)
      expect(state.narrative.cluesByEntityId[hero.id].map(c => c.id)).toEqual(['xy-clue-bell-' + port])
      expect(state.scenarios.at(-1)?.outcomeId).toBe('xy-bell-' + port)
      expect(getWorldStoryEnding(state)).toBeUndefined()
      expect(choices()).toEqual([])
      expect(state.teleportCue).toBeUndefined()
    }, 15_000,
  )
})

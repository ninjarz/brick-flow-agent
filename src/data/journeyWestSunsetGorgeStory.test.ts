import { describe, expect, it } from 'vitest'
import { issueWorldEntityCommand, parseStoredWorldState } from '../lib/worldEntity'
import { createScenarioGraphState } from '../lib/worldScenarioGraph'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getWorldStoryActions } from '../lib/worldStoryActions'
import type { WorldState } from '../types/world'
import { buildHighPass } from './journeyWestHighPass'
import { createJourneyWestLongRoadScenario, placeLongRoadDistrict } from './journeyWestLongRoad'
import { buildJourneyWestRefuge } from './journeyWestRefuge'
import { buildStoneMarket } from './journeyWestStoneMarket'
import { buildSunsetGorge } from './journeyWestSunsetGorge'
import { buildJourneyWestSunsetGorgeStory } from './journeyWestSunsetGorgeStory'
import { JOURNEY_WEST_ENTITY_IDS as E } from './worldScenarioJourneyWest'

describe('Sunset Gorge signal from the walked gorge route', () => {
  const gorge = buildSunsetGorge()
  const mounted = placeLongRoadDistrict('sunsetGorge', gorge)
  const side = buildJourneyWestSunsetGorgeStory('zh-CN', mounted.anchors)
  const asset = createJourneyWestLongRoadScenario('zh-CN', {
    refuge: buildJourneyWestRefuge, stoneMarket: buildStoneMarket, highPass: buildHighPass, sunsetGorge: () => gorge,
  })
  const { world, plan } = startWorldScenario({ ...asset, additionalScenarios: [...asset.additionalScenarios!, side] })!
  const hero = world.entities.find(e => e.autonomy.decisionKey === E.wukong)!
  const monk = world.entities.find(e => e.autonomy.decisionKey === E.tang)!
  const wall = plan.structures![asset.plan.structures!.findIndex(s => s.id === 'struct-fire-wall')]
  const live = world.scenarios.at(-1)!
  const dx = hero.transform.x - 40, dz = hero.transform.z + 24
  const options = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false, suspendAutomaticControllers: true }
  const available = (state: WorldState) => getWorldStoryActions(state, plan.structures).filter(a => a.scenarioId === live.id)
  function initialise(afterFire: boolean, knownRelay: boolean) {
    return advanceWorldSimulationSteps(advanceWorldScenarios({
      ...world, paused: false,
      hiddenTargets: [...world.hiddenTargets, { id: wall.id, kind: 'structure' }],
      entities: world.entities.map(e => e.id === hero.id
        ? { ...e, transform: { ...e.transform, x: dx - 331, y: .4, z: dz - 1 } } : e),
      narrative: { ...world.narrative, cluesByEntityId: {
        [monk.id]: [{ id: 'xy-clue-true-fan', holderId: monk.id, text: '真扇', kind: 'fact', confidence: 1, tags: [], learnedAtSeconds: 0 }],
        ...(knownRelay ? { [hero.id]: [{
          id: 'xy-clue-high-pass-relay', holderId: hero.id, text: '路信', kind: 'fact' as const, confidence: 1, tags: [], learnedAtSeconds: 0,
        }] } : {}),
      } },
      scenarios: world.scenarios.map((s, i) => {
        if (i || !afterFire) return s
        const graphState = createScenarioGraphState(s.graph, 0)
        graphState.tokens = []
        graphState.ended = true
        graphState.nodeRunCounts['xy-m12-hide-fire'] = 1
        return { ...s, graphState }
      }),
    }, { plan, enableAi: false }), plan, 2, options)
  }
  it('does not arm the route just because an edited save hides the wall', () => {
    expect(available(initialise(false, false))).toEqual([])
  })

  it.each([
    ['过渡到望星阶下', '登台辨星，记下西路方向', 'stars', 5.2, true, '高岭留下的路信'],
    ['折回茶棚岔口查雨信', '走到亭中看候雨记号', 'weather', .8, false, '旧木牌给行旅'],
  ] as const)('walks %s and keeps the reading after reload', (fork, action, key, y, knownRelay, passage) => {
    const labels = ['支线 · 到茶棚岔口', '循溪到落霞石渡', fork, action]
    let state = initialise(true, knownRelay)
    for (const [i, label] of labels.entries()) {
      const command = available(state).find(a => a.label === label)?.command
      expect(command, label).toBeDefined()
      const move = issueWorldEntityCommand(state, hero.id, command!, () => true, 'replace')
      expect(move.ok).toBe(true)
      state = move.world
      const ready = () => i === labels.length - 1 ? state.scenarios.at(-1)?.outcomeId === 'xy-sunset-' + key
        : available(state).some(a => a.label === labels[i + 1])
      for (let n = 0; n < 480 && !ready(); n++) state = advanceWorldSimulationSteps(state, plan, 1, options)
      expect(ready(), label).toBe(true)
      if (i === 1) {
        expect(state.narrative.stories.at(-1)?.body).toContain(passage)
        state = parseStoredWorldState(JSON.parse(JSON.stringify(state)), plan.id)!
      }
    }
    expect(state.entities.find(e => e.id === hero.id)?.transform.y).toBeCloseTo(y)
    expect(state.narrative.cluesByEntityId[hero.id].some(clue => clue.id === 'xy-clue-sunset-' + key)).toBe(true)
    expect(state.teleportCue).toBeUndefined()
  }, 25_000)
})

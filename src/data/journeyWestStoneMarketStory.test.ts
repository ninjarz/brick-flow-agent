import { describe, expect, it } from 'vitest'
import { issueWorldEntityCommand, parseStoredWorldState } from '../lib/worldEntity'
import { createScenarioGraphState } from '../lib/worldScenarioGraph'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getWorldStoryActions } from '../lib/worldStoryActions'
import type { WorldState } from '../types/world'
import { createJourneyWestLongRoadScenario, placeLongRoadDistrict } from './journeyWestLongRoad'
import { buildJourneyWestRefuge } from './journeyWestRefuge'
import { buildStoneMarket } from './journeyWestStoneMarket'
import { buildJourneyWestStoneMarketStory } from './journeyWestStoneMarketStory'
import { JOURNEY_WEST_ENTITY_IDS as E } from './worldScenarioJourneyWest'

describe('Stone Market ledger walk on the West Road', () => {
  const stone = buildStoneMarket()
  const side = buildJourneyWestStoneMarketStory('zh-CN', placeLongRoadDistrict('stoneMarket', stone).anchors)
  const asset = createJourneyWestLongRoadScenario('zh-CN', { refuge: buildJourneyWestRefuge, stoneMarket: () => stone })
  const { world, plan } = startWorldScenario({
    ...asset, additionalScenarios: [...asset.additionalScenarios!, side],
  })!
  const hero = world.entities.find(e => e.autonomy.decisionKey === E.wukong)!
  const monk = world.entities.find(e => e.autonomy.decisionKey === E.tang)!
  const wall = plan.structures![asset.plan.structures!.findIndex(s => s.id === 'struct-fire-wall')]
  const live = world.scenarios.at(-1)!
  const dx = hero.transform.x - 40, dz = hero.transform.z + 24
  const options = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false, suspendAutomaticControllers: true }
  const actions = (state: WorldState) => getWorldStoryActions(state, plan.structures).filter(a => a.scenarioId === live.id)
  const base: WorldState = {
    ...world, paused: false,
    entities: world.entities.map(e => e.id === hero.id
      ? { ...e, transform: { ...e.transform, x: dx - 148, y: .4, z: dz - 1 } } : e),
    hiddenTargets: [...world.hiddenTargets, { id: wall.id, kind: 'structure' }],
  }
  const seed = (completed: boolean, paper: boolean, x = -148, z = -1) => advanceWorldSimulationSteps(advanceWorldScenarios({
    ...base,
    entities: base.entities.map(e => e.id === hero.id ? { ...e, transform: { ...e.transform, x: dx + x, z: dz + z } } : e),
    narrative: { ...world.narrative, cluesByEntityId: {
      [monk.id]: [{ id: 'xy-clue-true-fan', holderId: monk.id, text: '真扇', kind: 'fact', confidence: 1, tags: [], learnedAtSeconds: 0 }],
      ...(paper ? { [hero.id]: [{ id: 'xy-clue-script-print', holderId: hero.id, text: '路引', kind: 'fact' as const, confidence: 1, tags: [], learnedAtSeconds: 0 }] } : {}),
    } },
    scenarios: world.scenarios.map((s, i) => {
      if (i !== 0 || !completed) return s
      const graphState = createScenarioGraphState(s.graph, 0)
      graphState.tokens = []
      graphState.ended = true
      graphState.nodeRunCounts['xy-m12-hide-fire'] = 1
      return { ...s, graphState }
    }),
  }, { plan, enableAi: false }), plan, 3, options)
  const labels = [
    '支线 · 到东岸看石市告示', '到石秤棚查旧砣', '循原路回东岸桥头',
    '走上石桥查看赈粮车板', '下石桥，到西岸缓坡', '穿过西岸到集市路口',
    '到公示簿核对净粮', '回到集市路口', '从西门值房继续上路',
  ]

  it('does not unlock from a manually hidden fire wall and the fan alone', () => {
    expect(actions(seed(false, false))).toEqual([])
  })

  it('ushers from the marked seam, not a neighbouring field or the pre-fire route', () => {
    expect(actions(seed(false, false, -143))).toEqual([])
    expect(actions(seed(true, false, -143, 6))).toEqual([])
    expect(actions(seed(true, false, -143)).map(a => a.command)).toEqual([{
      type: 'move', target: { kind: 'waypoint', id: `point:${dx - 158},0.4,${dz - 1}` },
    }])
  })

  it('never offers a walk to the unpaved market centre from outside the district', () => {
    const completed = seed(true, false)
    const side = completed.scenarios.at(-1)!
    const reset = advanceWorldSimulationSteps({
      ...completed,
      entities: completed.entities.map(e => e.id === hero.id
        ? { ...e, transform: { ...e.transform, x: dx + 10, z: dz } } : e),
      scenarios: completed.scenarios.map(s => s.id === side.id
        ? { ...s, graphState: createScenarioGraphState(s.graph, completed.elapsedSeconds) } : s),
    }, plan, 2, options)
    expect(actions(reset)).toEqual([])
  })

  it.each([false, true])('crosses at the actual deck height, survives reload, and resolves the ledger with prior slip=%s', paper => {
    let state = seed(true, paper)
    for (const [i, label] of labels.entries()) {
      const command = actions(state).find(a => a.label === label)?.command
      expect(command, label).toBeDefined()
      const issue = issueWorldEntityCommand(state, hero.id, command!, () => true, 'replace')
      expect(issue.ok).toBe(true)
      state = issue.world
      const ready = () => i === labels.length - 1 ? state.scenarios.at(-1)?.outcomeId === 'xy-stone-ledger-corrected'
        : actions(state).some(a => a.label === labels[i + 1])
      for (let n = 0; n < 480 && !ready(); n++) state = advanceWorldSimulationSteps(state, plan, 1, options)
      expect(ready(), label).toBe(true)
      if (i === 3) {
        expect(state.entities.find(e => e.id === hero.id)?.transform.y).toBeCloseTo(4)
        state = parseStoredWorldState(JSON.parse(JSON.stringify(state)), plan.id)!
      }
    }
    expect(state.narrative.stories.at(-1)?.body).toContain(paper ? '路引让悟空' : '东岸旧砣')
    expect(actions(state)).toEqual([])
    expect(state.teleportCue).toBeUndefined()
  }, 25_000)
})

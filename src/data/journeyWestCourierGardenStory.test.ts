import { describe, expect, it } from 'vitest'
import { issueWorldEntityCommand, parseStoredWorldState } from '../lib/worldEntity'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { validateWorldScenario } from '../lib/worldScenarioValidation'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getWorldStoryActions, getWorldStoryEnding } from '../lib/worldStoryActions'
import { buildCourierGarden } from './journeyWestCourierGarden'
import { buildJourneyWestCourierGardenStory } from './journeyWestCourierGardenStory'
import { createJourneyWestLongRoadScenario, placeLongRoadDistrict } from './journeyWestLongRoad'
import { buildPilgrimMarket } from './journeyWestPilgrimMarket'

describe('Courier Garden side story on the built walking network', () => {
  const district = buildCourierGarden()
  const anchors = placeLongRoadDistrict('courierGarden', district).anchors
  const side = buildJourneyWestCourierGardenStory('zh-CN', anchors)
  const asset = createJourneyWestLongRoadScenario('zh-CN', { market: buildPilgrimMarket, courierGarden: () => district })
  const { world, plan } = startWorldScenario({ ...asset, additionalScenarios: [...asset.additionalScenarios!, side] })!
  const options = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false }
  const initial = advanceWorldScenarios({ ...world, paused: false }, { plan, enableAi: false })
  const live = initial.scenarios.at(-1)!
  const hero = initial.entities.find(e => e.controller === 'player')!
  const dx = plan.bricks[0].pose.xStud - asset.plan.bricks[0].pose.xStud
  const dz = plan.bricks[0].pose.zStud - asset.plan.bricks[0].pose.zStud

  it('keeps Courier Garden actions out of the original scene and validates remapped stage height', () => {
    expect(validateWorldScenario(live, { entityIds: [hero.id], structureIds: [] })).toEqual([])
    expect(getWorldStoryActions(initial, plan.structures).filter(a => a.scenarioId === live.id)).toEqual([])
    expect(live.areas?.find(a => a.id === 'xy-courier-story-stage')).toMatchObject({
      shape: { minY: 1.84, maxY: 2.16 }, waypointY: 2,
    })
  })

  it.each([
    ['dispatch', '到扎货场取送山帖', '把送山帖送到荫席', .4, false],
    ['tea', '到听书席等茶', '循台阶上台喝茶', 2, true],
  ] as const)('walks from the market, reloads, then completes only %s', (outcome, route, finalStep, y, known) => {
    const clue = {
      id: 'xy-clue-script-print', holderId: hero.id, learnedAtSeconds: 0,
      text: 'The scriptorium prints the route seal.', kind: 'fact' as const, confidence: 1, tags: ['xy-script'],
    }
    let state = {
      ...initial, entities: initial.entities.map(e => e.id === hero.id
        ? { ...hero, transform: { ...hero.transform, x: dx + 207, y: .4, z: dz - 24 } } : e),
      narrative: known ? { ...initial.narrative, cluesByEntityId: { ...initial.narrative.cluesByEntityId, [hero.id]: [clue] } } : initial.narrative,
    }
    const tick = () => { state = advanceWorldSimulationSteps(state, plan, 1, options) }
    const choices = () => getWorldStoryActions(state, plan.structures).filter(a => a.scenarioId === live.id)
    const walk = (text: string, until: () => boolean, to?: { x: number; y: number; z: number }) => {
      const command = to ? { type: 'move' as const, target: { kind: 'waypoint' as const, id: 'point:' + [to.x, to.y, to.z].join(',') } }
        : choices().find(a => a.label === text)?.command
      expect(command, text).toBeDefined()
      const issued = issueWorldEntityCommand(state, hero.id, command!, () => true, 'replace')
      expect(issued.ok, text).toBe(true)
      state = issued.world
      for (let i = 0; i < 420 && !until(); i++) tick()
      expect(until(), text + JSON.stringify(state.entities.find(e => e.id === hero.id)?.navigation)).toBe(true)
      expect(state.teleportCue).toBeUndefined()
    }
    const read = '支线 · 看客馆路牌'
    tick()
    expect(choices()).toEqual([])
    walk('enter from the market', () => choices().some(a => a.label === read), { x: dx + 221, y: .4, z: dz - 24 })
    walk(read, () => choices().some(a => a.label === route))
    expect(state.narrative.stories.some(s => s.body.includes(known ? '抄经院的旧印' : '山讯两记'))).toBe(true)
    state = parseStoredWorldState(JSON.parse(JSON.stringify(state)), plan.id)!
    expect(choices().map(a => a.label)).toEqual(['到扎货场取送山帖', '到听书席等茶'])
    walk(route, () => choices().some(a => a.label === finalStep))
    state = parseStoredWorldState(JSON.parse(JSON.stringify(state)), plan.id)!
    walk(finalStep, () => state.scenarios.at(-1)?.outcomeId === 'xy-courier-' + outcome)
    expect(state.entities.find(e => e.id === hero.id)?.transform.y).toBeCloseTo(y)
    expect(state.narrative.cluesByEntityId[hero.id].map(c => c.id)).toEqual([
      ...(known ? [clue.id] : []), 'xy-clue-courier-' + outcome,
    ])
    expect(getWorldStoryEnding(state)).toBeUndefined()
    expect(choices()).toEqual([])
  }, 30_000)
})

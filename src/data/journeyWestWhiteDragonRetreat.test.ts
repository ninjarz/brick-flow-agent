import { expect, it } from 'vitest'
import { issueWorldEntityCommand, parseStoredWorldState } from '../lib/worldEntity'
import { createScenarioGraphState, graphActiveDialogue, graphHasDialogueToken } from '../lib/worldScenarioGraph'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getWorldStoryActions } from '../lib/worldStoryActions'
import { longRoadCoreX } from './journeyWestTravelLayout'
import { LONG_ROAD_ID } from './journeyWestLongRoad'
import { JOURNEY_WEST_ENTITY_IDS as E } from './worldScenarioJourneyWest'
import { createDefaultWorldScenario } from './worldScenarios'

it.each([false, true])('hears the White Dragon in the same clearing after the retreat (downed: %s)', downed => {
  const asset = createDefaultWorldScenario('zh-CN', LONG_ROAD_ID)!
  let seq = 0
  const { plan, world } = startWorldScenario(asset, prefix => `${prefix}-dragon-${seq++}`)!
  const dx = plan.bricks[0].pose.xStud - asset.plan.bricks[0].pose.xStud
  const dz = plan.bricks[0].pose.zStud - asset.plan.bricks[0].pose.zStud
  const [wukong, tang, bajie, wujing, horse, yellowRobe] = [E.wukong, E.tang, E.bajie, E.wujing, E.whiteHorse, E.yellowRobe].map(key =>
    world.entities.find(e => e.autonomy.decisionKey === key)!,
  )
  // Post-capture checkpoint: the rescue party reached the cave road and
  // has not retreated. The player's actual interaction triggers the scene.
  world.entities = [wukong, tang, bajie, wujing, horse, yellowRobe]
  const place = (e: typeof bajie, x: number, z: number) => {
    e.transform = { ...e.transform, x: longRoadCoreX(x) + dx, y: .4, z: z + dz }
    e.autonomy.holdPositionWhenIdle = true
  }
  place(bajie, 40, 13 + 32)
  place(horse, 40, 17 + 32)
  place(wujing, 30, 4)
  place(tang, 43, 29 + 32)
  place(wukong, 8, -28 - 96)
  place(yellowRobe, 40, 25 + 32)
  if (downed) {
    horse.health = 1
    horse.combat.downedUntilSeconds = 10
  }
  wukong.controller = 'rule'
  wukong.factionId = tang.factionId = 'neutral'
  bajie.controller = 'player'
  world.hiddenTargets = world.hiddenTargets.filter(t => t.kind !== 'entity' || t.id !== yellowRobe.id)
  const side = world.scenarios.find(s => s.graph.nodes.some(n => n.id === 'xy-s2-2-retreat-say'))!
  const returning = world.scenarios.find(s => s.graph.nodes.some(n => n.id === 'xy-s3-1'))!
  side.graphState = {
    ...createScenarioGraphState(side.graph, 0),
    tokens: [{ id: 'token-1', nodeId: 'xy-s2-2', status: 'waiting', activatedAtSeconds: 0 }],
  }
  world.scenarios = world.scenarios.map(s => s === side || s === returning ? s : { ...s, enabled: false })

  const opts = { plan, enableAi: false }
  const engine = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false }
  let state = advanceWorldScenarios({ ...world, paused: false }, opts)
  const hero = () => state.entities.find(e => e.id === bajie.id)!
  const dragon = () => state.entities.find(e => e.id === horse.id)!
  const dialogue = () => graphActiveDialogue(state, state.scenarios.find(s => s.id === side.id)!)
  const actions = () => getWorldStoryActions(state, plan.structures)
  const until = (label: string, ready: () => boolean) => {
    const deadline = state.elapsedSeconds + 30
    while (!ready() && state.elapsedSeconds < deadline) {
      const talking = state.scenarios.find(graphHasDialogueToken)
      if (talking) state = advanceWorldScenarioDialogue(state, talking.id, opts)
      state = advanceWorldSimulationSteps({ ...state, paused: false }, plan, 1, engine)
    }
    expect(ready(), `${label}: ${hero().navigation.status} ${JSON.stringify(hero().transform)}`).toBe(true)
  }
  const click = (label: string) => {
    until(label, () => actions().some(a => a.label === label))
    const action = actions().find(a => a.label === label)!
    const result = issueWorldEntityCommand(state, action.actorId, action.command,
      target => state.entities.some(e => e.id === target.id), 'replace')
    expect(result.ok).toBe(true)
    state = result.world
  }

  click('八戒败阵·小白龙劝请大圣')
  if (downed) {
    until('we can approach the waiting dragon', () => actions().some(a => a.label === '与小白龙会合'))
    expect(dialogue()).toBeUndefined()
    expect(state.narrative.cluesByEntityId[tang.id]?.some(c => c.id === 'xy-clue-seek-monkey') ?? false).toBe(false)
    expect(actions().some(a => a.label === '腾云赴花果山')).toBe(false)
    click('与小白龙会合')
    until('the dragon stands up', () => dragon().combat.downedUntilSeconds === undefined)
    // The two may drift apart while waiting. A fresh conversation after
    // recovery must work, rather than an old queued conversation resurfacing.
    if (dialogue()?.stageId !== 'xy-s2-2-retreat-say') click('与小白龙会合')
  }
  until('the dragon gives his advice', () => dialogue()?.stageId === 'xy-s2-2-retreat-say')
  const listener = hero().transform
  const speaker = dragon().transform
  const separation = Math.hypot(speaker.x - listener.x, speaker.y - listener.y, speaker.z - listener.z)
  expect(separation, 'Bajie must not hear this from the other side of the map').toBeLessThanOrEqual(6)
  expect(Math.hypot(listener.x - dx - longRoadCoreX(22), listener.z - dz)).toBeLessThan(3)
  expect(dragon().definitionId).toBe('dragon')
  expect(dragon().combat.downedUntilSeconds).toBeUndefined()
  expect(dialogue()?.generatedDialogue[0]).toMatchObject({ speakerId: horse.id, listenerId: bajie.id })
  const yaw = Math.atan2(listener.x - speaker.x, listener.z - speaker.z)
  expect(Math.cos(speaker.rotationRadians - yaw)).toBeCloseTo(1)
  expect(Math.cos(listener.rotationRadians - yaw)).toBeCloseTo(-1)
  state = parseStoredWorldState(JSON.parse(JSON.stringify(state)), state.planId)!
  expect(dialogue()?.stageId).toBe('xy-s2-2-retreat-say')
  expect(dragon().transform).toEqual(speaker)
  click('腾云赴花果山')
  until('Wukong is reachable from the landing', () => actions().some(a => a.label === '义激美猴王'))
  expect(hero().areaIds).toContain('xy-area-huaguo')
  expect(state.scenarios.find(s => s.id === side.id)!.graphState?.tokens.some(t => t.nodeId === 'xy-s2-3')).toBe(true)
}, 30_000)

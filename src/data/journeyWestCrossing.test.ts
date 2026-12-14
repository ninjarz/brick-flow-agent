import { expect, it } from 'vitest'
import { issueWorldEntityCommand, parseStoredWorldState } from '../lib/worldEntity'
import { getScenarioStructureBounds } from '../lib/worldScenarioExtensions'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getWorldStoryActions, getWorldStoryEnding, getWorldStoryPendingTimer } from '../lib/worldStoryActions'
import type { WorldEntity } from '../types/world'
import { createJourneyWestScenario, JOURNEY_WEST_ENTITY_IDS as E } from './worldScenarioJourneyWest'

// Exercise the real action buttons, queues, dialogue stops and automatic
// controllers. No manufactured arrival, damage, defeat or timer events.
function startJourney(speechTicks: number, clickTicks: number) {
  const asset = createJourneyWestScenario()
  let seq = 1
  const { plan, world } = startWorldScenario(asset, prefix => `${prefix}-${seq++}`)!
  const options = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false }
  let state = advanceWorldScenarios({ ...world, paused: false }, { enableAi: false, plan })
  const actor = (id: string) => state.entities.find(e => e.autonomy.decisionKey === id)!
  const origin = asset.world.entities.find(e => e.id === E.wukong)!.transform
  const dx = actor(E.wukong).transform.x - origin.x
  const dz = actor(E.wukong).transform.z - origin.z
  const actions = () => getWorldStoryActions(state, plan.structures)
  const talking = () => state.scenarios.find(s => s.graphState?.tokens.some(t => t.status === 'dialogue'))
  const tick = (count: number) => {
    state = advanceWorldSimulationSteps({ ...state, paused: false }, plan, count, options)
  }
  const until = (label: string, ready: () => boolean) => {
    const deadline = state.elapsedSeconds + 60
    while (!ready() && state.elapsedSeconds < deadline) {
      const dialogue = talking()
      tick(dialogue ? speechTicks : 1)
      if (dialogue) state = advanceWorldScenarioDialogue(state, dialogue.id, { enableAi: false, plan })
    }
    expect(ready(), `Timed out waiting for ${label} at ${state.elapsedSeconds}s`).toBe(true)
  }
  const ready = (label: string) => until(label, () => !talking() && actions().some(a => a.label === label))
  const click = (label: string) => {
    ready(label)
    if (clickTicks) tick(clickTicks)
    const action = actions().find(a => a.label === label)!
    const orders = [{ entityId: action.actorId, command: action.command }, ...(action.companionCommands ?? [])]
    for (const { entityId, command } of orders) {
      const issued = issueWorldEntityCommand(state, entityId, command, target => {
        if (target.kind === 'structure') return plan.structures!.some(s => s.id === target.id)
        if (target.kind === 'waypoint') return target.id.startsWith('point:')
        return target.kind === 'entity' && state.entities.some(e => e.id === target.id && e.health > 0)
      }, 'replace')
      expect(issued.ok, label).toBe(true)
      state = issued.world
    }
    state = advanceWorldScenarios(state, { enableAi: false, plan })
  }
  return { asset, plan, dx, dz, actor, tick, until, ready, click, actions, get state() { return state } }
}

function crossWhiteBoneRidge(game: ReturnType<typeof startJourney>, route: 'evidence' | 'force') {
  const { plan, dx, dz, actor, actions, ready, click } = game
  const force = route === 'force'
  const disguises = [E.maiden, E.oldwoman, E.boneDemon, E.baihuSpirit]
  const visible = () => disguises.filter(key =>
    !game.state.hiddenTargets.some(t => t.kind === 'entity' && t.id === actor(key).id))
  const trust = () => game.state.narrative.relationshipsByEntityId[actor(E.tang).id][actor(E.wukong).id].trust!
  const areaId = 'xy-area-baihu-ridge'
  const area = game.state.scenarios.flatMap(s => s.areas ?? []).find(a => a.id === areaId)!
  // A new roof or outcrop must not silently move the real, imported trigger.
  if (area.shape.kind !== 'structure') throw new Error('Expected the ridge structure trigger')
  expect(area.shape.padding ?? 0).toBe(0)
  expect(getScenarioStructureBounds(plan, area.shape.structureId)).toMatchObject({
    minX: dx + 28, maxX: dx + 52, minZ: dz - 12, maxZ: dz + 12,
  })

  click('古寺启程')
  ready('步入白虎岭')
  expect(visible()).toEqual([])
  expect(actor(E.tang).areaIds).not.toContain(areaId)
  expect(actions()[0].companionCommands?.map(c => c.entityId)).toContain(actor(E.tang).id)
  click('步入白虎岭')

  ready('火眼揭穿村姑')
  expect(actor(E.tang).areaIds).toContain(areaId)
  expect(visible()).toEqual([E.maiden])
  expect(actions().map(a => a.label)).toEqual(['火眼揭穿村姑', '一棒打死村姑'])
  click(force ? '一棒打死村姑' : '火眼揭穿村姑')
  ready('火眼揭穿老妇')
  expect(visible()).toEqual([E.oldwoman])
  expect(actions().map(a => a.label)).toEqual(['火眼揭穿老妇', '二棒打死老妇'])
  click(force ? '二棒打死老妇' : '火眼揭穿老妇')

  ready('盘问老翁的红绳')
  expect(visible()).toEqual([E.boneDemon])
  expect(actor(E.boneDemon)).toMatchObject({ definitionId: 'disguise-villager', factionId: 'neutral' })
  expect(actions().map(a => a.label)).toEqual(['盘问老翁的红绳', '逼出尸魔原形'])
  const before = trust()
  click(force ? '逼出尸魔原形' : '盘问老翁的红绳')
  ready('击杀白骨夫人')
  expect(visible()).toEqual([E.boneDemon, E.baihuSpirit])
  expect(actor(E.boneDemon)).toMatchObject({ definitionId: 'bone-demon', factionId: 'red' })
  expect(trust()).toBe(before + (force ? 0 : 10))
  click('击杀白骨夫人')

  ready('抵达土地庙')
  expect(actor(E.boneDemon).health).toBe(0)
  expect(visible()).not.toContain(E.baihuSpirit)
  const clues = game.state.narrative.cluesByEntityId[actor(E.tang).id].map(c => c.id)
  expect(clues).toContain('xy-clue-bone-inscription')
  expect(clues.includes('xy-clue-banishment-letter')).toBe(force)
  expect(actor(force ? E.bajie : E.wukong).controller).toBe('player')
  expect(game.state.scenarios[0].graphState?.nodeRunCounts).toMatchObject({
    'xy-m3-arrival': 1, 'xy-m4-arrival': 1, 'xy-m5-arrival': 1, 'xy-m5-say': 1,
    [force ? 'xy-m6-banish-say' : 'xy-m6-trust-say']: 1,
  })
}

it('faces the silent maiden on the reveal line, then turns to Tang on his reply after reload', () => {
  const game = startJourney(8, 0)
  for (const label of ['古寺启程', '步入白虎岭', '火眼揭穿村姑']) game.click(label)
  game.until('Wukong speaks to the maiden', () => game.actor(E.wukong).speech?.text?.startsWith('大胆妖精') === true)
  const expectFacing = (speaker: WorldEntity, listener: WorldEntity) => {
    const targetYaw = Math.atan2(listener.transform.x - speaker.transform.x, listener.transform.z - speaker.transform.z)
    expect(Math.cos(speaker.transform.rotationRadians - targetYaw)).toBeCloseTo(1, 5)
  }
  const wukong = game.actor(E.wukong)
  const maiden = game.actor(E.maiden)
  expect(wukong.id).not.toBe(E.wukong)
  expect(maiden.id).not.toBe(E.maiden)
  expectFacing(wukong, maiden)
  expectFacing(maiden, wukong)
  expect(maiden.speech?.message).not.toBe('scenario-dialogue')

  const restored = parseStoredWorldState(JSON.parse(JSON.stringify(game.state)), game.plan.id)!
  const scenario = restored.scenarios[0]
  const reveal = scenario.graph.nodes.find((node) => node.id === 'xy-m3-reveal-say')
  expect(reveal).toMatchObject({
    kind: 'dialogue', lines: [
      { speakerId: wukong.id, listenerId: maiden.id },
      { speakerId: game.actor(E.tang).id, listenerId: wukong.id },
    ],
  })
  const reply = advanceWorldScenarioDialogue(restored, scenario.id, { enableAi: false, plan: game.plan })
  const respondingTang = reply.entities.find((entity) => entity.id === game.actor(E.tang).id)!
  const listeningWukong = reply.entities.find((entity) => entity.id === wukong.id)!
  expect(respondingTang.speech?.text).toMatch(/^悟空，怎可/)
  expectFacing(respondingTang, listeningWukong)
  expectFacing(listeningWukong, respondingTang)
}, 60_000)

it('escorts Tang out of Moon-Wave Cave and into the shrine when Yellow Robe yields before Wukong returns', () => {
  // Click as soon as the order is available. Different delays before retreat
  // change which side of the wall the two autonomous combatants meet on.
  const game = startJourney(13, 0)
  crossWhiteBoneRidge(game, 'force')
  expect(game.actions().map(a => a.label)).toEqual(['抵达土地庙', '黑松林遇妖'])
  game.click('黑松林遇妖')
  game.ready('绕到后洞照月井')
  expect(game.actions().map(a => a.label)).toEqual(['力克黄袍怪直救师父', '八戒败阵·小白龙劝请大圣', '绕到后洞照月井'])
  game.click('八戒败阵·小白龙劝请大圣')
  game.click('腾云赴花果山')
  // Wujing can win while Bajie is away. Let the actual fight finish before
  // asking Wukong back, and head west before choosing reconciliation.
  game.until('Yellow Robe recalled', () => game.state.scenarios.some(s =>
    s.graphState?.tokens.some(t => t.nodeId === 'xy-s2-3-say' && t.status === 'dialogue')))
  game.click('义激美猴王')
  game.ready('师徒和好')
  expect(game.state.scenarios.some(s => s.outcomeId === 'xy-bowl-without-monkey')).toBe(true)
  expect(game.actions().map(a => a.label)).toEqual(['抵达土地庙', '师徒和好'])
  const tang = () => game.actor(E.tang)
  expect(tang().areaIds).toContain('xy-area-bowl-cave')
  game.click('抵达土地庙')
  const departure = game.state.elapsedSeconds
  game.until('Tang walking across open ground', () =>
    tang().transform.y === 0 && game.actor(E.wukong).areaIds?.includes('xy-area-earth-god-temple') === true)
  expect(game.actions()[0]).toMatchObject({
    actorId: game.actor(E.wukong).id, runningActorName: tang().name, running: true,
  })
  // The .4 road lip at (14, 8) used to terminate his move outside the gate.
  game.until('Tang inside the shrine', () => tang().areaIds?.includes('xy-area-earth-god-temple') === true)
  expect(game.state.elapsedSeconds - departure).toBeLessThan(35)
  expect(tang().transform.y).toBeCloseTo(0.4)
  game.ready('一借芭蕉扇')
  expect(game.state.scenarios[0].graphState?.nodeRunCounts['xy-m7-say']).toBe(1)
  expect(game.actions().map(a => a.label)).toContain('师徒和好')
}, 60_000)

it.each([
  { choice: '转告红孩儿近况', outcome: 'xy-ending-root-extinguished', speechTicks: 8, clickTicks: 0 },
  { choice: '向玉面公主强索芭蕉扇', outcome: 'xy-ending-united', speechTicks: 13, clickTicks: 4 },
])('walks from the temple to the west road via $choice', ({ choice, outcome, speechTicks, clickTicks }) => {
  const game = startJourney(speechTicks, clickTicks)
  crossWhiteBoneRidge(game, 'evidence')
  const { asset, plan, dx, dz, actor, tick, until, click } = game
  const wall = asset.plan.structures!.find(s => s.id === 'struct-fire-wall')!
  const wallId = plan.structures!.find(s => s.name === wall.name)!.id
  const open = () => game.state.hiddenTargets.some(t => t.kind === 'structure' && t.id === wallId)
  for (const label of [
    '抵达土地庙', '一借芭蕉扇', '求取定风丹', '火焰墙前试扇', '访摩云洞', choice, '与牛王过招',
    '化身牛王智取真扇', '携扇回土地庙会合', '降伏牛魔王',
  ]) click(label)

  expect(open()).toBe(false)
  click('三扇熄火过山')
  until(outcome, () => Boolean(getWorldStoryEnding(game.state)))
  expect(getWorldStoryEnding(game.state)?.outcomeId).toBe(outcome)
  expect(getWorldStoryPendingTimer(game.state)).toBeUndefined()
  expect(open()).toBe(true)
  const reachedWest = () => actor(E.tang).transform.x < dx - 34 && actor(E.wukong).transform.x < dx - 31
  until('the west road', reachedWest)
  // Party-follow must not pull Tang back into the shrine after he arrives.
  tick(100)
  expect(reachedWest()).toBe(true)
  expect(actor(E.tang).transform).toMatchObject({ x: dx - 35, y: 0.4, z: dz + 5 })
  expect(actor(E.wukong).areaIds).toContain('xy-area-west-road')
}, 60_000)

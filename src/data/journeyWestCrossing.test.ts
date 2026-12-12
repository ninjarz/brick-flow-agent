import { expect, it } from 'vitest'
import { issueWorldEntityCommand } from '../lib/worldEntity'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getWorldStoryActions, getWorldStoryEnding, getWorldStoryPendingTimer } from '../lib/worldStoryActions'
import { createJourneyWestScenario, JOURNEY_WEST_ENTITY_IDS as E } from './worldScenarioJourneyWest'

// Exercise the real action buttons, queues, dialogue stops and automatic
// controllers. No manufactured arrival, damage, defeat or timer events.
it.each([
  { choice: '转告红孩儿近况', outcome: 'xy-ending-root-extinguished', speechTicks: 8, clickTicks: 0 },
  { choice: '向玉面公主强索芭蕉扇', outcome: 'xy-ending-united', speechTicks: 13, clickTicks: 4 },
])('walks from the temple to the west road via $choice', ({ choice, outcome, speechTicks, clickTicks }) => {
  const asset = createJourneyWestScenario()
  let seq = 1
  const { plan, world } = startWorldScenario(asset, prefix => `${prefix}-${seq++}`)!
  const options = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false }
  let state = advanceWorldScenarios({ ...world, paused: false }, { enableAi: false, plan })
  const actor = (id: string) => state.entities.find(e => e.autonomy.decisionKey === id)!
  const origin = asset.world.entities.find(e => e.id === E.wukong)!.transform
  const dx = actor(E.wukong).transform.x - origin.x
  const dz = actor(E.wukong).transform.z - origin.z
  const wall = asset.plan.structures!.find(s => s.id === 'struct-fire-wall')!
  const wallId = plan.structures!.find(s => s.name === wall.name)!.id
  const open = () => state.hiddenTargets.some(t => t.kind === 'structure' && t.id === wallId)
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
  const click = (label: string) => {
    until(label, () => !talking() && actions().some(a => a.label === label))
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
  for (const label of [
    '古寺启程', '步入白虎岭', '火眼揭穿村姑', '火眼揭穿老妇', '盘问老翁的红绳', '击杀白骨夫人',
    '抵达土地庙', '一借芭蕉扇', '求取定风丹', '火焰墙前试扇', '访摩云洞', choice, '与牛王过招',
    '化身牛王智取真扇', '携扇回土地庙会合', '降伏牛魔王',
  ]) click(label)

  expect(open()).toBe(false)
  click('三扇熄火过山')
  until(outcome, () => Boolean(getWorldStoryEnding(state)))
  expect(getWorldStoryEnding(state)?.outcomeId).toBe(outcome)
  expect(getWorldStoryPendingTimer(state)).toBeUndefined()
  expect(open()).toBe(true)
  const reachedWest = () => actor(E.tang).transform.x < dx - 34 && actor(E.wukong).transform.x < dx - 31
  until('the west road', reachedWest)
  // Party-follow must not pull Tang back into the shrine after he arrives.
  tick(100)
  expect(reachedWest()).toBe(true)
  expect(actor(E.tang).transform).toMatchObject({ x: dx - 35, y: 0.4, z: dz + 5 })
  expect(actor(E.wukong).areaIds).toContain('xy-area-west-road')
}, 60_000)

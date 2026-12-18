import { expect, it } from 'vitest'
import { issueWorldEntityCommand, parseStoredWorldState } from '../lib/worldEntity'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getWorldStoryActions, getWorldStoryEnding } from '../lib/worldStoryActions'
import type { WorldEntityCommand } from '../types/world'
import { ODYSSEY_ENTITY_IDS as E, createOdysseyScenario } from './worldScenarioOdyssey'

// Late-story fixture, NOT a Troy-to-Ithaca replay. Start the authored
// shipwreck countdown and divine-decree wait, then use the raft like a player.
// No arrival, interaction, damage, timer or victory events are injected.
function startRaft() {
  const asset = createOdysseyScenario()
  asset.scenario!.graph.edges.find(edge => edge.from.nodeId === 'od-main-start')!.to = 'od-m9-starve-story'
  const gods = asset.additionalScenarios!.find(scenario => scenario.id === 'od-side-gods')!
  gods.graph.edges.find(edge => edge.from.nodeId === 'od-gods-start')!.to = 'od-h2'
  let seq = 1
  const { plan, world } = startWorldScenario(asset, prefix => `${prefix}-${seq++}`)!
  const imported = parseStoredWorldState(JSON.parse(JSON.stringify(world)), plan.id)!
  const main = imported.scenarios[0]
  expect(imported.entities).toHaveLength(37)
  expect(imported.scenarios).toHaveLength(5)
  expect(main.graph.nodes.filter(node => node.kind === 'action' && node.action.type === 'set-faction'
    && node.action.ceasefire)).toHaveLength(7)
  expect(imported.entities.filter(e => e.autonomy.longPlayerRoutes).map(e => e.autonomy.decisionKey)).toEqual([E.odysseus])
  const posts = imported.entities.filter(e => e.autonomy.holdPositionWhenIdle).map(e => e.autonomy.decisionKey)
  expect(posts.filter(id => id !== E.aeolus)).toHaveLength(12)
  expect(posts).toContain(E.aeolus)
  const axes = asset.plan.structures!.find(s => s.id === 'struct-axe-line')!
  const axisId = plan.structures!.find(s => s.name === axes.name)!.id
  const options = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false }
  let state = advanceWorldScenarios({ ...imported, paused: false }, { plan, enableAi: false })
  const actor = (id: string) => state.entities.find(e => e.autonomy.decisionKey === id)!
  const hero = () => actor(E.odysseus)
  const origin = asset.world.entities.find(e => e.id === E.odysseus)!.transform
  const dx = hero().transform.x - origin.x, dz = hero().transform.z - origin.z
  const tick = (steps: number) => {
    state = advanceWorldSimulationSteps({ ...state, paused: false }, plan, steps, options)
  }
  const actions = () => getWorldStoryActions(state, plan.structures)
  const speaking = () => state.scenarios.find(s => s.graphState?.tokens.some(t => t.status === 'dialogue'))
  const until = (label: string, ready: () => boolean) => {
    const deadline = state.elapsedSeconds + 35
    while (!ready() && state.elapsedSeconds < deadline) {
      const dialogue = speaking()
      tick(dialogue ? 8 : 1)
      if (dialogue) state = advanceWorldScenarioDialogue(state, dialogue.id, { plan, enableAi: false })
    }
    expect(ready(), `Waiting for ${label}: ${state.elapsedSeconds}s, ${hero().navigation.status}`).toBe(true)
  }
  const issue = (entityId: string, command: WorldEntityCommand) => {
    const issued = issueWorldEntityCommand(state, entityId, command,
      t => t.kind === 'waypoint' ? t.id.startsWith('point:') : t.kind === 'entity' && state.entities.some(e => e.id === t.id && e.health > 0),
      'replace')
    expect(issued.ok, command.type).toBe(true)
    state = advanceWorldScenarios(issued.world, { enableAi: false, plan })
  }
  const click = (label: string, kind: 'move' | 'interact' | 'attack') => {
    until(label, () => actions().some(a => a.label === label && !a.running && a.command.type === kind))
    tick(5)
    const a = actions().find(action => action.label === label)!
    expect(a.command.type).toBe(kind)
    issue(a.actorId, a.command)
  }
  const line = (id: string) => until(id, () =>
    speaking()?.graphState?.tokens.some(t => t.status === 'dialogue' && t.nodeId === id) === true)
  const axesHidden = () => state.hiddenTargets.some(t => t.kind === 'structure' && t.id === axisId)
  return { actor, hero, dx, dz, click, line, tick, until, axesHidden, get state() { return state } }
}

it('walks all of Ithaca from the raft through Athena’s truce and the olive-tree bed using real orders', () => {
  const game = startRaft()
  const { actor, hero, dx, dz, click, line, tick, until, axesHidden } = game
  const closeTo = (id: string, x: number, z: number) => {
    expect(Math.hypot(actor(id).transform.x - dx - x, actor(id).transform.z - dz - z), id).toBeLessThan(0.5)
  }
  // The authored action can walk from landfall all the way onto the deck.
  until('Ogygia landfall', () => hero().areaIds?.includes('od-area-ogygia-shore') === true)
  closeTo(E.odysseus, -22, 20)
  expect(hero().areaIds).not.toContain('od-area-ogygia-raft')
  click('走上木筏中央启程归乡', 'move')
  until('Odysseus on the raft deck', () => hero().areaIds?.includes('od-area-ogygia-raft') === true)
  expect(hero().transform.y).toBeCloseTo(0.4)
  expect(game.state.scenarios[0].graphState?.nodeRunCounts['od-m10-tp-ithaca']).toBeUndefined()
  line('od-m11-say')
  closeTo(E.odysseus, 5, 17)
  expect(hero().transform.y).toBeCloseTo(0.4)
  expect(axesHidden()).toBe(true)
  click('造访牧猪人欧迈俄斯庄院', 'move')
  tick(12)
  expect(hero().navigation.status).toBe('moving')
  line('od-t1-say')
  expect(hero().areaIds).toContain('od-area-eumaeus-hut')
  closeTo(E.eumaeus, 14, 37)
  expect(hero().definitionId).toBe('wanderer-beggar')
  click('与忒勒马科斯父子相认', 'interact')
  line('od-t2-say')
  closeTo(E.telemachus, 12, 35)
  expect(hero().definitionId).toBe('wanderer-hero')
  click('在正厅与老奶妈欧律克勒亚交谈', 'move')
  click('在正厅与老奶妈欧律克勒亚交谈', 'interact')
  line('od-t3-say')
  // The explicit walk to the gate must still work for a held role.
  closeTo(E.telemachus, 22, 27)
  closeTo(E.eurycleia, 46, 36)
  expect(hero().areaIds).toContain('od-area-ithaca-hall')
  expect(hero().definitionId).toBe('wanderer-beggar')
  click('向佩涅罗珀请开弓赛', 'move')
  click('向佩涅罗珀请开弓赛', 'interact')
  line('od-t4-say')
  expect(hero().areaIds).toContain('od-area-penelope-chamber')
  closeTo(E.penelope, 54, 38)
  expect(axesHidden()).toBe(true)
  click('登台拉弓穿十二斧', 'move')
  expect(axesHidden()).toBe(false)
  line('od-m12-say')
  expect(hero().transform.y).toBeCloseTo(0.8)
  expect(hero().areaIds).toContain('od-area-bow-dais')
  expect(hero().definitionId).toBe('wanderer-hero')
  click('全歼盘踞正厅的求婚者', 'attack')
  line('od-m13-peace-say')
  const afterTruce = hero().health
  expect(game.state.events.some(e => e.type === 'damage' && e.targetId === hero().id)).toBe(true)
  expect(game.state.events.some(e => e.type === 'damage' && e.actorId === hero().id)).toBe(true)
  click('与佩涅罗珀婚床相认', 'interact')
  expect(getWorldStoryEnding(game.state)).toBeUndefined()
  line('od-m14-say')
  expect(hero().areaIds).toContain('od-area-penelope-chamber')
  expect(hero().transform.y).toBeCloseTo(0.4)
  expect(hero().health).toBe(afterTruce)
  until('marriage-bed epilogue', () => Boolean(getWorldStoryEnding(game.state)))
  expect(getWorldStoryEnding(game.state)).toMatchObject({
    outcomeId: 'od-ending-athena-peace', outcomeLocked: true,
    graphState: { ended: true, nodeRunCounts: { 'od-m10-tp-ithaca': 1, 'od-m12-reveal-1': 1, 'od-m14-say': 1, 'od-m14-end-plain': 1 } },
  })
}, 60_000)

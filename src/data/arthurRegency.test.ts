import { expect, it } from 'vitest'
import { getWatchLookTarget } from '../lib/firstPersonWatch'
import { issueWorldEntityCommand, parseStoredWorldState } from '../lib/worldEntity'
import { graphActiveDialogue, graphHasDialogueToken } from '../lib/worldScenarioGraph'
import { startGraphAtNode } from '../lib/worldScenarioGraphAuthoring'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getWorldStoryActions } from '../lib/worldStoryActions'
import { ARTHUR_ENTITY_IDS as E, createArthurScenario } from './worldScenarioArthur'

it.each(['court', 'wasteland'] as const)('stages the regent’s farewell at %s before the rebellion clock starts', (where) => {
  const asset = createArthurScenario(where === 'court' ? 'zh-CN' : 'en-US')
  let id = 0
  const { plan, world } = startWorldScenario(asset, prefix => `${prefix}-regent-${++id}`)!
  const king = world.entities.find(e => e.autonomy.decisionKey === E.arthur)!
  const regent = world.entities.find(e => e.autonomy.decisionKey === E.mordred)!
  const origin = asset.world.entities.find(e => e.id === E.arthur)!.transform
  const dx = king.transform.x - origin.x, dz = king.transform.z - origin.z
  // Two saved approaches before the Grail oath. Once restored, enable the
  // real movement and interaction commands: no injected stage or area events.
  Object.assign(king.transform, where === 'court' ? { x: regent.transform.x + 1.5, z: regent.transform.z }
    : { x: dx + 8, z: dz + 27.5 })
  regent.autonomy.holdPositionWhenIdle = true
  if (where === 'court') {
    // This court save also has the prior Lancelot secret: preserve its
    // accelerated 10s rebellion, independently of the normal 360s march.
    world.narrative.cluesByEntityId[regent.id] = [{
      id: 'ar-clue-lancelot-secret', holderId: regent.id, text: '宫廷流言', kind: 'fact', confidence: 1, tags: [], learnedAtSeconds: 0,
    }]
  }
  const main = world.scenarios.find(s => s.graph.nodes.some(n => n.id === 'ar-m5'))!
  const side = world.scenarios.find(s => s.graph.nodes.some(n => n.id === 'ar-s4-1'))!
  const options = { plan, enableAi: false }
  const engine = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false }
  let w = advanceWorldScenarios({ ...world, paused: false, scenarios: world.scenarios.map(s => s === main
    ? startGraphAtNode(s, 'ar-m5', world)! : s === side ? startGraphAtNode(s, 'ar-s4-1', world)! : { ...s, enabled: false }) }, options)
  const current = () => w.scenarios.find(s => s.id === side.id)!
  const participant = (id: string) => w.entities.find(e => e.id === id)!
  const active = () => graphActiveDialogue(w, current())
  const advanceUntil = (check: () => boolean, skipOthers = true) => {
    for (let i = 0; i < 300 && !check(); i++) {
      const other = skipOthers && w.scenarios.find(s => s.id !== side.id && graphHasDialogueToken(s))
      if (other) w = advanceWorldScenarioDialogue(w, other.id, options)
      w = advanceWorldSimulationSteps({ ...w, paused: false }, plan, 1, engine)
    }
    expect(check(), JSON.stringify({ king: participant(king.id).transform, regent: participant(regent.id).transform,
      actions: getWorldStoryActions(w, plan.structures).map(a => a.label), waiting: current().graphState?.tokens })).toBe(true)
  }
  const trail = () => getWorldStoryActions(w, plan.structures).find(a => a.command.type === 'move' && a.nodeId === 'ar-m6')
  expect(trail()).toBeUndefined()
  advanceUntil(() => Boolean(trail()))
  // The trail is the shortcut in the story panel. A player at court can
  // instead use the normal face-to-face interaction with the actual regent.
  const command = where === 'court' ? { type: 'interact' as const, target: { kind: 'entity' as const, id: regent.id } } : trail()!.command
  const issued = issueWorldEntityCommand(w, king.id, command, target => target.kind === 'waypoint' || target.id === regent.id, 'replace')
  expect(issued.ok).toBe(true)
  w = issued.world
  advanceUntil(() => Boolean(active()))
  const k = participant(king.id), m = participant(regent.id)
  const distance = Math.hypot(k.transform.x - m.transform.x, k.transform.y - m.transform.y, k.transform.z - m.transform.z)
  const line = active()!.generatedDialogue[0]
  const watchTarget = getWatchLookTarget(king.id, line, w.entities, new Set(w.hiddenTargets.filter(t => t.kind === 'entity').map(t => t.id)))
  if (where === 'court') {
    expect(distance).toBeLessThanOrEqual(6)
    expect(watchTarget?.id).toBe(regent.id)
    expect(line).toMatchObject({ speakerId: regent.id, listenerId: king.id, durationSeconds: 4.5 })
    expect(w.events.some(event => event.type === 'interaction' && event.actorId === king.id && event.targetId === regent.id)).toBe(true)
    expect(Math.hypot(m.transform.x - dx, m.transform.z - (dz - 13))).toBeGreaterThan(6)
  } else {
    expect(distance).toBeGreaterThan(25)
    expect(watchTarget).toBeUndefined()
    expect(line).toMatchObject({ speakerId: king.id, durationSeconds: 10 })
    expect(line.text).toContain('Mordred will hold Camelot')
    expect(line.listenerId).toBeUndefined()
    expect(k.areaIds).toContain('ar-area-wasteland')
    expect(w.events.some(event => event.type === 'area-enter' && event.actorId === king.id && event.targetId === 'ar-area-wasteland')).toBe(true)
  }
  expect(current().graphState?.nodeRunCounts['ar-s4-1-act-2']).toBeUndefined()
  const restored = parseStoredWorldState(JSON.parse(JSON.stringify(w)), plan.id)!
  w = { ...restored, paused: false }
  expect(active()?.generatedDialogue[0]).toEqual(line)
  w = advanceWorldScenarioDialogue(w, side.id, options)
  advanceUntil(() => Boolean(current().graphState?.tokens.some(t => t.nodeId === 'ar-s4-2')))
  const timerStart = current().graphState!.tokens.find(t => t.nodeId === 'ar-s4-2')!.activatedAtSeconds
  expect(current().graphState?.nodeRunCounts['ar-s4-1-act-2']).toBe(1)
  expect(participant(regent.id).transform.x).toBeCloseTo(dx)
  expect(participant(regent.id).transform.z).toBeCloseTo(dz - 13)
  expect(w.cameraFocusRequest?.entityId).not.toBe(regent.id)
  // Test the timer boundary without simulating six minutes of unrelated AI.
  const delay = where === 'court' ? 10 : 360
  w = advanceWorldScenarios({ ...w, elapsedSeconds: timerStart + delay - 0.1 }, options)
  expect(current().outcomeId).toBeUndefined()
  w = advanceWorldScenarios({ ...w, elapsedSeconds: timerStart + delay + 0.01 }, options)
  expect(current().outcomeId).toBe('ar-mordred-rebelled')
})

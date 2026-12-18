import { expect, it } from 'vitest'
import { getStoryCameraCue } from '../lib/storyCameraCue'
import { issueWorldEntityCommand, parseStoredWorldState } from '../lib/worldEntity'
import { graphActiveDialogue } from '../lib/worldScenarioGraph'
import { startGraphAtNode } from '../lib/worldScenarioGraphAuthoring'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { hasWorldLineOfSight } from '../lib/worldSimulation'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getWorldStoryActions } from '../lib/worldStoryActions'
import { createWorldVisibilityIndex } from '../lib/worldVisibility'
import { createOdysseyScenario, ODYSSEY_ENTITY_IDS as E } from './worldScenarioOdyssey'

it.each([
  ['zh-CN', false], ['en-US', true],
] as const)('faces Odysseus after his real approach to the Underworld pit (%s; Elpenor saved: %s)', (locale, saved) => {
  let seq = 0
  const { plan, world } = startWorldScenario(createOdysseyScenario(locale), prefix => `${prefix}-${++seq}`)!
  const main = world.scenarios.find(s => s.graph.nodes.some(n => n.id === 'od-m5-sail-wait'))!
  const checkpoint = startGraphAtNode(main, 'od-m5-sail-wait', world)!
  const engine = { enableAi: false, directorSimulationStarted: false, directorPlaybackActive: false }
  const context = { plan, enableAi: false }
  let w = advanceWorldScenarios({ ...world, paused: false, scenarios: [checkpoint] }, context)
  const hero = () => w.entities.find(e => e.autonomy.decisionKey === E.odysseus)!
  if (saved) w.narrative.cluesByEntityId[hero().id] = [{
    id: 'od-clue-elpenor-safe', holderId: hero().id,
    text: 'Elpenor survived', tags: [], kind: 'fact', confidence: 1, learnedAtSeconds: 0,
  }]
  const until = (f: () => boolean, max = 500) => {
    for (let i = 0; i < max && !f(); i++) w = advanceWorldSimulationSteps(w, plan, 1, engine)
    expect(f(), JSON.stringify(w.scenarios[0].graphState?.tokens)).toBe(true)
  }
  const action = () => getWorldStoryActions(w, plan.structures).find(a => a.nodeId === 'od-m6')
  until(() => Boolean(action()))
  const reloaded = parseStoredWorldState(JSON.parse(JSON.stringify(w)), plan.id)
  expect(reloaded).not.toBeNull()
  w = { ...reloaded!, paused: false }
  const button = action()!
  expect(button.command.type).toBe('move')
  const result = issueWorldEntityCommand(w, button.actorId, button.command, t => t.kind === 'waypoint', 'replace')
  expect(result.ok).toBe(true)
  w = result.world
  const dialogue = () => graphActiveDialogue(w, w.scenarios[0])

  for (const key of [...(saved ? [] : [E.elpenorShade]), E.tiresias, E.anticleia]) {
    until(() => Boolean(dialogue()))
    const active = dialogue()!
    const line = active.generatedDialogue[active.lineIndex]
    const speaker = w.entities.find(e => e.id === line.speakerId)!
    expect(speaker.autonomy.decisionKey).toBe(key)
    expect(line.listenerId).toBe(hero().id)
    const cue = getStoryCameraCue(w)
    expect(cue.conversation?.actorIds).toEqual(expect.arrayContaining([speaker.id, hero().id]))
    // The listener belongs to the camera framing, not the set of speakers.
    expect(cue.dialogueActorIds).not.toContain(hero().id)
    const dx = hero().transform.x - speaker.transform.x
    const dz = hero().transform.z - speaker.transform.z
    expect(Math.hypot(dx, dz)).toBeLessThan(10)
    expect(Math.cos(speaker.transform.rotationRadians - Math.atan2(dx, dz))).toBeGreaterThan(.9997)
    expect(Math.cos(hero().transform.rotationRadians - Math.atan2(-dx, -dz))).toBeGreaterThan(.9997)
    const bricks = createWorldVisibilityIndex(w, plan.bricks, plan.structures!).visibleBricks
    expect(hasWorldLineOfSight(speaker, hero(), bricks)).toBe(true)
    w = advanceWorldScenarioDialogue(w, main.id, context)
  }

  until(() => w.scenarios[0].graphState!.tokens.some(t => t.nodeId === 'od-m6-sail-wait'))
  expect(w.narrative.cluesByEntityId[hero().id].filter(c => c.id === 'od-clue-tiresias')).toHaveLength(1)
}, 15_000)

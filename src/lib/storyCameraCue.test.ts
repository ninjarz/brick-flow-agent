import { describe, expect, it } from 'vitest'
import { createJourneyWestScenario, JOURNEY_WEST_ENTITY_IDS as E } from '../data/worldScenarioJourneyWest'
import type { WorldState } from '../types/world'
import { getStoryCameraCue } from './storyCameraCue'
import { issueWorldEntityCommand } from './worldEntity'
import { applyScenarioExtensionAction } from './worldScenarioExtensions'
import { getStoryDockDialogue, graphActiveDialogue, graphHasDialogueToken } from './worldScenarioGraph'
import { scenarioGraph } from './worldScenarioGraphBuilder'
import { startWorldScenario } from './worldScenarioImport'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from './worldScenarioRuntime'
import { advanceWorldSimulationSteps } from './worldSimulationRuntime'
import { getWorldStoryActions } from './worldStoryActions'

describe('story camera cues', () => {
  let serial = 0
  const { plan, world } = startWorldScenario(createJourneyWestScenario(), prefix => `${prefix}-live-${++serial}`)!
  const ready = advanceWorldScenarios({ ...world, paused: false }, { plan, enableAi: false })
  const liveId = (authoredId: string) => ready.entities.find(e => e.autonomy.decisionKey === authoredId)!.id
  const monkey = liveId(E.wukong)
  const master = liveId(E.tang)
  const bajie = liveId(E.bajie)

  it('marks the same dialogue lane during an authored countdown without inventing new speech', () => {
    const g = scenarioGraph()
    g.chain(g.start(), g.say('exchange', [[monkey, 'A'], [master, 'B']]), g.delay('reaction', 8))
    const main = { ...ready.scenarios[0], graph: g.build(), graphState: undefined }
    const scene = advanceWorldScenarios({ ...ready, scenarios: [main] }, { plan })
    expect(getStoryCameraCue(scene).dialogueLane).toBe(main.id)
    const line = advanceWorldScenarioDialogue(scene, main.id, { plan })
    const pause = advanceWorldScenarioDialogue(line, main.id, { plan })
    expect(getStoryCameraCue(pause)).toEqual({ leadId: monkey, dialogueLane: main.id })
    expect(getStoryCameraCue({ ...pause, elapsedSeconds: pause.elapsedSeconds + 9 })).toEqual({ leadId: monkey })
  })

  it('frames the actual imported opening from its first line to its last, not the last speech bubble', () => {
    expect(monkey).not.toBe(E.wukong)
    expect(getStoryCameraCue(ready)).toEqual({ leadId: monkey })
    const action = getWorldStoryActions(ready, plan.structures)[0]
    expect(action.label).toBe('古寺启程')
    const issued = issueWorldEntityCommand(ready, action.actorId, action.command)
    expect(issued.ok).toBe(true)
    let scene = issued.world
    for (let i = 0; i < 120 && !scene.scenarios.some(graphHasDialogueToken); i++) {
      scene = advanceWorldSimulationSteps(scene, plan, 1, {
        enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false,
      })
    }
    const main = scene.scenarios.find(graphHasDialogueToken)!
    expect(graphActiveDialogue(scene, main)).toMatchObject({ stageId: 'xy-m1-say', lineIndex: 0 })
    expect(getStoryDockDialogue(scene)?.line).toMatchObject({ speakerId: master, text: expect.stringContaining('悟空') })
    const opening = getStoryCameraCue(scene)
    expect(opening.conversation?.actorIds).toEqual([monkey, master])
    expect(opening.dialogueActorIds).toEqual([master, monkey])
    expect(opening.conversation?.key).toBeTruthy()
    const reply = advanceWorldScenarioDialogue(scene, main.id, { plan })
    expect(graphActiveDialogue(reply, reply.scenarios.find(s => s.id === main.id)!)?.lineIndex).toBe(1)
    expect(getStoryCameraCue(reply)).toEqual(opening)
    // A stable shot spans two different speaker turns. Dialogue must still
    // change when the camera stays put, even if another actor is chattering.
    const noisy = { ...reply, entities: reply.entities.map(entity => entity.id === bajie
      ? { ...entity, speech: { message: 'attack' as const, expiresAtSeconds: 99 } }
      : { ...entity, speech: undefined }) }
    expect(getStoryDockDialogue(noisy)?.line).toMatchObject({ speakerId: monkey, text: expect.stringContaining('师父放心') })
    const finished = advanceWorldScenarioDialogue(reply, main.id, { plan })
    expect(getStoryCameraCue(finished)).toEqual({ leadId: monkey })
    expect(getStoryDockDialogue(finished)).toBeUndefined()
  })

  it('keeps a local explicit listener in the shot without turning them into a speaker', () => {
    const g = scenarioGraph()
    g.chain(g.start(), g.say('listen', [[master, 'A', { listenerId: monkey }], [bajie, 'B', { listenerId: monkey }]]))
    const main = { ...ready.scenarios[0], graph: g.build(), graphState: undefined }
    const scene = advanceWorldScenarios({ ...ready, scenarios: [main] }, { plan })
    const cue = getStoryCameraCue(scene)
    expect(cue.conversation?.actorIds).toEqual([monkey, master, bajie])
    expect(cue.dialogueActorIds).toEqual([master, bajie])
    expect(getStoryCameraCue(advanceWorldScenarioDialogue(scene, main.id, { plan }))).toEqual(cue)
  })

  it('does not compose a single speaker with a distant, hidden, or downed listener', () => {
    const g = scenarioGraph()
    g.chain(g.start(), g.say('listen', [[master, 'A', { listenerId: monkey }]]))
    const main = { ...ready.scenarios[0], graph: g.build(), graphState: undefined }
    const scene = advanceWorldScenarios({ ...ready, scenarios: [main] }, { plan })
    expect(getStoryCameraCue(scene).conversation?.actorIds).toEqual([monkey, master])
    const editListener = (edit: (entity: WorldState['entities'][number]) => WorldState['entities'][number]) =>
      ({ ...scene, entities: scene.entities.map(entity => entity.id === monkey ? edit(entity) : entity) })
    for (const other of [
      { ...scene, hiddenTargets: [...scene.hiddenTargets, { kind: 'entity' as const, id: monkey }] },
      editListener(e => ({ ...e, transform: { ...e.transform, x: e.transform.x + 40 } })),
      editListener(e => ({ ...e, combat: { ...e.combat, downedUntilSeconds: scene.elapsedSeconds + 1 } })),
    ]) {
      expect(getStoryCameraCue(other).conversation).toBeUndefined()
      expect(getStoryCameraCue(other).dialogueActorIds).toEqual([master])
    }
  })

  it('honours the authored handoff to Bajie even after focus expires; stale focus cannot undo control', () => {
    const main = ready.scenarios[0]
    const handoff = main.graph.nodes.find(node => node.kind === 'action' && node.action.type === 'set-controller'
      && node.action.entityId === bajie)
    if (handoff?.kind !== 'action' || handoff.action.type !== 'set-controller') throw new Error('Missing handoff')
    const changed = applyScenarioExtensionAction(ready, main, handoff.action, {
      id: 'stage', type: 'stage-timer', actorId: monkey, timeSeconds: ready.elapsedSeconds,
    }, plan, [])
    expect(changed.cameraFocusRequest?.entityId).toBe(bajie)
    expect(getStoryCameraCue(changed, monkey).leadId).toBe(bajie)
    expect(getStoryCameraCue({ ...changed, cameraFocusRequest: undefined }, monkey).leadId).toBe(bajie)
    expect(getStoryCameraCue({ ...ready, cameraFocusRequest: changed.cameraFocusRequest }, bajie).leadId).toBe(monkey)
    const gap: WorldState = { ...ready, entities: ready.entities.map(e => ({ ...e, controller: 'rule' })) }
    expect(getStoryCameraCue(gap, monkey).leadId).toBe(monkey)
    expect(getStoryCameraCue({ ...gap, hiddenTargets: [{ kind: 'entity', id: monkey }] }, monkey).leadId).toBeUndefined()
  })

  it('never merges casts across lanes, even with identical token IDs and adjacent actors', () => {
    const scene = (id: string, speaker: string) => {
      const graph = scenarioGraph()
      graph.chain(graph.start(), graph.say('talk', [[monkey, 'A'], [speaker, 'B']]))
      return advanceWorldScenarios({
        ...ready, scenarios: [{ ...ready.scenarios[0], id, graph: graph.build(), graphState: undefined }],
      }, { plan }).scenarios[0]
    }
    const a = scene('main', master)
    const b = scene('side', bajie)
    expect(getStoryDockDialogue({ ...ready, scenarios: [a, b] })?.scenario.id).toBe('main')
    expect(getStoryDockDialogue({ ...ready, scenarios: [{ ...a, enabled: false }, b] })?.scenario.id).toBe('side')
    const first = getStoryCameraCue({ ...ready, scenarios: [a, b] })
    const second = getStoryCameraCue({ ...ready, scenarios: [{ ...a, haltedAtSeconds: 0 }, b] })
    expect(first.conversation?.actorIds).toEqual([monkey, master])
    expect(second.conversation?.actorIds).toEqual([monkey, bajie])
    expect(first.conversation?.key).not.toBe(second.conversation?.key)
  })

  it('frames only the current local speakers; excludes distant, hidden, dead, downed and solo actors', () => {
    const graph = scenarioGraph()
    const far = liveId(E.bullKing)
    graph.chain(graph.start(), graph.say('group', [
      [master, 'A'], [bajie, 'B'], [monkey, 'C'], [far, 'D'], [bajie, 'E'],
    ]))
    const group = advanceWorldScenarios({
      ...ready,
      hiddenTargets: [],
      scenarios: [{ ...ready.scenarios[0], graph: graph.build(), graphState: undefined }],
    }, { plan })
    expect(getStoryCameraCue(group).conversation?.actorIds).toEqual([monkey, master, bajie])
    expect(getStoryCameraCue(group).dialogueActorIds).toEqual([master, bajie, monkey, far])
    const solo: WorldState = {
      ...group,
      hiddenTargets: [{ kind: 'entity', id: master }],
      entities: group.entities.map(e => e.id === bajie ? { ...e, health: 0 } : e),
    }
    expect(getStoryCameraCue(solo).conversation).toBeUndefined()
    expect(getStoryCameraCue(solo).dialogueActorIds).toEqual([monkey, far])
    const downed = group.entities.map(e => e.id === monkey
      ? { ...e, combat: { ...e.combat, downedUntilSeconds: group.elapsedSeconds + 1 } } : e)
    const cue = getStoryCameraCue({ ...group, entities: downed }, monkey)
    expect(cue.leadId).toBeUndefined()
    expect(cue.conversation?.actorIds).toEqual([master, bajie])
    expect(cue.dialogueActorIds).toEqual([master, bajie, far])
    expect(getStoryCameraCue({ ...group, scenarios: group.scenarios.map(s => ({ ...s, enabled: false })) })
      .conversation).toBeUndefined()
  })
})

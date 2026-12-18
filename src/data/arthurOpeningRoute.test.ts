import { expect, it } from 'vitest'
import { issueWorldEntityCommand } from '../lib/worldEntity'
import { graphActiveDialogue, graphHasDialogueToken } from '../lib/worldScenarioGraph'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getWorldStoryActions } from '../lib/worldStoryActions'
import type { WorldEntityCommand } from '../types/world'
import { ARTHUR_ENTITY_IDS, createArthurScenario } from './worldScenarioArthur'

it('walks the opening from the square to the throne and from the throne to the lake jetty', () => {
  const scenario = createArthurScenario()
  let sequence = 0
  const { plan, world } = startWorldScenario(scenario, key => `${key}-opening-${sequence++}`)!
  const settings = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false }
  const options = { enableAi: false, plan }
  const from = world.entities.find(entity => entity.autonomy.decisionKey === ARTHUR_ENTITY_IDS.arthur)!
  // Replay real story buttons and the same simulation loop they drive. No
  // coordinate writes, synthetic enter events, or shortcut stage completion.
  let state = advanceWorldScenarios({ ...world, paused: false }, options)
  const actor = () => state.entities.find(entity => entity.id === from.id)!
  const button = (label: string) => getWorldStoryActions(state, plan.structures).find(action => action.label === label)
  const dx = plan.bricks[0].pose.xStud - scenario.plan.bricks[0].pose.xStud
  const dz = plan.bricks[0].pose.zStud - scenario.plan.bricks[0].pose.zStud
  const trace: { x: number; z: number }[] = []
  const until = (label: string, predicate: () => boolean, seconds = 45) => {
    const end = state.elapsedSeconds + seconds
    while (!predicate() && state.elapsedSeconds < end) {
      const dialogue = state.scenarios.find(graphHasDialogueToken)
      if (dialogue) state = advanceWorldScenarioDialogue(state, dialogue.id, options)
      state = advanceWorldSimulationSteps({ ...state, paused: false }, plan, 1, settings)
      const { x, z } = actor().transform
      trace.push({ x: x - dx, z: z - dz })
    }
    expect(predicate(), JSON.stringify({ label, time: state.elapsedSeconds, pos: actor().transform, nav: actor().navigation })).toBe(true)
  }
  const issue = (cmd: WorldEntityCommand, id = actor().id) => {
    const next = issueWorldEntityCommand(state, id, cmd, target =>
      target.kind === 'waypoint' && target.id.startsWith('point:') || state.entities.some(entity => entity.id === target.id), 'replace')
    expect(next.ok, JSON.stringify(cmd)).toBe(true)
    state = advanceWorldScenarios(next.world, options)
  }
  const click = (label: string) => {
    until(label, () => Boolean(button(label)))
    const action = button(label)!
    issue(action.command, action.actorId)
    for (const command of action.companionCommands ?? []) issue(command.command, command.entityId)
  }
  click('询问石中剑预言')
  click('拔出石中剑')
  click('卡美洛加冕')
  until('Coronation completed', () => state.scenarios.some(s => graphActiveDialogue(state,s)?.stageId === 'ar-m3-say'))
  expect(actor().areaIds).toContain('ar-area-throne')
  trace.length = 0
  trace.push({ x: actor().transform.x - dx, z: actor().transform.z - dz })
  click('湖中仙女授剑')
  until('The Lady of the Lake speaks at the jetty', () => state.scenarios.some(s => graphActiveDialogue(state,s)?.stageId === 'ar-s5-1-say'))
  expect(actor().areaIds).toContain('ar-area-lake-shore')
  expect(actor().transform.y).toBeCloseTo(.4)
  // Witness a continuous route through the exterior, not merely a state
  // whose target or area says 'lake'. Sprint speed still moves <2 studs/tick.
  expect(trace.some(({ x, z }) => x < -12 && z > -8 && z < -4 || z > 4 && x > -2 && x < 2)).toBe(true)
  for (let i = 1; i < trace.length; i++) {
    expect(Math.hypot(trace[i].x - trace[i - 1].x, trace[i].z - trace[i - 1].z)).toBeLessThan(2)
  }
  until('Excalibur actually granted', () => state.narrative.cluesByEntityId[from.id]?.some(clue => clue.id === 'ar-clue-excalibur'))
  expect(state.narrative.cluesByEntityId[from.id].map(clue => clue.id)).toContain('ar-clue-scabbard')
}, 30_000)

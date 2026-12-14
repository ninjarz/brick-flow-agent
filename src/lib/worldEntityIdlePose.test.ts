import { expect, it } from 'vitest'
import { createJourneyWestScenario, JOURNEY_WEST_ENTITY_IDS as E } from '../data/worldScenarioJourneyWest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { createWorldEntity, issueWorldEntityCommand } from './worldEntity'
import { createIdlePose, updateIdlePose } from './worldEntityIdlePose'
import { graphActiveDialogue, graphHasDialogueToken } from './worldScenarioGraph'
import { startWorldScenario } from './worldScenarioImport'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from './worldScenarioRuntime'
import { advanceWorldSimulationSteps } from './worldSimulationRuntime'
import { getWorldStoryActions } from './worldStoryActions'

it('animates both sides of the real temple dialogue without moving, commanding or advancing the cast', () => {
  let serial = 0
  const { plan, world } = startWorldScenario(createJourneyWestScenario(), key => key + ++serial)!
  const options = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false }
  const ready = advanceWorldScenarios({ ...world, paused: false }, { plan, enableAi: false })
  const [action] = getWorldStoryActions(ready, plan.structures)
  expect(action.label).toBe('古寺启程')
  const issued = issueWorldEntityCommand(ready, action.actorId, action.command)
  expect(issued.ok).toBe(true)
  let scene = issued.world
  for (let i = 0; i < 120 && !scene.scenarios.some(graphHasDialogueToken); ++i) {
    scene = advanceWorldSimulationSteps(scene, plan, 1, options)
  }
  const main = scene.scenarios.find(graphHasDialogueToken)!
  const cast = [E.tang, E.wukong, E.bajie, E.wujing, E.whiteHorse]
  const actor = (id: string) => scene.entities.find(e => e.autonomy.decisionKey === id)!
  const poses = cast.map(createIdlePose)
  for (const [lineIndex, speaker] of [E.tang, E.wukong].entries()) {
    const stage = scene.scenarios.find(s => s.id === main.id)!
    expect(graphActiveDialogue(scene, stage)).toMatchObject({ stageId: 'xy-m1-say', lineIndex })
    expect(actor(speaker).speech?.message).toBe('scenario-dialogue')
    expect(scene.paused).toBe(false)
    const initial = cast.map(id => ({ ...actor(id).transform }))
    const hands: number[] = []
    const startingTime = scene.elapsedSeconds
    for (let i = 0; i < 15; i++) {
      scene = advanceWorldSimulationSteps(scene, plan, 1, options)
      for (const [j, id] of cast.entries()) {
        const entity = actor(id)
        expect(entity.behaviorState).toBe('idle')
        expect(entity.activeCommand).toBeUndefined()
        expect(entity.transform).toEqual(initial[j])
        updateIdlePose(poses[j], entity, scene.elapsedSeconds, .1, scene.paused, false)
      }
      hands.push(poses[lineIndex].leftArm)
    }
    expect(scene.elapsedSeconds - startingTime).toBeCloseTo(1.5)
    expect(Math.max(...hands) - Math.min(...hands)).toBeGreaterThan(.25)
    expect(poses[lineIndex].emphasis).toBeGreaterThan(.99)
    expect(poses[1 - lineIndex].emphasis).toBeLessThan(.01)
    expect(new Set(poses.map(pose => pose.pitch)).size).toBe(5)
    scene = advanceWorldScenarioDialogue(scene, stage.id, { plan })
  }
  expect(getWorldStoryActions(scene, plan.structures).map(a => a.label)).toContain('步入白虎岭')
})

it('holds the last pose on pause and yields to movement, hit reactions, falls and non-story actors', () => {
  const actor = createWorldEntity(worldEntityDefinitionById.get('priest')!, { id: 'actor' })
  const story = { ...actor, storylineId: 'scene' }
  const pose = createIdlePose(actor.id)
  updateIdlePose(pose, story, 1, .05, false, false)
  const held = { ...pose }
  expect(held.leftArm).not.toBe(0)
  updateIdlePose(pose, story, 2, .05, true, false)
  expect(pose).toEqual(held)
  const rest = createIdlePose(actor.id)
  for (const other of [actor, { ...story, health: 0 }, { ...story, behaviorState: 'moving' as const },
    { ...story, behaviorState: 'attacking' as const }, { ...story, combat: { ...actor.combat, lastDamagedAtSeconds: 1 } }]) {
    Object.assign(pose, held)
    updateIdlePose(pose, other, 1, .05, false, false)
    expect(pose).toEqual(rest)
  }
  Object.assign(pose, held)
  updateIdlePose(pose, story, 1, .05, false, true)
  expect(pose).toEqual(rest)
})

import type { WorldState } from '../types/world'
import { stepWorldSimulation } from './worldSimulation'
import { parseStoredWorldState } from './worldEntity'
import { describe, expect, it } from 'vitest'
import { createDefaultWorldScenarios } from '../data/worldScenarios'
import { startWorldScenario } from './worldScenarioImport'
import { graphActiveDialogue, graphHasDialogueToken } from './worldScenarioGraph'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from './worldScenarioRuntime'
import { getWorldStoryActions } from './worldStoryActions'

const setupScenario = () => startWorldScenario(createDefaultWorldScenarios('zh-CN')[0])!
const setup = () => setupScenario().world
const beginDialogue = (world = setup()) => {
  const action = getWorldStoryActions(world)[0]
  const targetId = 'target' in action.command ? action.command.target.id : ''
  return advanceWorldScenarios({ ...world, events: [{ id: 'investigate', type: 'interaction', actorId: action.actorId, targetId, timeSeconds: world.elapsedSeconds }] })
}

describe('player-facing story actions', () => {
  it('offers the current investigation without leaking locked objectives or recruitment', () => {
    expect(getWorldStoryActions(setup()).map(action => action.label)).toEqual(['询问北路斥候'])
  })
  it('hides actions for paused authoring flows, hidden targets and unavailable actors', () => {
    const world = setup()
    expect(getWorldStoryActions({ ...world, scenarios: world.scenarios.map(scenario => ({ ...scenario, enabled: false })) })).toEqual([])
    const action = getWorldStoryActions(world)[0]
    expect(getWorldStoryActions({ ...world, hiddenTargets: [{ kind: 'entity', id: action.actorId }] })).toEqual([])
    expect(getWorldStoryActions({ ...world, entities: world.entities.map(entity => ({ ...entity, controller: 'ai' })) })).toEqual([])
  })
  it('advances one dialogue line without advancing simulation time or applying future consequences', () => {
    const world = beginDialogue()
    const scenario = world.scenarios.find(candidate => graphHasDialogueToken(candidate))!
    expect(getWorldStoryActions(world)).toEqual([])
    const next = advanceWorldScenarioDialogue(world, scenario.id)
    expect(next.elapsedSeconds).toBe(world.elapsedSeconds)
    expect(next.paused).toBe(world.paused)
    expect(graphActiveDialogue(next, next.scenarios.find(candidate => candidate.id === scenario.id)!)?.lineIndex).toBe(1)
    expect((next.narrative.cluesByEntityId[next.entities.find(entity => entity.controller === 'player')!.id] ?? []).filter(clue => clue.id === 'gray-raven-broken-arrow')).toHaveLength(0)
  })
  it('completes through the runtime, unlocks a meaningful optional companion, and applies effects once', () => {
    const setupResult = setupScenario()
    let world = beginDialogue(setupResult.world)
    const scenarioId = world.scenarios.find(candidate => graphHasDialogueToken(candidate))!.id
    for (let i = 0; i < 3; i++) world = advanceWorldScenarioDialogue(world, scenarioId)
    expect(getWorldStoryActions(world, setupResult.plan.structures).map(action => action.label)).toEqual(['前往采石场查证', '邀请艾琳同行', '向玛拉打听使者来历'])
    expect((world.narrative.cluesByEntityId[world.entities.find(entity => entity.controller === 'player')!.id] ?? []).filter(clue => clue.id === 'gray-raven-broken-arrow')).toHaveLength(1)
    expect(advanceWorldScenarioDialogue(world, scenarioId)).toBe(world)
  })
  it('keeps incoming NPC small talk from making a player recruitment decision', () => {
    let world = beginDialogue()
    const scenarioId = world.scenarios.find(candidate => graphHasDialogueToken(candidate))!.id
    for (let i = 0; i < 3; i++) world = advanceWorldScenarioDialogue(world, scenarioId)
    const invitation = getWorldStoryActions(world).find(action => action.label === '邀请艾琳同行')!
    const eileenId = 'target' in invitation.command ? invitation.command.target.id : ''
    let approaching: WorldState = {
      ...world, paused: false,
      entities: world.entities.filter(entity => [eileenId, invitation.actorId].includes(entity.id)).map(entity => entity.id === eileenId
        ? { ...entity, transform: { ...entity.transform, x: 1.4, z: 0 }, activeCommand: { type: 'interact', target: { kind: 'entity', id: invitation.actorId } }, commandQueue: [] }
        : { ...entity, transform: { ...entity.transform, x: 0, z: 0 }, activeCommand: undefined, commandQueue: [] }),
    }
    for (let i = 0; i < 10; i++) approaching = stepWorldSimulation(approaching, [], .1)
    expect(approaching.events.some(event => event.type === 'interaction' && event.actorId === eileenId && event.targetId === invitation.actorId)).toBe(true)
    const otherScenario = advanceWorldScenarios(approaching).scenarios.find(scenario => scenario.id !== scenarioId)!
    expect(graphHasDialogueToken(otherScenario)).toBe(false)
    expect(getWorldStoryActions(parseStoredWorldState(approaching, approaching.planId)!).map(action => action.label)).toContain('邀请艾琳同行')
  })
})

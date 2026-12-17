import { describe, expect, it } from 'vitest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { createJourneyWestScenario, JOURNEY_WEST_ENTITY_IDS as ids } from '../data/worldScenarioJourneyWest'
import type { WorldEntity, WorldEntityCommand } from '../types/world'
import { getCommandLocks, getLockedActorState, getNextCommandSource, yieldsToFactionCombat } from './worldCommandPolicy'
import { createEmptyWorldState, issueWorldEntityCommand, joinWorldParty } from './worldEntity'
import { stepWorldSimulation } from './worldSimulation'
import { chooseSupportIntent, hasUrgentHealingNeed } from './worldSupportPolicy'

// Keep the authored actors, but control geometry and distances independently
// of the map so that a building edit cannot invalidate a command regression.
const cast = createJourneyWestScenario().world.entities
const actor = (id: string, x: number): WorldEntity => {
  const source = cast.find(entity => entity.id === id)!
  return {
    ...source, controller: id === ids.tang ? source.controller : 'player',
    transform: { ...source.transform, x, y: 0, z: 0 },
  }
}
const follow = (id: string) => ({ type: 'follow', target: { kind: 'entity', id } } as const)
const heal = worldEntityDefinitionById.get('priest')!.support!.heal!

describe('simulation command ownership', () => {
  it('lets a queued explicit order take over an automatic escort, not an existing manual follow', () => {
    const tang = actor(ids.tang, 0)
    const bajie = actor(ids.bajie, 9)
    const horse = actor(ids.whiteHorse, -7)
    const party = joinWorldParty({ ...createEmptyWorldState('escort'), entities: [tang, bajie, horse] }, tang.id, bajie.id)
    const escort = stepWorldSimulation(party, [])
    expect(escort.entities[0].activeCommand).toEqual({ ...follow(bajie.id), autonomous: true })

    const ordered = issueWorldEntityCommand(escort, tang.id, follow(horse.id)).world
    const suspended = stepWorldSimulation(ordered, [], .1, [], { suspendAutomaticControllers: true })
    expect(suspended.entities[0].activeCommand).toEqual(follow(horse.id))
    expect(suspended.entities[0].commandQueue).toEqual([])

    const pending = issueWorldEntityCommand(suspended, tang.id, follow(bajie.id)).world
    const next = stepWorldSimulation(pending, [])
    expect(next.entities[0].activeCommand).toEqual(follow(horse.id))
    expect(next.entities[0].commandQueue).toEqual([follow(bajie.id)])
  })

  it('suspends new decisions, not the queue, and never trades scripted speech for combat', () => {
    const tang = actor(ids.tang, 0)
    expect(getNextCommandSource(tang, undefined, true)).toBe('idle')
    expect(getNextCommandSource(tang, undefined)).toBe('automatic')
    expect(getNextCommandSource({ ...tang, controller: 'player' }, undefined)).toBe('idle')
    const greeting: WorldEntityCommand = { type: 'interact', target: { kind: 'entity', id: ids.bajie } }
    expect(yieldsToFactionCombat(greeting)).toBe(true)
    expect(yieldsToFactionCombat({ ...greeting, speechText: '悟空，且慢。' })).toBe(false)
  })

  it('clears reserve and dialogue orders but preserves speech, then releases the actor', () => {
    const tang = actor(ids.tang, 0)
    tang.activeCommand = follow(ids.bajie)
    tang.commandQueue = [follow(ids.whiteHorse)]
    tang.speech = { message: 'scenario-dialogue', text: '悟空，且慢。', expiresAtSeconds: 4 }
    for (const owner of ['reservePartyMemberIds', 'narrativeLockedEntityIds'] as const) {
      const locks = getCommandLocks(createEmptyWorldState('locked'))
      locks[owner].add(tang.id)
      const locked = getLockedActorState(tang, 0, locks)!
      expect(locked).toMatchObject({ activeCommand: undefined, commandQueue: [], speech: tang.speech, behaviorState: 'idle' })
      locks[owner].clear()
      expect(getLockedActorState(locked, 0, locks)).toBeUndefined()
    }
  })

  it('lets a downed ally preempt healing, even when the healer was attacking', () => {
    const tang = actor(ids.tang, 0)
    const bajie = actor(ids.bajie, 8)
    const horse = actor(ids.whiteHorse, -3)
    const enemy = { ...actor(ids.wukong, 5), factionId: 'red' }
    tang.activeCommand = { type: 'attack', target: { kind: 'entity', id: enemy.id }, autonomous: true }
    bajie.health = 1
    bajie.combat = { ...bajie.combat, downedUntilSeconds: 8 }
    horse.health = 10
    const next = stepWorldSimulation({ ...createEmptyWorldState('revive'), entities: [tang, bajie, horse, enemy] }, [])
    expect(next.entities[0].activeCommand).toEqual({ type: 'revive', target: { kind: 'entity', id: bajie.id }, autonomous: true })
    expect(next.entities[2].health).toBe(10)
  })
})

describe('support priorities', () => {
  const context = () => {
    const tang = actor(ids.tang, 0)
    return {
      entity: tang, index: 0, entities: [tang, actor(ids.bajie, 9), actor(ids.whiteHorse, -7.5)],
      parties: [], locks: getCommandLocks(createEmptyWorldState('support')), hiddenEntityIds: new Set<string>(),
      healingAssignments: new Map<string, 'approaching' | 'treated'>(), previousEscortId: ids.bajie,
      detectionRangeStuds: 14, attackRangeStuds: 6.5, timeSeconds: .1, downedAtSeconds: 0,
    }
  }

  it('keeps the previous escort through the 1.5-stud margin, but never keeps a locked escort', () => {
    const ctx = context()
    expect(chooseSupportIntent(heal, ctx)).toMatchObject({ kind: 'follow', allyId: ids.bajie, forHealing: false })
    ctx.entities[2].transform.x = -7.49
    expect(chooseSupportIntent(heal, ctx)).toMatchObject({ kind: 'follow', allyId: ids.whiteHorse })
    ctx.entities[2].transform.x = -7.5
    ctx.locks.narrativeLockedEntityIds.add(ids.bajie)
    expect(chooseSupportIntent(heal, ctx)).toMatchObject({ kind: 'follow', allyId: ids.whiteHorse })
  })

  it('uses the live assignment ledger: in-range treatment beats a more injured distant ally', () => {
    const ctx = context()
    const [, bajie, horse] = ctx.entities
    bajie.health = 5
    horse.transform.x = -5
    horse.health = horse.maxHealth * .8
    ctx.healingAssignments.set(horse.id, 'approaching')
    expect(chooseSupportIntent(heal, ctx)).toEqual({ kind: 'treat', allyIndex: 2 })
    expect(ctx.healingAssignments.get(horse.id)).toBe('approaching')
    ctx.healingAssignments.set(horse.id, 'treated')
    expect(chooseSupportIntent(heal, ctx)).toEqual({ kind: 'follow', allyId: bajie.id, range: heal.rangeStuds, forHealing: true })
    expect(hasUrgentHealingNeed(ctx.entity, ctx.entities, ctx.hiddenEntityIds, heal, ctx.timeSeconds)).toBe(true)
    ctx.hiddenEntityIds.add(bajie.id)
    expect(hasUrgentHealingNeed(ctx.entity, ctx.entities, ctx.hiddenEntityIds, heal, ctx.timeSeconds)).toBe(false)
  })
})

import { expect, it } from 'vitest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { createEmptyWorldState, createWorldEntity } from './worldEntity'
import { hiddenActorIds } from './worldActorStatus'
import { issueSquadOrder, nextSquadAlly, squadPing } from './firstPersonSquad'
import { applyFirstPersonCombatHit } from './firstPersonCombatHit'
import type { WorldState } from '../types/world'

const unit = (id: string, factionId: string, x: number) => createWorldEntity(worldEntityDefinitionById.get('knight')!, {
  id, factionId, controller: 'player', transform: { x, y: 0, z: 0, rotationRadians: 0 },
})
const leader = unit('leader', 'blue', 0)
const down = unit('down', 'blue', 1)
down.combat.downedUntilSeconds = 10
const world: WorldState = {
  ...createEmptyWorldState('manual'),
  entities: [leader, down, unit('hidden', 'blue', 1), unit('ally', 'blue', 2), unit('far', 'blue', 35),
    unit('secret', 'red', 0), unit('enemy', 'red', 2)],
  hiddenTargets: [{ kind: 'entity', id: 'hidden' }, { kind: 'entity', id: 'secret' }],
}

it('skips hidden and downed allies and respects command range', () => {
  expect(nextSquadAlly(world, leader.id)?.id).toBe('ally')
  const result = issueSquadOrder(world, leader.id, { kind: 'rally' })!
  expect(result.count).toBe(1)
  expect(result.world.entities[3].activeCommand?.type).toBe('follow')
  expect(world.entities[3].activeCommand).toBeUndefined()
  expect(issueSquadOrder(world, leader.id, { kind: 'move', x: NaN, y: 0, z: 4 })).toBeUndefined()
})

it('revalidates attack pings and excludes hidden actors from splash damage', () => {
  const { order } = squadPing(leader, world.entities, world, hiddenActorIds(world), 0, leader.transform)
  expect(order).toMatchObject({ kind: 'attack', targetEntityId: 'enemy' })
  expect(issueSquadOrder({ ...world, hiddenTargets: [...world.hiddenTargets, { kind: 'entity', id: 'enemy' }] }, leader.id, order)).toBeUndefined()
  const hit = applyFirstPersonCombatHit(world, { actorId: leader.id, roleId: 'knight', radius: 4, damage: 10, splashRatio: .5, impact: leader.transform })
  expect(hit.entities[5]).toBe(world.entities[5])
  expect(hit.entities[6].health).toBe(world.entities[6].health - 10)
})

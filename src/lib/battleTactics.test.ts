import { describe, expect, it } from 'vitest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { createEmptyWorldState, createWorldEntity } from './worldEntity'
import { stepWorldSimulation } from './worldSimulation'

const actor = (id: string, role = 'knight', x = 0, z = 0, enemy = false) =>
  createWorldEntity(worldEntityDefinitionById.get(role)!, {
    id, controller: enemy ? 'player' : 'rule', factionId: enemy ? 'red' : 'blue', transform: { x, z },
  })

const recovering = (role: string, autonomous = true) => {
  const unit = actor('unit', role)
  unit.activeCommand = { type: 'attack', target: { kind: 'entity', id: 'enemy' }, autonomous }
  unit.combat = { ...unit.combat, attackTargetId: 'enemy', castCount: 1, cooldownRemainingSeconds: 1.2 }
  return unit
}

const tick = (...entities: ReturnType<typeof actor>[]) =>
  stepWorldSimulation({ ...createEmptyWorldState('test'), paused: false, entities }, [], .1)

describe('free battle tactics', () => {
  const enemy = actor('enemy', 'knight', 0, 3, true)

  it('backs away between shots and fires again', () => {
    let world = tick(recovering('archer'), enemy)
    expect(world.entities[0].transform.z).toBeLessThan(0)
    for (let i = 0; i < 16; i++) world = stepWorldSimulation(world, [], .1)
    expect(world.entities[0].combat.castCount).toBeGreaterThan(1)
  })

  it('respects explicit attacks and story actors', () => {
    expect(tick(recovering('archer', false), enemy).entities[0].transform.z).toBe(0)
    expect(tick({ ...recovering('archer'), storylineId: 'road' }, enemy).entities[0].transform.z).toBe(0)
  })

  it('only yields the front line with support', () => {
    const hurt = { ...recovering('knight'), health: 10 }
    const ally = actor('ally', 'knight', 2, 1)
    ally.activeCommand = hurt.activeCommand
    expect(tick(hurt, enemy).entities[0].transform.z).toBeGreaterThanOrEqual(0)
    expect(tick(hurt, enemy, ally).entities[0].transform.z).toBeLessThan(0)
  })

  it('shares targets during the opening tick', () => {
    const line = [-4, -2, 0, 2, 4].map(x => actor(String(x), 'knight', x))
    const world = tick(...line, actor('a', 'knight', 0, 6, true), actor('b', 'knight', 0, 8, true))
    const targets = world.entities.slice(0, line.length).map(({ activeCommand: cmd }) =>
      cmd?.type === 'attack' ? cmd.target.id : undefined)
    expect(new Set(targets)).toEqual(new Set(['a', 'b']))
  })
})

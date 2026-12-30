import { describe, expect, it } from 'vitest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { createEmptyWorldState, createWorldEntity } from './worldEntity'
import { stepWorldSimulation } from './worldSimulation'
import { advanceStamina, canRun, wantsTacticalRun } from './worldStamina'

const actor = (role = 'archer') => createWorldEntity(worldEntityDefinitionById.get(role)!, {
  controller: 'rule', id: role, factionId: 'blue', transform: { x: 0, z: 0 },
})

describe('stamina', () => {
  it('sustains five seconds, rests before recovery and requires 30% before restarting', () => {
    const unit = actor()
    let energy = unit.stamina
    for (let i = 0; i < 50; i++) energy = advanceStamina(energy, true, .1)
    expect(energy).toMatchObject({ value: 0, exhausted: true, running: false })
    expect(canRun(unit, energy)).toBe(false)
    energy = advanceStamina(energy, false, .8)
    expect(energy?.value).toBe(0)
    energy = advanceStamina(energy, false, 1.8)
    expect(canRun(unit, energy)).toBe(false)
    energy = advanceStamina(energy, false, .1)
    expect(canRun(unit, energy)).toBe(true)
    expect(advanceStamina(energy, false, 5)).toBeUndefined()
  })

  it('conserves a reserve, prioritizes rescues and does not let vehicles sprint', () => {
    const unit = actor()
    expect(wantsTacticalRun(actor('catapult'), 30, 'pursue')).toBe(false)
    expect(wantsTacticalRun(unit, 5, 'pursue')).toBe(false)
    unit.stamina = advanceStamina(undefined, true, 3)
    expect(wantsTacticalRun(unit, 5, 'pursue')).toBe(true)
    unit.stamina = advanceStamina(unit.stamina, false, .1)
    expect(wantsTacticalRun(unit, 12, 'follow')).toBe(false)
    expect(wantsTacticalRun(unit, 12, 'rescue')).toBe(true)
  })

  it('accelerates an actual chase while respecting authored movement and the original snapshot', () => {
    const unit = actor('knight')
    const target = createWorldEntity(worldEntityDefinitionById.get('archer')!, {
      id: 'enemy', controller: 'player', factionId: 'red', transform: { x: 0, z: 16 },
    })
    unit.activeCommand = { type: 'attack', target: { kind: 'entity', id: target.id } }
    const world = { ...createEmptyWorldState('test'), paused: false, entities: [unit, target] }
    const run = stepWorldSimulation(world, [], .1)
    const walk = stepWorldSimulation({ ...world, entities: [{ ...unit, storylineId: 'road' }, target] }, [], .1)
    expect(run.entities[0].stamina).toMatchObject({ value: 98, running: true })
    expect(run.entities[0].transform.z).toBeGreaterThan(walk.entities[0].transform.z)
    expect(walk.entities[0].stamina).toBeUndefined()
    expect(unit.stamina).toBeUndefined()
  })
})

it('keeps a retreat reserve even during a sustained chase', () => {
  const unit = actor('knight')
  unit.stamina = advanceStamina(undefined, true, 4)
  expect(wantsTacticalRun(unit, 20, 'pursue')).toBe(false)
  expect(wantsTacticalRun(unit, 20, 'follow')).toBe(false)
  expect(wantsTacticalRun(unit, 2, 'retreat')).toBe(true)
  unit.stamina = advanceStamina(unit.stamina, false, 1)
  expect(wantsTacticalRun(unit, 20, 'pursue')).toBe(false)
})

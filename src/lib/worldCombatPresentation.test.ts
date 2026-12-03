import { describe, expect, it } from 'vitest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { createWorldEntity } from './worldEntity'
import { getVisibleWorldCombatNumbers, getWorldCombatPresentationPhase, getWorldKnockdownPose, getWorldKnockdownRecoveryAt, recordWorldCombatNumber } from './worldCombatPresentation'

describe('combat presentation phase', () => {
  it('falls once in the impact direction and stays down before recovering', () => {
    const entity = createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'fallen' })
    entity.combat.knockdown = { startedAtSeconds: 2, landedAtSeconds: 2.4, directionX: 1, directionZ: 0 }
    const at = (seconds: number) => getWorldKnockdownPose(entity, seconds)?.amount
    const recoveredAt = getWorldKnockdownRecoveryAt(2, 2.4)
    expect(at(2)).toBe(0)
    expect(at(2.13)).toBeCloseTo(.5)
    expect(getWorldKnockdownPose(entity, 2.5)).toEqual({ amount: 1, directionX: 1, directionZ: 0 })
    expect(at(recoveredAt - .19)).toBeCloseTo(.5)
    expect(at(recoveredAt + .01)).toBeUndefined()
    entity.health = 0
    expect(at(recoveredAt + 1)).toBe(1)
  })

  it('eases into the final pose on a direct defeat', () => {
    const entity = createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'defeated' })
    entity.health = 0
    entity.combat.lastDamagedAtSeconds = 2
    expect(getWorldKnockdownPose(entity, 2)?.amount).toBe(0)
    expect(getWorldKnockdownPose(entity, 2.13)?.amount).toBeCloseTo(.5)
    expect(getWorldKnockdownPose(entity, 3)?.amount).toBe(1)
  })

  it('keeps simultaneous hits and healing independently visible', () => {
    const start = { cooldownRemainingSeconds: 0 }
    const damage = recordWorldCombatNumber(start, 'damage', 14, 2)
    const secondDamage = recordWorldCombatNumber(damage, 'damage', 9, 2)
    const mixed = recordWorldCombatNumber(secondDamage, 'heal', 10, 2.2)
    expect(getVisibleWorldCombatNumbers(mixed, 2.3)).toEqual([
      { sequence: 0, kind: 'damage', amount: 14, timeSeconds: 2 },
      { sequence: 1, kind: 'damage', amount: 9, timeSeconds: 2 },
      { sequence: 2, kind: 'heal', amount: 10, timeSeconds: 2.2 },
    ])
    expect(getVisibleWorldCombatNumbers(mixed, 3.3)).toEqual([mixed.numbers?.[2]])
    expect(getVisibleWorldCombatNumbers(mixed, 3.5)).toEqual([])
  })

  it('bounds a burst of hits and discards older entries', () => {
    let combat = { cooldownRemainingSeconds: 0 }
    for (let hit = 0; hit < 12; hit += 1) combat = recordWorldCombatNumber(combat, 'damage', 5, 1)
    expect(getVisibleWorldCombatNumbers(combat, 1)).toHaveLength(8)
    const heal = recordWorldCombatNumber(combat, 'heal', 8, 3)
    expect(getVisibleWorldCombatNumbers(heal, 3)).toEqual([{ sequence: 12, kind: 'heal', amount: 8, timeSeconds: 3 }])
    expect(recordWorldCombatNumber(heal, 'heal', 0, 3)).toBe(heal)
  })

  it('distinguishes windup, recovery and hurt without changing combat rules', () => {
    const definition = worldEntityDefinitionById.get('knight')!
    const entity = createWorldEntity(definition, { id: 'knight' })
    entity.behaviorState = 'attacking'
    entity.combat.cooldownRemainingSeconds = definition.combat.windupSeconds
    expect(getWorldCombatPresentationPhase(entity, definition, 1)).toBe('windup')
    entity.combat.cooldownRemainingSeconds = definition.combat.cooldownSeconds
    expect(getWorldCombatPresentationPhase(entity, definition, 1)).toBe('recover')
    entity.combat.damageIndicatorExpiresAtSeconds = 2
    expect(getWorldCombatPresentationPhase(entity, definition, 1)).toBe('hurt')
  })
})

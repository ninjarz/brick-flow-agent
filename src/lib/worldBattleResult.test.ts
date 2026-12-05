import { expect, it } from 'vitest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import type { WorldPendingImpact } from '../types/world'
import { countBattleFactions, getWorldBattleResult } from './worldBattleResult'
import { createWorldEntity } from './worldEntity'

it('waits for projectiles already in flight before declaring a win or draw', () => {
  const knight = worldEntityDefinitionById.get('knight')!
  const blue = createWorldEntity(knight, { id: 'blue', factionId: 'blue' })
  const red = createWorldEntity(knight, { id: 'red', factionId: 'red' })
  blue.combat.totals = { damage: 14, healing: 0, defeats: 1 }
  red.health = 0
  const units = [blue, red]
  const stone: WorldPendingImpact = {
    id: 'last-stone', actorId: red.id, target: { kind: 'entity', id: blue.id },
    damage: 40, projectileKind: 'stone', impactAtSeconds: 3, impactPoint: { x: 0, y: 0, z: 0 },
  }
  expect(getWorldBattleResult(countBattleFactions(units), units, [stone])).toBeUndefined()
  expect(getWorldBattleResult(countBattleFactions(units), units, [])).toBe('blue')
  blue.health = 0
  expect(getWorldBattleResult(countBattleFactions(units), units, [])).toBe('draw')
})

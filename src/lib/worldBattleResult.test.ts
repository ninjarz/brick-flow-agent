import { expect, it } from 'vitest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import type { WorldPendingImpact, WorldScenarioRuntime } from '../types/world'
import { countBattleFactions, getWorldBattleResult, hasScriptedBattleOutcome, usesTwoTeamResult } from './worldBattleResult'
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

it('suppresses faction results in an authored story without changing sandbox outcomes', () => {
  const knight = worldEntityDefinitionById.get('knight')!
  const blue = createWorldEntity(knight, { id: 'blue', factionId: 'blue' })
  const red = createWorldEntity(knight, { id: 'red', factionId: 'red' })
  blue.combat.totals = { damage: 50, healing: 0, defeats: 1 }
  red.health = 0
  const entities = [blue, red]
  const counts = countBattleFactions(entities)
  const script: WorldScenarioRuntime = {
    id: 'test-story', assetId: 'test-story', title: 'Story', description: '', enabled: false,
    processedEventIds: [],
    graph: { nodes: [{ id: 'ending', kind: 'outcome', outcomeId: 'end' }], edges: [] },
  }
  expect(getWorldBattleResult(counts, entities, [], hasScriptedBattleOutcome([script]))).toBeUndefined()
  expect(getWorldBattleResult(counts, entities, [], hasScriptedBattleOutcome([{ ...script, enabled: true }]))).toBeUndefined()
  expect(getWorldBattleResult(counts, entities, [])).toBe('blue')
})

it('does not announce a red/blue result while a third team is involved', () => {
  const actors = ['blue', 'red', 'neutral'].map(factionId => ({ factionId }))
  expect(usesTwoTeamResult({}, actors)).toBe(true)
  expect(usesTwoTeamResult({}, [...actors, { factionId: 'mountain' }])).toBe(false)
  for (const relation of ['hostile', 'allied'] as const) {
    const diplomacy = { factionRelations: [{ a: 'blue', b: 'neutral', relation }] }
    expect(usesTwoTeamResult(diplomacy, actors)).toBe(false)
    expect(usesTwoTeamResult(diplomacy, actors.slice(0, 2))).toBe(true)
  }
  expect(usesTwoTeamResult({ factionRelations: [{ a: 'red', b: 'blue', relation: 'allied' }] }, actors)).toBe(false)
})

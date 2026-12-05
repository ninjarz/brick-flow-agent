import type { WorldEntity, WorldPendingImpact } from '../types/world'

export const battleFactions = ['blue', 'red'] as const
type BattleFaction = typeof battleFactions[number]

export const countBattleFactions = (entities: readonly WorldEntity[]) => {
  const counts = { blue: { alive: 0, total: 0 }, red: { alive: 0, total: 0 } }
  for (const { factionId, health } of entities) {
    if (factionId !== 'blue' && factionId !== 'red') continue
    counts[factionId].total += 1
    if (health > 0) counts[factionId].alive += 1
  }
  return counts
}

export const getWorldBattleResult = (
  counts: ReturnType<typeof countBattleFactions>,
  entities: readonly WorldEntity[],
  pendingImpacts: readonly WorldPendingImpact[],
): BattleFaction | 'draw' | undefined => {
  if (!counts.blue.total || !counts.red.total || (counts.blue.alive && counts.red.alive)) return
  // Let stones and arrows already in flight land before announcing a result.
  if (pendingImpacts.length > 0) return
  // An authored scene can already contain downed units when it opens.
  if (!entities.some(entity => (entity.factionId === 'blue' || entity.factionId === 'red')
    && (entity.combat.totals?.defeats ?? 0) > 0)) return
  if (!counts.blue.alive && !counts.red.alive) return 'draw'
  return counts.blue.alive ? 'blue' : 'red'
}

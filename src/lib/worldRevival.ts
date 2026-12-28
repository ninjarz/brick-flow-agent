import type { WorldEntity } from '../types/world'
import { getWorldEntityCollisionRadius } from './worldEntityCollision'
import { recordWorldCombatNumber } from './worldCombatPresentation'

export const reviveVerticalReach = 2.5

export function withinReviveReach(actor: WorldEntity, target: WorldEntity, range: number) {
  const a = actor.transform, b = target.transform
  if (Math.abs(a.y - b.y) > reviveVerticalReach) return false
  const radius = getWorldEntityCollisionRadius(actor) + getWorldEntityCollisionRadius(target)
  return Math.hypot(a.x - b.x, a.z - b.z) <= radius + range
}

export function restoreRevivedUnit(target: WorldEntity, healer: WorldEntity, ratio: number, now: number): WorldEntity {
  const health = Math.max(target.health, 1, Math.round(target.maxHealth * ratio))
  return {
    ...target, health, activeCommand: undefined, commandQueue: [], behaviorState: 'idle',
    navigation: { status: 'idle', path: [], pathIndex: 0 },
    speech: { message: 'revived', targetName: healer.name, expiresAtSeconds: now + 3 },
    combat: recordWorldCombatNumber({
      ...target.combat, buffs: undefined, cooldownRemainingSeconds: 0, attackTargetId: undefined, downedUntilSeconds: undefined,
    }, 'heal', health - target.health, now),
    autonomy: { ...target.autonomy, nextDecisionAtSeconds: Math.max(target.autonomy.nextDecisionAtSeconds, now + 2) },
  }
}

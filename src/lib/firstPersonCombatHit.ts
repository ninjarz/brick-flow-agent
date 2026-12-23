import { addWorldCombatTotals } from './worldCombatTotals'
import { recordWorldCombatNumber } from './worldCombatPresentation'
import { isWorldEntityDowned } from './worldScenarioExtensions'
import { allied } from './worldCombatDiplomacy'
import type { WorldState } from '../types/world'
import type { FirstPersonCombatHit } from '../components/scene/ThirdPersonCharacterController'

export function applyFirstPersonCombatHit(current: WorldState, hit: FirstPersonCombatHit, onHitEnemy?: () => void): WorldState {
  const actor = current.entities.find((e) => e.id === hit.actorId)
  if (!actor) return current
  const timeSeconds = current.elapsedSeconds
  const lightningDamage = hit.lightningDamage
  let closestId = ''
  let closestDist = Infinity
  const candidates = new Map<string, { isAlly: boolean }>()
  for (const candidate of current.entities) {
    if (candidate.health <= 0 || (lightningDamage && !lightningDamage.has(candidate.id))) continue
    const isSelf = candidate.id === actor.id
    if (isSelf && !hit.canHealSelf) continue
    const dx = candidate.transform.x - hit.impact.x
    const dz = candidate.transform.z - hit.impact.z
    const dist = Math.hypot(dx, dz)
    if (!lightningDamage && dist > hit.radius + 0.9) continue
    const isAlly = isSelf || allied(current, actor, candidate)
    if (!isAlly && isWorldEntityDowned(candidate, timeSeconds)) continue
    candidates.set(candidate.id, { isAlly })
    if (!lightningDamage && !isAlly && dist < closestDist) {
      closestDist = dist
      closestId = candidate.id
    }
  }
  if (candidates.size === 0) return current
  let changed = false
  let hitEnemy = false
  const healAmount = hit.healAmount ?? 10
  const totals = { damage: 0, healing: 0, defeats: 0 }
  const updatedEntities = current.entities.map((entity) => {
    const entry = candidates.get(entity.id)
    if (!entry) return entity
    if (entry.isAlly) {
      if (!hit.healAllies || entity.health >= entity.maxHealth) return entity
      changed = true
      const nextHealth = Math.min(entity.maxHealth, entity.health + healAmount)
      totals.healing += nextHealth - entity.health
      const healed = Math.max(1, Math.round(nextHealth - entity.health))
      const nextCombat = recordWorldCombatNumber(entity.combat, 'heal', healed, timeSeconds)
      return {
        ...entity,
        health: nextHealth,
        combat: nextHealth > 1 && nextCombat.downedUntilSeconds !== undefined
          ? { ...nextCombat, downedUntilSeconds: undefined }
          : nextCombat,
      }
    }
    const baseDamage = lightningDamage ? (lightningDamage.get(entity.id) ?? 0)
      : entity.id === closestId ? hit.damage : Math.round(hit.damage * hit.splashRatio)
    if (baseDamage <= 0) return entity
    const amount = lightningDamage && entity.combat.isBlocking ? Math.max(1, Math.round(baseDamage * 0.5)) : baseDamage
    changed = true
    hitEnemy = true
    const nextHealth = Math.max(0, entity.health - amount)
    const defeated = nextHealth <= 0
    totals.damage += entity.health - nextHealth
    if (defeated) totals.defeats += 1
    return {
      ...entity,
      health: nextHealth,
      behaviorState: defeated ? ('dead' as const) : entity.behaviorState,
      activeCommand: defeated ? undefined : entity.activeCommand,
      commandQueue: defeated ? [] : entity.commandQueue,
      combat: recordWorldCombatNumber({ ...entity.combat, lastAttackerId: actor.id }, 'damage', amount, timeSeconds),
    }
  })
  if (hitEnemy) onHitEnemy?.()
  if (!changed) return current
  const actorIndex = updatedEntities.findIndex((entity) => entity.id === actor.id)
  const updatedActor = updatedEntities[actorIndex]
  updatedEntities[actorIndex] = {
    ...updatedActor,
    combat: { ...updatedActor.combat, totals: addWorldCombatTotals(updatedActor.combat.totals, totals) },
  }
  return { ...current, entities: updatedEntities }
}

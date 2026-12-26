import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import type { WorldEntity, WorldState } from '../types/world'
import { addWorldCombatTotals } from './worldCombatTotals'
import { recordWorldCombatNumber } from './worldCombatPresentation'
import { isWorldEntityDowned } from './worldScenarioExtensions'
import { allied, type Diplomacy } from './worldCombatDiplomacy'

export type FirstPersonCombatHit = {
  actorId: string
  roleId: string
  impact: { x: number; y: number; z: number }
  radius: number
  damage: number
  splashRatio: number
  lightningDamage?: ReadonlyMap<string, number>
  reviveId?: string
  healAllies?: boolean
  healAmount?: number
  canHealSelf?: boolean
  brickId?: string
}

export function revivalTarget(actor: WorldEntity, entities: readonly WorldEntity[], diplomacy: Diplomacy,
  now: number, hidden: ReadonlySet<string>, point: {x: number; z: number}) {
  const support = worldEntityDefinitionById.get(actor.definitionId)?.support
  if (!support || actor.definitionId !== 'priest' || actor.health <= 0 || isWorldEntityDowned(actor, now)) return
  let best: WorldEntity | undefined
  let distance = Infinity
  for (const unit of entities) {
    if (unit.id === actor.id || hidden.has(unit.id) || (unit.health > 0 && !isWorldEntityDowned(unit, now))) continue
    if (!allied(diplomacy, actor, unit)) continue
    const { x, y, z } = unit.transform
    if (Math.abs(y - actor.transform.y) > 2.5 || Math.hypot(x - actor.transform.x, z - actor.transform.z) > support.reviveRangeStuds + 0.9) continue
    const d = Math.hypot(x - point.x, z - point.z)
    if (d <= 2.4 && d < distance) { best = unit; distance = d }
  }
  return best
}

export function applyFirstPersonCombatHit(current: WorldState, hit: FirstPersonCombatHit, onHitEnemy?: () => void): WorldState {
  const actor = current.entities.find((e) => e.id === hit.actorId)
  if (!actor) return current
  const timeSeconds = current.elapsedSeconds
  if (hit.reviveId) {
    const hidden = new Set(current.hiddenTargets.filter(t => t.kind === 'entity').map(t => t.id))
    const target = revivalTarget(actor, current.entities, current, timeSeconds, hidden, hit.impact)
    const support = worldEntityDefinitionById.get(actor.definitionId)?.support
    if (!target || target.id !== hit.reviveId || !support) return current
    const health = Math.max(target.health, 1, Math.round(target.maxHealth * support.reviveHealthRatio))
    const entities = current.entities.map((unit): WorldEntity => {
      if (unit === actor) return { ...unit, combat: { ...unit.combat,
        totals: addWorldCombatTotals(unit.combat.totals, { healing: health - target.health }) } }
      if (unit !== target) return unit
      return { ...unit, health, behaviorState: 'idle', activeCommand: undefined, commandQueue: [],
        navigation: { status: 'idle', path: [], pathIndex: 0 },
        speech: { message: 'revived', targetName: actor.name, expiresAtSeconds: timeSeconds + 3 },
        autonomy: { ...unit.autonomy, nextDecisionAtSeconds: timeSeconds + 2 },
        combat: recordWorldCombatNumber({ ...unit.combat, attackTargetId: undefined,
          cooldownRemainingSeconds: 0, downedUntilSeconds: undefined }, 'heal', health, timeSeconds) }
    })
    return { ...current, entities }
  }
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
      if (isWorldEntityDowned(entity, timeSeconds) || !hit.healAllies || entity.health >= entity.maxHealth) return entity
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

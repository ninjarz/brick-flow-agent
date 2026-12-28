import { absorb, enchant, type Technique } from './battleEffects'
import { restoreRevivedUnit, withinReviveReach } from './worldRevival'
import { blessing, priestCast, type SkillChoice } from './firstPersonSkills'
import { hiddenActorIds, isActiveActor, isWorldEntityDowned } from './worldActorStatus'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import type { WorldEntity, WorldState } from '../types/world'
import { addWorldCombatTotals } from './worldCombatTotals'
import { recordWorldCombatNumber } from './worldCombatPresentation'
import { hostile, allied, type Diplomacy } from './worldCombatDiplomacy'

export type FirstPersonCombatHit = {
  actorId: string
  roleId: string
  impact: { x: number; y: number; z: number }
  radius: number
  damage: number
  splashRatio: number
  technique?: Technique
  selectedIds?: ReadonlySet<string>
  lightningDamage?: ReadonlyMap<string, number>
  reviveId?: string
  healAllies?: boolean
  healAmount?: number
  canHealSelf?: boolean
  brickId?: string
}

export function priestHit(actorId: string, skill: SkillChoice, aim: FirstPersonCombatHit['impact'],
  fallen?: WorldEntity, brickId?: string): FirstPersonCombatHit {
  if (skill === 'blessing') return {
    actorId, roleId: 'priest', impact: aim, ...blessing, damage: 0, splashRatio: 0,
    healAllies: true, canHealSelf: true,
  }
  const attack = skill === 'weapon'
  const heal = skill === 'heal'
  return {
    actorId, roleId: 'priest', impact: { ...(skill === 'revive' && fallen ? fallen.transform : aim) },
    radius: priestCast.radius, splashRatio: 1,
    damage: attack ? worldEntityDefinitionById.get('priest')!.combat.damage : 0,
    brickId: attack ? brickId : undefined,
    healAllies: heal, healAmount: heal ? priestCast.healAmount : undefined, canHealSelf: heal,
    reviveId: skill === 'revive' ? fallen?.id : undefined,
  }
}

export function revivalTarget(actor: WorldEntity, entities: readonly WorldEntity[], diplomacy: Diplomacy,
  now: number, hidden: ReadonlySet<string>, point: {x: number; z: number},
  visible?: (candidate: WorldEntity) => boolean) {
  const support = worldEntityDefinitionById.get(actor.definitionId)?.support
  if (!support || actor.definitionId !== 'priest' || !isActiveActor(actor, hidden, now)) return
  let best: WorldEntity | undefined
  let distance = Infinity
  for (const unit of entities) {
    if (unit.id === actor.id || hidden.has(unit.id) || (unit.health > 0 && !isWorldEntityDowned(unit, now))) continue
    if (!allied(diplomacy, actor, unit)) continue
    const d = Math.hypot(unit.transform.x - point.x, unit.transform.z - point.z)
    if (d > priestCast.radius || d >= distance || !withinReviveReach(actor, unit, support.reviveRangeStuds)) continue
    if (visible && !visible(unit)) continue
    best = unit
    distance = d
  }
  return best
}

export function applyFirstPersonCombatHit(current: WorldState, hit: FirstPersonCombatHit, onHitEnemy?: (damage: number, defeats: number) => void): WorldState {
  const actor = current.entities.find((e) => e.id === hit.actorId)
  const hidden = hiddenActorIds(current)
  if (!actor || !isActiveActor(actor, hidden, current.elapsedSeconds)) return current
  const timeSeconds = current.elapsedSeconds
  if (hit.reviveId) {
    const intended = current.entities.find(unit => unit.id === hit.reviveId)
    if (!intended) return current
    const target = revivalTarget(actor, [intended], current, timeSeconds, hidden, hit.impact)
    const support = worldEntityDefinitionById.get(actor.definitionId)?.support
    if (!target || target.id !== hit.reviveId || !support) return current
    const restored = restoreRevivedUnit(target, actor, support.reviveHealthRatio, timeSeconds)
    const entities = current.entities.map(unit => {
      if (unit !== actor) return unit === target ? restored : unit
      const totals = addWorldCombatTotals(unit.combat.totals, { healing: restored.health - target.health })
      return { ...unit, combat: { ...unit.combat, totals } }
    })
    return { ...current, entities }
  }
  const lightningDamage = hit.lightningDamage
  let closestId = ''
  let closestDist = Infinity
  const candidates = new Map<string, { isAlly: boolean }>()
  for (const candidate of current.entities) {
    if (!isActiveActor(candidate, hidden, timeSeconds) || (lightningDamage && !lightningDamage.has(candidate.id))) continue
    const isSelf = candidate.id === actor.id
    if (isSelf && !hit.canHealSelf) continue
    const dx = candidate.transform.x - hit.impact.x
    const dz = candidate.transform.z - hit.impact.z
    const dist = Math.hypot(dx, dz)
    if (!lightningDamage && dist > hit.radius + 0.9) continue
    const isAlly = isSelf || allied(current, actor, candidate)
    if (hit.selectedIds && (!hit.selectedIds.has(candidate.id)
      || (hit.healAllies ? !isAlly : !hostile(current, actor, candidate)))) continue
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
    if (hit.technique) {
      entity = enchant(entity, actor, hit.technique, timeSeconds)
      changed = true
      if (entry.isAlly) return entity
    }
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
    const raw = lightningDamage && entity.combat.isBlocking ? Math.max(1, Math.round(baseDamage * 0.5)) : baseDamage
    const absorbed = absorb(entity, raw)
    entity = absorbed.unit
    const amount = absorbed.damage
    changed = true
    if (!amount) return entity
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
      combat: recordWorldCombatNumber({ ...entity.combat, buffs: defeated ? undefined : entity.combat.buffs, lastAttackerId: actor.id }, 'damage', amount, timeSeconds),
    }
  })
  if (hitEnemy) onHitEnemy?.(totals.damage, totals.defeats)
  if (!changed) return current
  const actorIndex = updatedEntities.findIndex((entity) => entity.id === actor.id)
  const updatedActor = updatedEntities[actorIndex]
  updatedEntities[actorIndex] = {
    ...updatedActor,
    combat: { ...updatedActor.combat, totals: addWorldCombatTotals(updatedActor.combat.totals, totals) },
  }
  return { ...current, entities: updatedEntities }
}

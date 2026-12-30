import type { WorldEntity, WorldEntityDefinition } from '../types/world'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { spells, blessing, canEquipSkill, skillCooldown, skillLoadout, type SkillChoice } from './firstPersonSkills'
import { pilgrimCast } from './pilgrimCast'
import { allied, hostile, type Diplomacy } from './worldCombatDiplomacy'
import { sharesAutonomousStoryline, type CommandLocks } from './worldCommandPolicy'
import { isActiveActor } from './worldActorStatus'
import { isSupportDeferred, type HealingAssignment } from './worldSupportPolicy'

type Context = {
  world: Diplomacy
  now: number
  hidden: ReadonlySet<string>
  locks: CommandLocks
  nearby: (point: WorldEntity['transform'], range: number) => WorldEntity[]
  visible: (actor: WorldEntity, target: WorldEntity) => boolean
}

const available = (actor: WorldEntity, skill: SkillChoice, now: number) =>
  (actor.combat.autoSkillReadyAt?.[skill] ?? 0) <= now

export function spendAutoSkill(actor: WorldEntity, definition: WorldEntityDefinition, skill: SkillChoice, now: number) {
  return { ...actor, combat: { ...actor.combat, autoSkillReadyAt: {
    ...actor.combat.autoSkillReadyAt, [skill]: now + skillCooldown(definition, skill),
  } } }
}

function eligible(actor: WorldEntity, unit: WorldEntity, c: Context) {
  return isActiveActor(unit, c.hidden, c.now) && !c.locks.narrativeLockedEntityIds.has(unit.id)
    && !c.locks.reservePartyMemberIds.has(unit.id) && sharesAutonomousStoryline(actor, unit)
}

const attackSkills = new Set<SkillChoice>(['bash', 'bolt', 'volley', 'staffSweep', 'rakeFan', 'riverPierce'])

export function chooseAutoAttack(actor: WorldEntity, primary: WorldEntity, c: Context) {
  if (actor.controller !== 'rule') return
  const skill = skillLoadout(actor.definitionId, actor.autonomy.decisionKey ?? actor.id).skills.find(id => attackSkills.has(id))
  if (!skill || !available(actor, skill, c.now)) return
  const enemy = (u: WorldEntity) => eligible(actor, u, c) && hostile(c.world, actor, u)
    && !worldEntityDefinitionById.get(u.definitionId)?.combat.behavior?.untargetable
  if (!enemy(primary)) return
  const { x, z, rotationRadians: yaw } = actor.transform
  const damage = worldEntityDefinitionById.get(actor.definitionId)!.combat.damage
  if (skill === 'bash' || skill === 'bolt') {
    // Spend a single-target cooldown only when it can finish a foe, or break through a guard.
    if (!primary.combat.isBlocking && (primary.health <= damage || primary.health > damage * 2)) return
    if (skill === 'bash' && Math.hypot(primary.transform.x - x, primary.transform.z - z) > 3.5) return
    if (!c.visible(actor, primary)) return
    return { skill, damage: damage * 2, targets: [primary.id] }
  }
  if (skill === 'volley') {
    const range = worldEntityDefinitionById.get(actor.definitionId)!.combat.attackRangeStuds
    const sides: (WorldEntity | undefined)[] = []
    const costs = [Infinity, Infinity]
    const aim = Math.atan2(primary.transform.x - x, primary.transform.z - z)
    for (const u of c.nearby(actor.transform, range)) {
      if (u.id === primary.id || !enemy(u)) continue
      const dx = u.transform.x - x, dz = u.transform.z - z
      const angle = Math.atan2(dx, dz) - aim
      const offset = Math.atan2(Math.sin(angle), Math.cos(angle))
      const side = offset < 0 ? 0 : 1
      if (Math.abs(offset) < 0.06 || Math.abs(offset) > 0.21) continue
      const distance = Math.hypot(dx, dz)
      if (distance > range) continue
      // Prefer a finishing shot, then the shorter flight. Preserve authored order.
      const cost = actor.storylineId ? 0 : distance + (u.health <= damage ? 0 : range)
      if (cost >= costs[side] || !c.visible(actor, u)) continue
      costs[side] = cost
      sides[side] = u
      if (actor.storylineId && sides[0] && sides[1]) break
    }
    if (sides[0] && sides[1]) return { skill, damage, targets: [primary.id, sides[0].id, sides[1].id] }
    return
  }
  const result = pilgrimCast(actor, skill, yaw, c.nearby(actor.transform, spells.riverPierce.range).filter(enemy),
    c.world, c.hidden, c.now, unit => c.visible(actor, unit))
  const ids = result?.hit.selectedIds
  if (result && ids && ids.size >= 2 && ids.has(primary.id)) {
    return { skill, damage: result.hit.damage, targets: [...ids] }
  }
}

export function chooseAutoHeal(actor: WorldEntity, primary: WorldEntity, c: Context,
  assignments: ReadonlyMap<string, HealingAssignment>) {
  if (actor.controller !== 'rule' || actor.definitionId !== 'priest') return
  const canTreat = (unit: WorldEntity) => eligible(actor, unit, c) && allied(c.world, actor, unit)
    && unit.health < unit.maxHealth && !isSupportDeferred(unit, c.now)
    && assignments.get(unit.id) !== 'treated' && Math.abs(unit.transform.y - actor.transform.y) <= 3
  if (!canTreat(primary)) return
  if (primary.health <= primary.maxHealth * 0.4 && canEquipSkill(actor.definitionId, 'mercy', actor.autonomy.decisionKey ?? actor.id)
    && available(actor, 'mercy', c.now) && c.visible(actor, primary)) {
    return { skill: 'mercy' as const, targets: [primary.id], amount: spells.mercy.amount }
  }
  if (!available(actor, 'blessing', c.now)) return
  let effectiveHealing = 0
  const targets = c.nearby(actor.transform, blessing.radius).filter(u => canTreat(u)
    && Math.hypot(u.transform.x - actor.transform.x, u.transform.z - actor.transform.z) <= blessing.radius
    && (u.id === actor.id || c.visible(actor, u))).map(u => {
      effectiveHealing += Math.min(blessing.healAmount, u.maxHealth - u.health)
      return u.id
    })
  if (!actor.storylineId && effectiveHealing < blessing.healAmount) return
  if (targets.length >= 2 && targets.includes(primary.id)) {
    return { skill: 'blessing' as const, targets, amount: blessing.healAmount }
  }
}

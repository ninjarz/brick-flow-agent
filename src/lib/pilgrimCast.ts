import type { WorldEntity } from '../types/world'
import type { FirstPersonCombatHit } from './firstPersonCombatHit'
import { canEquipSkill, type SkillChoice } from './firstPersonSkills'
import { isActiveActor } from './worldActorStatus'
import { allied, hostile, type Diplomacy } from './worldCombatDiplomacy'

const spells = {
  staffSweep: { range: 5, amount: 32, color: '#ffc83d' },
  rakeFan: { range: 6, amount: 36, color: '#fb923c' },
  riverPierce: { range: 9, amount: 30, color: '#38bdf8' },
  mercy: { range: 10, amount: 36, color: '#fde68a' },
}

// undefined delegates to ordinary weapons. null means no valid cast, keeping the cooldown ready.
export function pilgrimCast(actor: WorldEntity, skill: SkillChoice, yaw: number,
  units: readonly WorldEntity[], world: Diplomacy, hidden: ReadonlySet<string>, now: number,
  visible: (unit: WorldEntity) => boolean) {
  if (!(skill in spells)) return
  if (!canEquipSkill(actor.definitionId, skill, actor.autonomy.decisionKey ?? actor.id) || !isActiveActor(actor, hidden, now)) return null
  const spell = spells[skill as keyof typeof spells]
  const healing = skill === 'mercy'
  const { x, y, z } = actor.transform
  const sin = Math.sin(yaw), cos = Math.cos(yaw)
  const targets: WorldEntity[] = []
  for (const unit of units) {
    if (!isActiveActor(unit, hidden, now)) continue
    const dx = unit.transform.x - x, dz = unit.transform.z - z
    const distance = Math.hypot(dx, dz)
    if (distance > spell.range || Math.abs(unit.transform.y - y) > 3) continue
    if (healing) {
      if (!allied(world, actor, unit) || unit.health >= unit.maxHealth) continue
      const best = targets[0]
      if (best && best.health * unit.maxHealth <= unit.health * best.maxHealth) continue
    } else {
      if (!hostile(world, actor, unit)) continue
      const forward = dx * sin + dz * cos
      if (skill === 'rakeFan' && forward < distance * 0.5) continue
      if (skill === 'riverPierce' && (forward < 0 || Math.abs(dx * cos - dz * sin) > 1)) continue
    }
    if (unit.id !== actor.id && !visible(unit)) continue
    if (healing) targets[0] = unit
    else targets.push(unit)
  }
  if (!targets.length) return null
  const hit: FirstPersonCombatHit = {
    actorId: actor.id, roleId: actor.definitionId, impact: { x, y, z }, radius: spell.range,
    selectedIds: new Set(targets.map(unit => unit.id)), damage: healing ? 0 : spell.amount,
    splashRatio: 1, healAllies: healing, canHealSelf: healing, healAmount: healing ? spell.amount : undefined,
  }
  return { hit, color: spell.color, points: targets.map(({ transform: t }) => ({ x: t.x, y: t.y + 0.2, z: t.z })) }
}

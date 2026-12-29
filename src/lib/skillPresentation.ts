import {
  Crosshair,
  Droplets,
  Flame,
  Hammer,
  HeartPulse,
  Mountain,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Sun,
  Swords,
  Target,
  Wind,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { icons, isTechnique, techniques, type Effect } from './battleEffects'
import { skillInfo, type SkillChoice } from './firstPersonSkills'
import type { WorldEntityDefinition } from '../types/world'

export type SkillVisualMeta = {
  label: string
  Icon: LucideIcon
  accent: string
  description: string
}

const techniqueIcons: Record<keyof typeof techniques, { Icon: LucideIcon; accent: string; zhDesc: string; enDesc: string }> = {
  wall: { Icon: ShieldAlert, accent: '#60a5fa', zhDesc: '为自身及身后队友提供护盾与 2 秒霸体，解除眩晕和减速。', enDesc: 'Grants shield and 2s unstoppable armor to self and allies behind, clearing stun/slow.' },
  pierce: { Icon: Target, accent: '#fb923c', zhDesc: '射出直线穿透箭，贯穿路径上的所有敌人并附加灼烧。', enDesc: 'Fires a straight piercing arrow that hits all enemies in line and inflicts burn.' },
  frost: { Icon: Snowflake, accent: '#38bdf8', zhDesc: '释放周身寒冰冲击，伤害周围敌人并减速 50%（3 秒）。', enDesc: 'Unleashes an icy nova around self, damaging and slowing nearby enemies by 50% for 3s.' },
  barrier: { Icon: ShieldCheck, accent: '#fde047', zhDesc: '为最需要保护的友军施加圣光护盾与 4 秒持续再生。', enDesc: 'Applies a holy shield and 4s regeneration to the most vulnerable ally.' },
  cloud: { Icon: Wind, accent: '#facc15', zhDesc: '驾筋斗云向前突进，获得 2 秒霸体并解除眩晕/减速。', enDesc: 'Leaps forward on a cloud, gaining 2s armor and clearing stun/slow.' },
  quake: { Icon: Mountain, accent: '#f97316', zhDesc: '重击地面震荡周围敌人，造成范围伤害、击退与 0.7 秒眩晕。', enDesc: 'Slams the ground, dealing AoE damage, knockback, and a 0.7s stun.' },
  defend: { Icon: Shield, accent: '#38bdf8', zhDesc: '为友军施加护盾与 2 秒霸体，解除其眩晕和减速。', enDesc: 'Grants an ally a shield and 2s unstoppable armor, clearing stun/slow.' },
  cleanse: { Icon: Droplets, accent: '#67e8f9', zhDesc: '净化周围友军身上的灼烧、减速与眩晕异常状态。', enDesc: 'Cleanses burn, slow, and stun debuffs from nearby allies.' },
  rush: { Icon: Flame, accent: '#ef4444', zhDesc: '猛冲撞飞前方直线敌人，造成高额伤害与 0.7 秒眩晕。', enDesc: 'Charges forward, launching enemies in line with heavy damage and a 0.7s stun.' },
  wind: { Icon: Wind, accent: '#34d399', zhDesc: '挥扇卷起前方 120° 狂风，大幅击退并伤害范围内敌人。', enDesc: 'Sweeps a 120° gale forward, heavily knocking back and damaging enemies.' },
}

export function getSkillMeta(id: SkillChoice, weaponLabel: string, zh: boolean): SkillVisualMeta {
  if (isTechnique(id)) {
    const { Icon, accent, zhDesc, enDesc } = techniqueIcons[id]
    return { label: techniques[id][zh ? 0 : 1], Icon, accent, description: zh ? zhDesc : enDesc }
  }
  switch (id) {
    case 'weapon':
      return { label: weaponLabel, Icon: Swords, accent: '#e2e8f0', description: zh ? '使用当前装备武器进行普通攻击。' : 'Basic attack with the equipped weapon.' }
    case 'staffSweep':
      return { label: zh ? '横扫千军' : 'Staff sweep', Icon: Sun, accent: '#facc15', description: zh ? '挥舞金箍棒横扫周身所有敌人。' : 'Sweeps the staff in a full circle around self.' }
    case 'rakeFan':
      return { label: zh ? '九齿横耙' : 'Rake sweep', Icon: Flame, accent: '#fb923c', description: zh ? '向前方 120° 扇形范围重击所有敌人。' : 'Strikes all enemies in a 120° frontal arc.' }
    case 'riverPierce':
      return { label: zh ? '破浪刺' : 'Wave thrust', Icon: Crosshair, accent: '#38bdf8', description: zh ? '向前方直线突刺，穿透路径上的多名敌人。' : 'Thrusts forward in a line, piercing multiple enemies.' }
    case 'mercy':
      return { label: zh ? '慈悲救急' : 'Mercy', Icon: Sparkles, accent: '#fde68a', description: zh ? '立即大幅治疗范围内伤势最重的友军。' : 'Heals the most wounded ally in range for a large amount.' }
    case 'bash':
      return { label: zh ? '盾击' : 'Shield bash', Icon: Shield, accent: '#93c5fd', description: zh ? '用盾牌猛击近身敌人，造成双倍武器伤害。' : 'Bashes a nearby enemy for double weapon damage.' }
    case 'volley':
      return { label: zh ? '三连散射' : 'Volley', Icon: Crosshair, accent: '#fbbf24', description: zh ? '一次扇形射出三支抛物线箭矢，覆盖更大落点区域。' : 'Fires three arcing arrows in a spread.' }
    case 'bolt':
      return { label: zh ? '聚雷' : 'Thunderbolt', Icon: Zap, accent: '#c084fc', description: zh ? '汇聚强力雷击轰击目标，造成双倍法术伤害。' : 'Calls down a concentrated bolt for double spell damage.' }
    case 'blessing':
      return { label: zh ? '群体祈福' : 'Blessing', Icon: Sun, accent: '#fef08a', description: zh ? '治疗自身周围范围内的所有友军。' : 'Heals all allies in an area around self.' }
    case 'heal':
      return { label: zh ? '恢复' : 'Heal', Icon: HeartPulse, accent: '#86efac', description: zh ? '在瞄准区域施放圣光治疗友军，并可修复受损积木。' : 'Heals allies in the targeted sanctuary and repairs nearby bricks.' }
    case 'revive':
      return { label: zh ? '复活' : 'Revive', Icon: Sparkles, accent: '#67e8f9', description: zh ? '瞄准并复活倒下的队友使其重返战场。' : 'Revives a fallen ally in range.' }
  }
}

export function getSkillTooltipLines(id: SkillChoice, def: WorldEntityDefinition | undefined, weaponLabel: string, zh: boolean) {
  const meta = getSkillMeta(id, weaponLabel, zh)
  const stats = def ? skillInfo(def, id, zh).join(' · ') : ''
  return { title: meta.label, description: meta.description, stats }
}

export type BuffVisualMeta = {
  icon: string
  label: string
  description: string
  color: string
  tone: 'buff' | 'debuff'
}

export function getBuffMeta(effect: Effect, zh: boolean): BuffVisualMeta {
  switch (effect) {
    case 'ward':
      return { icon: icons.ward, label: zh ? '护盾' : 'Shield', description: zh ? '吸收受到的伤害，护盾值耗尽后消失。' : 'Absorbs incoming damage until depleted.', color: '#22d3ee', tone: 'buff' }
    case 'armor':
      return { icon: icons.armor, label: zh ? '霸体' : 'Unstoppable', description: zh ? '免疫击退、击飞、眩晕与减速控制效果。' : 'Immune to knockback, launch, stun, and slow.', color: '#facc15', tone: 'buff' }
    case 'regen':
      return { icon: icons.regen, label: zh ? '再生' : 'Regen', description: zh ? '每秒持续恢复生命值。' : 'Restores health every second.', color: '#4ade80', tone: 'buff' }
    case 'burn':
      return { icon: icons.burn, label: zh ? '灼烧' : 'Burn', description: zh ? '每秒受到持续火焰伤害，可被净化解除。' : 'Takes fire damage every second; can be cleansed.', color: '#fb923c', tone: 'debuff' }
    case 'slow':
      return { icon: icons.slow, label: zh ? '减速' : 'Slow', description: zh ? '移动速度降低 50%，可被净化或霸体解除。' : 'Movement speed reduced by 50%; cleared by cleanse or armor.', color: '#38bdf8', tone: 'debuff' }
    case 'stun':
      return { icon: icons.stun, label: zh ? '眩晕' : 'Stun', description: zh ? '暂时无法移动、攻击或施法，并打断技能蓄力。' : 'Cannot move, attack, or cast; interrupts skill windups.', color: '#fde047', tone: 'debuff' }
  }
}

export const ModeIcons = {
  build: Hammer,
  combat: Swords,
} as const

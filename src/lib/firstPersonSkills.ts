import { techniques, isTechnique, type Technique } from './battleEffects'
import type { WorldEntityDefinition } from '../types/world'

export type SkillChoice = Technique | 'weapon' | 'heal' | 'revive' | 'bash' | 'volley' | 'bolt' | 'blessing' | 'staffSweep' | 'rakeFan' | 'riverPierce' | 'mercy'

type Loadout = { skills: readonly SkillChoice[]; initial: SkillChoice }
const standard: Loadout = { skills: ['weapon'], initial: 'weapon' }
const loadouts = new Map<string, Loadout>([
  ['bull-demon-king', { skills: ['weapon', 'rush'], initial: 'weapon' }],
  ['fan-princess', { skills: ['weapon', 'wind'], initial: 'weapon' }],
  ['knight', { skills: ['weapon', 'bash', 'wall'], initial: 'weapon' }],
  ['archer', { skills: ['weapon', 'volley', 'pierce'], initial: 'weapon' }],
  ['mage', { skills: ['weapon', 'bolt', 'frost'], initial: 'weapon' }],
  ['priest', { skills: ['weapon', 'heal', 'revive', 'blessing', 'barrier'], initial: 'heal' }],
])

const pilgrims = new Map<string, Loadout>([
  ['xy-wukong:monkey-king', { skills: ['weapon', 'staffSweep', 'cloud'], initial: 'weapon' }],
  ['xy-bajie:rake-warrior', { skills: ['weapon', 'rakeFan', 'quake'], initial: 'weapon' }],
  ['xy-wujing:pikeman', { skills: ['weapon', 'riverPierce', 'defend'], initial: 'weapon' }],
  ['xy-tang:priest', { skills: [...loadouts.get('priest')!.skills, 'mercy', 'cleanse'], initial: 'heal' }],
])

export const skillLoadout = (role: string, actorId?: string) =>
  pilgrims.get(actorId + ':' + role) ?? loadouts.get(role) ?? standard
export const defaultSkill = (role: string) => skillLoadout(role).initial
export const canEquipSkill = (role: string, skill: unknown, actorId?: string): skill is SkillChoice =>
  skillLoadout(role, actorId).skills.some(id => id === skill)

export const skillKey = (actorId: string, skill: SkillChoice) => actorId + ':' + skill

export const priestCast = {
  range: 11, radius: 2.4, healAmount: 12,
  reticle: { weapon: '#fde047', heal: '#86efac', revive: '#67e8f9' },
} as const

export const blessing = { radius: 5, healAmount: 18 }
const cooldowns: Partial<Record<SkillChoice, number>> = { bash: 4, volley: 5, bolt: 5, blessing: 8,
  staffSweep: 6, rakeFan: 5, riverPierce: 4, mercy: 7 }

export function arrowSpread(v: { x: number; y: number; z: number }, skill: SkillChoice) {
  if (skill !== 'volley') return [v]
  const angle = Math.PI / 24
  return [v, ...[-angle, angle].map(a => ({
    x: v.x * Math.cos(a) + v.z * Math.sin(a),
    y: v.y,
    z: v.z * Math.cos(a) - v.x * Math.sin(a),
  }))]
}

export function skillCooldown(definition: WorldEntityDefinition, skill: SkillChoice) {
  if (isTechnique(skill)) return techniques[skill][4]
  return skill === 'revive' && definition.support
    ? definition.support.reviveCooldownSeconds
    : cooldowns[skill] ?? definition.combat.cooldownSeconds
}

export const spells = {
  staffSweep: { range: 5, amount: 32, color: '#ffc83d' },
  rakeFan: { range: 6, amount: 36, color: '#fb923c' },
  riverPierce: { range: 9, amount: 30, color: '#38bdf8' },
  mercy: { range: 10, amount: 36, color: '#fde68a' },
}

export function skillInfo(def: WorldEntityDefinition, id: SkillChoice, zh: boolean) {
  const { damage, attackRangeStuds: range } = def.combat
  const heal = zh ? '治疗' : 'Heal'
  const hit = zh ? '伤害' : 'Damage'
  if (isTechnique(id)) {
    const [, , reach, amount, cd] = techniques[id]
    return [(zh ? '范围 ' : 'Range ') + reach, (amount ? (['wall','defend','barrier'].includes(id) ? (zh ? '护盾 ' : 'Shield ') : hit + ' ') + amount + ' · ' : '') + cd + 's']
  }
  const details = {
    weapon: [hit, damage, range],
    heal: [heal, priestCast.healAmount, priestCast.range],
    revive: [zh ? '复活队友' : 'Revive ally', '', def.support?.reviveRangeStuds],
    blessing: [zh ? '群疗' : 'Area heal', blessing.healAmount, blessing.radius],
    bash: [hit, damage * 2, 3.5],
    bolt: [hit, damage * 2, range],
    volley: [hit, '3×' + damage, range],
    staffSweep: [zh ? '周身' : 'Sweep', spells.staffSweep.amount, spells.staffSweep.range],
    rakeFan: ['120°', spells.rakeFan.amount, spells.rakeFan.range],
    riverPierce: [zh ? '穿透' : 'Pierce', spells.riverPierce.amount, spells.riverPierce.range],
    mercy: [zh ? '救急' : 'Triage', spells.mercy.amount, spells.mercy.range],
  }
  const [label, amount, reach] = details[id]
  return [label + ' ' + amount, (zh ? '范围 ' : 'Range ') + reach + ' · ' + skillCooldown(def, id) + 's']
}

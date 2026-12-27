import type { WorldEntityDefinition } from '../types/world'

export type SkillChoice = 'weapon' | 'heal' | 'revive' | 'bash' | 'volley' | 'bolt' | 'blessing' | 'staffSweep' | 'rakeFan' | 'riverPierce' | 'mercy'

type Loadout = { skills: readonly SkillChoice[]; initial: SkillChoice }
const standard: Loadout = { skills: ['weapon'], initial: 'weapon' }
const loadouts = new Map<string, Loadout>([
  ['knight', { skills: ['weapon', 'bash'], initial: 'weapon' }],
  ['archer', { skills: ['weapon', 'volley'], initial: 'weapon' }],
  ['mage', { skills: ['weapon', 'bolt'], initial: 'weapon' }],
  ['priest', { skills: ['weapon', 'heal', 'revive', 'blessing'], initial: 'heal' }],
])

const pilgrims = new Map<string, Loadout>([
  ['xy-wukong:monkey-king', { skills: ['weapon', 'staffSweep'], initial: 'weapon' }],
  ['xy-bajie:rake-warrior', { skills: ['weapon', 'rakeFan'], initial: 'weapon' }],
  ['xy-wujing:pikeman', { skills: ['weapon', 'riverPierce'], initial: 'weapon' }],
  ['xy-tang:priest', { skills: [...loadouts.get('priest')!.skills, 'mercy'], initial: 'heal' }],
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
  return skill === 'revive' && definition.support
    ? definition.support.reviveCooldownSeconds
    : cooldowns[skill] ?? definition.combat.cooldownSeconds
}

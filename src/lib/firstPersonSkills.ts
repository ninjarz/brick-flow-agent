import type { WorldEntityDefinition } from '../types/world'

export type SkillChoice = 'weapon' | 'heal' | 'revive'

type Loadout = { skills: readonly SkillChoice[]; initial: SkillChoice }
const standard: Loadout = { skills: ['weapon'], initial: 'weapon' }
const loadouts = new Map<string, Loadout>([
  ['priest', { skills: ['weapon', 'heal', 'revive'], initial: 'heal' }],
])

export const skillLoadout = (role: string) => loadouts.get(role) ?? standard
export const defaultSkill = (role: string) => skillLoadout(role).initial
export const canEquipSkill = (role: string, skill: unknown): skill is SkillChoice =>
  skillLoadout(role).skills.some(id => id === skill)

export const skillKey = (actorId: string, skill: SkillChoice) => actorId + ':' + skill

export const priestCast = {
  range: 11, radius: 2.4, healAmount: 12,
  reticle: { weapon: '#fde047', heal: '#86efac', revive: '#67e8f9' },
} as const

export function skillCooldown(definition: WorldEntityDefinition, skill: SkillChoice) {
  return skill === 'revive' && definition.support
    ? definition.support.reviveCooldownSeconds
    : definition.combat.cooldownSeconds
}

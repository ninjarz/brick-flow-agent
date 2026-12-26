export type SkillChoice = 'weapon' | 'heal' | 'revive'

export const skillKey = (actorId: string, skill: SkillChoice) => actorId + ':' + skill

export const defaultSkill = (role: string): SkillChoice => role === 'priest' ? 'heal' : 'weapon'

export const canEquipSkill = (role: string, skill: unknown): skill is SkillChoice =>
  skill === 'weapon' || (role === 'priest' && (skill === 'heal' || skill === 'revive'))

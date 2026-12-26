import { afterEach, expect, it } from 'vitest'
import { canEquipSkill, defaultSkill, skillKey } from '../lib/firstPersonSkills'
import { firstPersonHudStore as hud } from './firstPersonHudStore'

afterEach(() => hud.reset())

it('keeps the hotbar and skill deadlines in sync across switches and resets', () => {
  const revive = skillKey('p', 'revive')
  const heal = skillKey('p', 'heal')
  hud.startCooldown(revive, 10, 12)
  hud.startCooldown(heal, 11, 1)
  expect(hud.getState().skillReadyAt).toEqual({ [revive]: 22, [heal]: 12 })
  expect(hud.getState().weaponCooldown.durationSeconds).toBe(1)
  hud.startCooldown(skillKey('q', 'revive'), 13, 12)
  expect(hud.getState().skillReadyAt).toEqual({ [revive]: 22, 'q:revive': 25 })
  hud.reset()
  expect(hud.getState().skillReadyAt).toEqual({})
  expect(hud.getState().weaponCooldown.durationSeconds).toBe(0)
})

it('rejects unsupported choices after changing roles', () => {
  expect(defaultSkill('priest')).toBe('heal')
  expect(defaultSkill('knight')).toBe('weapon')
  expect(canEquipSkill('knight', 'revive')).toBe(false)
  expect(canEquipSkill('priest', 'revive')).toBe(true)
  expect(canEquipSkill('priest', 'unknown')).toBe(false)
})

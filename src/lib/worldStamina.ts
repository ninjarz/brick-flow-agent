import type { WorldEntity } from '../types/world'

export const fullStamina = 100
export const runSpeedFactor = 1.55
const restartAt = 30

// A missing meter means fully rested, including worlds saved before stamina existed.
export function advanceStamina(previous: WorldEntity['stamina'], running: boolean, dt: number): WorldEntity['stamina'] {
  if (dt <= 0) return previous
  const energy = previous?.value ?? fullStamina
  if (running && !previous?.exhausted && energy > 0) {
    const value = Math.max(0, energy - dt * 20)
    return { value, delay: .8, running: value > 0, exhausted: value === 0 }
  }
  if (!previous) return
  const delay = Math.max(0, previous.delay - dt)
  const value = energy + Math.max(0, dt - previous.delay) * 16
  if (value >= fullStamina) return
  return { value, delay, running: false, exhausted: previous.exhausted && value < restartAt }
}

export function canRun(entity: WorldEntity, stamina: WorldEntity['stamina']) {
  return entity.kind === 'actor' && entity.health > 0 && !entity.combat.buffs?.stun
    && !entity.combat.buffs?.slow && !stamina?.exhausted && (stamina?.value ?? fullStamina) > 0
}

export function wantsTacticalRun(entity: WorldEntity, distance: number, intent: 'pursue' | 'rescue' | 'follow' | 'retreat') {
  if (entity.controller === 'player' || !canRun(entity, entity.stamina) || entity.combat.isBlocking) return false
  const continuing = entity.stamina?.running
  const energy = entity.stamina?.value ?? fullStamina
  // Ordinary travel leaves a sprint for disengaging. Separate entry and exit
  // thresholds prevent switching gait on each tick of regeneration.
  if (intent === 'retreat') return true
  if (intent !== 'rescue' && energy <= (intent === 'follow' ? 35 : 24)) return false
  if (!continuing && energy < (intent === 'rescue' ? restartAt : 45)) return false
  if (intent === 'follow') return distance > (continuing ? 5 : 10)
  return distance > (continuing ? 3 : 6)
}

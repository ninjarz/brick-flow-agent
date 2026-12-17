import { worldEntityDefinitionById } from '../../data/worldEntityDefinitions'
import { getWorldProjectileProfile } from '../../data/worldProjectileProfiles'
import type { WorldEntity, WorldProjectileKind } from '../../types/world'

// Read-only presentation metadata. No scene IDs or changes to authored skill profiles.
export const rangedSigils = {
  'disarm-ray': 'split',
  'petrify-bolt': 'frost',
  'phoenix-nova': 'wings',
  'piercing-hex': 'slash',
  'dark-curse': 'vortex',
  'arcane-bolt': 'star',
  'shadow-hex': 'eclipse',
  arrow: 'fletching',
} as const

export type RangedSigil = typeof rangedSigils[keyof typeof rangedSigils]
export const getRangedSigil = (kind: WorldProjectileKind): RangedSigil | undefined =>
  rangedSigils[kind as keyof typeof rangedSigils]

export const chargeSeconds = .32
export const releaseSeconds = .4

// Use the last portion of the actual windup, never a predicted attack. A target
// switch, interruption or a heal instead of an attack drops the old cue.
export const rangedWindup = (actor: WorldEntity, elapsedSeconds: number, index: number) => {
  if (actor.combat.knockdown || (actor.combat.downedUntilSeconds ?? 0) > elapsedSeconds) return
  if (actor.health <= 0 || actor.behaviorState !== 'attacking' || !actor.combat.attackTargetId) return
  const remaining = actor.combat.cooldownRemainingSeconds
  if (remaining <= 0 || remaining > chargeSeconds) return
  const definition = worldEntityDefinitionById.get(actor.definitionId)
  if (!definition?.combat.projectileKind) return
  const sigil = getRangedSigil(definition.combat.projectileKind)
  if (!sigil) return
  const profile = getWorldProjectileProfile(definition.combat.projectileKind)
  const { x, y, z, rotationRadians: yaw } = actor.transform
  return {
    eventId: actor.id, id: -1 - index, kind: 'ranged-windup' as const, sigil,
    startTimeSeconds: elapsedSeconds + remaining - chargeSeconds, durationSeconds: chargeSeconds,
    x: x + Math.sin(yaw) * 1.25, y: y + definition.body.attackOriginHeightStuds, z: z + Math.cos(yaw) * 1.25,
    yaw, radius: sigil === 'fletching' ? .44 : .82,
    color: profile.trailColor, accentColor: profile.coreColor ?? profile.color,
  }
}

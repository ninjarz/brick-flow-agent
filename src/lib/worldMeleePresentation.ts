import type { WorldEntityDefinition } from '../types/world'

type Point = { x: number; y: number; z: number }

export const meleeStyles = {
  staff: { ribbons: 2, trailSeconds: .19, sparkSeconds: .22, durationSeconds: .22 },
  rake: { ribbons: 3, trailSeconds: .24, sparkSeconds: .32, durationSeconds: .46 },
} as const

export type MeleeStroke = {
  style: keyof typeof meleeStyles
  /** Undefined for a first-person swing that did not intersect a surface. */
  firstPerson?: boolean
  groundY?: number
}

/** Only presentation data. The impact is the original event/raycast point, not
 * the target's current position after a knockback or a predicted future hit. */
export function getMeleeContact(
  definition: WorldEntityDefinition | undefined, origin: Point, impact: Point, groundY?: number,
) {
  if (!definition || (definition.id !== 'monkey-king' && definition.id !== 'rake-warrior')) return
  const melee: MeleeStroke = { style: definition.id === 'monkey-king' ? 'staff' : 'rake', groundY }
  return {
    melee,
    x: impact.x, y: impact.y, z: impact.z,
    radius: Math.max(1.3, Math.min(3, Math.hypot(impact.x - origin.x, impact.z - origin.z))),
    color: definition.combat.vfx?.color,
    accentColor: definition.combat.vfx?.accentColor,
    sound: melee.style === 'rake' && groundY !== undefined ? 'slam' as const : 'sword' as const,
    durationSeconds: meleeStyles[melee.style].durationSeconds,
  }
}

/** The cooldown resets on the actual hit tick. Start recovery there instead
 * of beginning a second wind-up while the target is already falling. */
export function getMeleeArmPose(definition: WorldEntityDefinition, cooldown: number) {
  const heavy = definition.id === 'rake-warrior'
  const { cooldownSeconds, windupSeconds } = definition.combat
  const elapsed = cooldownSeconds - cooldown
  const charge = Math.max(0, 1 - cooldown / Math.max(.05, windupSeconds))
  const follow = elapsed < 0 ? 0 : 1 - Math.min(1, elapsed / (heavy ? .56 : .32))
  return {
    right: -.36 - charge * (heavy ? 1.31 : .49) + follow * (heavy ? .79 : .35),
    left: -.28 - charge * (heavy ? .83 : .44) - follow * (heavy ? .48 : .09),
    roll: heavy ? -.09 * charge : -.64 * charge + .49 * follow,
    contact: elapsed >= 0 && elapsed < .05,
  }
}

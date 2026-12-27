import type { WorldEntity } from '../types/world'
import { skillKey, skillLoadout } from './firstPersonSkills'

type Deadlines = Readonly<Record<string, number>>

// Only transfer remaining duration. Simulation time and performance.now have unrelated origins.
export function transferSkills(actor: WorldEntity, deadlines: Deadlines, from: number, to: number, taking: boolean) {
  const result: Record<string, number> = {}
  for (const skill of skillLoadout(actor.definitionId, actor.autonomy.decisionKey ?? actor.id).skills) {
    const key = skillKey(actor.id, skill)
    const remaining = (deadlines[taking ? skill : key] ?? 0) - from
    if (remaining > 0) result[taking ? key : skill] = to + remaining
  }
  return result
}

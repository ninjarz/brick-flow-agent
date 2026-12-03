import type { WorldCombatTotals } from '../types/world'

export function addWorldCombatTotals(
  previous: WorldCombatTotals | undefined,
  change: Partial<WorldCombatTotals>,
): WorldCombatTotals {
  return {
    damage: (previous?.damage ?? 0) + (change.damage ?? 0),
    healing: (previous?.healing ?? 0) + (change.healing ?? 0),
    defeats: (previous?.defeats ?? 0) + (change.defeats ?? 0),
  }
}

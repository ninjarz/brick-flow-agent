import type { WorldEntity, WorldScenarioRuntime } from '../types/world'
import { isJourneyWestAsset } from './journeyWestExile'

// Upgrade only the stock penalties in pre-fix saved graphs. Imports remap
// entity ids; use the target's original decision key, not its display name.
export function migrateJourneyWestSupport(scenarios: WorldScenarioRuntime[], entities: WorldEntity[], now: number) {
  for (const main of scenarios) {
    if (!isJourneyWestAsset(main.assetId) || main.authoringVersion !== 9 ||
      main.campaignId?.split('~')[0] !== 'xy-journey-west') continue
    for (const node of main.graph.nodes) {
      if ((node.id !== 'xy-m3-strike-act-3' && node.id !== 'xy-m4-strike-act-3') || node.kind !== 'action') continue
      const action = node.action
      if (action.type !== 'set-health' || action.mode !== 'damage' || action.value !== 30 ||
        action.delaySeconds || action.deferSupportSeconds !== undefined) continue
      const target = entities.find(e => e.id === action.entityId && (e.autonomy.decisionKey ?? e.id) === 'xy-wukong')
      if (!target) continue
      action.deferSupportSeconds = 4
      // A reload mid-penalty must neither restart the timer nor replay damage.
      const fired = main.graphState?.nodeLastFiredAt[node.id]
      if (fired !== undefined && fired <= now && fired + action.deferSupportSeconds > now) {
        target.combat.deferSupportUntilSeconds = Math.max(
          target.combat.deferSupportUntilSeconds ?? 0, fired + action.deferSupportSeconds,
        )
      }
    }
  }
}

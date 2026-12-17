import type { BuildPlan } from '../types/bricks'
import type { WorldVoyage } from '../types/world'
import { TROY_GALLEY } from './odysseyTroySlipway'

const at = (x: number, z: number, y = .4) => ({ x, y, z })

/** Two gangways at Troy. The east one meets the rock steps of the cove.
 * Stations are ordered by the authored party, not by transient entity IDs.
 * The black ship in the later wind-bag chapter is a separate set. */
export function createTroyVoyage(plan: BuildPlan, passengerIds: string[]): WorldVoyage {
  // [gangway X, deck X, deck Z, cave X, cave Z]
  const stations = [
    // The king and his crew take the flanks, leaving a straight aisle
    // for Polyphemus to reach the boulder after the wine dialogue.
    [-43, -41, -20, -9, -35],
    [-45, -46.25, -20, -10, -35],
    [-51, -48, -20, -10, -29],
    [-43, -42.75, -20, -5, -35],
    [-45, -44.5, -20, -5, -29],
    [-53, -55, -20, -13, -32],
    [-51, -49.75, -20, -12.5, -36],
    [-53, -53.25, -20, -13, -34],
    [-51, -51.5, -20, -13, -29],
  ]
  if (passengerIds.length !== stations.length) throw new Error('Missing Troy galley station')
  return {
    phase: 'idle',
    holdAreaId: 'od-area-cyclops-cave',
    brickIds: plan.bricks.filter(b => b.id.startsWith(TROY_GALLEY + '-')).map(b => b.id),
    passengerIds,
    deck: { minX: -56, maxX: -40, minZ: -22, maxZ: -18, y: 2 },
    via: [{ x: 0, z: 2 }, { x: 4, z: 5 }],
    displacement: { x: 19, z: 5 },
    durationSeconds: 6,
    elapsedSeconds: 0,
    routes: passengerIds.map((entityId, i) => {
      const [lane, x, z] = stations[i]
      return { entityId, points: [at(lane, -29), at(lane, z, 2), at(x, z, 2)] }
    }),
    // Those nearest the opening lead the procession. Clear the centre
    // first so the further rows do not have to walk through one another.
    landing: [3, 4, 0, 1, 2, 6, 8, 7, 5].map(i => {
      const entityId = passengerIds[i]
      const [, , z, x, inside] = stations[i]
      return {
        entityId, points: [
          at(-24, z + 5, 2), at(-24, -20, 2), at(-22, -20, 2),
          at(-22, -32, 0), at(x, -32), at(x, inside),
        ],
      }
    }),
  }
}

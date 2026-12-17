import type { PlacedBrick } from '../types/bricks'
import type { WorldEntity, WorldState, WorldVoyage } from '../types/world'
import { getWorldBrickBodyBounds } from './worldObstacleIndex'
import { getWorldVoyageOffset, isVoyagePassengerAboard } from './worldVoyage'

function readyToSail(world: WorldState, voyage: WorldVoyage, bricks: PlacedBrick[]) {
  if (voyage.walking || !voyage.passengerIds.length || !voyage.brickIds.length) return false
  const riders: WorldEntity[] = []
  for (const id of voyage.passengerIds) {
    const rider = world.entities.find(entity => entity.id === id)
    if (!rider || !isVoyagePassengerAboard(voyage, rider)
      || (rider.combat.downedUntilSeconds ?? 0) > world.elapsedSeconds
      || world.hiddenTargets.some(target => target.kind === 'entity' && target.id === id)) return false
    riders.push(rider)
  }
  // A route can outlive an edited/deleted ship. An occupied coordinate is
  // not sufficient evidence that a real piece of deck exists underfoot.
  const hull = new Set(voyage.brickIds)
  const floors = bricks.filter(brick => hull.has(brick.id)).map(getWorldBrickBodyBounds)
  return riders.every(({ transform: { x, z } }) => floors.some(b => b
    && Math.abs(b.maxY - voyage.deck.y) < 0.01
    && b.minX <= x && b.maxX >= x && b.minZ <= z && b.maxZ >= z))
}

/** Only a fixed simulation tick advances the clock. Replaying a save or a
 * worker snapshot carries each rider by the remaining delta, not the total. */
export function advanceWorldVoyage(world: WorldState, bricks: PlacedBrick[], dt: number): WorldState {
  const voyage = world.voyage
  if (!voyage || world.paused || dt <= 0) return world
  if (voyage.phase === 'boarding') {
    if (!readyToSail(world, voyage, bricks)) return world
    return {
      ...world,
      voyage: { ...voyage, phase: 'sailing', elapsedSeconds: 0 },
      entities: world.entities.map(entity => !voyage.passengerIds.includes(entity.id) ? entity : ({
        ...entity,
        activeCommand: undefined, commandQueue: [], physics: undefined,
        navigation: { status: 'idle', path: [], pathIndex: 0 },
        behaviorState: 'idle',
        combat: { ...entity.combat, attackTargetId: undefined },
      })),
    }
  }
  if (voyage.phase !== 'sailing') return world
  const elapsed = voyage.elapsedSeconds + dt
  const docked = elapsed >= voyage.durationSeconds - 1e-9
  const next: WorldVoyage = {
    ...voyage, elapsedSeconds: docked ? voyage.durationSeconds : elapsed,
    phase: docked ? 'docked' : 'sailing',
  }
  const from = getWorldVoyageOffset(voyage)
  const to = getWorldVoyageOffset(next)
  return {
    ...world,
    voyage: next,
    entities: world.entities.map(entity => {
      if (!voyage.passengerIds.includes(entity.id)) return entity
      const { transform } = entity
      const x = transform.x + (to.x - from.x)
      const z = transform.z + (to.z - from.z)
      return {
        ...entity, transform: { ...transform, x, z },
        ...(docked ? { autonomy: { ...entity.autonomy, home: { x, z } } } : {}),
      }
    }),
  }
}

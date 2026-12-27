import type { WorldEntity, WorldState } from '../types/world'

export const isWorldEntityDowned = (entity: Pick<WorldEntity, 'combat'>, nowSeconds: number) => (
  (entity.combat.downedUntilSeconds ?? Number.NEGATIVE_INFINITY) > nowSeconds
)

export const hiddenActorIds = (world: WorldState) =>
  new Set(world.hiddenTargets.filter(t => t.kind === 'entity').map(t => t.id))

export const isActiveActor = (actor: WorldEntity, hidden: ReadonlySet<string>, now: number) =>
  actor.health > 0 && !hidden.has(actor.id) && !isWorldEntityDowned(actor, now)

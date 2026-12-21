import type { WorldEntityCommand, WorldState } from '../types/world'
import { reconcileWorldEntityGoals } from './worldCharacter'

/** A named truce also ends the pursuit that may currently be hitting a
 * blocking brick. Leave independent orders (including guards) in place. */
export function ceasefire(world: WorldState, id: string): WorldState {
  const entities = world.entities.map(entity => {
    const subject = entity.id === id
    const hostile = (command: WorldEntityCommand) =>
      command.type === 'attack' && (subject || (command.target.kind === 'entity' && command.target.id === id))
    const cancel = !!entity.activeCommand && hostile(entity.activeCommand)
    const forget = subject || entity.combat.lastAttackerId === id
    const clearAim = cancel || subject || entity.combat.attackTargetId === id
    const queued = entity.commandQueue.some(hostile)
    if (!forget && !clearAim && !queued) return entity
    const jump = entity.physics?.combatJump
    const next = {
      ...entity,
      ...(subject && { factionId: 'neutral' }),
      combat: { ...entity.combat,
        ...(forget && { lastAttackerId: undefined }),
        ...(clearAim && { attackTargetId: undefined }),
      },
      ...(queued && { commandQueue: entity.commandQueue.filter(command => !hostile(command)) }),
      ...(cancel && {
        activeCommand: undefined,
        behaviorState: entity.health > 0 ? 'idle' as const : entity.behaviorState,
        navigation: { status: 'idle' as const, path: [], pathIndex: 0 },
        // Let the jump land but cancel the obstacle strike at its apex.
        ...(jump?.strike && entity.physics && { physics: { ...entity.physics, combatJump: { ...jump, strike: undefined } } }),
      }),
    }
    return cancel || queued ? reconcileWorldEntityGoals(next, world.elapsedSeconds) : next
  })
  return { ...world, entities, pendingImpacts: world.pendingImpacts.filter(impact =>
    impact.actorId !== id && !(impact.target.kind === 'entity' && impact.target.id === id)) }
}

import type { WorldEntityCommand, WorldState } from '../types/world'
import { reconcileWorldEntityGoals } from './worldCharacter'
import { getFactionRelation, setWorldFactionRelation } from './worldFactions'
import type { WorldFactionRelation } from '../types/world'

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

/** Change the relation, not the membership. On a truce clear only attacks or
 * retaliation belonging to the two parties; unrelated fights remain intact. */
export function setFactionDiplomacy(world: WorldState, a: string, b: string, relation: WorldFactionRelation['relation']): WorldState {
  const previous = getFactionRelation(world, a, b)
  const next = setWorldFactionRelation(world, a, b, relation)
  if (next === world || relation === 'hostile' || previous === relation) return next
  const ids = new Map(world.entities.map(entity => [entity.id, entity.factionId]))
  const across = (actor: string, target: string | undefined) => {
    const from = ids.get(actor), to = target && ids.get(target)
    return (from === a && to === b) || (from === b && to === a)
  }
  const entities = next.entities.map(entity => {
    const conflict = (command: WorldEntityCommand) => command.type === 'attack' && command.target.kind === 'entity' && across(entity.id, command.target.id)
    const cancel = Boolean(entity.activeCommand && conflict(entity.activeCommand))
    const queued = entity.commandQueue.some(conflict)
    const forget = across(entity.id, entity.combat.lastAttackerId)
    const aim = across(entity.id, entity.combat.attackTargetId)
    const duel = across(entity.id, entity.combat.interruptedDuel?.targetId)
    if (!cancel && !queued && !forget && !aim && !duel) return entity
    const jump = entity.physics?.combatJump
    const updated = {
      ...entity,
      combat: { ...entity.combat, ...(forget ? { lastAttackerId: undefined } : {}),
        ...(aim || cancel ? { attackTargetId: undefined } : {}), ...(duel ? { interruptedDuel: undefined } : {}) },
      ...(queued ? { commandQueue: entity.commandQueue.filter(command => !conflict(command)) } : {}),
      ...(cancel ? { activeCommand: undefined, behaviorState: entity.health > 0 ? 'idle' as const : entity.behaviorState,
        navigation: { status: 'idle' as const, path: [], pathIndex: 0 },
        ...(jump?.strike && entity.physics ? { physics: { ...entity.physics, combatJump: { ...jump, strike: undefined } } } : {}) } : {}),
    }
    return cancel || queued ? reconcileWorldEntityGoals(updated, next.elapsedSeconds) : updated
  })
  return { ...next, entities, pendingImpacts: next.pendingImpacts.filter(impact => impact.target.kind !== 'entity' || !across(impact.actorId, impact.target.id)) }
}

import { isWorldEntityDowned } from './worldActorStatus'
import type { WorldEntity, WorldEntityCommand, WorldState } from '../types/world'
import { activeGraphDialogueSpeakerIds } from './worldScenarioGraph'

export const isDownedAt = (entity: WorldEntity, nowSeconds: number) => (
  Boolean(entity.essential)
  && entity.health > 0
  && isWorldEntityDowned(entity, nowSeconds)
)

export const sharesAutonomousStoryline = (left: WorldEntity, right: WorldEntity) =>
  left.storylineId === right.storylineId

// Snapshot once per tick. Impacts, AI, and target validation must agree on
// dialogue ownership; a reserve actor is inactive but not a dialogue target.
export const getCommandLocks = (world: Pick<WorldState, 'parties' | 'scenarios'>) => ({
  narrativeLockedEntityIds: new Set(world.scenarios.flatMap(scenario => {
    const speakers = activeGraphDialogueSpeakerIds(scenario)
    return speakers.length ? [...(scenario.castEntityIds ?? []), ...speakers] : []
  })),
  reservePartyMemberIds: new Set(world.parties.flatMap(party =>
    party.members.flatMap(member => member.status === 'reserve' ? [member.entityId] : []))),
})

export type CommandLocks = ReturnType<typeof getCommandLocks>

// Evaluate after passengers and physics have taken their turns. Dialogue and
// reserve cancel commands. Preserve dialogue, not a cancelled revival call.
export const getLockedActorState = (
  entity: WorldEntity, downedAtSeconds: number, locks: CommandLocks,
): WorldEntity | undefined => {
  const dead = entity.health <= 0
  const downed = isDownedAt(entity, downedAtSeconds)
  if (!dead && !downed && !locks.narrativeLockedEntityIds.has(entity.id)
    && !locks.reservePartyMemberIds.has(entity.id)) return
  return {
    ...entity,
    activeCommand: undefined,
    commandQueue: [],
    ...(dead || downed || entity.speech?.message === 'revive' ? { speech: undefined } : {}),
    behaviorState: dead ? 'dead' : 'idle',
    navigation: { status: 'idle', path: [], pathIndex: 0 },
    combat: dead ? entity.combat : {
      ...entity.combat, attackTargetId: undefined, ...(downed ? { isBlocking: false } : {}),
    },
  }
}

// Combat can interrupt background social behavior, not a scripted line.
export const yieldsToFactionCombat = (command: WorldEntityCommand | undefined) =>
  command?.type === 'wander' || (command?.type === 'interact' && !command.speechText)

// Resolve ownership only AFTER existing-command retargets and interrupts.
// Suspending AI does not cancel an already running or explicitly queued order.
export const getNextCommandSource = (
  entity: WorldEntity, active: WorldEntityCommand | undefined, suspended = false,
) => {
  if (active) return 'active'
  if (entity.commandQueue.length) return 'queued'
  return suspended || entity.controller === 'player' ? 'idle' : 'automatic'
}

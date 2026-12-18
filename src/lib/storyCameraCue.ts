import type { WorldEntity, WorldState } from '../types/world'
import { isWorldEntityDowned, isWorldScenarioHalted } from './worldScenarioExtensions'
import { dialogueLines } from './worldScenarioGraph'

export type StoryCameraCue = {
  leadId?: string
  /** The dialogue lane, including its scripted post-line countdown, if any. */
  dialogueLane?: string
  conversation?: { key: string; actorIds: readonly string[] }
  /** Actual speakers, not limited by how far apart they are for camera composition. */
  dialogueActorIds?: readonly string[]
}

// A line can be delivered across the map, e.g. during a scene change. Never
// pull the camera all the way out to include both ends of such a conversation.
const withinDialogueSpan = (a: WorldEntity, b: WorldEntity) => {
  const dx = a.transform.x - b.transform.x
  const dy = a.transform.y - b.transform.y
  const dz = a.transform.z - b.transform.z
  return dx * dx + dy * dy + dz * dz <= 18 ** 2
}

/** Derive a shot from the live, imported IDs, not the name or the authored asset. */
export function getStoryCameraCue(world: WorldState, previousLeadId?: string): StoryCameraCue {
  const hidden = new Set(world.hiddenTargets.filter(t => t.kind === 'entity').map(t => t.id))
  const live = (entity: WorldEntity) => entity.kind === 'actor' && entity.health > 0
    && !hidden.has(entity.id) && !isWorldEntityDowned(entity, world.elapsedSeconds)
  const focus = world.cameraFocusRequest?.entityId
  let focused: WorldEntity | undefined
  let previous: WorldEntity | undefined
  let player: WorldEntity | undefined
  for (const actor of world.entities) {
    if (!live(actor)) continue
    if (actor.id === focus) focused = actor
    if (actor.id === previousLeadId) previous = actor
    if (actor.controller === 'player') player ??= actor
  }
  // Focus requests can outlive the handoff. Never let one override a newer
  // player controller, and keep the previous lead through a control gap.
  const lead = focused?.controller === 'player' ? focused
    : previous?.controller === 'player' ? previous : player ?? previous ?? focused
  const cue: StoryCameraCue = { leadId: lead?.id }

  // Follow the same single dialogue lane as the story dock. Never mix
  // neighbouring actors, historical speech bubbles or queued storylines.
  for (const scenario of world.scenarios) {
    const state = scenario.graphState
    if (!state || state.ended || scenario.enabled === false || isWorldScenarioHalted(scenario)) continue
    for (const token of state.tokens) {
      if (token.status === 'delay' && token.readyAtSeconds !== undefined && token.readyAtSeconds > world.elapsedSeconds) {
        cue.dialogueLane ??= scenario.id
      }
      if (token.status !== 'dialogue' || !token.dialogue) continue
      const node = scenario.graph.nodes.find(candidate => candidate.id === token.nodeId)
      if (node?.kind !== 'dialogue') continue
      const lines = dialogueLines(node, token)
      const speakers = new Set(lines.map(line => line.speakerId))
      const actorIds = new Set(speakers)
      for (const line of lines) if (line.listenerId) actorIds.add(line.listenerId)
      const actors = new Map(world.entities.filter(e => actorIds.has(e.id) && live(e)).map(e => [e.id, e]))
      const liveSpeakers = [...speakers].filter(id => actors.has(id))
      if (liveSpeakers.length === 0) continue
      cue.dialogueActorIds = liveSpeakers
      // Keep the shot stable for the whole exchange. A silent addressee can
      // share the shot, but only if they are present next to their speaker.
      const participants = new Set(liveSpeakers)
      for (const line of lines) {
        if (!line.listenerId || participants.has(line.listenerId)) continue
        const speaker = actors.get(line.speakerId)
        const listener = actors.get(line.listenerId)
        if (speaker && listener && withinDialogueSpan(speaker, listener)) participants.add(listener.id)
      }
      // A single participant is not a continuation of an earlier two-shot.
      delete cue.dialogueLane
      const group: WorldEntity[] = []
      if (lead && participants.has(lead.id)) group.push(lead)
      for (const id of participants) {
        const actor = actors.get(id)
        if (actor && actor !== lead && group.every(other => withinDialogueSpan(actor, other))) group.push(actor)
      }
      if (group.length >= 2) {
        cue.dialogueLane = scenario.id
        cue.conversation = {
          key: JSON.stringify([scenario.id, node.id, token.id]),
          actorIds: group.map(actor => actor.id),
        }
      }
      return cue
    }
  }
  return cue
}

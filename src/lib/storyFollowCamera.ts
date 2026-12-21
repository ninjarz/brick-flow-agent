import { Vector3 } from 'three'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import type { WorldEntity } from '../types/world'
import type { StoryPeekProps } from './storyCameraPeek'

export type StoryDialogue = { key: string; actorIds: readonly string[] }
export type StoryShotMode = 'follow' | 'dialogue'
export const storyManualGraceMs = 1800

type Actor = Pick<WorldEntity, 'id' | 'kind' | 'health' | 'definitionId' | 'visualScale' | 'transform'>
type Subject = { id: string; x: number; y: number; z: number; height: number; radius: number }
type Shot = { mode: StoryShotMode; target: Vector3; offset: Vector3 }
export type StoryRig = {
  shot?: Shot
  followOffset?: Vector3
  cast?: string
  manualDialogue?: boolean
  reaction?: { lane: string; lead: string; pair: Subject[]; held?: boolean }
  pending?: { cast?: string; at: number }
}

type StorySample = {
  actors: readonly Actor[]
  leadId?: string
  dialogue?: StoryDialogue
  dialogueLane?: string
  clearSegment?: StoryPeekProps['storyOcclusionTest']
  dialogueLift?: number
  followLift?: number
  offset: Vector3
  verticalFov: number
  aspect: number
  now: number
  manualResume?: boolean
}

const subject = (actors: readonly Actor[], id?: string): Subject | undefined => {
  const actor = id && actors.find(a => a.id === id)
  if (!actor || actor.kind !== 'actor' || actor.health <= 0) return
  const { x, y, z } = actor.transform
  const scale = actor.visualScale ?? 1
  if (![x, y, z, scale].every(Number.isFinite) || scale <= 0) return
  const visual = worldEntityDefinitionById.get(actor.definitionId)?.visual
  return {
    id: actor.id, x, y, z, height: (visual?.heightStuds ?? 5) * scale,
    radius: Math.hypot(visual?.widthStuds ?? 2, visual?.depthStuds ?? 1.5) * scale / 2,
  }
}

const horizontal = (offset: Vector3) => Math.hypot(offset.x, offset.z) > .001
  ? new Vector3(offset.x, 0, offset.z).normalize() : new Vector3(0, 0, 1)

// Move both pivot and camera along screen up. A near-horizontal manual orbit
// can otherwise put the eye below the walkable floor while clearing the dock.
const liftTarget = (target: Vector3, offset: Vector3, floor: number, lift: number, verticalFov: number) => {
  if (!lift) return target
  const up = new Vector3(0, 1, 0).projectOnPlane(offset).normalize()
  target.addScaledVector(up, -2 * lift * Math.tan(verticalFov * Math.PI / 360) * offset.length())
  target.y = Math.max(target.y, floor + .4 - offset.y)
  return target
}

// Frame the widest pair in profile. Choose the nearer of the two sides once,
// not every time a speaker turns or two actors exchange places.
const dialogueDirection = (actors: Subject[], offset: Vector3) => {
  const side = horizontal(offset)
  let span = .25
  for (const a of actors) for (const b of actors) {
    const dx = a.x - b.x, dz = a.z - b.z
    if (dx * dx + dz * dz <= span) continue
    span = dx * dx + dz * dz
    side.set(-dz, 0, dx).normalize()
  }
  if (side.dot(offset) < 0) side.negate()
  return side
}

const automaticDistanceScale = 1.12

const fitDialogue = (actors: Subject[], input: StorySample, direction: Vector3, prior?: Shot, manual?: Vector3): Shot => {
  const target = new Vector3()
  const lower = new Vector3(Infinity, Infinity, Infinity)
  const upper = new Vector3(-Infinity, -Infinity, -Infinity)
  for (const a of actors) {
    lower.min(target.set(a.x - a.radius, a.y, a.z - a.radius))
    upper.max(target.set(a.x + a.radius, a.y + a.height, a.z + a.radius))
  }
  target.addVectors(lower, upper).multiplyScalar(.5)
  const right = new Vector3(direction.z, 0, -direction.x).normalize()
  const up = new Vector3().crossVectors(direction, right)
  const lift = Math.max(0, Math.min(.18, input.dialogueLift ?? .14))
  const vertical = Math.tan(input.verticalFov * Math.PI / 360)
  const horizontalLimit = vertical * .72 * Math.max(.1, input.aspect)
  let distance = 18
  // Bounds in the camera basis, including nearer feet/heads. A vertical-only
  // fit clips speakers on narrow portrait canvases.
  const relative = new Vector3()
  // Leave space for a nameplate above the head without shifting the midpoint.
  for (const a of actors) for (const height of [0, a.height + .65]) {
    relative.set(a.x, a.y + height, a.z).sub(target)
    const near = relative.dot(direction) + a.radius
    distance = Math.max(distance,
      near + (Math.abs(relative.dot(right)) + a.radius) / horizontalLimit,
      (.84 * near + (Math.abs(relative.dot(up)) + a.radius * Math.abs(direction.y)) / vertical) / (.84 - 2 * lift))
  }
  distance *= automaticDistanceScale
  const offset = manual ?? (prior && Math.abs(distance - prior.offset.length()) < .65 ? prior.offset : direction.setLength(distance))
  liftTarget(target, offset, lower.y, lift, input.verticalFov)
  return { mode: 'dialogue', target, offset }
}

// Probe the fitted eye, including the downward shift for the story dock.
// These use the existing brick index only when a new cast takes the stage.
const composeDialogue = (actors: Subject[], input: StorySample, prior?: Shot, manual?: Vector3): Shot => {
  const held = manual ?? prior?.offset
  if (held) return fitDialogue(actors, input, held.clone().normalize(), prior, manual)
  const side = dialogueDirection(actors, input.offset)
  const profile = (sign: number, rise: number) =>
    fitDialogue(actors, input, side.clone().multiplyScalar(sign).setY(rise).normalize())
  const first = profile(1, .56)
  const clear = input.clearSegment
  if (!clear) return first
  const obstruction = (shot: Shot) => {
    const eye = shot.target.clone().add(shot.offset)
    let score = 0
    for (const a of actors) {
      for (const ratio of [.82, .52, .22]) {
        if (!clear({ x: a.x, y: a.y + ratio * a.height, z: a.z }, eye)) score += ratio
      }
    }
    return score
  }
  let best = first
  let score = obstruction(best)
  // Prefer a higher view from the same side over crossing the action axis.
  for (const [sign, rise] of [[1, 1], [-1, .56], [-1, 1]]) {
    if (!score) break
    const candidate = profile(sign, rise)
    const next = obstruction(candidate)
    if (next < score) {
      best = candidate
      score = next
    }
  }
  return best
}

/** Sample on world updates or a single pending deadline, not on every draw.
 * Wall time is intentional: a dialogue can pause the simulation indefinitely. */
export const sampleStoryCamera = (previous: StoryRig, input: StorySample): StoryRig => {
  const lead = subject(input.actors, input.leadId)
  const participants: Subject[] = []
  for (const id of input.dialogue?.actorIds ?? []) {
    if (participants.length >= 6) break
    if (participants.some(actor => actor.id === id)) continue
    const actor = subject(input.actors, id)
    if (actor) participants.push(actor)
  }
  // A new line or a speaker-order change is not a new composition.
  const cast = participants.length > 1 ? JSON.stringify(participants.map(a => a.id).sort()) : undefined
  // A scripted pause can stage an immediate reaction (e.g. the fan opening).
  // Keep the shot only while these same two actors are standing on their marks.
  const reaction = previous.reaction
  if (!input.dialogue && reaction && reaction.lane === input.dialogueLane && reaction.lead === lead?.id
      && !input.manualResume && !previous.manualDialogue && !previous.pending && reaction.pair.every(a => {
        const live = subject(input.actors, a.id)
        return live && Math.hypot(live.x - a.x, live.y - a.y, live.z - a.z) < .6
      })) {
    return reaction.held ? previous : { ...previous, reaction: { ...reaction, held: true } }
  }
  let pending: StoryRig['pending']
  if (cast !== previous.cast && (cast || !reaction?.held)) {
    const change = previous.pending && previous.pending.cast === cast
      ? previous.pending : { cast, at: input.now + (cast ? 260 : 850) }
    if (input.now < change.at) pending = change
  }
  const followOffset = input.manualResume ? input.offset.clone() : previous.followOffset
    ?? horizontal(input.offset).setY(.69).setLength(automaticDistanceScale * Math.max(19, (lead?.height ?? 5) * 3.5))
  if (pending && previous.cast) {
    if (input.manualResume && previous.shot) {
      return { ...previous, followOffset, pending, manualDialogue: true, shot: { ...previous.shot, offset: followOffset } }
    }
    return { ...previous, followOffset, pending }
  }

  const result: StoryRig = { followOffset, pending }
  if (cast && !pending) {
    const prior = previous.cast === cast ? previous.shot : undefined
    result.cast = cast
    result.manualDialogue = input.manualResume || Boolean(prior && previous.manualDialogue)
    result.shot = composeDialogue(participants, input, prior, result.manualDialogue ? followOffset : undefined)
    if (input.dialogueLane && !result.manualDialogue && lead && participants.length === 2
      && participants.some(a => a.id === lead.id) && participants.every(a => Math.hypot(a.x - lead.x, a.z - lead.z) <= 4.5)) {
      result.reaction = { lane: input.dialogueLane, lead: lead.id, pair: participants }
    }
  } else if (lead) {
    const target = new Vector3(lead.x, lead.y + lead.height * .52, lead.z)
    liftTarget(target, followOffset, lead.y, Math.max(0, Math.min(.14, input.followLift ?? 0)), input.verticalFov)
    result.shot = { mode: 'follow', target, offset: followOffset }
  }
  const previousTarget = previous.shot?.target
  if (result.shot && previousTarget && previousTarget.distanceToSquared(result.shot.target) < .12 ** 2) {
    result.shot.target = previousTarget
  }
  return result
}

/** Ease pivot and orbit offset separately so a walking actor translates the
 * camera without changing its zoom or heading. A sleeping rig requests no frames. */
export const stepStoryCamera = (position: Vector3, target: Vector3, shot: Shot, dt: number) => {
  const seconds = Math.min(dt, .075)
  const travel = target.distanceTo(shot.target)
  const change = Math.hypot(position.x - target.x - shot.offset.x, position.y - target.y - shot.offset.y, position.z - target.z - shot.offset.z)
  if (travel < .002 && change < .002) return undefined
  const ease = (distance: number, rate: number, limit: number) =>
    distance < .002 ? 1 : Math.min(1 - Math.exp(-seconds * rate), seconds * limit / distance)
  const nextTarget = target.clone().lerp(shot.target, ease(travel, 6, 145))
  const nextOffset = position.clone().sub(target).lerp(shot.offset, ease(change, 5, 185))
  return { target: nextTarget, position: nextOffset.add(nextTarget) }
}

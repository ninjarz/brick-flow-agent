import { Vector3, type Camera } from 'three'
import {
  actorPeekReach, appendCameraPeekActor, cameraPeekUniforms, maxStoryApertures,
  type CameraPeekActor,
} from './cameraPeekShader'
import type { createWorldClearSegmentTest } from './worldSimulation'

type Point = { x: number; y: number; z: number }
type ClearSegment = ReturnType<typeof createWorldClearSegmentTest>
type Subject = 'lead' | 'partner' | 'pair'

export type StoryPeekProps = {
  storyActors?: readonly (CameraPeekActor & { id: string })[]
  /** Built once per visible opaque brick set, not per actor pose. True means clear. */
  storyOcclusionTest?: ClearSegment
}

/** Probe only the controlled actor and current cast, never the whole roster.
 * The same frame can already have an explicit inspection in the primary slot.
 * Actor changes and off-screen exits clear their sampling history immediately. */
export function createStoryCastSampler() {
  const slots = Array.from({ length: maxStoryApertures }, () => ({
    id: '', sample: createStoryPeekSampler(),
  }))
  const projected = new Vector3()
  const lastEye = new Vector3()
  let settleUntil = 0
  return (
    now: number, camera: Camera, forward: Vector3, actors: StoryPeekProps['storyActors'],
    clear: ClearSegment | undefined, drawRim: boolean, uniforms = cameraPeekUniforms,
  ) => {
    let count = 0
    let settling = false
    if (actors && clear) for (const actor of actors) {
      if (count >= slots.length) break
      projected.set(actor.x, actor.y + actor.height * .52, actor.z).project(camera)
      if (Math.abs(projected.x) > 1 || Math.abs(projected.y) > 1 || Math.abs(projected.z) > 1) continue
      const slot = slots[count++]
      if (slot.id !== actor.id) {
        slot.sample(now, camera.position, forward)
        slot.id = actor.id
      }
      const peek = slot.sample(now, camera.position, forward, actor, undefined, clear)
      if (peek?.actor) appendCameraPeekActor(peek.actor, drawRim, uniforms, peek)
      if (peek?.settling) settling = true
    }
    for (let i = count; i < slots.length; i++) slots[i].id = ''
    // A paused orbit may end just before the next 10 Hz probe.
    if (count && !lastEye.equals(camera.position)) settleUntil = now + sampleInterval
    lastEye.copy(camera.position)
    return settling || (count > 0 && now < settleUntil)
  }
}

const sampleInterval = .1
const revealDelay = .1
const restoreDelay = .25
const easeSeconds = .1
const inFront = (camera: Point, forward: Point, actor: CameraPeekActor) =>
  (actor.x - camera.x) * forward.x + (actor.y + actor.height * .52 - camera.y) * forward.y
    + (actor.z - camera.z) * forward.z > 0
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)

// Match the shader's bounded actor window, including a near-lens wall at
// normal play zoom. The shared collision test ignores the final 1.5% of a
// segment; extend it just enough to actually test up to the camera plane.
function blocked(camera: Point, actor: CameraPeekActor, clear: ClearSegment) {
  const dx = camera.x - actor.x, dz = camera.z - actor.z
  const reach = actorPeekReach(Math.hypot(dx, camera.y - actor.y - actor.height * .52, dz))
  for (const fraction of [.52, .82]) {
    const y = actor.y + actor.height * fraction
    const dy = camera.y - y
    const t = Math.min(1, reach / Math.hypot(dx, dy, dz)) / .985
    if (!clear({ x: actor.x, y, z: actor.z }, { x: actor.x + t * dx, y: y + t * dy, z: actor.z + t * dz })) return true
  }
  return false
}

/** One aperture, not one per character. Probe at 10 Hz, but track the actual
 * moving subject every frame. A brief obstruction never changes the view.
 * Only a pending transition needs to wake a paused demand-driven canvas. */
export function createStoryPeekSampler() {
  let nextSample = 0, lastUpdate = 0, changedAt = 0
  let occluded = false, openness = 0
  let previous: CameraPeekActor | undefined
  let previousPartner: CameraPeekActor | undefined
  let previousTest: ClearSegment | undefined
  let subject: Subject = 'lead'
  let pending: { subject: Subject; since: number } | undefined

  const reset = () => {
    nextSample = lastUpdate = changedAt = openness = 0
    occluded = false
    previous = undefined
    previousPartner = undefined
    previousTest = undefined
    subject = 'lead'
    pending = undefined
  }

  return (now: number, camera: Point, forward: Point, lead?: CameraPeekActor, partner?: CameraPeekActor, clear?: ClearSegment) => {
    if (!lead || !clear || !inFront(camera, forward, lead)) {
      if (previous) reset()
      return
    }
    const separation = partner ? distance(lead, partner) : Infinity
    const local = partner && separation <= 12 && inFront(camera, forward, partner) ? partner : undefined
    // The ridge two-shot spans just over six studs. Never grow the opening
    // beyond the ordinary actor cap to accommodate a wider conversation.
    const canShare = local && separation <= 6.25 && Math.abs(local.y - lead.y) <= 1
      && Math.abs(local.height - lead.height) <= 1.5
    // Never drag an aperture across the world after a teleport or cast change.
    if ((previous && distance(lead, previous) > 6) || (subject !== 'lead' && (!local ||
      (previousPartner && distance(local, previousPartner) > 6) || (subject === 'pair' && !canShare)))) reset()
    previous = lead
    previousPartner = local

    // A door can open even on a paused canvas with no scheduled next frame.
    if (clear !== previousTest || now >= nextSample) {
      previousTest = clear
      nextSample = now + sampleInterval
      const leadBlocked = blocked(camera, lead, clear)
      const partnerBlocked = local && (!leadBlocked || canShare) && blocked(camera, local, clear)
      const hit = leadBlocked || Boolean(partnerBlocked)
      // Aim directly at the hidden speaker. Only split the difference when
      // both need help and can share one small opening. Confirm a change at
      // a second sample, then switch directly, never sweep across the room.
      const target = partnerBlocked ? (leadBlocked ? 'pair' : 'partner') : 'lead'
      if (hit && openness > 0 && target !== subject) {
        if (pending?.subject !== target) pending = { subject: target, since: now }
        else if (now >= pending.since + sampleInterval) {
          subject = target
          pending = undefined
        }
      } else {
        if (hit) subject = target
        pending = undefined
      }
      if (hit !== occluded) {
        changedAt = now
        occluded = hit
      }
    }
    const start = changedAt + (occluded ? revealDelay : restoreDelay)
    const step = Math.max(0, now - Math.max(start, lastUpdate)) / easeSeconds
    openness = Math.max(0, Math.min(1, openness + (occluded ? step : -step)))
    lastUpdate = now
    if (!occluded && !openness) return
    const pair = subject === 'pair' ? local : undefined
    const actor = pair ? {
      x: (lead.x + pair.x) / 2, z: (lead.z + pair.z) / 2,
      y: Math.max(lead.y, pair.y), height: Math.max(lead.height, pair.height),
    } : subject === 'partner' && local ? local : lead
    const radius = Math.min(4.2, Math.max(1.6, actor.height * .5) + (pair ? separation * .28 : 0))
    return {
      actor: openness > .001 ? actor : undefined,
      radius,
      scale: openness * openness * (3 - 2 * openness),
      settling: Boolean(pending) || (occluded ? openness < 1 : openness > 0),
    }
  }
}

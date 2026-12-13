import type { WorldEntity } from '../types/world'
import { stableEntityNumber } from './worldEntityCore'

/** One reusable pose per actor. Read by the body at frame -3 and the hands at
 * -2, before batching. It never writes a transform or command to the world. */
export const createIdlePose = (id: string) => ({
  phase: (stableEntityNumber(id) % 1024) * (Math.PI / 512),
  pitch: 0, leftArm: 0, rightArm: 0, emphasis: 0,
})

export type IdlePose = ReturnType<typeof createIdlePose>

export function updateIdlePose(
  pose: IdlePose, entity: WorldEntity, time: number, dt: number, paused: boolean, falling: boolean,
) {
  const speaking = entity.speech?.message === 'scenario-dialogue' && entity.speech.expiresAtSeconds > time
  if ((!entity.storylineId && !speaking) || entity.kind !== 'actor' || entity.health <= 0 || falling
    || entity.combat.isBlocking || (entity.combat.downedUntilSeconds ?? 0) > time
    || time - (entity.combat.lastDamagedAtSeconds ?? -Infinity) < .24
    || (entity.behaviorState !== 'idle' && entity.behaviorState !== 'guarding')) {
    pose.pitch = pose.leftArm = pose.rightArm = pose.emphasis = 0
    return
  }
  if (paused) return
  // Slow weight shift for listeners. Let the speaker nod and lift the free
  // hand on uneven beats; keep the hand carrying the prop nearly steady.
  const breath = Math.sin(time * 2.2 + pose.phase)
  pose.emphasis += ((speaking ? 1 : 0) - pose.emphasis) * (1 - Math.exp(-dt * 10))
  const beat = pose.emphasis * (.5 + .5 * Math.sin(time * 5.4 + .64 * breath))
  pose.pitch = .015 * breath + .042 * beat
  pose.leftArm = -.06 - .055 * breath - .21 * pose.emphasis - .38 * beat
  pose.rightArm = .033 * breath - .065 * beat
}

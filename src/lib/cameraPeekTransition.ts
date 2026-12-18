import type { CameraPeekActor } from './cameraPeekShader'

export function createCameraPeekTransition() {
  let last = 0, mix = 0, actorMix = 0
  let retained: CameraPeekActor | undefined
  let lastRim = false, wasEnabled = false, wasLift = false
  const ease = (v: number) => v * v * (3 - 2 * v)
  const approach = (v: number, on: boolean, step: number) => on ? Math.min(1, v + step) : Math.max(0, v - step)
  return (now: number, enabled: boolean, actor: CameraPeekActor | undefined, drawRim: boolean, reduced = false) => {
    const dt = Math.max(0, now - last)
    last = now
    const lift = enabled && Boolean(actor)
    const stepGlobal = enabled === wasEnabled ? dt : 0
    let stepActor = lift === wasLift ? dt : 0
    wasEnabled = enabled
    wasLift = lift
    if (lift && actor) {
      if (retained && Math.hypot(actor.x - retained.x, actor.y - retained.y, actor.z - retained.z) > 6) {
        actorMix = 0
        stepActor = 0
      }
      retained = actor
      lastRim = drawRim
    }
    mix = reduced ? Number(enabled) : approach(mix, enabled, stepGlobal / (enabled ? .15 : .18))
    actorMix = reduced ? Number(lift) : approach(actorMix, lift, stepActor / (lift ? .14 : .18))
    if (!lift && actorMix === 0)
      retained = undefined
    return {
      mix: ease(mix),
      actor: retained,
      actorMix: retained ? ease(actorMix) : 0,
      rim: retained ? lastRim : drawRim,
      settling: mix !== Number(enabled) || actorMix !== Number(lift),
    }
  }
}

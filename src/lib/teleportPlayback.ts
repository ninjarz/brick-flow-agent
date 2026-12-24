import { MathUtils, Mesh, Vector3, type Material, type Object3D } from 'three'
import type { WorldTeleportCue } from '../types/world'
import { easeTeleportProgress, sampleTeleportPath } from './teleportAnimation'

const fadePulse = (x: number) => MathUtils.smoothstep(x, 0, .13) * (1 - MathUtils.smoothstep(x, .13, .31))

/** One transient pose shared by the rig, labels, effects and optional follow
 * cameras. The entity in the simulation stays at its validated destination. */
export function createTeleportPlayback(cue?: WorldTeleportCue) {
  if (!cue?.animation || !cue.entityId) return
  const { animation, entityId, from, to } = cue
  const instant = animation.path === 'instant'
  const fadeOut = animation.departureEffects.includes('fade')
  const fadeIn = animation.arrivalEffects.includes('fade')
  const dim = !instant && animation.travelEffects.includes('fade')
  const tangent = new Vector3()
  const pose = {
    cue, animation, entityId, instant, hasFade: fadeOut || dim || fadeIn,
    position: new Vector3().copy(from), heading: undefined as number | undefined,
    progress: 0, eased: 0, opacity: 1,
    sample(progress: number) {
      pose.progress = MathUtils.clamp(progress, 0, 1)
      const t = pose.eased = easeTeleportProgress(pose.progress, animation.easing)
      sampleTeleportPath(from, to, animation, pose.progress, pose.position)
      if (instant) {
        // Never interpolate across space, even for an asymmetric effect pair.
        pose.opacity = t < .5
          ? fadeOut ? 1 - MathUtils.smoothstep(t, .06, .48) : 1
          : fadeIn ? MathUtils.smoothstep(t, .52, .94) : 1
        return
      }
      if (t < .88) {
        sampleTeleportPath(from, to, animation, Math.min(1, pose.progress + .01), tangent)
        tangent.sub(pose.position)
        if (Math.hypot(tangent.x, tangent.z) > .0001) pose.heading = Math.atan2(tangent.x, tangent.z)
      } else pose.heading = undefined
      pose.opacity = 1 - Math.max(fadeOut ? fadePulse(t) : 0, fadeIn ? fadePulse(1 - t) : 0,
        dim ? .58 * MathUtils.smoothstep(Math.min(t, 1 - t), 0, .18) : 0)
    },
  }
  return pose
}

export type TeleportPlayback = NonNullable<ReturnType<typeof createTeleportPlayback>>

/** An actor can share materials with many other rigs. Isolate only the one
 * explicitly asking to fade, and leave all geometry and textures shared. */
export function isolateTeleportMaterials(root: Object3D) {
  const originals = new Map<Mesh, Material | Material[]>()
  const copies = new Map<Material, Material>()
  const isolate = (source: Material) => {
    let material = copies.get(source)
    if (!material) {
      material = source.clone()
      material.onBeforeCompile = source.onBeforeCompile
      material.customProgramCacheKey = source.customProgramCacheKey
      material.transparent = true
      material.depthWrite = false
      copies.set(source, material)
    }
    return material
  }
  root.traverse(part => {
    if (!(part instanceof Mesh)) return
    originals.set(part, part.material)
    part.material = Array.isArray(part.material) ? part.material.map(isolate) : isolate(part.material)
  })
  return {
    setOpacity(opacity: number) {
      for (const [source, copy] of copies) copy.opacity = source.opacity * opacity
    },
    dispose() {
      for (const [part, original] of originals) part.material = original
      for (const copy of copies.values()) copy.dispose()
      originals.clear()
      copies.clear()
    },
  }
}

/** Dolly with the sampled actor, not a second spring trying to catch it. Both
 * ends blend into the existing compositions. Instant cuts skip this entirely. */
export function createTeleportLens(
  playback: TeleportPlayback, fromTarget: Vector3, fromEye: Vector3, toTarget: Vector3, toEye: Vector3,
) {
  const initial = fromTarget.clone().sub(playback.cue.from)
  const destination = toTarget.clone().sub(playback.cue.to)
  const initialOffset = fromEye.clone().sub(fromTarget)
  const finalOffset = toEye.clone().sub(toTarget)
  const cruiseOffset = finalOffset.clone().setLength(MathUtils.clamp(finalOffset.length(), 22, 34))
  const center = new Vector3(0, 1.6, 0)
  const target = new Vector3()
  const position = new Vector3()
  return {
    playback, target, position,
    sample() {
      const takeoff = playback.instant ? Number(playback.eased >= .5) : MathUtils.smoothstep(playback.progress, 0, .26)
      const landing = playback.instant ? takeoff : MathUtils.smoothstep(playback.progress, .72, 1)
      target.lerpVectors(initial, center, takeoff).lerp(destination, landing).add(playback.position)
      position.lerpVectors(initialOffset, cruiseOffset, takeoff).lerp(finalOffset, landing).add(target)
    },
  }
}

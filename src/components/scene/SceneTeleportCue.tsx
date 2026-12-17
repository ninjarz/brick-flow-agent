import { useLayoutEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import type { Group } from 'three'
import { buildTeleportCue, teleportCueSeconds } from '../../lib/sceneTeleportCue'
import { buildTeleportMotionEffects } from '../../lib/teleportMotionEffects'
import type { TeleportPlayback } from '../../lib/teleportPlayback'
import type { WorldTeleportCue } from '../../types/world'

type ActiveEffect = {
  started: number
  seconds: number
  update: (progress: number, pixels: number, height: number) => void
  dispose: () => void
}

export function SceneTeleportCue({ cue, playback, elapsedSeconds, onComplete }: {
  cue?: WorldTeleportCue
  playback?: TeleportPlayback
  elapsedSeconds: number
  onComplete: (playback: TeleportPlayback) => void
}) {
  const group = useRef<Group>(null)
  const worldTime = useRef(elapsedSeconds)
  const active = useRef<ActiveEffect>()
  const invalidate = useThree(s => s.invalidate)
  useLayoutEffect(() => { worldTime.current = elapsedSeconds }, [elapsedSeconds])

  useLayoutEffect(() => {
    if (!cue || !group.current) return
    if (Math.abs(worldTime.current - cue.atSeconds) > 1) {
      if (playback) { playback.sample(1); onComplete(playback) }
      return
    }
    if (playback) {
      const effect = buildTeleportMotionEffects(playback)
      active.current = {
        started: performance.now(), seconds: playback.animation.durationSeconds,
        update(t, pixels, height) {
          playback.sample(t)
          effect.update(height * pixels)
        },
        dispose: effect.dispose,
      }
      group.current.add(effect.root)
    } else {
      const effect = buildTeleportCue(cue)
      active.current = {
        started: performance.now(), seconds: teleportCueSeconds,
        update(t, pixels) {
          effect.material.uniforms.progress.value = t
          effect.material.uniforms.pixels.value = pixels
        },
        dispose: effect.dispose,
      }
      group.current.add(effect.spark)
    }
    invalidate()
    return () => {
      active.current?.dispose()
      active.current = undefined
    }
  }, [cue, playback, onComplete, invalidate])

  // Advance before actor roots (-3), instance packing and cameras. Like the
  // legacy burst this remains visible when an immediate dialogue pauses ticks.
  useFrame(({ gl, size }) => {
    const value = active.current
    if (!value) return
    const t = Math.min(1, (performance.now() - value.started) / (value.seconds * 1000))
    value.update(t, Math.min(2, gl.getPixelRatio()), size.height)
    if (t >= 1) {
      value.dispose()
      active.current = undefined
      if (playback) onComplete(playback)
      return
    }
    invalidate()
  }, -4)
  return <group ref={group} name="scene-teleport-effects" />
}

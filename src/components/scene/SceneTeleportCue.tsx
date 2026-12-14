import { useLayoutEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import type { Group } from 'three'
import { buildTeleportCue, teleportCueSeconds } from '../../lib/sceneTeleportCue'
import type { WorldTeleportCue } from '../../types/world'

export function SceneTeleportCue({ cue, elapsedSeconds }: { cue?: WorldTeleportCue; elapsedSeconds: number }) {
  const group = useRef<Group>(null)
  const played = useRef<string>()
  const worldTime = useRef(elapsedSeconds)
  const active = useRef<{ effect: ReturnType<typeof buildTeleportCue>; started: number }>()
  const invalidate = useThree(s => s.invalidate)
  useLayoutEffect(() => { worldTime.current = elapsedSeconds }, [elapsedSeconds])

  useLayoutEffect(() => {
    if (!cue || played.current === cue.id || !group.current || Math.abs(worldTime.current - cue.atSeconds) > 1) return
    played.current = cue.id
    const effect = buildTeleportCue(cue)
    active.current = { effect, started: performance.now() }
    group.current.add(effect.spark)
    invalidate()
    return () => {
      if (active.current?.effect === effect) {
        effect.dispose()
        active.current = undefined
      }
      // A StrictMode effect remount with the same still-live cue should restart it.
      played.current = undefined
    }
  }, [cue, invalidate])

  useFrame(({ gl }) => {
    const value = active.current
    if (!value) return
    const t = (performance.now() - value.started) / (teleportCueSeconds * 1000)
    if (t >= 1) {
      value.effect.dispose()
      active.current = undefined
      return
    }
    value.effect.material.uniforms.progress.value = t
    value.effect.material.uniforms.pixels.value = Math.min(2, gl.getPixelRatio())
    invalidate()
  })
  return <group ref={group} name="scene-teleport-effects" />
}

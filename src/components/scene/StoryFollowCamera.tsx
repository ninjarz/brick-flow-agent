import { useCallback, useLayoutEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { PerspectiveCamera, Vector3 } from 'three'
import type { OrbitControls } from 'three-stdlib'
import { createTeleportLens, type TeleportPlayback } from '../../lib/teleportPlayback'
import type { WorldEntity } from '../../types/world'
import {
  sampleStoryCamera, stepStoryCamera, storyManualGraceMs,
  type StoryDialogue, type StoryRig, type StoryShotMode,
} from '../../lib/storyFollowCamera'

type StoryFollowCameraProps = {
  teleport?: TeleportPlayback
  enabled: boolean
  actors: readonly WorldEntity[]
  leadId?: string
  dialogue?: StoryDialogue
  dialogueLane?: string
  clearSegment?: import('../../lib/storyCameraPeek').StoryPeekProps['storyOcclusionTest']
  dialogueLift?: number
  followLift?: number
  blocked?: boolean
  onShotChanged?: (mode: StoryShotMode | undefined) => void
}

export const StoryFollowCamera = ({
  enabled, actors, leadId, teleport, dialogue, dialogueLift, followLift, blocked, onShotChanged, clearSegment, dialogueLane,
}: StoryFollowCameraProps) => {
  const { camera, controls, invalidate } = useThree()
  const aspect = useThree(state => state.size.width / Math.max(1, state.size.height))
  const orbit = controls as OrbitControls | undefined
  const lens = useRef<ReturnType<typeof createTeleportLens>>()
  const rig = useRef<StoryRig>({})
  const status = useRef({ dirty: true, gesture: false, manualResume: false, blocked: false, resumeAt: 0 })
  const wake = useRef<{ at: number; timer: number }>()
  const reported = useRef<StoryShotMode>()
  const report = useCallback((mode?: StoryShotMode) => {
    if (reported.current === mode) return
    reported.current = mode
    onShotChanged?.(mode)
  }, [onShotChanged])
  // Paused dialogue and frameloop="demand" need just one wake at a deadline,
  // never a continuous draw loop while waiting for a key release or reply.
  const wakeAt = useCallback((at?: number) => {
    if (wake.current?.at === at) return
    window.clearTimeout(wake.current?.timer)
    wake.current = at === undefined ? undefined : { at, timer: window.setTimeout(() => {
      wake.current = undefined
      invalidate()
    }, Math.max(1, Math.ceil(at - performance.now()))) }
  }, [invalidate])

  useLayoutEffect(() => {
    if (!enabled || !orbit) return
    const state = status.current
    const start = () => {
      lens.current = undefined
      state.gesture = true
      wakeAt()
      report()
    }
    const end = () => {
      if (!state.gesture) return
      state.gesture = false
      state.manualResume = true
      state.resumeAt = performance.now() + storyManualGraceMs
      state.dirty = true
      wakeAt(state.resumeAt)
    }
    orbit.addEventListener('start', start)
    orbit.addEventListener('end', end)
    window.addEventListener('blur', end)
    return () => {
      orbit.removeEventListener('start', start)
      orbit.removeEventListener('end', end)
      window.removeEventListener('blur', end)
      wakeAt()
      report()
      lens.current = undefined
      rig.current = {}
      state.gesture = state.manualResume = state.blocked = false
      state.resumeAt = 0
    }
  }, [enabled, orbit, wakeAt, report])

  useLayoutEffect(() => {
    const state = status.current
    state.dirty = true
    if (blocked) {
      state.blocked = true
      report()
      wakeAt()
    } else if (state.blocked) {
      state.blocked = false
      state.resumeAt = performance.now() + storyManualGraceMs
      wakeAt(state.resumeAt)
    } else if (enabled) invalidate()
  }, [enabled, blocked, actors, leadId, dialogue, dialogueLift, followLift, aspect, orbit, invalidate, report, wakeAt, clearSegment, dialogueLane])

  useFrame((_, dt) => {
    const state = status.current
    if (!enabled || blocked || state.gesture || !orbit?.enabled || !(camera instanceof PerspectiveCamera)) return
    const now = performance.now()
    if (now < state.resumeAt) { wakeAt(state.resumeAt); return }
    if (teleport && teleport.entityId === leadId && !state.manualResume) {
      // The normal follow spring can trail a cross-map flight by an entire
      // district. Follow the actual lead, without hijacking an unrelated cue.
      if (lens.current?.playback !== teleport) {
        const offset = rig.current.followOffset ?? camera.position.clone().sub(orbit.target).setLength(22)
        const target = new Vector3().copy(teleport.cue.to)
        target.y += 1.6
        lens.current = createTeleportLens(teleport, orbit.target, camera.position, target, target.clone().add(offset))
        rig.current = { followOffset: offset }
        wakeAt()
        report('follow')
      }
      lens.current.sample()
      orbit.target.copy(lens.current.target)
      camera.position.copy(lens.current.position)
      orbit.update()
      state.dirty = true
      return
    }
    lens.current = undefined
    if (state.dirty || now >= (rig.current.pending?.at ?? Infinity)) {
      rig.current = sampleStoryCamera(rig.current, {
        actors, leadId, dialogue, dialogueLift, followLift, clearSegment, dialogueLane, now, aspect, verticalFov: camera.getEffectiveFOV(),
        offset: camera.position.clone().sub(orbit.target), manualResume: state.manualResume,
      })
      state.manualResume = state.dirty = false
      report(rig.current.shot?.mode)
      wakeAt(rig.current.pending?.at)
    }
    const shot = rig.current.shot
    if (!shot) return
    const next = stepStoryCamera(camera.position, orbit.target, shot, dt)
    if (!next) return
    orbit.target.copy(next.target)
    camera.position.copy(next.position)
    orbit.update()
    invalidate()
  })
  return null
}

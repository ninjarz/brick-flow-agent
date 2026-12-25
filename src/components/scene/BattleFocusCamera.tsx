import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { PerspectiveCamera, Vector3 } from 'three'
import type { OrbitControls } from 'three-stdlib'
import { getFocusCameraPosition, getFocusTravelProgress } from '../../lib/sceneCamera'
import { createTeleportLens, type TeleportPlayback } from '../../lib/teleportPlayback'
import type { BattleFocusShot } from '../../lib/worldBattleFocus'

const driftOffset = new Vector3()
const yAxis = new Vector3(0, 1, 0)

export const BattleFocusCamera = ({ focus, teleport, cinematicDrift = false, onInterrupt, onSettled }: {
  teleport?: TeleportPlayback
  cinematicDrift?: boolean
  focus?: BattleFocusShot; onInterrupt?: () => void; onSettled?: (shot: BattleFocusShot) => void
}) => {
  const { camera, controls, invalidate } = useThree()
  const aspect = useThree(state => state.size.width / Math.max(1, state.size.height))
  const orbit = controls as OrbitControls | undefined
  const transition = useRef<{
    fromTarget: Vector3
    fromCamera: Vector3
    toTarget: Vector3
    toCamera: Vector3
    progress: number
    duration: number
    startedAt: number
    shot: BattleFocusShot
    lens?: ReturnType<typeof createTeleportLens>
  }>()

  useEffect(() => {
    if (!orbit || (!focus && !cinematicDrift)) return
    const interrupt = () => { transition.current = undefined; onInterrupt?.() }
    orbit.addEventListener('start', interrupt)
    return () => {
      orbit.removeEventListener('start', interrupt)
    }
  }, [cinematicDrift, focus, onInterrupt, orbit])

  useEffect(() => {
    if (!focus || !orbit || !(camera instanceof PerspectiveCamera)) return
    const target = new Vector3(focus.x, focus.y, focus.z)
    const heading = camera.position.clone().sub(orbit.target)
    const toCamera = getFocusCameraPosition(focus, heading, camera.getEffectiveFOV(), aspect)
    transition.current = {
      fromTarget: orbit.target.clone(), fromCamera: camera.position.clone(),
      toTarget: target, toCamera, progress: 0, shot: focus, startedAt: performance.now(),
      duration: Math.min(
        cinematicDrift ? 2.4 : 1.5,
        (cinematicDrift ? 1.15 : 0.65) + Math.max(camera.position.distanceTo(toCamera), orbit.target.distanceTo(target)) / (cinematicDrift ? 95 : 120),
      ),
    }
    invalidate()
    return () => {
      transition.current = undefined
    }
  }, [aspect, camera, cinematicDrift, focus, invalidate, orbit])

  useFrame((_state, dt) => {
    const move = transition.current
    if (!orbit?.enabled) return
    if (!move) {
      if (cinematicDrift) {
        const clampedDt = Math.min(dt, 0.05)
        driftOffset.copy(camera.position).sub(orbit.target)
        driftOffset.applyAxisAngle(yAxis, clampedDt * 0.045)
        camera.position.copy(orbit.target).add(driftOffset)
        orbit.update()
        if (typeof document === 'undefined' || !document.hidden) invalidate()
      }
      return
    }
    if (teleport && move.shot.teleportCueId === teleport.cue.id) {
      move.lens ??= createTeleportLens(teleport, move.fromTarget, move.fromCamera, move.toTarget, move.toCamera)
      move.lens.sample()
      orbit.target.copy(move.lens.target)
      camera.position.copy(move.lens.position)
      move.progress = teleport.progress
    } else if (move.lens) {
      // A later cue, disappearance or reset cancelled this shot.
      transition.current = undefined
      return
    } else {
      move.progress = getFocusTravelProgress(move.progress, dt, (performance.now() - move.startedAt) / 1_000, move.duration, Boolean(move.shot.landmarkTour))
      const t = move.progress * move.progress * (3 - 2 * move.progress)
      orbit.target.lerpVectors(move.fromTarget, move.toTarget, t)
      camera.position.lerpVectors(move.fromCamera, move.toCamera, t)
    }
    orbit.update()
    if (move.progress === 1) {
      transition.current = undefined
      onSettled?.(move.shot)
    }
    invalidate()
  })

  return null
}

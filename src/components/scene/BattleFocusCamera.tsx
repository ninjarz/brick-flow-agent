import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { PerspectiveCamera, Vector3 } from 'three'
import type { OrbitControls } from 'three-stdlib'
import { getBattleShotDistance, type BattleFocusShot } from '../../lib/worldBattleFocus'

export const BattleFocusCamera = ({ focus, onInterrupt }: { focus?: BattleFocusShot; onInterrupt?: () => void }) => {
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
  }>()

  useEffect(() => {
    if (!focus || !orbit || !(camera instanceof PerspectiveCamera)) return
    const target = new Vector3(focus.x, focus.y, focus.z)
    const offset = camera.position.clone().sub(orbit.target)
    const horizontal = Math.hypot(offset.x, offset.z)
    // Look down over the nearest battlements while retaining the viewer's heading.
    if (focus.azimuthDegrees !== undefined && Number.isFinite(focus.azimuthDegrees)) {
      const angle = focus.azimuthDegrees * Math.PI / 180
      const pitch = focus.elevationDegrees
      const rise = pitch !== undefined && Number.isFinite(pitch)
        ? Math.tan(Math.max(15, Math.min(70, pitch)) * Math.PI / 180) : 1.02
      offset.set(Math.sin(angle), rise, Math.cos(angle))
    } else if (horizontal > .01) offset.set(offset.x / horizontal, 1.16, offset.z / horizontal)
    else offset.set(Math.SQRT1_2, 1.16, Math.SQRT1_2)
    offset.setLength(getBattleShotDistance(focus.radius, camera.getEffectiveFOV(), aspect))
    const toCamera = target.clone().add(offset)
    transition.current = {
      fromTarget: orbit.target.clone(), fromCamera: camera.position.clone(),
      toTarget: target, toCamera, progress: 0,
      duration: Math.min(1.5, .65 + Math.max(camera.position.distanceTo(toCamera), orbit.target.distanceTo(target)) / 120),
    }
    const interrupt = () => { transition.current = undefined; onInterrupt?.() }
    orbit.addEventListener('start', interrupt)
    invalidate()
    return () => {
      orbit.removeEventListener('start', interrupt)
      transition.current = undefined
    }
  }, [aspect, camera, focus, invalidate, onInterrupt, orbit])

  useFrame((_state, dt) => {
    const move = transition.current
    if (!move || !orbit?.enabled) return
    move.progress = Math.min(1, move.progress + Math.min(dt, .075) / move.duration)
    const t = move.progress * move.progress * (3 - 2 * move.progress)
    orbit.target.lerpVectors(move.fromTarget, move.toTarget, t)
    camera.position.lerpVectors(move.fromCamera, move.toCamera, t)
    orbit.update()
    if (move.progress === 1) transition.current = undefined
    invalidate()
  })

  return null
}

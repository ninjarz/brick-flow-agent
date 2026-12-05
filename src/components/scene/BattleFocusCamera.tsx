import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Vector3 } from 'three'
import type { OrbitControls } from 'three-stdlib'
import type { BattleFocusPoint } from '../../lib/worldBattleFocus'

export const BattleFocusCamera = ({ focus, onInterrupt }: { focus?: BattleFocusPoint; onInterrupt?: () => void }) => {
  const { camera, controls, invalidate } = useThree()
  const orbit = controls as OrbitControls | undefined
  const transition = useRef<{
    fromTarget: Vector3
    fromCamera: Vector3
    toTarget: Vector3
    toCamera: Vector3
    progress: number
  }>()

  useEffect(() => {
    if (!focus || !orbit) return
    const target = new Vector3(focus.x, focus.y, focus.z)
    const offset = camera.position.clone().sub(orbit.target)
    const horizontal = Math.hypot(offset.x, offset.z)
    if (horizontal > .01) offset.set(offset.x * 24 / horizontal, 19, offset.z * 24 / horizontal)
    else offset.set(16, 19, 18)
    transition.current = {
      fromTarget: orbit.target.clone(), fromCamera: camera.position.clone(),
      toTarget: target, toCamera: target.clone().add(offset), progress: 0,
    }
    const interrupt = () => { transition.current = undefined; onInterrupt?.() }
    orbit.addEventListener('start', interrupt)
    invalidate()
    return () => {
      orbit.removeEventListener('start', interrupt)
      transition.current = undefined
    }
  }, [camera, focus, invalidate, onInterrupt, orbit])

  useFrame((_state, dt) => {
    const move = transition.current
    if (!move || !orbit?.enabled) return
    move.progress = Math.min(1, move.progress + Math.min(dt, .05) / .65)
    const t = move.progress * move.progress * (3 - 2 * move.progress)
    orbit.target.lerpVectors(move.fromTarget, move.toTarget, t)
    camera.position.lerpVectors(move.fromCamera, move.toCamera, t)
    orbit.update()
    if (move.progress === 1) transition.current = undefined
    invalidate()
  })

  return null
}

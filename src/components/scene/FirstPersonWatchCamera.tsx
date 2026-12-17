import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import { getWatchOrientation } from '../../lib/firstPersonWatch'
import type { TeleportPlayback } from '../../lib/teleportPlayback'
import type { WorldEntity } from '../../types/world'

type WatchCameraProps = {
  actor: WorldEntity
  teleport?: TeleportPlayback
  eyeHeight: number
  target?: { x: number; y: number; z: number; nameY?: number }
  onExit: () => void
}

/** The simulation owns every pose. Unlike manual control this camera has no
 * physics, keyboard movement, pointer lock, combat or construction handlers. */
export const FirstPersonWatchCamera = ({ actor, teleport, eyeHeight, target, onExit }: WatchCameraProps) => {
  const { camera, gl, invalidate } = useThree()
  const lookOverride = useRef(0)
  const drag = useRef<{ id: number; x: number; y: number }>()
  const exit = useRef(onExit)
  exit.current = onExit
  useEffect(() => {
    const canvas = gl.domElement
    const releaseLock = () => {
      // A lock requested just before changing modes can resolve late.
      if (document.pointerLockElement === canvas) document.exitPointerLock?.()
    }
    releaseLock()
    const start = (event: PointerEvent) => {
      if (!event.isPrimary || event.button !== 0) return
      drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
      canvas.setPointerCapture?.(event.pointerId)
    }
    const move = (event: PointerEvent) => {
      const previous = drag.current
      if (!previous || previous.id !== event.pointerId) return
      camera.rotation.y -= (event.clientX - previous.x) * .005
      camera.rotation.x = Math.max(-1.4, Math.min(1.4, camera.rotation.x - (event.clientY - previous.y) * .005))
      previous.x = event.clientX
      previous.y = event.clientY
      lookOverride.current = 3
      invalidate()
    }
    const end = () => {
      const id = drag.current?.id
      drag.current = undefined
      if (id !== undefined && canvas.hasPointerCapture?.(id)) canvas.releasePointerCapture(id)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.matches('input, textarea, select'))) return
      event.preventDefault()
      exit.current()
    }
    document.addEventListener('pointerlockchange', releaseLock)
    canvas.addEventListener('pointerdown', start)
    canvas.addEventListener('pointermove', move)
    canvas.addEventListener('pointerup', end)
    canvas.addEventListener('pointercancel', end)
    canvas.addEventListener('lostpointercapture', end)
    window.addEventListener('blur', end)
    window.addEventListener('keydown', escape)
    return () => {
      end()
      document.removeEventListener('pointerlockchange', releaseLock)
      canvas.removeEventListener('pointerdown', start)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', end)
      canvas.removeEventListener('pointercancel', end)
      canvas.removeEventListener('lostpointercapture', end)
      window.removeEventListener('blur', end)
      window.removeEventListener('keydown', escape)
    }
  }, [camera, gl.domElement, invalidate])

  useFrame((_, dt) => {
    const { x, y, z } = teleport?.position ?? actor.transform
    const position = camera.position
    // Watching shares an authored flight's exact eye position, including
    // discontinuous cuts. Manual first-person physics is a different path.
    const dy = y + eyeHeight - position.y
    const alpha = teleport || Math.hypot(x - position.x, dy, z - position.z) > 6 ? 1 : 1 - Math.exp(-Math.min(dt, .05) * 18)
    position.x += (x - position.x) * alpha
    position.y += dy * alpha
    position.z += (z - position.z) * alpha
    if (drag.current) return
    if (lookOverride.current > 0) {
      lookOverride.current -= dt
      return
    }
    const view = teleport ? { x, y, z, rotationRadians: teleport.heading ?? actor.transform.rotationRadians } : actor.transform
    const next = getWatchOrientation(camera.rotation.y, camera.rotation.x, view, eyeHeight, teleport ? undefined : target, dt)
    camera.rotation.set(next.pitch, next.yaw, 0, 'YXZ')
  })
  return null
}

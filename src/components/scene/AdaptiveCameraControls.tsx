import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Box3, PerspectiveCamera, Vector2, Vector3 } from 'three'
import type { OrbitControls } from 'three-stdlib'
import {
  computeDepthZoomStep,
  computeScreenSpacePanDelta,
  sampleViewportFocusDepth,
} from '../../lib/cameraDepthNavigation'

const ZOOM_DAMPING_RATE = 18
const ZOOM_SETTLE_EPSILON_SQ = 1e-5

const isPanGesture = (event: PointerEvent) => (
  event.pointerType !== 'touch' && (
    event.button === 2
    || event.button === 1
    || (event.button === 0 && (event.shiftKey || event.ctrlKey || event.metaKey))
  )
)

/**
 * Viewport-scale-adaptive camera zoom & 1:1 screen-space pan controller:
 * - Intercepts wheel zoom to scale smoothly with cursor depth (Zoom-to-Cursor)
 *   with frame-rate-independent exponential damping (silky intermediate frames)
 *   and pushes the orbit target forward at close range so users never hit an air wall.
 * - Intercepts right/middle/modified-left pan to move 1:1 with the grabbed surface depth.
 */
export const AdaptiveCameraControls = ({
  bounds,
  enabled,
}: {
  bounds: readonly Box3[]
  enabled: boolean
}) => {
  const { camera, controls, gl, invalidate } = useThree()
  const orbit = controls as OrbitControls | undefined
  const zoomGoalRef = useRef<{ position: Vector3; target: Vector3 } | undefined>(undefined)
  const boundsRef = useRef(bounds)
  boundsRef.current = bounds

  useEffect(() => {
    if (!enabled || !orbit || !(camera instanceof PerspectiveCamera)) {
      zoomGoalRef.current = undefined
      return
    }
    const canvas = gl.domElement
    const pointerNdc = new Vector2()
    const scratchCam = new PerspectiveCamera()
    let panSession: {
      pointerId: number
      lastX: number
      lastY: number
      depth: number
      started: boolean
    } | undefined

    const cancelZoomGlide = () => {
      if (!zoomGoalRef.current) return
      zoomGoalRef.current = undefined
      orbit.dispatchEvent({ type: 'end', target: orbit })
    }

    const toNdc = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect()
      if (!rect.width || !rect.height) return undefined
      pointerNdc.set(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        1 - ((clientY - rect.top) / rect.height) * 2,
      )
      return rect
    }

    const onWheel = (event: WheelEvent) => {
      if (!orbit.enabled) return
      const rect = toNdc(event.clientX, event.clientY)
      if (!rect) return
      event.preventDefault()
      event.stopImmediatePropagation()

      const deltaY = event.deltaMode === 1
        ? event.deltaY * 16
        : event.deltaMode === 2
          ? event.deltaY * rect.height
          : event.deltaY
      if (Math.abs(deltaY) < 1e-4) return

      const wasGliding = Boolean(zoomGoalRef.current)
      // Chain consecutive wheel ticks from the active glide goal so rapid scrolling stays responsive
      const basePos = zoomGoalRef.current ? zoomGoalRef.current.position : camera.position
      const baseTarget = zoomGoalRef.current ? zoomGoalRef.current.target : orbit.target

      scratchCam.copy(camera)
      scratchCam.position.copy(basePos)
      scratchCam.updateMatrixWorld()

      const next = computeDepthZoomStep(scratchCam, baseTarget, pointerNdc, deltaY, boundsRef.current)
      // Limits should not start a new motion cycle or cancel a scripted
      // camera move when this wheel tick has nowhere left to travel.
      if (next.position.distanceToSquared(basePos) < 1e-14 && next.target.distanceToSquared(baseTarget) < 1e-14) return
      if (!wasGliding) orbit.dispatchEvent({ type: 'start', target: orbit })
      zoomGoalRef.current = next
      invalidate()
    }

    const onPointerDown = (event: PointerEvent) => {
      // Any manual orbit or pan immediately cancels an active zoom glide so it never fights the pointer
      cancelZoomGlide()
      if (!orbit.enabled || !orbit.enablePan || !isPanGesture(event)) return
      const rect = toNdc(event.clientX, event.clientY)
      if (!rect) return
      // Take over pan from OrbitControls so it does not double-pan at orbit.target distance.
      event.stopImmediatePropagation()
      const currentDist = camera.position.distanceTo(orbit.target)
      const depth = sampleViewportFocusDepth(camera, pointerNdc, boundsRef.current, currentDist)
      panSession = {
        pointerId: event.pointerId,
        lastX: event.clientX,
        lastY: event.clientY,
        depth,
        started: false,
      }
      try { canvas.setPointerCapture(event.pointerId) } catch { /* ignore synthetic events */ }
    }

    const onPointerMove = (event: PointerEvent) => {
      if (!panSession || panSession.pointerId !== event.pointerId) return
      const dx = event.clientX - panSession.lastX
      const dy = event.clientY - panSession.lastY
      if (!panSession.started) {
        if (Math.hypot(dx, dy) < 2) return
        panSession.started = true
        orbit.dispatchEvent({ type: 'start', target: orbit })
      }
      const rect = canvas.getBoundingClientRect()
      if (!rect.height) return
      event.stopImmediatePropagation()
      const delta = computeScreenSpacePanDelta(camera, dx, dy, rect.height, panSession.depth)
      camera.position.add(delta)
      orbit.target.add(delta)
      orbit.update()
      orbit.dispatchEvent({ type: 'change', target: orbit })
      invalidate()
      panSession.lastX = event.clientX
      panSession.lastY = event.clientY
    }

    const endPan = (event?: PointerEvent) => {
      if (!panSession) return
      if (event && event.pointerId !== panSession.pointerId) return
      const wasStarted = panSession.started
      const id = panSession.pointerId
      panSession = undefined
      try {
        if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id)
      } catch { /* ignore */ }
      if (wasStarted) orbit.dispatchEvent({ type: 'end', target: orbit })
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (/^Key[WASD]$/.test(event.code)) cancelZoomGlide()
    }
    const onBlur = () => {
      cancelZoomGlide()
      endPan()
    }
    const onContextMenu = (event: MouseEvent) => {
      if (orbit.enabled && orbit.enablePan) event.preventDefault()
    }

    canvas.addEventListener('wheel', onWheel, { capture: true, passive: false })
    canvas.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('pointermove', onPointerMove, true)
    window.addEventListener('pointerup', endPan, true)
    window.addEventListener('pointercancel', endPan, true)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('blur', onBlur)
    canvas.addEventListener('contextmenu', onContextMenu)

    return () => {
      cancelZoomGlide()
      endPan()
      canvas.removeEventListener('wheel', onWheel, true)
      canvas.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('pointermove', onPointerMove, true)
      window.removeEventListener('pointerup', endPan, true)
      window.removeEventListener('pointercancel', endPan, true)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('blur', onBlur)
      canvas.removeEventListener('contextmenu', onContextMenu)
    }
  }, [camera, enabled, gl, invalidate, orbit])

  useFrame((_state, delta) => {
    const goal = zoomGoalRef.current
    if (!goal || !enabled || !orbit || !orbit.enabled) {
      zoomGoalRef.current = undefined
      return
    }
    const dt = Math.min(delta, 0.05)
    const alpha = 1 - Math.exp(-dt * ZOOM_DAMPING_RATE)
    camera.position.lerp(goal.position, alpha)
    orbit.target.lerp(goal.target, alpha)

    const settled = camera.position.distanceToSquared(goal.position) < ZOOM_SETTLE_EPSILON_SQ
      && orbit.target.distanceToSquared(goal.target) < ZOOM_SETTLE_EPSILON_SQ
    if (settled) {
      camera.position.copy(goal.position)
      orbit.target.copy(goal.target)
      zoomGoalRef.current = undefined
      orbit.update()
      orbit.dispatchEvent({ type: 'change', target: orbit })
      orbit.dispatchEvent({ type: 'end', target: orbit })
      invalidate()
      return
    }

    orbit.update()
    orbit.dispatchEvent({ type: 'change', target: orbit })
    invalidate()
  })

  return null
}

import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Box3, PerspectiveCamera, Vector2, Vector3 } from 'three'
import type { OrbitControls } from 'three-stdlib'
import { getManualCameraFrameTime, type ManualCameraInput } from '../../lib/cameraNavigation'
import {
  MIN_CAMERA_ORBIT_DISTANCE,
  computeDepthZoomStep,
  computeScreenSpacePanDelta,
  sampleViewportFocusDepth,
} from '../../lib/cameraDepthNavigation'

const ZOOM_DAMPING_RATE = 18
const ZOOM_SETTLE_EPSILON_SQ = 1e-5

type WheelGlide = { position: Vector3; target: Vector3; owner: OrbitControls }

const finishWheelGlide = (ref: { current: WheelGlide | undefined }) => {
  const goal = ref.current
  if (!goal) return
  ref.current = undefined
  goal.owner.dispatchEvent({ type: 'end', target: goal.owner })
}

const isPanGesture = (event: PointerEvent) => (
  event.pointerType !== 'touch' && (
    event.button === 2
    || event.button === 1
    || (event.button === 0 && (event.shiftKey || event.ctrlKey || event.metaKey))
  )
)

/**
 * Viewport-scale-adaptive camera zoom & 1:1 screen-space pan controller:
 * - Intercepts wheel zoom at the orbit plane, keeping the cursor point anchored
 *   with frame-rate-independent exponential damping (silky intermediate frames)
 *   and pushes the orbit target forward at close range so users never hit an air wall.
 * - Intercepts right/middle/modified-left pan to move 1:1 with the grabbed surface depth.
 */
export const AdaptiveCameraControls = ({
  bounds,
  enabled,
  maxDistance,
  manualInput,
}: {
  bounds: readonly Box3[]
  enabled: boolean
  maxDistance: number
  manualInput: ManualCameraInput
}) => {
  const { camera, controls, gl, invalidate } = useThree()
  const orbit = controls as OrbitControls | undefined
  const zoomGoalRef = useRef<WheelGlide | undefined>(undefined)
  const boundsRef = useRef(bounds)
  boundsRef.current = bounds
  const maxDistanceRef = useRef(maxDistance)
  maxDistanceRef.current = maxDistance

  useEffect(() => {
    if (!enabled || !orbit || !(camera instanceof PerspectiveCamera)) {
      finishWheelGlide(zoomGoalRef)
      return
    }
    const canvas = gl.domElement
    const pointerNdc = new Vector2()
    const scratchCam = new PerspectiveCamera()
    let orbitPointerId: number | undefined
    let panSession: {
      pointerId: number
      lastX: number
      lastY: number
      depth: number
      started: boolean
    } | undefined

    const cancelZoomGlide = () => {
      if (zoomGoalRef.current?.owner === orbit) finishWheelGlide(zoomGoalRef)
    }

    const translateGoal = (delta: Vector3) => {
      zoomGoalRef.current?.position.add(delta)
      zoomGoalRef.current?.target.add(delta)
    }
    manualInput.translateWheelGoal = translateGoal
    const anchorNdc = new Vector2()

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
      let baseTarget = zoomGoalRef.current ? zoomGoalRef.current.target : orbit.target

      scratchCam.copy(camera)
      scratchCam.position.copy(basePos)
      scratchCam.updateMatrixWorld()

      // The map centre can be hundreds of studs in front of a distant
      // landmark. Rebase along the view axis without changing orientation.
      // Keep a stable pivot for a wheel burst, including its reverse ticks.
      if (deltaY < 0 && (!wasGliding || anchorNdc.distanceToSquared(pointerNdc) > .0025)) {
        anchorNdc.copy(pointerNdc)
        const radius = basePos.distanceTo(baseTarget)
        const focus = sampleViewportFocusDepth(scratchCam, pointerNdc, boundsRef.current, radius, maxDistanceRef.current)
        if (focus > radius * 1.1 || focus < radius * .9) {
          baseTarget = basePos.clone().addScaledVector(scratchCam.getWorldDirection(new Vector3()), Math.max(MIN_CAMERA_ORBIT_DISTANCE, focus))
        }
      }
      const next = computeDepthZoomStep(scratchCam, baseTarget, pointerNdc, deltaY, undefined, maxDistanceRef.current)
      // Limits should not start a new motion cycle or cancel a scripted
      // camera move when this wheel tick has nowhere left to travel.
      if (next.position.distanceToSquared(basePos) < 1e-14 && next.target.distanceToSquared(baseTarget) < 1e-14) return
      // OrbitControls owns orientation while rotating. Apply the tick now
      // rather than interpolating toward an obsolete camera direction.
      if (orbitPointerId !== undefined) {
        camera.position.copy(next.position)
        orbit.target.copy(next.target)
        orbit.update()
        invalidate()
        return
      }
      if (!wasGliding) orbit.dispatchEvent({ type: 'start', target: orbit })
      zoomGoalRef.current = { ...next, owner: orbit }
      invalidate()
    }

    const onPointerDown = (event: PointerEvent) => {
      if (!isPanGesture(event)) cancelZoomGlide()
      if (!orbit.enabled) return
      if (!orbit.enablePan || !isPanGesture(event)) {
        // Wheel momentum must not move a pivot underneath a mouse drag.
        if (event.pointerType !== 'touch' && event.button === 0) orbitPointerId = event.pointerId
        return
      }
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
      translateGoal(delta)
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

    const onPointerEnd = (event: PointerEvent) => {
      if (event.pointerId === orbitPointerId) orbitPointerId = undefined
      endPan(event)
    }
    const onBlur = () => {
      orbitPointerId = undefined
      cancelZoomGlide()
      endPan()
    }
    const onContextMenu = (event: MouseEvent) => {
      if (orbit.enabled && orbit.enablePan) event.preventDefault()
    }

    canvas.addEventListener('wheel', onWheel, { capture: true, passive: false })
    canvas.addEventListener('pointerdown', onPointerDown, true)
    canvas.addEventListener('lostpointercapture', onPointerEnd)
    window.addEventListener('pointermove', onPointerMove, true)
    window.addEventListener('pointerup', onPointerEnd, true)
    window.addEventListener('pointercancel', onPointerEnd, true)
    window.addEventListener('blur', onBlur)
    canvas.addEventListener('contextmenu', onContextMenu)

    return () => {
      if (manualInput.translateWheelGoal === translateGoal) delete manualInput.translateWheelGoal
      cancelZoomGlide()
      endPan()
      canvas.removeEventListener('wheel', onWheel, true)
      canvas.removeEventListener('pointerdown', onPointerDown, true)
      canvas.removeEventListener('lostpointercapture', onPointerEnd)
      window.removeEventListener('pointermove', onPointerMove, true)
      window.removeEventListener('pointerup', onPointerEnd, true)
      window.removeEventListener('pointercancel', onPointerEnd, true)
      window.removeEventListener('blur', onBlur)
      canvas.removeEventListener('contextmenu', onContextMenu)
    }
  }, [camera, enabled, gl, invalidate, manualInput, orbit])

  useFrame((_state, delta) => {
    const goal = zoomGoalRef.current
    if (!goal) return
    // OrbitControls can be disabled or replaced before passive effect cleanup.
    // Notify the same owner that received start rather than dropping the goal.
    if (!enabled || !orbit?.enabled || goal.owner !== orbit) {
      finishWheelGlide(zoomGoalRef)
      return
    }
    const dt = getManualCameraFrameTime(delta)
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

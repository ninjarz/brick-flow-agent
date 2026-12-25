import { useCallback, useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { PerspectiveCamera, Vector2, type Box3 } from 'three'
import type { OrbitControls } from 'three-stdlib'
import { getCameraNavigationDelta, getManualCameraFrameTime, type ManualCameraInput } from '../../lib/cameraNavigation'
import { sampleViewportFocusDepth } from '../../lib/cameraDepthNavigation'

const viewportCenter = new Vector2()

export const CameraKeyboardNavigation = ({ enabled, bounds, manualInput }: { enabled: boolean; bounds: readonly Box3[]; manualInput: ManualCameraInput }) => {
  const { camera, controls, gl, invalidate } = useThree()
  const orbit = controls as OrbitControls | undefined
  const held = useRef(new Set<string>())
  const lastPanTime = useRef(0)
  const boundsRef = useRef(bounds)
  boundsRef.current = bounds
  const visibleDepth = useRef(0)
  const depthSampleTime = useRef(0)
  const depthSampleX = useRef(NaN)
  const depthSampleY = useRef(NaN)
  const depthSampleZ = useRef(NaN)
  const move = useCallback((seconds: number) => {
    if (!orbit?.enabled || !seconds) return
    const delta = getCameraNavigationDelta(camera, orbit.target, held.current, seconds, visibleDepth.current)
    manualInput.translateWheelGoal?.(delta)
    camera.position.add(delta); orbit.target.add(delta); orbit.update(); invalidate()
  }, [camera, orbit, invalidate, manualInput])
  const advance = useCallback(() => {
    const now = performance.now()
    const elapsed = getManualCameraFrameTime((now - lastPanTime.current) / 1000)
    lastPanTime.current = Math.max(lastPanTime.current, now)
    move(elapsed)
  }, [move])
  useEffect(() => {
    held.current.clear()
    if (!enabled || !orbit) return
    const keys = held.current
    const canNavigate = () => {
      const target = document.activeElement as HTMLElement | null
      if (target?.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName ?? '')) return false
      const modal = Array.from(document.querySelectorAll('[aria-modal="true"]')).at(-1)
      return !modal || modal.contains(gl.domElement)
    }
    const keyOf = (event: KeyboardEvent) => /^Key[WASD]$/.test(event.code) ? event.code.slice(3).toLowerCase() : event.key.toLowerCase()
    const clear = () => {
      keys.clear()
      if (manualInput.keyboardActive) {
        manualInput.keyboardActive = false
        orbit.dispatchEvent({ type: 'end', target: orbit })
      }
    }
    const down = (event: KeyboardEvent) => {
      const key = keyOf(event)
      if (!orbit.enabled || !['w', 'a', 's', 'd'].includes(key) || event.ctrlKey || event.metaKey || event.altKey || !canNavigate()) return
      event.preventDefault()
      if (keys.has(key)) return
      const first = keys.size === 0
      if (!first) advance() // Account for the held direction before changing the chord.
      keys.add(key)
      if (first) {
        manualInput.keyboardActive = true
        // Local orbit targets can be only a few studs away even when a
        // much larger scene is ahead. Reuse the sampled depth across rapid
        // back-and-forth taps so large scenes never stall or oscillate speed.
        const now = performance.now()
        const dx = camera.position.x - depthSampleX.current
        const dy = camera.position.y - depthSampleY.current
        const dz = camera.position.z - depthSampleZ.current
        const reuseDepth = visibleDepth.current > 0
          && (now - depthSampleTime.current) < 450
          && (dx * dx + dy * dy + dz * dz) < 16
        if (!reuseDepth) {
          const radius = camera.position.distanceTo(orbit.target)
          visibleDepth.current = camera instanceof PerspectiveCamera
            ? sampleViewportFocusDepth(camera, viewportCenter, boundsRef.current, radius) : 0
          depthSampleX.current = camera.position.x
          depthSampleY.current = camera.position.y
          depthSampleZ.current = camera.position.z
        }
        depthSampleTime.current = now
        orbit.dispatchEvent({ type: 'start', target: orbit })
        // Move on a tap, but count it as the first 25 ms rather than double
        // counting it again on a fast frame or immediately on release.
        lastPanTime.current = now + 25
        move(.025)
      }
    }
    const up = (event: KeyboardEvent) => {
      const key = keyOf(event)
      if (!keys.has(key)) return
      // A busy renderer may not have delivered a frame during this press.
      // Consume the bounded pending motion before clearing its held key.
      if (canNavigate()) advance()
      keys.delete(key)
      if (!keys.size) clear()
    }
    const visibility = () => { if (document.hidden) clear() }
    window.addEventListener('keydown', down); window.addEventListener('keyup', up)
    window.addEventListener('blur', clear); window.addEventListener('pointerdown', clear)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      clear(); window.removeEventListener('keydown', down); window.removeEventListener('keyup', up)
      window.removeEventListener('blur', clear); window.removeEventListener('pointerdown', clear)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [enabled, orbit, camera, gl, move, advance, manualInput])
  useFrame(() => {
    if (!enabled || !orbit || !held.current.size) return
    const active = document.activeElement as HTMLElement | null
    const modal = Array.from(document.querySelectorAll('[aria-modal="true"]')).at(-1)
    if (!orbit.enabled || active?.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(active?.tagName ?? '') || (modal && !modal.contains(gl.domElement))) { held.current.clear(); manualInput.keyboardActive = false; orbit.dispatchEvent({ type: 'end', target: orbit }); return }
    advance()
    // The first tap prepays 25 ms. A frame arriving within that window
    // moves zero, but a held key must keep the demand loop alive.
    invalidate()
  })
  return null
}

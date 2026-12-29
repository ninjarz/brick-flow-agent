import { memo, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Vector3, type Group } from 'three'
import type { OrbitControls } from 'three-stdlib'
import { buildGpuMeadowClipmap, type MeadowClipmapQuality } from '../../lib/gpuMeadowClipmap'
import { MAX_MEADOW_ACTORS } from '../../lib/sceneGround'
import { buildSceneMeadow, isMeadowCloseView, type SceneMeadowProps } from '../../lib/sceneMeadow'
import { firstPersonHudStore } from '../../stores/firstPersonHudStore'
import { LanternGlow } from './useBrickLighting'

const smoothFade = (lo: number, hi: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - lo) / (hi - lo)))
  return t * t * (3 - 2 * t)
}

const FADE_OUT_HOLD_SECONDS = 3.0

export const SceneMeadow = memo(function SceneMeadow({
  fade, bricks, detail, meadowShadows, meadowEnv, worldEntities, controlledEntityId, openWater,
}: SceneMeadowProps) {
  const group = useRef<Group>(null)
  const focus = useRef<ReturnType<typeof buildSceneMeadow>['focus']>()
  const clipmapHandleRef = useRef<ReturnType<typeof buildGpuMeadowClipmap>>()
  const usingClipmapRef = useRef(false)
  const [clipmapQuality, setClipmapQuality] = useState<MeadowClipmapQuality>('ultra')
  const manualQualityRef = useRef(false)
  const slowFrameSecondsRef = useRef(0)
  const nearFadeRadiusRef = useRef(22)
  const nearFadeRef = useRef(0)
  const fadeOutHoldRef = useRef(0)
  const smoothFocusRef = useRef({ x: NaN, z: NaN })
  const forward = useRef(new Vector3())
  const close = useRef(false)
  const invalidate = useThree(state => state.invalidate)
  const lanternRig = useContext(LanternGlow)
  const entitiesRef = useRef(worldEntities)
  entitiesRef.current = worldEntities
  const bricksRef = useRef(bricks)
  bricksRef.current = bricks
  const { centerX, centerZ, start, end } = fade
  // Depend on the actual channel, never a freshly copied simulation frame.
  const { minX, maxX, minZ, maxZ } = openWater ?? { minX: 0, maxX: 0, minZ: 0, maxZ: 0 }
  const effectiveDetail = meadowEnv ? 'clipmap' : detail

  useEffect(() => {
    const onQuality = (event: Event) => {
      const next = (event as CustomEvent).detail
      if (next === 'ultra' || next === 'balanced') {
        manualQualityRef.current = true
        setClipmapQuality(next)
      }
    }
    window.addEventListener('brick-flow-meadow-quality', onQuality)
    return () => window.removeEventListener('brick-flow-meadow-quality', onQuality)
  }, [])

  // Subscribe to combat debris/blast bursts and scorch resets to blast & char grass dynamically.
  useEffect(() => {
    const unsubBurst = firstPersonHudStore.subscribeDebrisBurst((cue) => {
      const dyn = clipmapHandleRef.current?.dynamicField
      if (!dyn) return
      const scorchRadius = cue.collapse ? 4.6 : cue.masonry ? 3.4 : 2.2
      dyn.stampShockwave(cue.impact.x, cue.impact.z, scorchRadius * 2.15, cue.collapse ? 1.0 : 0.92)
      dyn.stampScorch(cue.impact.x, cue.impact.z, scorchRadius, cue.collapse ? 1.0 : 0.78)
      invalidate()
    })
    const unsubReset = firstPersonHudStore.subscribeScorchReset(() => {
      clipmapHandleRef.current?.dynamicField.clearScorch()
      invalidate()
    })
    return () => {
      unsubBurst()
      unsubReset()
    }
  }, [invalidate])

  useLayoutEffect(() => {
    if (!group.current) return
    const waterBounds = maxX > minX ? { minX, maxX, minZ, maxZ } : undefined
    // Mount the pure-GPU 3-tier toroidal clipmap across all scene sizes (empty canvas, tavern, castle, macro maps).
    if (effectiveDetail === 'clipmap' && meadowEnv) {
      const radius = Math.max(48, start + (end - start) * 0.72)
      const clipmap = buildGpuMeadowClipmap({
        centerX,
        centerZ,
        radius,
        bricks: bricksRef.current,
        meadowEnv,
        meadowShadows,
        lanternRig,
        openWater: waterBounds,
        quality: clipmapQuality,
      })
      group.current.add(clipmap.grass, clipmap.flowers)
      clipmapHandleRef.current = clipmap
      focus.current = undefined
      usingClipmapRef.current = true
      slowFrameSecondsRef.current = 0
      nearFadeRadiusRef.current = 120
      nearFadeRef.current = 1
      fadeOutHoldRef.current = FADE_OUT_HOLD_SECONDS
      smoothFocusRef.current = { x: NaN, z: NaN }
      invalidate()
      return () => {
        usingClipmapRef.current = false
        clipmapHandleRef.current = undefined
        clipmap.dispose()
      }
    }

    const meadow = buildSceneMeadow({
      fade: { centerX, centerZ, start, end },
      bricks: bricksRef.current,
      detail: effectiveDetail === 'clipmap' ? 'medium' : effectiveDetail,
      meadowShadows,
      meadowEnv,
      lanternRig,
      openWater: waterBounds,
    })
    group.current.add(meadow.grass, meadow.flowers)
    if (meadow.nearFlowers) group.current.add(meadow.nearFlowers)
    focus.current = meadow.focus
    usingClipmapRef.current = false
    nearFadeRadiusRef.current = meadow.nearFadeRadius
    nearFadeRef.current = 0
    fadeOutHoldRef.current = FADE_OUT_HOLD_SECONDS
    smoothFocusRef.current = { x: NaN, z: NaN }
    invalidate()
    return () => {
      focus.current = undefined
      meadow.dispose()
    }
  }, [centerX, centerZ, start, end, effectiveDetail, meadowShadows, meadowEnv, lanternRig, invalidate, minX, maxX, minZ, maxZ, clipmapQuality])

  // Lightweight incremental mask re-rasterization when bricks are placed or broken in build mode.
  useEffect(() => {
    if (!usingClipmapRef.current || !clipmapHandleRef.current) return
    const waterBounds = maxX > minX ? { minX, maxX, minZ, maxZ } : undefined
    clipmapHandleRef.current.updateMask(bricks, waterBounds)
    invalidate()
  }, [bricks, minX, maxX, minZ, maxZ, invalidate])

  useFrame(({ controls, camera }, delta) => {
    const dt = Math.min(delta, 0.05)
    camera.getWorldDirection(forward.current)
    const horizLen = Math.hypot(forward.current.x, forward.current.z)
    const dirX = horizLen > 0.001 ? forward.current.x / horizLen : 0
    const dirZ = horizLen > 0.001 ? forward.current.z / horizLen : -1
    const camHeight = Math.max(0, camera.position.y)
    const patchRadius = nearFadeRadiusRef.current

    let targetFocusX = camera.position.x
    let targetFocusZ = camera.position.z
    let effectiveDistance = 0
    const orbit = controls as OrbitControls | undefined
    if (orbit?.enabled) {
      const orbitDist = camera.position.distanceTo(orbit.target)
      close.current = isMeadowCloseView(orbitDist, close.current)
      const maxAhead = Math.min(orbitDist, Math.max(18, Math.min(patchRadius * 0.92, camHeight * 1.45 + patchRadius * 0.32)))
      if (orbitDist <= patchRadius * 0.65) {
        targetFocusX = orbit.target.x
        targetFocusZ = orbit.target.z
      } else {
        targetFocusX = camera.position.x + dirX * maxAhead
        targetFocusZ = camera.position.z + dirZ * maxAhead
      }
      effectiveDistance = Math.min(orbitDist, camHeight * 1.65 + 14)
    } else {
      const ahead = Math.min(patchRadius * 0.62, Math.max(12, camHeight * 1.25 + 10))
      targetFocusX = camera.position.x + dirX * ahead
      targetFocusZ = camera.position.z + dirZ * ahead
      effectiveDistance = camHeight * 1.35
      close.current = isMeadowCloseView(Math.abs(camera.position.y), close.current)
    }

    if (meadowEnv) {
      if (!Number.isFinite(smoothFocusRef.current.x) || !Number.isFinite(smoothFocusRef.current.z)) {
        smoothFocusRef.current.x = targetFocusX
        smoothFocusRef.current.z = targetFocusZ
      } else {
        const focusLerp = 1 - Math.exp(-dt * 5.2)
        smoothFocusRef.current.x += (targetFocusX - smoothFocusRef.current.x) * focusLerp
        smoothFocusRef.current.z += (targetFocusZ - smoothFocusRef.current.z) * focusLerp
      }
      const focusX = smoothFocusRef.current.x
      const focusZ = smoothFocusRef.current.z

      // Position 3-tier GPU toroidal clipmap anchored directly to the camera's nearest visible ground:
      // fx/fz already scale by cos(pitch), so Tier 0 covers right up to the bottom edge of the
      // screen at low angles and smoothly centers beneath the camera when looking straight down.
      if (usingClipmapRef.current) {
        const fx = forward.current.x
        const fz = forward.current.z
        const t0Fade = 1 - smoothFade(195, 285, effectiveDistance)
        const t0Ahead = Math.min(54, 42 + camHeight * 0.25)
        const t1Ahead = Math.min(148, 118 + camHeight * 0.45)
        const t2Ahead = Math.min(295, 240 + camHeight * 0.75)
        meadowEnv.uClipTier0.value.set(camera.position.x + fx * t0Ahead, camera.position.z + fz * t0Ahead, 150, t0Fade)
        meadowEnv.uClipTier1.value.set(camera.position.x + fx * t1Ahead, camera.position.z + fz * t1Ahead, 360, 0)
        meadowEnv.uClipTier2.value.set(camera.position.x + fx * t2Ahead, camera.position.z + fz * t2Ahead, 720, 0)
      }

      // Responsive fade-in (~0.35s) + 3.0s lingering hold delay + slow silky fade-out (~2.5s):
      // keeps 3D grass 100% lush in all ground/low-angle/siege views, and melts smoothly into
      // SceneGround's matching painted turf when zoomed up into high-altitude macro overviews.
      const fadeStartDist = usingClipmapRef.current ? 250 : 145
      const fadeEndDist = usingClipmapRef.current ? 390 : 275
      const targetNearFade = Number.isFinite(effectiveDistance) ? 1 - smoothFade(fadeStartDist, fadeEndDist, effectiveDistance) : 0
      if (targetNearFade >= nearFadeRef.current - 0.002) {
        fadeOutHoldRef.current = FADE_OUT_HOLD_SECONDS
        const fadeInEase = 1 - Math.exp(-dt * 5.2)
        nearFadeRef.current += (targetNearFade - nearFadeRef.current) * fadeInEase
      } else if (fadeOutHoldRef.current > 0) {
        fadeOutHoldRef.current = Math.max(0, fadeOutHoldRef.current - dt)
      } else {
        const fadeOutEase = 1 - Math.exp(-dt * 0.95)
        nearFadeRef.current += (targetNearFade - nearFadeRef.current) * fadeOutEase
      }
      if (nearFadeRef.current < 0.004 && targetNearFade === 0 && fadeOutHoldRef.current <= 0) {
        nearFadeRef.current = 0
      }

      const nearActive = nearFadeRef.current > 0.004 || targetNearFade > 0.004
      meadowEnv.uMeadowLiveFocus.value.set(focusX, focusZ, nearFadeRef.current, nearFadeRadiusRef.current)
      clipmapHandleRef.current?.updateVisibility()
      focus.current?.(focusX, focusZ, nearActive)

      meadowEnv.uMeadowTime.value += dt

      // Spring-smooth cursor grass parting so blades bend away and gently bounce back.
      const cursor = meadowEnv.uMeadowCursor.value
      const target = meadowEnv.cursorTarget
      if (target.active) {
        const posLerp = cursor.w < 0.05 ? 1 : 1 - Math.exp(-dt * 20)
        cursor.x += (target.x - cursor.x) * posLerp
        cursor.y += (target.y - cursor.y) * posLerp
        cursor.z += (target.z - cursor.z) * posLerp
        cursor.w += (1 - cursor.w) * (1 - Math.exp(-dt * 14))
      } else if (cursor.w > 0) {
        cursor.w *= Math.exp(-dt * 6.5)
        if (cursor.w < 0.004) cursor.w = 0
      }

      // Feed up to 8 standing/walking world characters for live grass parting,
      // always prioritizing the player-controlled character first in slot 0.
      const entities = entitiesRef.current
      if (entities && entities.length > 0) {
        const slots = meadowEnv.uMeadowActors.value
        let count = 0
        if (controlledEntityId) {
          for (let i = 0; i < entities.length; i += 1) {
            const entity = entities[i]
            if (entity.id !== controlledEntityId || entity.health <= 0) continue
            const { x, y, z } = entity.transform
            if (y <= 2.8) {
              const scale = entity.visualScale ?? 1
              slots[count].set(x, y, z, 2.4 * scale)
              count += 1
            }
            break
          }
        }
        const maxRangeSq = 68 * 68
        for (let i = 0; i < entities.length && count < MAX_MEADOW_ACTORS; i += 1) {
          const entity = entities[i]
          if (entity.health <= 0 || entity.id === controlledEntityId) continue
          const { x, y, z } = entity.transform
          if (y > 2.5) continue
          const dx = x - focusX
          const dz = z - focusZ
          if (dx * dx + dz * dz > maxRangeSq) continue
          const scale = entity.visualScale ?? 1
          slots[count].set(x, y, z, 2.0 * scale)
          count += 1
        }
        meadowEnv.uMeadowActorCount.value = count
      } else {
        meadowEnv.uMeadowActorCount.value = 0
      }

      // Stamp persistent trample trails along marching units & cursor, and decay smoothly over ~4.5s.
      const dyn = clipmapHandleRef.current?.dynamicField
      if (dyn) {
        if (target.active && cursor.w > 0.2) {
          dyn.stampTrample(cursor.x, cursor.z, 2.2, forward.current.x, forward.current.z, 0.7)
        }
        if (entities && entities.length > 0) {
          let stamped = 0
          for (let i = 0; i < entities.length && stamped < 48; i += 1) {
            const entity = entities[i]
            if (entity.health <= 0 || entity.transform.y > 2.6) continue
            const yaw = entity.transform.rotationRadians
            const scale = entity.visualScale ?? 1
            dyn.stampTrample(entity.transform.x, entity.transform.z, 1.85 * scale, Math.sin(yaw), Math.cos(yaw), 0.88)
            stamped += 1
          }
        }
        dyn.stepDecay(dt)
      }

      // Adaptive GPU load guard: if sustained frame time exceeds 36ms (~27 FPS) for 2.8s in ultra mode,
      // automatically step down to balanced density to keep laptops & integrated GPUs smooth.
      if (usingClipmapRef.current && clipmapQuality === 'ultra' && !manualQualityRef.current
        && (typeof document === 'undefined' || !document.hidden)) {
        if (delta > 0.036 && delta < 0.25) {
          slowFrameSecondsRef.current += delta
          if (slowFrameSecondsRef.current >= 2.8) {
            slowFrameSecondsRef.current = 0
            setClipmapQuality('balanced')
          }
        } else {
          slowFrameSecondsRef.current = Math.max(0, slowFrameSecondsRef.current - dt * 0.5)
        }
      }

      // Drive continuous smooth wind waves while meadow is active and tab is visible.
      if (typeof document === 'undefined' || !document.hidden) {
        invalidate()
      }
    } else {
      focus.current?.(targetFocusX, targetFocusZ, close.current)
    }
  })

  return <group ref={group} name="scene-meadow" />
})

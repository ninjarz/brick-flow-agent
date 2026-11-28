import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { BufferAttribute, BufferGeometry, LineBasicMaterial, Line as ThreeLine, Plane, Raycaster, Vector2, Vector3, type Mesh } from 'three'
import type { OrbitControls } from 'three-stdlib'
import { worldEntityDefinitionById } from '../../data/worldEntityDefinitions'
import {
  CATAPULT_BLAST_RADIUS,
  CATAPULT_COOLDOWN_SECONDS,
  KNIGHT_CLEAVE_RADIUS,
  KNIGHT_CLEAVE_RANGE,
  computeArcherArrowVelocity,
  computeCatapultLaunchVelocity,
  computeDestructionWithCollapse,
  sampleCatapultTrajectory,
  spawnDebrisFromBricks,
  stepCatapultBoulder,
  stepDebrisFragments,
  type ActiveBoulder,
  type CatapultVec3,
  type DebrisFragment,
} from '../../lib/catapultBallistics'
import {
  playArrowShotSound,
  playBrickBreakSound,
  playCatapultLaunchSound,
  playExplosionSound,
  playHealRepairSound,
  playJumpSound,
  playSwordSwingSound,
} from '../../lib/soundEffects'
import {
  THIRD_PERSON_RADIUS,
  createThirdPersonCollider,
  stepThirdPersonPhysics,
  type ThirdPersonState,
} from '../../lib/thirdPersonPhysics'
import type { PlacedBrick } from '../../types/bricks'
import type { WorldEntity } from '../../types/world'
import { ThirdPersonSkillVfx, type SkillVfxEvent } from './ThirdPersonSkillVfx'

const THIRD_PERSON_CAMERA_DISTANCE = 6.8
const MAX_TRAJECTORY_POINTS = 46
const MOUSE_LOOK_SENSITIVITY = 0.0024
const MIN_PITCH_RAD = -0.42
const MAX_PITCH_RAD = 1.18
const BUILD_REACH_STUDS = 18

const CENTER_NDC = new Vector2(0, 0)
const GROUND_PLANE = new Plane(new Vector3(0, 1, 0), 0)

const isEditableElement = (target: EventTarget | null) =>
  target instanceof HTMLElement
  && (target.isContentEditable || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')

const requestCanvasPointerLock = (canvas: HTMLCanvasElement) => {
  try {
    const maybePromise = canvas.requestPointerLock?.() as unknown as Promise<void> | undefined
    if (maybePromise && typeof maybePromise.catch === 'function') {
      void maybePromise.catch(() => undefined)
    }
  } catch { /* Pointer lock may be declined outside a direct user gesture. */ }
}

const getEffectDuration = (kind: SkillVfxEvent['kind']) => {
  if (kind === 'cleave') return 0.34
  if (kind === 'arrow-hit') return 0.36
  if (kind === 'heal') return 0.85
  return 0.68
}

export const ThirdPersonCharacterController = ({
  entity,
  bricks,
  selectedId,
  onDeleteSelected,
  onDestroyBricks,
  onRepairBricks,
  onPlaceBrickAt,
  onSelectHotbarSlot,
  onCycleHotbarSlot,
  onPointerLockChange,
  onExit,
}: {
  entity?: WorldEntity
  bricks: PlacedBrick[]
  selectedId?: string
  onDeleteSelected?: () => void
  onDestroyBricks?: (brickIds: Set<string>) => void
  onRepairBricks?: () => boolean
  onPlaceBrickAt?: (point: { x: number; y: number; z: number }) => void
  onSelectHotbarSlot?: (index: number) => void
  onCycleHotbarSlot?: (delta: -1 | 1) => void
  onPointerLockChange?: (locked: boolean) => void
  onExit?: (entityId: string, finalTransform: { x: number; y: number; z: number; rotationRadians: number }) => void
}) => {
  const { camera, controls, gl, scene, invalidate } = useThree()
  const orbit = controls as OrbitControls | undefined
  const collider = useMemo(() => (entity ? createThirdPersonCollider(bricks) : undefined), [bricks, entity])
  const keysRef = useRef({
    forward: false,
    backward: false,
    left: false,
    right: false,
    jump: false,
    sprint: false,
  })
  const stateRef = useRef<ThirdPersonState>()
  const entityRef = useRef<WorldEntity | undefined>(entity)
  const bricksRef = useRef<PlacedBrick[]>(bricks)
  const onExitRef = useRef(onExit)
  const selectedIdRef = useRef(selectedId)
  const onDeleteSelectedRef = useRef(onDeleteSelected)
  const onDestroyBricksRef = useRef(onDestroyBricks)
  const onRepairBricksRef = useRef(onRepairBricks)
  const onPlaceBrickAtRef = useRef(onPlaceBrickAt)
  const onSelectHotbarSlotRef = useRef(onSelectHotbarSlot)
  const onCycleHotbarSlotRef = useRef(onCycleHotbarSlot)
  const onPointerLockChangeRef = useRef(onPointerLockChange)
  onExitRef.current = onExit
  selectedIdRef.current = selectedId
  onDeleteSelectedRef.current = onDeleteSelected
  onDestroyBricksRef.current = onDestroyBricks
  onRepairBricksRef.current = onRepairBricks
  onPlaceBrickAtRef.current = onPlaceBrickAt
  onSelectHotbarSlotRef.current = onSelectHotbarSlot
  onCycleHotbarSlotRef.current = onCycleHotbarSlot
  onPointerLockChangeRef.current = onPointerLockChange
  entityRef.current = entity
  bricksRef.current = bricks

  const forwardVec = useMemo(() => new Vector3(), [])
  const raycaster = useMemo(() => new Raycaster(), [])
  const tempHitNormal = useMemo(() => new Vector3(), [])
  const tempGroundPoint = useMemo(() => new Vector3(), [])

  // Spherical camera orientation around character shoulder
  const yawRef = useRef(0)
  const pitchRef = useRef(0.32)
  const distanceRef = useRef(THIRD_PERSON_CAMERA_DISTANCE)
  const isPointerLockedRef = useRef(false)

  // Combat, debris & VFX state
  const bouldersRef = useRef<ActiveBoulder[]>([])
  const effectsRef = useRef<SkillVfxEvent[]>([])
  const debrisRef = useRef<DebrisFragment[]>([])
  const [renderBoulders, setRenderBoulders] = useState<ActiveBoulder[]>([])
  const [renderEffects, setRenderEffects] = useState<SkillVfxEvent[]>([])
  const [renderDebris, setRenderDebris] = useState<DebrisFragment[]>([])
  const nextProjectileIdRef = useRef(1)
  const lastSkillTimeRef = useRef(0)
  const skillRequestedRef = useRef(false)
  const placeAtCrosshairRef = useRef(false)
  const placeInFrontRef = useRef(false)
  const reticleRef = useRef<Mesh>(null)

  const entityId = entity?.id
  const roleId = entity?.definitionId ?? 'knight'
  const isCatapult = roleId === 'catapult'
  const definition = entity ? worldEntityDefinitionById.get(entity.definitionId) : undefined
  const characterHeight = definition?.visual.heightStuds ?? 2.0
  const characterRadius = isCatapult ? 1.55 : THIRD_PERSON_RADIUS
  const shoulderOffsetY = characterHeight * 0.78
  const initialCameraDistance = isCatapult ? Math.max(THIRD_PERSON_CAMERA_DISTANCE, characterHeight * 2.6) : THIRD_PERSON_CAMERA_DISTANCE

  // Pre-allocated aiming arc line updated in-place each frame for catapults
  const aimingLine = useMemo(() => {
    const geometry = new BufferGeometry()
    const positions = new Float32Array(MAX_TRAJECTORY_POINTS * 3)
    geometry.setAttribute('position', new BufferAttribute(positions, 3))
    geometry.setDrawRange(0, 0)
    const material = new LineBasicMaterial({ color: '#f59e0b', transparent: true, opacity: 0.78 })
    const line = new ThreeLine(geometry, material)
    line.frustumCulled = false
    line.raycast = () => undefined
    return line
  }, [])
  useEffect(() => () => {
    aimingLine.geometry.dispose()
    aimingLine.material.dispose()
  }, [aimingLine])

  // Initialize state, pointer lock, mouse look, and Minecraft-style controls
  useEffect(() => {
    const activeEntity = entityRef.current
    const canvas = gl.domElement
    if (!entityId || !activeEntity) {
      stateRef.current = undefined
      bouldersRef.current = []
      effectsRef.current = []
      debrisRef.current = []
      setRenderBoulders([])
      setRenderEffects([])
      setRenderDebris([])
      onPointerLockChangeRef.current?.(false)
      return
    }
    const { x, y, z, rotationRadians } = activeEntity.transform
    stateRef.current = {
      x,
      y,
      z,
      vy: 0,
      rotationRadians,
      grounded: true,
      moving: false,
    }
    // Place camera directly behind the character facing forward
    yawRef.current = rotationRadians + Math.PI
    pitchRef.current = isCatapult ? 0.38 : 0.3
    distanceRef.current = initialCameraDistance

    const applyCameraTransform = (cx: number, cy: number, cz: number) => {
      const targetY = cy + shoulderOffsetY
      const cosP = Math.cos(pitchRef.current)
      const sinP = Math.sin(pitchRef.current)
      const dist = distanceRef.current
      camera.position.set(
        cx + Math.sin(yawRef.current) * cosP * dist,
        targetY + sinP * dist,
        cz + Math.cos(yawRef.current) * cosP * dist,
      )
      camera.lookAt(cx, targetY, cz)
      if (orbit) orbit.target.set(cx, targetY, cz)
    }
    applyCameraTransform(x, y, z)
    invalidate()

    // Request Pointer Lock immediately upon entering 3rd-person mode
    requestCanvasPointerLock(canvas)

    const syncLockState = () => {
      const locked = document.pointerLockElement === canvas
      isPointerLockedRef.current = locked
      onPointerLockChangeRef.current?.(locked)
      invalidate()
    }
    syncLockState()

    const onMouseMove = (event: MouseEvent) => {
      if (!isPointerLockedRef.current) return
      yawRef.current -= event.movementX * MOUSE_LOOK_SENSITIVITY
      pitchRef.current = Math.max(
        MIN_PITCH_RAD,
        Math.min(MAX_PITCH_RAD, pitchRef.current + event.movementY * MOUSE_LOOK_SENSITIVITY),
      )
      invalidate()
    }

    const onCanvasMouseDown = (event: MouseEvent) => {
      if (!isPointerLockedRef.current) {
        // Clicking the 3D canvas while unlocked re-engages Pointer Lock
        if (event.button === 0) {
          requestCanvasPointerLock(canvas)
        }
        return
      }
      if (event.button === 0) {
        // Left-click: primary class skill / break brick (MC style)
        event.preventDefault()
        skillRequestedRef.current = true
        invalidate()
      } else if (event.button === 2) {
        // Right-click: place active hotbar brick at center crosshair (MC style)
        event.preventDefault()
        placeAtCrosshairRef.current = true
        invalidate()
      }
    }

    const onContextMenu = (event: MouseEvent) => {
      if (isPointerLockedRef.current) event.preventDefault()
    }

    const onWheel = (event: WheelEvent) => {
      if (!isPointerLockedRef.current) return
      event.preventDefault()
      if (Math.abs(event.deltaY) > 2) {
        onCycleHotbarSlotRef.current?.(event.deltaY > 0 ? 1 : -1)
      }
    }

    const keys = keysRef.current
    const updateKey = (code: string, pressed: boolean) => {
      if (code === 'KeyW' || code === 'ArrowUp') keys.forward = pressed
      else if (code === 'KeyS' || code === 'ArrowDown') keys.backward = pressed
      else if (code === 'KeyA' || code === 'ArrowLeft') keys.left = pressed
      else if (code === 'KeyD' || code === 'ArrowRight') keys.right = pressed
      else if (code === 'Space') keys.jump = pressed
      else if (code === 'ShiftLeft' || code === 'ShiftRight') keys.sprint = pressed
      else return false
      return true
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (isEditableElement(event.target)) return
      if (event.key === 'Escape') {
        if (!isPointerLockedRef.current) {
          event.preventDefault()
          const latest = stateRef.current
          if (latest) onExitRef.current?.(entityId, { x: latest.x, y: latest.y, z: latest.z, rotationRadians: latest.rotationRadians })
        }
        return
      }
      if ((event.key === 'Backspace' || event.key === 'Delete') && selectedIdRef.current) {
        event.preventDefault()
        playBrickBreakSound()
        onDeleteSelectedRef.current?.()
        return
      }
      if (event.code === 'KeyF') {
        event.preventDefault()
        skillRequestedRef.current = true
        invalidate()
        return
      }
      if (event.code === 'KeyE') {
        event.preventDefault()
        if (isPointerLockedRef.current) placeAtCrosshairRef.current = true
        else placeInFrontRef.current = true
        invalidate()
        return
      }
      if (!event.metaKey && !event.ctrlKey && !event.altKey && event.code.startsWith('Digit')) {
        const digit = Number(event.code.slice(5))
        if (digit >= 1 && digit <= 9) {
          event.preventDefault()
          onSelectHotbarSlotRef.current?.(digit - 1)
          return
        }
      }
      if (updateKey(event.code, true)) {
        event.preventDefault()
        invalidate()
      }
    }
    const onKeyUp = (event: KeyboardEvent) => {
      if (updateKey(event.code, false)) invalidate()
    }
    const onCustomSkill = () => {
      skillRequestedRef.current = true
      invalidate()
    }
    const onCustomRelock = () => {
      requestCanvasPointerLock(canvas)
    }
    const onBlur = () => {
      keys.forward = false
      keys.backward = false
      keys.left = false
      keys.right = false
      keys.jump = false
      keys.sprint = false
    }

    document.addEventListener('pointerlockchange', syncLockState)
    window.addEventListener('mousemove', onMouseMove)
    canvas.addEventListener('mousedown', onCanvasMouseDown)
    canvas.addEventListener('contextmenu', onContextMenu)
    canvas.addEventListener('wheel', onWheel, { passive: false })
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    window.addEventListener('brick-flow-third-person-skill', onCustomSkill)
    window.addEventListener('brick-flow-third-person-relock', onCustomRelock)

    return () => {
      document.removeEventListener('pointerlockchange', syncLockState)
      window.removeEventListener('mousemove', onMouseMove)
      canvas.removeEventListener('mousedown', onCanvasMouseDown)
      canvas.removeEventListener('contextmenu', onContextMenu)
      canvas.removeEventListener('wheel', onWheel)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('brick-flow-third-person-skill', onCustomSkill)
      window.removeEventListener('brick-flow-third-person-relock', onCustomRelock)
      onBlur()
      if (document.pointerLockElement === canvas) {
        try { document.exitPointerLock?.() } catch { /* ignore */ }
      }
      isPointerLockedRef.current = false
      onPointerLockChangeRef.current?.(false)
      if (orbit) {
        orbit.enablePan = true
        orbit.update()
      }
      const currentEntity = entityRef.current
      if (currentEntity) currentEntity.behaviorState = 'idle'
    }
  }, [camera, entityId, gl.domElement, initialCameraDistance, invalidate, isCatapult, orbit, shoulderOffsetY])

  useFrame((_threeState, deltaSeconds) => {
    const activeEntity = entityRef.current
    const current = stateRef.current
    if (!activeEntity || !current || !collider) return

    // Apply spherical camera locked strictly to character shoulder
    const cosP = Math.cos(pitchRef.current)
    const sinP = Math.sin(pitchRef.current)
    const dist = distanceRef.current
    const prevTargetY = current.y + shoulderOffsetY
    camera.position.set(
      current.x + Math.sin(yawRef.current) * cosP * dist,
      prevTargetY + sinP * dist,
      current.z + Math.cos(yawRef.current) * cosP * dist,
    )
    camera.lookAt(current.x, prevTargetY, current.z)
    camera.getWorldDirection(forwardVec)

    const keys = keysRef.current
    const wasGrounded = current.grounded
    const next = stepThirdPersonPhysics(
      current,
      {
        forward: keys.forward,
        backward: keys.backward,
        left: keys.left,
        right: keys.right,
        jump: keys.jump,
        sprint: keys.sprint,
        cameraForwardX: forwardVec.x,
        cameraForwardZ: forwardVec.z,
      },
      collider,
      deltaSeconds,
      characterHeight,
      characterRadius,
    )
    if (wasGrounded && !next.grounded && next.vy > 1) {
      playJumpSound()
    }
    stateRef.current = next

    const dx = next.x - current.x
    const dy = next.y - current.y
    const dz = next.z - current.z

    activeEntity.transform.x = next.x
    activeEntity.transform.y = next.y
    activeEntity.transform.z = next.z
    activeEntity.transform.rotationRadians = next.rotationRadians
    activeEntity.behaviorState = next.moving ? 'moving' : 'idle'

    // Keep camera locked to updated character position
    const targetY = next.y + shoulderOffsetY
    camera.position.set(
      next.x + Math.sin(yawRef.current) * cosP * dist,
      targetY + sinP * dist,
      next.z + Math.cos(yawRef.current) * cosP * dist,
    )
    camera.lookAt(next.x, targetY, next.z)
    if (orbit) orbit.target.set(next.x, targetY, next.z)
    camera.getWorldDirection(forwardVec)

    // Right-click / E crosshair raycast brick placement (MC style)
    if (placeAtCrosshairRef.current) {
      placeAtCrosshairRef.current = false
      raycaster.setFromCamera(CENTER_NDC, camera)
      const hits = raycaster.intersectObjects(scene.children, true).filter((hit) => hit.distance <= BUILD_REACH_STUDS + dist)
      const hit = hits[0]
      if (hit) {
        if (hit.face) {
          tempHitNormal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld).normalize()
        } else {
          tempHitNormal.set(0, 1, 0)
        }
        onPlaceBrickAtRef.current?.({
          x: hit.point.x + tempHitNormal.x * 0.25,
          y: Math.max(0, hit.point.y + (tempHitNormal.y > 0.5 ? 0 : tempHitNormal.y * 0.2)),
          z: hit.point.z + tempHitNormal.z * 0.25,
        })
      } else if (raycaster.ray.intersectPlane(GROUND_PLANE, tempGroundPoint)) {
        const groundDist = Math.hypot(tempGroundPoint.x - next.x, tempGroundPoint.z - next.z)
        if (groundDist <= BUILD_REACH_STUDS) {
          onPlaceBrickAtRef.current?.({ x: tempGroundPoint.x, y: 0, z: tempGroundPoint.z })
        }
      }
    }

    if (placeInFrontRef.current) {
      placeInFrontRef.current = false
      const horizLen = Math.hypot(forwardVec.x, forwardVec.z)
      const fx = horizLen > 1e-6 ? forwardVec.x / horizLen : Math.sin(next.rotationRadians)
      const fz = horizLen > 1e-6 ? forwardVec.z / horizLen : Math.cos(next.rotationRadians)
      onPlaceBrickAtRef.current?.({
        x: next.x + fx * (characterRadius + 1.8),
        y: next.y,
        z: next.z + fz * (characterRadius + 1.8),
      })
    }

    // Catapult live parabolic aiming arc
    if (isCatapult) {
      const origin: CatapultVec3 = {
        x: next.x,
        y: next.y + characterHeight * 0.92,
        z: next.z,
      }
      const launchVel = computeCatapultLaunchVelocity({ x: forwardVec.x, y: forwardVec.y, z: forwardVec.z })
      const arcPoints = sampleCatapultTrajectory(origin, launchVel, collider, MAX_TRAJECTORY_POINTS - 1)
      const posAttr = aimingLine.geometry.getAttribute('position') as BufferAttribute
      const arr = posAttr.array as Float32Array
      const count = Math.min(arcPoints.length, MAX_TRAJECTORY_POINTS)
      for (let i = 0; i < count; i++) {
        arr[i * 3] = arcPoints[i][0]
        arr[i * 3 + 1] = arcPoints[i][1]
        arr[i * 3 + 2] = arcPoints[i][2]
      }
      posAttr.needsUpdate = true
      aimingLine.geometry.setDrawRange(0, count)
      if (reticleRef.current && count > 0) {
        const last = arcPoints[count - 1]
        reticleRef.current.position.set(last[0], last[1] + 0.08, last[2])
      }
    }

    const triggerImpactDestruction = (
      impact: CatapultVec3,
      blastRadius: number,
      enableCollapse: boolean,
      vfxKind: SkillVfxEvent['kind'],
      yaw = 0,
      vfxOrigin: CatapultVec3 = impact,
    ) => {
      const { destroyedIds } = computeDestructionWithCollapse(bricksRef.current, impact, blastRadius, enableCollapse)
      effectsRef.current.push({
        id: nextProjectileIdRef.current++,
        kind: vfxKind,
        x: vfxOrigin.x,
        y: vfxOrigin.y,
        z: vfxOrigin.z,
        yaw,
        radius: blastRadius,
        age: 0,
      })
      if (destroyedIds.size > 0) {
        const newDebris = spawnDebrisFromBricks(
          bricksRef.current,
          destroyedIds,
          impact,
          () => nextProjectileIdRef.current++,
          vfxKind === 'blast' ? 48 : 18,
        )
        debrisRef.current = [...debrisRef.current.slice(-40), ...newDebris]
        onDestroyBricksRef.current?.(destroyedIds)
      }
    }

    // Primary left-click / F skill execution
    let visualsDirty = false
    if (skillRequestedRef.current) {
      skillRequestedRef.current = false
      const now = performance.now() / 1000
      if (now - lastSkillTimeRef.current >= CATAPULT_COOLDOWN_SECONDS) {
        lastSkillTimeRef.current = now
        const horizLen = Math.hypot(forwardVec.x, forwardVec.z)
        const fx = horizLen > 1e-6 ? forwardVec.x / horizLen : Math.sin(next.rotationRadians)
        const fz = horizLen > 1e-6 ? forwardVec.z / horizLen : Math.cos(next.rotationRadians)
        const facingYaw = Math.atan2(fx, fz)

        if (roleId === 'catapult') {
          const origin: CatapultVec3 = { x: next.x, y: next.y + characterHeight * 0.92, z: next.z }
          const launchVel = computeCatapultLaunchVelocity({ x: forwardVec.x, y: forwardVec.y, z: forwardVec.z })
          activeEntity.transform.rotationRadians = Math.atan2(launchVel.x, launchVel.z)
          stateRef.current = { ...next, rotationRadians: activeEntity.transform.rotationRadians }
          bouldersRef.current.push({
            id: nextProjectileIdRef.current++,
            kind: 'stone',
            x: origin.x, y: origin.y, z: origin.z,
            vx: launchVel.x, vy: launchVel.y, vz: launchVel.z,
            age: 0,
          })
          playCatapultLaunchSound()
          visualsDirty = true
        } else if (roleId === 'archer') {
          const origin: CatapultVec3 = { x: next.x, y: next.y + characterHeight * 0.78, z: next.z }
          const arrowVel = computeArcherArrowVelocity({ x: forwardVec.x, y: forwardVec.y, z: forwardVec.z })
          activeEntity.transform.rotationRadians = Math.atan2(arrowVel.x, arrowVel.z)
          stateRef.current = { ...next, rotationRadians: activeEntity.transform.rotationRadians }
          bouldersRef.current.push({
            id: nextProjectileIdRef.current++,
            kind: 'arrow',
            x: origin.x, y: origin.y, z: origin.z,
            vx: arrowVel.x, vy: arrowVel.y, vz: arrowVel.z,
            age: 0,
          })
          playArrowShotSound()
          visualsDirty = true
        } else if (roleId === 'priest') {
          const repaired = onRepairBricksRef.current?.()
          effectsRef.current.push({
            id: nextProjectileIdRef.current++,
            kind: 'heal',
            x: next.x,
            y: next.y,
            z: next.z,
            yaw: facingYaw,
            radius: 3.6,
            age: 0,
          })
          if (repaired !== false) playHealRepairSound()
          visualsDirty = true
        } else {
          // Knight sweeping crescent sword cleave + crosshair mining
          activeEntity.transform.rotationRadians = facingYaw
          stateRef.current = { ...next, rotationRadians: facingYaw }
          playSwordSwingSound()
          const cleaveCenter: CatapultVec3 = {
            x: next.x + fx * KNIGHT_CLEAVE_RANGE,
            y: next.y + characterHeight * 0.55,
            z: next.z + fz * KNIGHT_CLEAVE_RANGE,
          }
          const slashOrigin: CatapultVec3 = {
            x: next.x,
            y: next.y + characterHeight * 0.56,
            z: next.z,
          }
          triggerImpactDestruction(cleaveCenter, KNIGHT_CLEAVE_RADIUS, false, 'cleave', facingYaw, slashOrigin)
          visualsDirty = true
        }
      }
    }

    // Step flying projectiles (boulders & arrows)
    if (bouldersRef.current.length > 0) {
      const surviving: ActiveBoulder[] = []
      for (const projectile of bouldersRef.current) {
        const { boulder: moved, impact } = stepCatapultBoulder(projectile, collider, deltaSeconds)
        if (impact) {
          if (projectile.kind === 'stone') {
            playExplosionSound()
            triggerImpactDestruction(impact, CATAPULT_BLAST_RADIUS, true, 'blast')
          } else {
            playBrickBreakSound()
            triggerImpactDestruction(impact, 1.15, false, 'arrow-hit')
          }
        } else if (moved.age < 5) {
          surviving.push(moved)
        }
      }
      bouldersRef.current = surviving
      visualsDirty = true
    }

    // Step skill VFX
    if (effectsRef.current.length > 0) {
      effectsRef.current = effectsRef.current
        .map((fx) => ({ ...fx, age: fx.age + Math.min(deltaSeconds, 0.05) }))
        .filter((fx) => fx.age < getEffectDuration(fx.kind))
      visualsDirty = true
    }

    // Step tumbling colored brick debris
    if (debrisRef.current.length > 0) {
      debrisRef.current = stepDebrisFragments(debrisRef.current, deltaSeconds)
      visualsDirty = true
    }

    if (visualsDirty) {
      setRenderBoulders([...bouldersRef.current])
      setRenderEffects([...effectsRef.current])
      setRenderDebris([...debrisRef.current])
    }

    if (
      next.moving
      || !next.grounded
      || Math.abs(dx) > 1e-5
      || Math.abs(dy) > 1e-5
      || Math.abs(dz) > 1e-5
      || keys.jump
      || bouldersRef.current.length > 0
      || effectsRef.current.length > 0
      || debrisRef.current.length > 0
    ) {
      invalidate()
    }
  })

  if (!entityId) return null

  return (
    <group>
      {isCatapult && (
        <>
          <primitive object={aimingLine} />
          <mesh ref={reticleRef} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
            <ringGeometry args={[CATAPULT_BLAST_RADIUS * 0.72, CATAPULT_BLAST_RADIUS * 0.92, 28]} />
            <meshBasicMaterial color="#f59e0b" transparent opacity={0.55} depthWrite={false} />
          </mesh>
        </>
      )}
      <ThirdPersonSkillVfx projectiles={renderBoulders} effects={renderEffects} debris={renderDebris} />
    </group>
  )
}

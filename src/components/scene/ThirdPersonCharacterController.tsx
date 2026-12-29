import { selectTechnique, techniques, isTechnique, friendly } from '../../lib/battleEffects'
import { pilgrimCast } from '../../lib/pilgrimCast'
import { isActiveActor } from '../../lib/worldActorStatus'
import { squadPing } from '../../lib/firstPersonSquad'
import { spells, arrowSpread, blessing, defaultSkill, canEquipSkill, skillKey, priestCast, skillCooldown, type SkillChoice } from '../../lib/firstPersonSkills'
import { priestHit, revivalTarget, type FirstPersonCombatHit } from '../../lib/firstPersonCombatHit'
import { clipTrajectoryToHostileActor, computeBreakHighlightBox } from '../../lib/firstPersonAimPreview'
import { stepFirstPersonProjectiles } from '../../lib/firstPersonProjectiles'
import { firstPersonRayActor } from '../../lib/firstPersonRayActor'
import { allied, type Diplomacy } from '../../lib/worldCombatDiplomacy'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { BufferAttribute, BufferGeometry, LineBasicMaterial, Line as ThreeLine, PerspectiveCamera, Plane, Raycaster, Vector2, Vector3, type Euler, type Mesh, type Object3D } from 'three'
import type { OrbitControls } from 'three-stdlib'
import { worldEntityDefinitionById } from '../../data/worldEntityDefinitions'
import { brickById } from '../../data/basicBricks'
import { findNearestWorldImpactBrick, getWorldMasonryDust, worldMasonryDustSeconds } from '../../lib/worldDestruction'
import { hasWorldLineOfSight, createWorldClearSegmentTest } from '../../lib/worldSimulation'
import { getMeleeContact, meleeStyles } from '../../lib/worldMeleePresentation'
import { aimedStrikes } from '../../lib/firstPersonAim'
import { worldLightningEffectSeconds } from '../../lib/worldProjectiles'
import { firstPersonHudStore } from '../../stores/firstPersonHudStore'
import { updateBlastReticleUniforms } from '../../lib/cameraPeekShader'
import {
  ARCHER_GRAVITY,
  CATAPULT_BLAST_RADIUS,
  KNIGHT_CLEAVE_RADIUS,
  KNIGHT_CLEAVE_RANGE,
  computeArcherArrowVelocity,
  computeCatapultLaunchVelocity,
  computeDestructionWithCollapse,
  sampleCatapultTrajectory,
  spawnDebrisFromBricks,
  stepDebrisFragments,
  type ActiveBoulder,
  type CatapultVec3,
  type DebrisFragment,
} from '../../lib/catapultBallistics'
import { buildWaterSurfaceIndex } from '../../lib/waterRipples'
import type { SceneGroundMode } from '../../lib/sceneGround'
import {
  playArrowShotSound,
  playBrickBreakSound,
  playCatapultLaunchSound,
  playExplosionSound,
  playFootstepSound,
  playHealRepairSound,
  playHeavyContactSound,
  playJumpSound,
  playSpellCastSound,
  playSwordSwingSound,
  playTacticalPingSound,
  type FootstepSurface,
} from '../../lib/soundEffects'
import {
  THIRD_PERSON_RADIUS,
  stepThirdPersonPhysics,
  advanceFirstPersonEyeBaseY,
  syncThirdPersonCollider,
  rideVoyageFrame,
  confineToVoyageDeck,
  type ThirdPersonCollider,
  type ThirdPersonState,
} from '../../lib/thirdPersonPhysics'
import type { VoxelPlacementSurface } from '../../lib/voxelBlockState'
import type { BrickColor, PlacedBrick } from '../../types/bricks'
import type { WorldEntity, WorldVoyage } from '../../types/world'
import { getWorldVoyageBricks } from '../../lib/worldVoyage'
import { FIRST_PERSON_VERTICAL_FOV, isPointerLockOriginReset } from '../../lib/firstPersonWatch'
import type { TeleportPlayback } from '../../lib/teleportPlayback'
import { FirstPersonWatchCamera } from './FirstPersonWatchCamera'
import { ThirdPersonSkillVfx, type SkillVfxEvent } from './ThirdPersonSkillVfx'

const MAX_TRAJECTORY_POINTS = 46
const MOUSE_LOOK_SENSITIVITY = 0.0024
const MIN_PITCH_RAD = -Math.PI * 0.46
const MAX_PITCH_RAD = Math.PI * 0.46
const BUILD_REACH_STUDS = 14

const CENTER_NDC = new Vector2(0, 0)
const GROUND_PLANE = new Plane(new Vector3(0, 1, 0), 0)

const shouldIgnoreRaycastObject = (object: Object3D) => {
  let current: Object3D | null = object
  while (current) {
    if (current.userData.placementGhost === true || current.userData.ignoreFirstPersonRaycast === true) {
      return true
    }
    current = current.parent
  }
  return false
}

const triggerHandSwing = () => {
  window.dispatchEvent(new Event('brick-flow-fp-hand-action'))
}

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
  if (kind === 'revive') return 1.2
  if (kind === 'heal') return 0.85
  if (kind === 'ping-move' || kind === 'ping-attack') return 3.2
  if (kind === 'masonry-dust') return worldMasonryDustSeconds
  if (kind === 'lightning') return worldLightningEffectSeconds
  return 0.95
}

const emptyPlayerProjectiles: ActiveBoulder[] = []
const emptyPlayerDebris: DebrisFragment[] = []

export const ThirdPersonCharacterController = ({
  sceneFrameKey,
  teleport,
  watchingEntity,
  watchLookTarget,
  storyPromptKey,
  entity,
  hiddenIds, elapsed,
  worldEntities = [],
  diplomacy = {},
  voyage,
  bricks,
  groundMode = 'grid',
  selectedId,
  isWeaponMode = true,
  onDeleteSelected,
  onDestroyBricks,
  onCombatHit,
  onRepairBricks,
  onPlaceBrickAt,
  onPreviewSurfaceChange,
  onPlacePreviewBrick,
  onRotateHeldBrick,
  onPickBrick,
  onSelectHotbarSlot,
  onCycleHotbarSlot,
  onPointerLockChange,
  onExit,
}: {
  sceneFrameKey: string
  teleport?: TeleportPlayback
  watchingEntity?: WorldEntity
  watchLookTarget?: WorldEntity
  storyPromptKey?: string
  entity?: WorldEntity
  hiddenIds: ReadonlySet<string>
  elapsed: number
  worldEntities?: WorldEntity[]
  diplomacy?: Diplomacy
  voyage?: WorldVoyage
  bricks: PlacedBrick[]
  groundMode?: SceneGroundMode
  selectedId?: string
  isWeaponMode?: boolean
  onDeleteSelected?: () => void
  onDestroyBricks?: (brickIds: Set<string>) => void
  onCombatHit?: (hit: FirstPersonCombatHit) => void
  onRepairBricks?: () => boolean
  onPlaceBrickAt?: (point: { x: number; y: number; z: number }) => void
  onPreviewSurfaceChange?: (surface: VoxelPlacementSurface | undefined) => void
  onPlacePreviewBrick?: () => void
  onRotateHeldBrick?: () => void
  onPickBrick?: (brickId: string, color: BrickColor) => void
  onSelectHotbarSlot?: (index: number) => void
  onCycleHotbarSlot?: (delta: -1 | 1) => void
  onPointerLockChange?: (locked: boolean) => void
  onExit?: (entityId: string, finalTransform: { x: number; y: number; z: number; rotationRadians: number }) => void
}) => {
  const { camera, controls, gl, scene, invalidate } = useThree()
  const orbit = controls as OrbitControls | undefined
  const spectatorCamera = useRef<{ frameKey: string; position: Vector3; rotation: Euler; target: Vector3 }>()
  const viewActor = watchingEntity ?? entity
  const sessionActive = Boolean(viewActor)
  useLayoutEffect(() => {
    if (!orbit) return
    if (sessionActive) {
      spectatorCamera.current ??= {
        frameKey: sceneFrameKey,
        position: camera.position.clone(),
        rotation: camera.rotation.clone(),
        target: orbit.target.clone(),
      }
      return
    }
    const snapshot = spectatorCamera.current
    spectatorCamera.current = undefined
    if (!snapshot || snapshot.frameKey !== sceneFrameKey) return
    camera.position.copy(snapshot.position)
    camera.rotation.copy(snapshot.rotation)
    orbit.target.copy(snapshot.target)
    orbit.update()
    invalidate()
  }, [camera, invalidate, orbit, sceneFrameKey, sessionActive])

  const colliderRef = useRef<ThirdPersonCollider>()
  const rideRef = useRef<WorldVoyage>()
  const steeringActive = Boolean(entity)
  const collisionBricks = useMemo(
    () => steeringActive ? getWorldVoyageBricks(bricks, voyage) : bricks,
    [bricks, steeringActive, voyage],
  )
  const collider = useMemo(() => {
    if (!steeringActive) {
      colliderRef.current = undefined
      return undefined
    }
    colliderRef.current = syncThirdPersonCollider(colliderRef.current, collisionBricks)
    return colliderRef.current
  }, [collisionBricks, steeringActive])
  const waterSurfaceIndex = useMemo(() => (steeringActive ? buildWaterSurfaceIndex(bricks) : undefined), [bricks, steeringActive])
  const keysRef = useRef({
    forward: false,
    backward: false,
    left: false,
    right: false,
    jump: false,
    sprint: false,
  })
  const stateRef = useRef<ThirdPersonState>()
  const eyeBaseYRef = useRef(0)
  const entityRef = useRef<WorldEntity | undefined>(entity)
  const worldEntitiesRef = useRef<WorldEntity[]>(worldEntities)
  const bricksRef = useRef<PlacedBrick[]>(bricks)
  const isWeaponModeRef = useRef(isWeaponMode)
  const onExitRef = useRef(onExit)
  const selectedIdRef = useRef(selectedId)
  const onDeleteSelectedRef = useRef(onDeleteSelected)
  const onDestroyBricksRef = useRef(onDestroyBricks)
  const onCombatHitRef = useRef(onCombatHit)
  const onRepairBricksRef = useRef(onRepairBricks)
  const onPlaceBrickAtRef = useRef(onPlaceBrickAt)
  const onPreviewSurfaceChangeRef = useRef(onPreviewSurfaceChange)
  const onPlacePreviewBrickRef = useRef(onPlacePreviewBrick)
  const onRotateHeldBrickRef = useRef(onRotateHeldBrick)
  const onPickBrickRef = useRef(onPickBrick)
  const onSelectHotbarSlotRef = useRef(onSelectHotbarSlot)
  const onCycleHotbarSlotRef = useRef(onCycleHotbarSlot)
  const onPointerLockChangeRef = useRef(onPointerLockChange)
  isWeaponModeRef.current = isWeaponMode
  onExitRef.current = onExit
  selectedIdRef.current = selectedId
  onDeleteSelectedRef.current = onDeleteSelected
  onDestroyBricksRef.current = onDestroyBricks
  onCombatHitRef.current = onCombatHit
  onRepairBricksRef.current = onRepairBricks
  onPlaceBrickAtRef.current = onPlaceBrickAt
  onPreviewSurfaceChangeRef.current = onPreviewSurfaceChange
  onPlacePreviewBrickRef.current = onPlacePreviewBrick
  onRotateHeldBrickRef.current = onRotateHeldBrick
  onPickBrickRef.current = onPickBrick
  onSelectHotbarSlotRef.current = onSelectHotbarSlot
  onCycleHotbarSlotRef.current = onCycleHotbarSlot
  onPointerLockChangeRef.current = onPointerLockChange
  entityRef.current = entity
  worldEntitiesRef.current = worldEntities
  bricksRef.current = collisionBricks

  const forwardVec = useMemo(() => new Vector3(), [])
  const raycaster = useMemo(() => new Raycaster(), [])
  const tempHitNormal = useMemo(() => new Vector3(), [])
  const tempGroundPoint = useMemo(() => new Vector3(), [])
  const buildLeftDownRef = useRef(false)
  const buildLeftDownAtRef = useRef(0)
  const pickBrickRequestedRef = useRef(false)
  const breakHighlightRef = useRef<Mesh>(null)
  const buildBreakStateRef = useRef<{ brickId?: string; startedAt: number; triggered: boolean; lastSwingAt: number }>({
    startedAt: 0,
    triggered: false,
    lastSwingAt: 0,
  })

  // First-person eye orientation (YXZ Euler: yaw around Y, pitch around X)
  const yawRef = useRef(0)
  const pitchRef = useRef(-0.08)
  const isPointerLockedRef = useRef(false)
  const lastPreviewKeyRef = useRef('')

  // Combat, debris & VFX state
  const bouldersRef = useRef<ActiveBoulder[]>([])
  const effectsRef = useRef<SkillVfxEvent[]>([])
  const debrisRef = useRef<DebrisFragment[]>([])
  const [renderPings, setRenderPings] = useState<SkillVfxEvent[]>([])
  const nextProjectileIdRef = useRef(1)
  const choice = useRef<SkillChoice>('weapon')
  const footstepTimerRef = useRef(0)
  const dash = useRef({ seconds: 0, yaw: 0 })
  const skillRequestedRef = useRef(false)
  const placeRequestedRef = useRef(false)
  const pingRequestedRef = useRef(false)
  const isBlockingRef = useRef(false)
  const releaseShieldBlock = useCallback(() => {
      if (!isBlockingRef.current) return
      isBlockingRef.current = false
      if (entityRef.current) entityRef.current.combat.isBlocking = false
      firstPersonHudStore.setShieldBlocking(false)
      window.dispatchEvent(new CustomEvent('brick-flow-fp-shield-block', { detail: { blocking: false } }))
      invalidate()
  }, [invalidate])

  const lastCompassEmitRef = useRef(0)
  const areaRef = useRef<import('three').Group>(null)
  const groundReticleRef = useRef<Mesh>(null)
  const priestTargetRef = useRef<CatapultVec3>({ x: 0, y: 0, z: 0 })

  const entityId = entity?.id
  const roleId = entity?.definitionId ?? 'knight'
  const isCatapult = roleId === 'catapult'
  const isMage = roleId === 'mage'
  const isPriest = roleId === 'priest'
  const definition = viewActor ? worldEntityDefinitionById.get(viewActor.definitionId) : undefined
  const characterHeight = (viewActor?.definitionId === 'mage' ? definition?.body.heightStuds : definition?.visual.heightStuds) ?? 2.0
  const characterRadius = isCatapult ? 1.55 : THIRD_PERSON_RADIUS
  const eyeOffsetY = viewActor?.definitionId === 'catapult' ? characterHeight * 0.95 : characterHeight * 0.86
  const previousView = useRef<string>()
  useLayoutEffect(() => {
    // Keep the real lens orientation across watch ↔ control on the same actor.
    if (viewActor && previousView.current !== viewActor.id) {
      const { x, y, z, rotationRadians } = viewActor.transform
      camera.position.set(x, y + eyeOffsetY, z)
      camera.rotation.set(viewActor.definitionId === 'catapult' ? .06 : -.06, rotationRadians + Math.PI, 0, 'YXZ')
    }
    previousView.current = viewActor?.id
  }, [camera, eyeOffsetY, viewActor])

  const promptRef = useRef(storyPromptKey)
  promptRef.current = storyPromptKey
  useLayoutEffect(() => {
    if (!storyPromptKey || !entityId) return
    if (document.pointerLockElement === gl.domElement) document.exitPointerLock?.()
    // A prompt may appear in the middle of a held key or click. Do not let
    // that gesture execute a second action behind the story buttons.
    isPointerLockedRef.current = false
    skillRequestedRef.current = placeRequestedRef.current = pingRequestedRef.current = false
    const keys = keysRef.current
    keys.forward = keys.backward = keys.left = keys.right = keys.jump = keys.sprint = false
    isBlockingRef.current = false
    firstPersonHudStore.setShieldBlocking(false)
  }, [entityId, gl.domElement, storyPromptKey])

  // Pre-allocated aiming trajectory lines (up to 3 for archer volley spread, plus catapult/pierce/mage)
  const aimingLines = useMemo(() => {
    return [0, 1, 2].map(() => {
      const geometry = new BufferGeometry()
      const positions = new Float32Array(MAX_TRAJECTORY_POINTS * 3)
      geometry.setAttribute('position', new BufferAttribute(positions, 3))
      geometry.setDrawRange(0, 0)
      const material = new LineBasicMaterial({ color: '#f59e0b', transparent: true, opacity: 0.78 })
      const line = new ThreeLine(geometry, material)
      line.frustumCulled = false
      line.raycast = () => undefined
      return line
    })
  }, [])
  useEffect(() => () => {
    for (const line of aimingLines) {
      line.geometry.dispose()
      line.material.dispose()
    }
    updateBlastReticleUniforms(false)
  }, [aimingLines])

  useEffect(() => {
    if (!sessionActive || !(camera instanceof PerspectiveCamera)) return
    const previousFov = camera.fov
    camera.fov = FIRST_PERSON_VERTICAL_FOV
    camera.updateProjectionMatrix()
    invalidate()
    return () => {
      camera.fov = previousFov
      camera.updateProjectionMatrix()
      invalidate()
    }
  }, [camera, invalidate, sessionActive])

  // Initialize first-person state, pointer lock, mouse look, and Minecraft-style controls
  useEffect(() => {
    const activeEntity = entityRef.current
    const canvas = gl.domElement
    skillRequestedRef.current = placeRequestedRef.current = pingRequestedRef.current = false
    rideRef.current = undefined
    if (!entityId || !activeEntity) {
      stateRef.current = undefined
      bouldersRef.current = []
      effectsRef.current = []
      debrisRef.current = []
      setRenderPings([])
      lastPreviewKeyRef.current = ''
      onPreviewSurfaceChangeRef.current?.(undefined)
      onPointerLockChangeRef.current?.(false)
      return
    }
    dash.current.seconds = 0
    choice.current = defaultSkill(roleId)
    const refreshCooldown = () => firstPersonHudStore.triggerWeaponCooldown(Math.max(0,
      (firstPersonHudStore.getState().skillReadyAt[skillKey(entityId, choice.current)] ?? 0) - performance.now() / 1000))
    const equip = (event: Event) => {
      const skill = (event as CustomEvent<unknown>).detail
      if (!canEquipSkill(roleId, skill, activeEntity.autonomy.decisionKey ?? entityId)) return
      choice.current = skill
      skillRequestedRef.current = false
      releaseShieldBlock()
      refreshCooldown()
      invalidate()
    }
    refreshCooldown()
    const { x, y, z, rotationRadians } = activeEntity.transform
    eyeBaseYRef.current = y
    stateRef.current = {
      x,
      y,
      z,
      vy: 0,
      rotationRadians,
      grounded: true,
      moving: false,
    }
    yawRef.current = camera.rotation.y
    pitchRef.current = camera.rotation.x
    lastPreviewKeyRef.current = ''

    const applyFirstPersonCamera = (cx: number, cy: number, cz: number) => {
      camera.position.set(cx, cy + eyeOffsetY, cz)
      camera.rotation.order = 'YXZ'
      camera.rotation.set(pitchRef.current, yawRef.current, 0)
    }
    applyFirstPersonCamera(x, y, z)
    invalidate()

    // Changing prompts never remounts the controller or reacquires the mouse.
    if (!promptRef.current && document.pointerLockElement !== canvas) requestCanvasPointerLock(canvas)

    let firstMotionAfterLock = false
    const syncLockState = () => {
      const locked = document.pointerLockElement === canvas
      firstMotionAfterLock = locked
      isPointerLockedRef.current = locked
      onPointerLockChangeRef.current?.(locked)
      invalidate()
    }
    syncLockState()

    const onMouseMove = (event: MouseEvent) => {
      if (!isPointerLockedRef.current || document.pointerLockElement !== canvas) return
      if (!event.movementX && !event.movementY) return
      if (firstMotionAfterLock) {
        firstMotionAfterLock = false
        if (isPointerLockOriginReset(event)) return
      }
      yawRef.current -= event.movementX * MOUSE_LOOK_SENSITIVITY
      pitchRef.current = Math.max(
        MIN_PITCH_RAD,
        Math.min(MAX_PITCH_RAD, pitchRef.current - event.movementY * MOUSE_LOOK_SENSITIVITY),
      )
      invalidate()
    }

    const onCanvasMouseDown = (event: MouseEvent) => {
      if (!isPointerLockedRef.current) {
        if (event.button === 0) {
          requestCanvasPointerLock(canvas)
        }
        return
      }
      if (event.button === 0) {
        event.preventDefault()
        if (isWeaponModeRef.current) {
          skillRequestedRef.current = true
        } else {
          buildLeftDownRef.current = true
          buildLeftDownAtRef.current = performance.now()
          buildBreakStateRef.current = { brickId: undefined, startedAt: 0, triggered: false, lastSwingAt: 0 }
        }
        invalidate()
      } else if (event.button === 2) {
        event.preventDefault()
        if (!isWeaponModeRef.current) {
          // Right-click while holding a brick rotates it 90 degrees
          onRotateHeldBrickRef.current?.()
          invalidate()
        } else if (roleId === 'knight') {
          isBlockingRef.current = true
          if (entityRef.current) entityRef.current.combat.isBlocking = true
          firstPersonHudStore.setShieldBlocking(true)
          window.dispatchEvent(new CustomEvent('brick-flow-fp-shield-block', { detail: { blocking: true } }))
          invalidate()
        }
      }
    }

    const onWindowMouseUp = (event: MouseEvent) => {
      if (event.button === 0 && buildLeftDownRef.current) {
        buildLeftDownRef.current = false
        firstPersonHudStore.setBrickBreakProgress(0)
        if (!isWeaponModeRef.current && !buildBreakStateRef.current.triggered) {
          placeRequestedRef.current = true
          triggerHandSwing()
          invalidate()
        }
        buildBreakStateRef.current = { brickId: undefined, startedAt: 0, triggered: false, lastSwingAt: 0 }
      }
      if (event.button === 2) releaseShieldBlock()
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
      if (event.code === 'KeyR' && !isWeaponModeRef.current) {
        event.preventDefault()
        onRotateHeldBrickRef.current?.()
        invalidate()
        return
      }
      if (event.code === 'KeyQ') {
        event.preventDefault()
        playTacticalPingSound(false)
        window.dispatchEvent(new CustomEvent('brick-flow-fp-squad-command', { detail: { kind: 'rally' } }))
        return
      }
      if (event.code === 'KeyG' && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault()
        pingRequestedRef.current = true
        invalidate()
        return
      }
      if (!event.metaKey && !event.ctrlKey && !event.altKey && event.code.startsWith('Digit')) {
        const digit = Number(event.code.slice(5))
        if (digit >= 1 && digit <= 9) {
          event.preventDefault()
          onSelectHotbarSlotRef.current?.(digit)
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
    const onCustomPickBrick = () => {
      pickBrickRequestedRef.current = true
      invalidate()
    }
    const onBlur = () => {
      keys.forward = false
      keys.backward = false
      keys.left = false
      keys.right = false
      keys.jump = false
      keys.sprint = false
      buildLeftDownRef.current = false
      buildBreakStateRef.current = { brickId: undefined, startedAt: 0, triggered: false, lastSwingAt: 0 }
      firstPersonHudStore.setBrickBreakProgress(0)
      releaseShieldBlock()
    }

    document.addEventListener('pointerlockchange', syncLockState)
    window.addEventListener('brick-flow-equip', equip)
    window.addEventListener('mousemove', onMouseMove)
    canvas.addEventListener('mousedown', onCanvasMouseDown)
    window.addEventListener('mouseup', onWindowMouseUp)
    canvas.addEventListener('contextmenu', onContextMenu)
    canvas.addEventListener('wheel', onWheel, { passive: false })
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    window.addEventListener('brick-flow-third-person-skill', onCustomSkill)
    window.addEventListener('brick-flow-third-person-relock', onCustomRelock)
    window.addEventListener('brick-flow-fp-pick-brick', onCustomPickBrick)

    return () => {
      document.removeEventListener('pointerlockchange', syncLockState)
      window.removeEventListener('brick-flow-equip', equip)
      window.removeEventListener('mousemove', onMouseMove)
      canvas.removeEventListener('mousedown', onCanvasMouseDown)
      window.removeEventListener('mouseup', onWindowMouseUp)
      canvas.removeEventListener('contextmenu', onContextMenu)
      canvas.removeEventListener('wheel', onWheel)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('brick-flow-third-person-skill', onCustomSkill)
      window.removeEventListener('brick-flow-third-person-relock', onCustomRelock)
      window.removeEventListener('brick-flow-fp-pick-brick', onCustomPickBrick)
      onBlur()
      if (!entityRef.current && document.pointerLockElement === canvas) {
        try { document.exitPointerLock?.() } catch { /* ignore */ }
      }
      isPointerLockedRef.current = false
      lastPreviewKeyRef.current = ''
      onPreviewSurfaceChangeRef.current?.(undefined)
      onPointerLockChangeRef.current?.(false)
    }
  }, [camera, entityId, eyeOffsetY, gl.domElement, invalidate, roleId, releaseShieldBlock])

  useFrame((_threeState, deltaSeconds) => {
    const activeEntity = entityRef.current
    const pose = stateRef.current
    if (!activeEntity || !pose || !collider) return
    const protectedRay = (hit: {object: Object3D; instanceId?: number}) => {
      const actorId = firstPersonRayActor(hit.object, hit.instanceId)
      if (!actorId) return false
      const target = worldEntitiesRef.current.find(e => e.id === actorId)
      return actorId === activeEntity.id || (!!target && allied(diplomacy, activeEntity, target))
    }
    const ride = voyage?.passengerIds.includes(activeEntity.id) ? voyage : undefined
    const current = rideVoyageFrame(pose, activeEntity, ride, rideRef.current)
    rideRef.current = ride
    if (ride?.walking || ride?.phase === 'boarding') {
      // Scripted stair/jetty motion is authoritative. Keep mouse look, but
      // never feed the old local pose back into the worker's next snapshot.
      stateRef.current = current
      eyeBaseYRef.current = advanceFirstPersonEyeBaseY(eyeBaseYRef.current, pose, current, deltaSeconds)
      camera.position.set(current.x, eyeBaseYRef.current + eyeOffsetY, current.z)
      camera.rotation.set(pitchRef.current, yawRef.current, 0, 'YXZ')
      camera.updateMatrixWorld()
      skillRequestedRef.current = false
      pingRequestedRef.current = false
      invalidate()
      return
    }

    // Movement needs the look direction, independent of the displayed eye height.
    camera.rotation.order = 'YXZ'
    camera.rotation.set(pitchRef.current, yawRef.current, 0)
    camera.updateMatrixWorld()
    camera.getWorldDirection(forwardVec)

    const keys = keysRef.current
    const stunned = Boolean(activeEntity.combat.buffs?.stun)
    if (stunned) {
      dash.current.seconds = 0
      skillRequestedRef.current = false
      releaseShieldBlock()
    }
    const rushing = dash.current.seconds > 0
    dash.current.seconds -= Math.min(.05, deltaSeconds)
    const wasGrounded = current.grounded
    const motion = stepThirdPersonPhysics(
      current,
      {
        speedScale: stunned ? 0 : rushing ? 1.4 : activeEntity.combat.buffs?.slow ? .5 : 1,
        forward: rushing || keys.forward,
        backward: !rushing && keys.backward,
        left: !rushing && keys.left,
        right: !rushing && keys.right,
        jump: !stunned && ride?.phase !== 'sailing' && keys.jump,
        sprint: rushing || keys.sprint,
        cameraForwardX: rushing ? Math.sin(dash.current.yaw) : forwardVec.x,
        cameraForwardZ: rushing ? Math.cos(dash.current.yaw) : forwardVec.z,
      },
      collider,
      deltaSeconds,
      characterHeight,
      characterRadius,
    )
    const next = ride?.phase === 'sailing' ? confineToVoyageDeck(motion, ride, activeEntity) : motion
    if (wasGrounded && !next.grounded && next.vy > 1) {
      playJumpSound()
    }
    if (next.grounded && next.moving) {
      const stepInterval = keys.sprint ? 0.25 : 0.36
      footstepTimerRef.current += deltaSeconds
      if (footstepTimerRef.current >= stepInterval) {
        footstepTimerRef.current = 0
        const waterY = waterSurfaceIndex?.getWaterY(next.x, next.z)
        const surface: FootstepSurface = waterY !== undefined && next.y <= waterY + 0.9
          ? 'water'
          : next.y > 0.05
            ? 'stone'
            : groundMode === 'clay'
              ? 'sand'
              : groundMode === 'meadow'
                ? 'grass'
                : 'stone'
        playFootstepSound(surface)
      }
    } else {
      footstepTimerRef.current = 0.22
    }
    const lookYaw = Math.atan2(forwardVec.x, forwardVec.z)
    const syncedNext = { ...next, rotationRadians: lookYaw }
    stateRef.current = syncedNext

    const dx = syncedNext.x - current.x
    const dy = syncedNext.y - current.y
    const dz = syncedNext.z - current.z

    activeEntity.transform.x = syncedNext.x
    activeEntity.transform.y = syncedNext.y
    activeEntity.transform.z = syncedNext.z
    activeEntity.transform.rotationRadians = lookYaw
    activeEntity.behaviorState = syncedNext.moving ? 'moving' : 'idle'

    const previousEyeY = eyeBaseYRef.current
    const eyeY = advanceFirstPersonEyeBaseY(previousEyeY, current, syncedNext, deltaSeconds)
    eyeBaseYRef.current = eyeY
    camera.position.set(syncedNext.x, eyeY + eyeOffsetY, syncedNext.z)
    camera.rotation.order = 'YXZ'
    camera.rotation.set(pitchRef.current, yawRef.current, 0)
    camera.updateMatrixWorld()
    camera.getWorldDirection(forwardVec)

    // Sync Knight shield-block state & throttled compass orientation (~15Hz)
    activeEntity.combat.isBlocking = isBlockingRef.current && isWeaponModeRef.current && roleId === 'knight'
    const perfNow = performance.now()
    if (perfNow - lastCompassEmitRef.current >= 66) {
      lastCompassEmitRef.current = perfNow
      firstPersonHudStore.setCompassPose({ yaw: lookYaw, x: syncedNext.x, z: syncedNext.z })
    }

    // Continuous center-crosshair raycast only in build mode
    let previewSurface: VoxelPlacementSurface | undefined
    let buildTargetHitPoint: { x: number; y: number; z: number } | undefined
    if (!isWeaponModeRef.current) {
      raycaster.setFromCamera(CENTER_NDC, camera)
      const hits = raycaster.intersectObjects(scene.children, true).filter(
        (hit) => hit.distance <= BUILD_REACH_STUDS && !shouldIgnoreRaycastObject(hit.object),
      )
      const hit = hits[0]
      if (hit) {
        buildTargetHitPoint = { x: hit.point.x, y: hit.point.y, z: hit.point.z }
        if (hit.face) {
          tempHitNormal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld).normalize()
        } else {
          tempHitNormal.set(0, 1, 0)
        }
        const isSideHit = Math.abs(tempHitNormal.y) < 0.5
        previewSurface = {
          x: hit.point.x + (isSideHit ? tempHitNormal.x * 0.42 : 0),
          y: Math.max(0, hit.point.y + (tempHitNormal.y < -0.5 ? -0.4 : 0)),
          z: hit.point.z + (isSideHit ? tempHitNormal.z * 0.42 : 0),
          normalX: tempHitNormal.x,
          normalY: tempHitNormal.y,
          normalZ: tempHitNormal.z,
          viewDirectionX: forwardVec.x,
          viewDirectionZ: forwardVec.z,
        }
      } else if (raycaster.ray.intersectPlane(GROUND_PLANE, tempGroundPoint)) {
        const groundDist = Math.hypot(tempGroundPoint.x - syncedNext.x, tempGroundPoint.z - syncedNext.z)
        if (groundDist <= BUILD_REACH_STUDS && groundDist >= 0.8) {
          previewSurface = {
            x: tempGroundPoint.x,
            y: 0,
            z: tempGroundPoint.z,
            normalX: 0,
            normalY: 1,
            normalZ: 0,
            viewDirectionX: forwardVec.x,
            viewDirectionZ: forwardVec.z,
          }
        }
      }
    }

    // Build-mode eyedropper via Tab wheel
    if (pickBrickRequestedRef.current) {
      pickBrickRequestedRef.current = false
      if (!isWeaponModeRef.current && buildTargetHitPoint) {
        const picked = findNearestWorldImpactBrick(bricksRef.current, buildTargetHitPoint, 0.75)
        if (picked) {
          onPickBrickRef.current?.(picked.brickId, picked.color)
          playTacticalPingSound(false)
        }
      }
    }

    // Minecraft-style left-click hold-to-break in build mode
    let breakingBrick: PlacedBrick | undefined
    let breakingProgress = 0
    if (!isWeaponModeRef.current && buildLeftDownRef.current) {
      invalidate()
      const heldMs = perfNow - buildLeftDownAtRef.current
      const targetBrick = buildTargetHitPoint
        ? findNearestWorldImpactBrick(bricksRef.current, buildTargetHitPoint, 0.75)
        : undefined
      if (targetBrick && heldMs >= 160) {
        const breakState = buildBreakStateRef.current
        if (breakState.brickId !== targetBrick.id) {
          breakState.brickId = targetBrick.id
          breakState.startedAt = perfNow
          breakState.triggered = true
          breakState.lastSwingAt = perfNow
          triggerHandSwing()
        }
        const progress = Math.min(1, (perfNow - breakState.startedAt) / 480)
        if (perfNow - breakState.lastSwingAt >= 190) {
          breakState.lastSwingAt = perfNow
          triggerHandSwing()
        }
        if (progress >= 1) {
          const destroyedIds = new Set([targetBrick.id])
          onDestroyBricksRef.current?.(destroyedIds)
          firstPersonHudStore.emitDebrisBurst({
            bricks: bricksRef.current,
            destroyedIds,
            impact: buildTargetHitPoint!,
            maxDebris: 18,
          })
          playBrickBreakSound()
          firstPersonHudStore.triggerHitmarker(false)
          firstPersonHudStore.setBrickBreakProgress(0)
          breakState.brickId = undefined
          breakState.startedAt = perfNow
          breakState.triggered = true
        } else {
          breakingBrick = targetBrick
          breakingProgress = progress
          firstPersonHudStore.setBrickBreakProgress(progress)
        }
      } else {
        buildBreakStateRef.current.brickId = undefined
        firstPersonHudStore.setBrickBreakProgress(0)
      }
    } else if (isWeaponModeRef.current && buildLeftDownRef.current) {
      buildLeftDownRef.current = false
      buildBreakStateRef.current = { brickId: undefined, startedAt: 0, triggered: false, lastSwingAt: 0 }
      firstPersonHudStore.setBrickBreakProgress(0)
    }
    if (breakHighlightRef.current) {
      if (breakingBrick && breakingProgress > 0) {
        const box = computeBreakHighlightBox(breakingBrick, brickById.get(breakingBrick.brickId)?.footprint, breakingProgress, perfNow)
        breakHighlightRef.current.visible = true
        breakHighlightRef.current.position.set(box.x, box.y, box.z)
        breakHighlightRef.current.scale.set(box.sx, box.sy, box.sz)
      } else {
        breakHighlightRef.current.visible = false
      }
    }

    const previewKey = previewSurface
      ? `${Math.round(previewSurface.x * 4)}:${Math.round(previewSurface.y * 5)}:${Math.round(previewSurface.z * 4)}:${Math.round(previewSurface.normalX)}:${Math.round(previewSurface.normalY)}:${Math.round(previewSurface.normalZ)}`
      : ''
    if (previewKey !== lastPreviewKeyRef.current) {
      lastPreviewKeyRef.current = previewKey
      onPreviewSurfaceChangeRef.current?.(previewSurface)
    }

    // Left-click in brick mode places the exact previewed brick
    if (placeRequestedRef.current) {
      placeRequestedRef.current = false
      if (onPlacePreviewBrickRef.current) {
        onPlacePreviewBrickRef.current()
      } else if (previewSurface) {
        onPlaceBrickAtRef.current?.({ x: previewSurface.x, y: previewSurface.y, z: previewSurface.z })
      }
    }

    if (areaRef.current) {
      const area = areaRef.current
      area.position.set(syncedNext.x, syncedNext.y + 0.06, syncedNext.z)
      area.rotation.y = lookYaw
      for (const marker of area.children) marker.visible = isWeaponModeRef.current && marker.name === choice.current
    }

    const writeAimLine = (lineIdx: number, points: ReadonlyArray<[number, number, number]>, color: string, opacity = 0.78) => {
      const line = aimingLines[lineIdx]
      const posAttr = line.geometry.getAttribute('position') as BufferAttribute
      const arr = posAttr.array as Float32Array
      const count = Math.min(points.length, MAX_TRAJECTORY_POINTS)
      for (let i = 0; i < count; i++) {
        arr[i * 3] = points[i][0]
        arr[i * 3 + 1] = points[i][1]
        arr[i * 3 + 2] = points[i][2]
      }
      posAttr.needsUpdate = true
      line.geometry.setDrawRange(0, count)
      ;(line.material as LineBasicMaterial).color.set(color)
      ;(line.material as LineBasicMaterial).opacity = opacity
    }
    const clearAimLines = (fromIdx = 0) => {
      for (let i = fromIdx; i < aimingLines.length; i++) aimingLines[i].geometry.setDrawRange(0, 0)
    }

    // Per-skill live trajectory & area previews (combat mode only)
    if (isCatapult && isWeaponModeRef.current) {
      const origin: CatapultVec3 = {
        x: next.x,
        y: next.y + characterHeight * 0.92,
        z: next.z,
      }
      const launchVel = computeCatapultLaunchVelocity({ x: forwardVec.x, y: forwardVec.y, z: forwardVec.z })
      const arcPoints = sampleCatapultTrajectory(origin, launchVel, collider, MAX_TRAJECTORY_POINTS - 1)
      writeAimLine(0, arcPoints, '#f59e0b', 0.8)
      clearAimLines(1)
      const count = Math.min(arcPoints.length, MAX_TRAJECTORY_POINTS)
      if (count > 0) {
        const last = arcPoints[count - 1]
        updateBlastReticleUniforms(true, last[0], last[1], last[2], CATAPULT_BLAST_RADIUS, '#ffad1f')
        if (groundReticleRef.current) {
          const groundRSq = CATAPULT_BLAST_RADIUS * CATAPULT_BLAST_RADIUS - last[1] * last[1]
          if (groundRSq > 0.04) {
            const groundR = Math.sqrt(groundRSq)
            groundReticleRef.current.visible = true
            groundReticleRef.current.position.set(last[0], 0.04, last[2])
            groundReticleRef.current.scale.set(groundR, groundR, 1)
          } else {
            groundReticleRef.current.visible = false
          }
        }
      } else {
        updateBlastReticleUniforms(false)
        if (groundReticleRef.current) groundReticleRef.current.visible = false
      }
    } else if (roleId === 'archer' && isWeaponModeRef.current) {
      const origin: CatapultVec3 = { x: next.x, y: next.y + characterHeight * 0.78, z: next.z }
      if (choice.current === 'pierce') {
        const reach = techniques.pierce[2]
        const end: [number, number, number] = [
          origin.x + Math.sin(lookYaw) * reach,
          origin.y,
          origin.z + Math.cos(lookYaw) * reach,
        ]
        writeAimLine(0, [[origin.x, origin.y, origin.z], end], '#fb923c', 0.88)
        clearAimLines(1)
        updateBlastReticleUniforms(false)
        if (groundReticleRef.current) groundReticleRef.current.visible = false
      } else {
        const arrowVel = computeArcherArrowVelocity({ x: forwardVec.x, y: forwardVec.y, z: forwardVec.z })
        const velocities = arrowSpread(arrowVel, choice.current)
        const color = choice.current === 'volley' ? '#fde047' : '#fbbf24'
        let centerEnd: [number, number, number] | undefined
        const others = worldEntitiesRef.current
        velocities.forEach((vel, idx) => {
          const arcPoints = sampleCatapultTrajectory(origin, vel, collider, MAX_TRAJECTORY_POINTS - 1, 0.06, ARCHER_GRAVITY)
          const clipped = clipTrajectoryToHostileActor(arcPoints, activeEntity, others, diplomacy, hiddenIds, elapsed)
          writeAimLine(idx, clipped, color, idx === 0 ? 0.78 : 0.62)
          if (idx === 0 && clipped.length > 0) centerEnd = clipped[clipped.length - 1]
        })
        clearAimLines(velocities.length)
        const impactRadius = 1.15
        if (centerEnd) {
          updateBlastReticleUniforms(true, centerEnd[0], centerEnd[1], centerEnd[2], impactRadius, color)
          if (groundReticleRef.current) {
            const groundRSq = impactRadius * impactRadius - centerEnd[1] * centerEnd[1]
            if (groundRSq > 0.04) {
              const groundR = Math.sqrt(groundRSq)
              groundReticleRef.current.visible = true
              groundReticleRef.current.position.set(centerEnd[0], 0.04, centerEnd[2])
              groundReticleRef.current.scale.set(groundR, groundR, 1)
            } else {
              groundReticleRef.current.visible = false
            }
          }
        } else {
          updateBlastReticleUniforms(false)
          if (groundReticleRef.current) groundReticleRef.current.visible = false
        }
      }
    } else if (isMage && isWeaponModeRef.current && choice.current !== 'frost') {
      const range = definition?.combat.attackRangeStuds ?? 12
      raycaster.setFromCamera(CENTER_NDC, camera)
      const hit = raycaster.intersectObjects(scene.children, true).find(
        (h) => h.distance <= range && !shouldIgnoreRaycastObject(h.object),
      )
      const tip = new Vector3(0.32, -0.22, -0.58).applyQuaternion(camera.quaternion).add(camera.position)
      const end = hit ? hit.point : raycaster.ray.at(range, new Vector3())
      const isBolt = choice.current === 'bolt'
      writeAimLine(0, [[tip.x, tip.y, tip.z], [end.x, end.y, end.z]], isBolt ? '#c084fc' : '#93c5fd', isBolt ? 0.85 : 0.55)
      clearAimLines(1)
      updateBlastReticleUniforms(isBolt, end.x, Math.max(0.05, end.y), end.z, 1.4, '#c084fc')
      if (groundReticleRef.current) groundReticleRef.current.visible = false
    } else if (isWeaponModeRef.current && isTechnique(choice.current)) {
      clearAimLines(0)
      const id = choice.current
      const circle = ['frost', 'quake', 'cleanse', 'wall', 'barrier', 'defend'].includes(id)
      updateBlastReticleUniforms(circle, syncedNext.x, syncedNext.y, syncedNext.z, techniques[id][2], friendly(id) ? '#86efac' : '#7dd3fc')
      if (groundReticleRef.current) groundReticleRef.current.visible = false
    } else if (isPriest && isWeaponModeRef.current && (choice.current === 'blessing' || choice.current === 'mercy')) {
      clearAimLines(0)
      const { x, y, z } = syncedNext
      updateBlastReticleUniforms(true, x, y, z, choice.current === 'mercy' ? spells.mercy.range : blessing.radius, '#fef08a')
      if (groundReticleRef.current) groundReticleRef.current.visible = false
    } else if (isPriest && isWeaponModeRef.current) {
      clearAimLines(0)
      // Priest holy sanctuary ground/surface area preview (distinct 2.4-stud radius, supports casting at own feet)
      raycaster.setFromCamera(CENTER_NDC, camera)
      const priestHit = raycaster.intersectObjects(scene.children, true).find(
        (hit) => hit.distance <= priestCast.range && !shouldIgnoreRaycastObject(hit.object),
      )
      let target: CatapultVec3
      if (priestHit) {
        target = { x: priestHit.point.x, y: Math.max(0, priestHit.point.y), z: priestHit.point.z }
      } else if (raycaster.ray.intersectPlane(GROUND_PLANE, tempGroundPoint)) {
        const dx = tempGroundPoint.x - syncedNext.x
        const dz = tempGroundPoint.z - syncedNext.z
        const dist = Math.hypot(dx, dz)
        if (dist <= priestCast.range) {
          target = { x: tempGroundPoint.x, y: 0, z: tempGroundPoint.z }
        } else {
          const inv = priestCast.range / Math.max(1e-4, dist)
          target = { x: syncedNext.x + dx * inv, y: 0, z: syncedNext.z + dz * inv }
        }
      } else {
        const horizLen = Math.hypot(forwardVec.x, forwardVec.z)
        const fx = horizLen > 1e-6 ? forwardVec.x / horizLen : Math.sin(syncedNext.rotationRadians)
        const fz = horizLen > 1e-6 ? forwardVec.z / horizLen : Math.cos(syncedNext.rotationRadians)
        target = {
          x: syncedNext.x + fx * priestCast.range,
          y: Math.max(0, syncedNext.y),
          z: syncedNext.z + fz * priestCast.range,
        }
      }
      priestTargetRef.current = target
      updateBlastReticleUniforms(true, target.x, target.y, target.z, priestCast.radius, priestCast.reticle[choice.current === 'revive' || choice.current === 'heal' ? choice.current : 'weapon'])
      if (groundReticleRef.current) {
        const groundRSq = priestCast.radius * priestCast.radius - target.y * target.y
        if (groundRSq > 0.04) {
          const groundR = Math.sqrt(groundRSq)
          groundReticleRef.current.visible = true
          groundReticleRef.current.position.set(target.x, 0.04, target.z)
          groundReticleRef.current.scale.set(groundR, groundR, 1)
        } else {
          groundReticleRef.current.visible = false
        }
      }
    } else {
      clearAimLines(0)
      updateBlastReticleUniforms(false)
      if (groundReticleRef.current) groundReticleRef.current.visible = false
    }

    const triggerImpactDestruction = (
      impact: CatapultVec3,
      blastRadius: number,
      enableCollapse: boolean,
      vfxKind: SkillVfxEvent['kind'],
      yaw = 0,
      vfxOrigin: CatapultVec3 = impact,
      pitch = 0,
      meleeSurfaceY?: number,
    ) => {
      const contact = vfxKind === 'cleave' ? getMeleeContact(definition, vfxOrigin, impact, meleeSurfaceY) : undefined
      if (contact?.melee.style === 'staff') contact.melee.firstPerson = true
      if (vfxKind === 'cleave') {
        if (contact?.sound === 'slam') playHeavyContactSound()
        else playSwordSwingSound()
      }
      effectsRef.current.push({
        id: nextProjectileIdRef.current++,
        kind: vfxKind,
        x: vfxOrigin.x,
        y: vfxOrigin.y,
        z: vfxOrigin.z,
        yaw,
        pitch,
        radius: blastRadius,
        age: 0,
        ...contact,
      })
      if (vfxKind === 'blast') {
        const { destroyedIds } = computeDestructionWithCollapse(bricksRef.current, impact, blastRadius, enableCollapse)
        if (destroyedIds.size > 0) {
          const destroyedBricks = bricksRef.current.filter(brick => destroyedIds.has(brick.id))
          const masonry = getWorldMasonryDust(destroyedBricks, impact)
          if (masonry) effectsRef.current.push({
            id: nextProjectileIdRef.current++, kind: 'masonry-dust', ...masonry, yaw: 0, age: 0,
          })
          const newDebris = spawnDebrisFromBricks(
            destroyedBricks,
            destroyedIds,
            impact,
            () => nextProjectileIdRef.current++,
            24,
          )
          debrisRef.current = [...debrisRef.current.slice(-24), ...newDebris]
          onDestroyBricksRef.current?.(destroyedIds)
          firstPersonHudStore.triggerHitmarker(false)
        }
      }
      // Apply the exact same balanced class damage to characters in the skill radius
      const combatDef = worldEntityDefinitionById.get(roleId)?.combat
      if (entityId && combatDef) {
        const splashRatio = vfxKind === 'blast' ? 0.6 : vfxKind === 'cleave' ? 0.65 : 0
        onCombatHitRef.current?.({
          actorId: entityId,
          roleId,
          impact,
          radius: vfxKind === 'arrow-hit' ? 1.5 : blastRadius,
          damage: combatDef.damage,
          splashRatio,
          brickId: vfxKind === 'blast' ? undefined
            : findNearestWorldImpactBrick(bricksRef.current, impact, vfxKind === 'cleave' ? blastRadius : 0.28)?.id,
        })
      }
    }

    // Tactical squad ping (G): focus-fire aimed enemy or advance to aimed point with a 3D beacon
    let visualsDirty = false
    if (pingRequestedRef.current) {
      pingRequestedRef.current = false
      raycaster.setFromCamera(CENTER_NDC, camera)
      const pingHit = raycaster.intersectObjects(scene.children, true).find(
        (hit) => hit.distance <= 36 && !shouldIgnoreRaycastObject(hit.object) && !protectedRay(hit),
      )
      let pingPoint: CatapultVec3 | undefined
      if (pingHit) {
        pingPoint = { x: pingHit.point.x, y: Math.max(0, pingHit.point.y), z: pingHit.point.z }
      } else if (raycaster.ray.intersectPlane(GROUND_PLANE, tempGroundPoint)) {
        const dist = Math.hypot(tempGroundPoint.x - syncedNext.x, tempGroundPoint.z - syncedNext.z)
        if (dist <= 38) {
          pingPoint = { x: tempGroundPoint.x, y: 0, z: tempGroundPoint.z }
        }
      }
      if (pingPoint) {
        const { order, position } = squadPing(activeEntity, worldEntitiesRef.current, diplomacy, hiddenIds, elapsed, pingPoint)
        const attack = order.kind === 'attack'
        playTacticalPingSound(attack)
        effectsRef.current.push({
          id: nextProjectileIdRef.current++, kind: attack ? 'ping-attack' : 'ping-move',
          x: position.x, y: position.y, z: position.z, yaw: 0, radius: 1.5, age: 0,
        })
        window.dispatchEvent(new CustomEvent('brick-flow-fp-squad-command', { detail: order }))
        visualsDirty = true
      }
    }

    // Primary left-click / F skill execution
    if (skillRequestedRef.current) {
      skillRequestedRef.current = false
      const now = performance.now() / 1000
      const key = skillKey(activeEntity.id, choice.current)
      const readyAt = firstPersonHudStore.getState().skillReadyAt[key] ?? 0
      if (definition && isWeaponModeRef.current && isActiveActor(activeEntity, hiddenIds, elapsed) && now >= readyAt) {
        const reviving = isPriest && choice.current === 'revive'
        const fallen = reviving ? revivalTarget(activeEntity, worldEntitiesRef.current, diplomacy, elapsed, hiddenIds, priestTargetRef.current,
          candidate => hasWorldLineOfSight(activeEntity, candidate, bricksRef.current)) : undefined
        const horizLen = Math.hypot(forwardVec.x, forwardVec.z)
        const fx = horizLen > 1e-6 ? forwardVec.x / horizLen : Math.sin(next.rotationRadians)
        const fz = horizLen > 1e-6 ? forwardVec.z / horizLen : Math.cos(next.rotationRadians)
        const facingYaw = Math.atan2(fx, fz)

        const tech = isTechnique(choice.current) ? choice.current : undefined
        const ids = tech ? selectTechnique(tech, activeEntity, facingYaw, worldEntitiesRef.current,
          diplomacy, hiddenIds, elapsed, u => hasWorldLineOfSight(activeEntity, u, bricksRef.current)) : []
        const pilgrim = pilgrimCast(activeEntity, choice.current, facingYaw, worldEntitiesRef.current,
          diplomacy, hiddenIds, elapsed, target => hasWorldLineOfSight(activeEntity, target, bricksRef.current))
        const bash = choice.current === 'bash'
        const focused = choice.current === 'bolt'
        let strikes: ReturnType<typeof aimedStrikes> = []
        let clearPath: ReturnType<typeof createWorldClearSegmentTest> | undefined
        if (!tech && (isMage || bash)) {
          raycaster.setFromCamera(CENTER_NDC, camera)
          clearPath = createWorldClearSegmentTest(bricksRef.current)
          strikes = aimedStrikes(activeEntity, choice.current, raycaster.ray,
            worldEntitiesRef.current, diplomacy, hiddenIds, elapsed, clearPath)
        }
        if (reviving && !fallen) {
          window.dispatchEvent(new Event('brick-flow-revive-miss'))
        } else if (pilgrim === null || (tech && !ids.length)) {
          window.dispatchEvent(new Event('brick-flow-pilgrim-miss'))
        } else if (!(bash || focused) || strikes.length > 0) {
          const cooldown = skillCooldown(definition, choice.current)
          firstPersonHudStore.startCooldown(key, now, cooldown)
          triggerHandSwing()
          if (tech) {
            const [, , range, amount] = techniques[tech]
            const help = friendly(tech)
            onCombatHitRef.current?.({ actorId: activeEntity.id, roleId, technique: tech,
              impact: { x: next.x, y: next.y, z: next.z }, radius: range, damage: help ? 0 : amount,
              selectedIds: new Set(ids), splashRatio: 1, healAllies: help, canHealSelf: help })
            if (tech === 'rush' || tech === 'cloud') dash.current = { seconds: .3, yaw: facingYaw }
            for (const target of worldEntitiesRef.current) {
              if (!ids.includes(target.id)) continue
              const { x, y, z } = target.transform
              effectsRef.current.push({ id: nextProjectileIdRef.current++, x, y, z,
                kind: help ? 'heal' : tech === 'pierce' ? 'arrow-hit' : 'quake-slam',
                yaw: facingYaw, color: help ? '#86efac' : tech === 'frost' ? '#7dd3fc' : '#ffbb55',
                radius: 1.6, age: 0 })
            }
            if (help) playHealRepairSound()
            else if (tech === 'pierce') playArrowShotSound()
            else if (tech === 'quake' || tech === 'rush') playHeavyContactSound()
            else playSpellCastSound()
            visualsDirty = true
          } else if (pilgrim) {
            onCombatHitRef.current?.(pilgrim.hit)
            for (const point of pilgrim.points) {
              effectsRef.current.push({
                id: nextProjectileIdRef.current++, kind: pilgrim.hit.healAllies ? 'heal' : 'arrow-hit',
                ...point, color: pilgrim.color, yaw: facingYaw, radius: 1.4, age: 0,
              })
            }
            if (pilgrim.hit.healAllies) playHealRepairSound()
            else {
              const sweep = choice.current === 'staffSweep'
              effectsRef.current.push({
                id: nextProjectileIdRef.current++, kind: sweep ? 'quake-slam' : 'pike-thrust',
                x: syncedNext.x, y: syncedNext.y + (sweep ? 0 : eyeOffsetY * 0.7), z: syncedNext.z,
                color: pilgrim.color, yaw: facingYaw, radius: 3.4, age: 0,
              })
              if (sweep) playHeavyContactSound()
              else playSwordSwingSound()
            }
            visualsDirty = true
          } else if (roleId === 'catapult') {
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
            for (const { x: vx, y: vy, z: vz } of arrowSpread(arrowVel, choice.current)) {
              bouldersRef.current.push({
                id: nextProjectileIdRef.current++, kind: 'arrow',
                x: origin.x, y: origin.y, z: origin.z, vx, vy, vz, age: 0,
              })
            }
            playArrowShotSound()
            visualsDirty = true
          } else if (bash) {
            const { point, targetId, damage } = strikes[0]
            onCombatHitRef.current?.({
              actorId: activeEntity.id, roleId, impact: point, radius: 0, damage, splashRatio: 0,
              lightningDamage: new Map([[targetId, damage]]),
            })
            effectsRef.current.push({
              id: nextProjectileIdRef.current++, kind: 'shield-block', ...point,
              yaw: facingYaw, radius: 1.3, age: 0,
            })
            playHeavyContactSound()
            visualsDirty = true
          } else if (isMage) {
            const ray = raycaster.ray
            const origin = ray.origin
            const staffTip = new Vector3(0.44, -0.34, -0.58).applyQuaternion(camera.quaternion).add(origin)
            const appendArc = (from: CatapultVec3, end: CatapultVec3, age: number) => {
              effectsRef.current.push({
                id: nextProjectileIdRef.current++,
                kind: 'lightning',
                x: from.x, y: from.y, z: from.z,
                end, age, yaw: 0, radius: 0,
              })
            }
            if (strikes.length > 0 && entityId) {
              strikes.forEach((strike, hop) => appendArc(hop === 0 ? staffTip : strikes[hop - 1].point, strike.point, -hop * 0.045))
              onCombatHitRef.current?.({
                actorId: entityId, roleId, impact: strikes[0].point, radius: 0, damage: strikes[0].damage, splashRatio: 0,
                lightningDamage: new Map(strikes.map(strike => [strike.targetId, strike.damage])),
              })
            } else {
              const end = ray.at(1.7, new Vector3())
              if (clearPath?.(origin, end)) appendArc(staffTip, end, 0)
            }
            playSpellCastSound()
            visualsDirty = true
          } else if (roleId === 'priest') {
            const healing = choice.current === 'heal'
            const attacking = choice.current === 'weapon'
            const repaired = healing && onRepairBricksRef.current?.()
            if (repaired) {
              firstPersonHudStore.showSquadToast('✦ 已修补受损工事')
            }
            const praying = choice.current === 'blessing'
            const aim = praying ? { x: syncedNext.x, y: syncedNext.y, z: syncedNext.z } : priestTargetRef.current
            const brickId = attacking ? findNearestWorldImpactBrick(bricksRef.current, aim, 0.6)?.id : undefined
            const hit = priestHit(activeEntity.id, choice.current, aim, fallen, brickId)
            const castTarget = hit.impact
            onCombatHitRef.current?.(hit)
            effectsRef.current.push({
              id: nextProjectileIdRef.current++,
              kind: fallen ? 'revive' : attacking ? 'arrow-hit' : 'heal',
              color: attacking ? '#fde047' : undefined,
              x: castTarget.x,
              y: castTarget.y,
              z: castTarget.z,
              yaw: facingYaw,
              radius: hit.radius,
              age: 0,
            })
            if (attacking) playSpellCastSound()
            if (praying || fallen || (healing && repaired !== false)) playHealRepairSound()
            visualsDirty = true
          } else {
            // Knight sweeping 3D crescent sword cleave following full camera pitch (up/down/ground)
            activeEntity.transform.rotationRadians = facingYaw
            stateRef.current = { ...syncedNext, rotationRadians: facingYaw }
            const eyeY = syncedNext.y + eyeOffsetY
            // When aiming downward, extend raycast reach so the player can always hit bricks directly underfoot
            const downwardFactor = Math.max(0, -forwardVec.y)
            const meleeReach = Math.max(
              KNIGHT_CLEAVE_RANGE + KNIGHT_CLEAVE_RADIUS,
              eyeOffsetY + 1.8 * downwardFactor + 0.85,
            )
            raycaster.setFromCamera(CENTER_NDC, camera)
            const meleeHit = raycaster.intersectObjects(scene.children, true).find(
              (hit) => hit.distance <= meleeReach && !shouldIgnoreRaycastObject(hit.object) && !protectedRay(hit),
            )
            const cleaveCenter: CatapultVec3 = meleeHit
              ? {
                  x: meleeHit.point.x,
                  y: Math.max(0.05, meleeHit.point.y),
                  z: meleeHit.point.z,
                }
              : {
                  x: syncedNext.x + forwardVec.x * KNIGHT_CLEAVE_RANGE,
                  y: downwardFactor > 0.55
                    ? Math.max(0.05, syncedNext.y - 0.15)
                    : Math.max(0.05, eyeY + forwardVec.y * KNIGHT_CLEAVE_RANGE),
                  z: syncedNext.z + forwardVec.z * KNIGHT_CLEAVE_RANGE,
                }
            const slashOrigin: CatapultVec3 = {
              x: syncedNext.x,
              y: Math.max(0.25, eyeY - 0.22),
              z: syncedNext.z,
            }
            triggerImpactDestruction(cleaveCenter, KNIGHT_CLEAVE_RADIUS, false, 'cleave', facingYaw, slashOrigin, pitchRef.current,
              meleeHit ? Math.min(syncedNext.y, cleaveCenter.y) : undefined)
            visualsDirty = true
          }
        }
      }
    }

    // Step flying projectiles (boulders & arrows) against both bricks and characters
    if (bouldersRef.current.length > 0) {
      const { surviving, impacts } = stepFirstPersonProjectiles(
        bouldersRef.current,
        collider,
        deltaSeconds,
        activeEntity,
        worldEntitiesRef.current,
        diplomacy,
        hiddenIds,
        elapsed,
      )
      for (const hit of impacts) {
        if (hit.kind === 'stone') {
          playExplosionSound()
          triggerImpactDestruction(hit.impact, CATAPULT_BLAST_RADIUS, true, 'blast')
        } else {
          playBrickBreakSound()
          triggerImpactDestruction(hit.impact, 1.15, false, 'arrow-hit')
        }
      }
      bouldersRef.current = surviving
      visualsDirty = true
    }

    // Step skill VFX
    if (effectsRef.current.length > 0) {
      effectsRef.current = effectsRef.current
        .map((fx) => ({ ...fx, age: fx.age + Math.min(deltaSeconds, 0.05) }))
        .filter((fx) => fx.age < (fx.melee ? meleeStyles[fx.melee.style].durationSeconds : getEffectDuration(fx.kind)))
      visualsDirty = true
    }

    // Step tumbling colored brick debris
    if (debrisRef.current.length > 0) {
      debrisRef.current = stepDebrisFragments(debrisRef.current, deltaSeconds)
      visualsDirty = true
    }

    // The instanced meshes read refs. Only the React-drawn tactical pings need state.
    const isPing = (fx: SkillVfxEvent) => fx.kind === 'ping-move' || fx.kind === 'ping-attack'
    if (visualsDirty && (renderPings.length || effectsRef.current.some(isPing))) {
      setRenderPings(effectsRef.current.filter(isPing))
    }

    if (
      visualsDirty
      || next.moving
      || !next.grounded
      || Math.abs(dx) > 1e-5
      || Math.abs(dy) > 1e-5
      || Math.abs(eyeY - previousEyeY) > 1e-5
      || Math.abs(dz) > 1e-5
      || keys.jump
      || bouldersRef.current.length > 0
      || effectsRef.current.length > 0
      || debrisRef.current.length > 0
    ) {
      invalidate()
    }
  })

  if (watchingEntity) {
    const subjectHeight = (watchLookTarget && worldEntityDefinitionById.get(watchLookTarget.definitionId)?.visual.heightStuds) ?? characterHeight
    return <FirstPersonWatchCamera
      key={watchingEntity.id}
      actor={watchingEntity}
      teleport={teleport?.entityId === watchingEntity.id ? teleport : undefined}
      eyeHeight={eyeOffsetY}
      target={watchLookTarget ? {
        ...watchLookTarget.transform,
        y: watchLookTarget.transform.y + subjectHeight * .84,
        nameY: watchLookTarget.transform.y + subjectHeight + .65,
      } : undefined}
      onExit={() => onExit?.(watchingEntity.id, watchingEntity.transform)}
    />
  }
  if (!entityId) return null

  return (
    <group userData={{ ignoreFirstPersonRaycast: true }}>
      {isWeaponMode && aimingLines.map((line, i) => (
        <primitive key={i} object={line} />
      ))}
      {(isCatapult || isPriest || roleId === 'archer') && isWeaponMode && (
        <mesh ref={groundReticleRef} rotation={[-Math.PI / 2, 0, 0]} visible={false} raycast={() => null}>
          <ringGeometry args={[0.88, 1.0, 36]} />
          <meshBasicMaterial color={isPriest ? '#facc15' : '#f59e0b'} transparent opacity={0.65} depthWrite={false} />
        </mesh>
      )}
      {!isWeaponMode && (
        <mesh ref={breakHighlightRef} visible={false} renderOrder={25} raycast={() => null}>
          <boxGeometry args={[1, 1, 1]} />
          <meshBasicMaterial color="#ef4444" wireframe transparent opacity={0.9} depthWrite={false} />
        </mesh>
      )}
      <group ref={areaRef}>
        <mesh name="staffSweep" visible={false} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
          <ringGeometry args={[spells.staffSweep.range - .14, spells.staffSweep.range, 64]} />
          <meshBasicMaterial color="#ffc83d" transparent opacity={0.8} depthWrite={false} />
        </mesh>
        <mesh name="rakeFan" visible={false} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
          <circleGeometry args={[spells.rakeFan.range, 48, -5 * Math.PI / 6, 2 * Math.PI / 3]} />
          <meshBasicMaterial color="#fb923c" transparent opacity={0.25} depthWrite={false} />
        </mesh>
        <mesh name="riverPierce" visible={false} position={[0, 0, spells.riverPierce.range / 2]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
          <planeGeometry args={[2, spells.riverPierce.range]} />
          <meshBasicMaterial color="#38bdf8" transparent opacity={0.25} depthWrite={false} />
        </mesh>
        <mesh name="pierce" visible={false} position={[0, 0, techniques.pierce[2] / 2]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
          <planeGeometry args={[2.4, techniques.pierce[2]]} />
          <meshBasicMaterial color="#fb923c" transparent opacity={0.2} depthWrite={false} />
        </mesh>
        <mesh name="rush" visible={false} position={[0, 0, techniques.rush[2] / 2]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
          <planeGeometry args={[2.4, techniques.rush[2]]} />
          <meshBasicMaterial color="#ef4444" transparent opacity={0.28} depthWrite={false} />
        </mesh>
        <mesh name="wind" visible={false} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
          <circleGeometry args={[techniques.wind[2], 48, -5 * Math.PI / 6, 2 * Math.PI / 3]} />
          <meshBasicMaterial color="#34d399" transparent opacity={0.22} depthWrite={false} />
        </mesh>
        <mesh name="cloud" visible={false} position={[0, 0, techniques.cloud[2]]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
          <ringGeometry args={[0.9, 1.25, 36]} />
          <meshBasicMaterial color="#facc15" transparent opacity={0.78} depthWrite={false} />
        </mesh>
        <mesh name="bash" visible={false} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
          <circleGeometry args={[3.5, 32, -3 * Math.PI / 4, Math.PI / 2]} />
          <meshBasicMaterial color="#93c5fd" transparent opacity={0.26} depthWrite={false} />
        </mesh>
      </group>
      <ThirdPersonSkillVfx
        projectiles={emptyPlayerProjectiles}
        effects={renderPings}
        debris={emptyPlayerDebris}
        projectilesRef={bouldersRef}
        effectsRef={effectsRef}
        debrisRef={debrisRef}
      />
    </group>
  )
}

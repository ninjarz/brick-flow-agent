import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { BufferAttribute, BufferGeometry, LineBasicMaterial, Line as ThreeLine, Vector3, type Mesh } from 'three'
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

const THIRD_PERSON_CAMERA_DISTANCE = 6.8
const THIRD_PERSON_CAMERA_HEIGHT = 2.6
const MAX_TRAJECTORY_POINTS = 46

type ImpactBurst = {
  id: number
  kind: 'blast' | 'cleave' | 'heal'
  x: number
  y: number
  z: number
  radius: number
  age: number
}

const isEditableElement = (target: EventTarget | null) =>
  target instanceof HTMLElement
  && (target.isContentEditable || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')

export const ThirdPersonCharacterController = ({
  entity,
  bricks,
  selectedId,
  onDeleteSelected,
  onDestroyBricks,
  onRepairBricks,
  onPlaceBrickAt,
  onSelectHotbarSlot,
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
  onExit?: (entityId: string, finalTransform: { x: number; y: number; z: number; rotationRadians: number }) => void
}) => {
  const { camera, controls, invalidate } = useThree()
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
  onExitRef.current = onExit
  selectedIdRef.current = selectedId
  onDeleteSelectedRef.current = onDeleteSelected
  onDestroyBricksRef.current = onDestroyBricks
  onRepairBricksRef.current = onRepairBricks
  onPlaceBrickAtRef.current = onPlaceBrickAt
  onSelectHotbarSlotRef.current = onSelectHotbarSlot
  entityRef.current = entity
  bricksRef.current = bricks
  const forwardVec = useMemo(() => new Vector3(), [])
  const cameraOffsetRef = useRef(new Vector3())
  const lastTargetRef = useRef(new Vector3())

  // Combat, debris & burst state
  const bouldersRef = useRef<ActiveBoulder[]>([])
  const burstsRef = useRef<ImpactBurst[]>([])
  const debrisRef = useRef<DebrisFragment[]>([])
  const [renderBoulders, setRenderBoulders] = useState<ActiveBoulder[]>([])
  const [renderBursts, setRenderBursts] = useState<ImpactBurst[]>([])
  const [renderDebris, setRenderDebris] = useState<DebrisFragment[]>([])
  const nextProjectileIdRef = useRef(1)
  const lastSkillTimeRef = useRef(0)
  const skillRequestedRef = useRef(false)
  const placeRequestedRef = useRef(false)
  const reticleRef = useRef<Mesh>(null)

  const entityId = entity?.id
  const roleId = entity?.definitionId ?? 'knight'
  const isCatapult = roleId === 'catapult'
  const definition = entity ? worldEntityDefinitionById.get(entity.definitionId) : undefined
  const characterHeight = definition?.visual.heightStuds ?? 2.0
  const characterRadius = isCatapult ? 1.55 : THIRD_PERSON_RADIUS
  const shoulderOffsetY = characterHeight * 0.78
  const initialCameraDistance = isCatapult ? Math.max(THIRD_PERSON_CAMERA_DISTANCE, characterHeight * 2.6) : THIRD_PERSON_CAMERA_DISTANCE
  const initialCameraHeight = isCatapult ? THIRD_PERSON_CAMERA_HEIGHT + 1.4 : THIRD_PERSON_CAMERA_HEIGHT

  // Pre-allocated aiming arc line object updated in-place each frame for catapults
  const aimingLine = useMemo(() => {
    const geometry = new BufferGeometry()
    const positions = new Float32Array(MAX_TRAJECTORY_POINTS * 3)
    geometry.setAttribute('position', new BufferAttribute(positions, 3))
    geometry.setDrawRange(0, 0)
    const material = new LineBasicMaterial({ color: '#f59e0b', transparent: true, opacity: 0.75 })
    const line = new ThreeLine(geometry, material)
    line.frustumCulled = false
    line.raycast = () => undefined
    return line
  }, [])
  useEffect(() => () => {
    aimingLine.geometry.dispose()
    aimingLine.material.dispose()
  }, [aimingLine])

  // Initialize state and snap camera into close-up 3rd-person view centered on the character
  useEffect(() => {
    const activeEntity = entityRef.current
    if (!entityId || !activeEntity) {
      stateRef.current = undefined
      bouldersRef.current = []
      burstsRef.current = []
      debrisRef.current = []
      setRenderBoulders([])
      setRenderBursts([])
      setRenderDebris([])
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
    const prevEnablePan = orbit?.enablePan ?? true
    if (orbit) {
      orbit.enablePan = false
      const targetY = y + shoulderOffsetY
      orbit.target.set(x, targetY, z)
      lastTargetRef.current.set(x, targetY, z)
      const backX = -Math.sin(rotationRadians)
      const backZ = -Math.cos(rotationRadians)
      cameraOffsetRef.current.set(
        backX * initialCameraDistance,
        initialCameraHeight,
        backZ * initialCameraDistance,
      )
      camera.position.copy(orbit.target).add(cameraOffsetRef.current)
      orbit.update()
      invalidate()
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
        event.preventDefault()
        const latest = stateRef.current
        if (latest) onExitRef.current?.(entityId, { x: latest.x, y: latest.y, z: latest.z, rotationRadians: latest.rotationRadians })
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
        placeRequestedRef.current = true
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
    const onBlur = () => {
      keys.forward = false
      keys.backward = false
      keys.left = false
      keys.right = false
      keys.jump = false
      keys.sprint = false
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    window.addEventListener('brick-flow-third-person-skill', onCustomSkill)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('brick-flow-third-person-skill', onCustomSkill)
      onBlur()
      if (orbit) orbit.enablePan = prevEnablePan
      const currentEntity = entityRef.current
      if (currentEntity) currentEntity.behaviorState = 'idle'
    }
  }, [camera, entityId, initialCameraDistance, initialCameraHeight, invalidate, orbit, shoulderOffsetY])

  useFrame((_threeState, deltaSeconds) => {
    const activeEntity = entityRef.current
    const current = stateRef.current
    if (!activeEntity || !current || !collider) return

    if (orbit) {
      cameraOffsetRef.current.subVectors(camera.position, lastTargetRef.current)
    }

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

    if (orbit) {
      orbit.enablePan = false
      const targetY = next.y + shoulderOffsetY
      orbit.target.set(next.x, targetY, next.z)
      lastTargetRef.current.set(next.x, targetY, next.z)
      camera.position.copy(orbit.target).add(cameraOffsetRef.current)
      orbit.update()
    }

    // Place active hotbar brick directly in front of character on E
    if (placeRequestedRef.current) {
      placeRequestedRef.current = false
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
      burstKind: 'blast' | 'cleave',
    ) => {
      const { destroyedIds } = computeDestructionWithCollapse(bricksRef.current, impact, blastRadius, enableCollapse)
      burstsRef.current.push({
        id: nextProjectileIdRef.current++,
        kind: burstKind,
        x: impact.x,
        y: impact.y,
        z: impact.z,
        radius: blastRadius,
        age: 0,
      })
      if (destroyedIds.size > 0) {
        const newDebris = spawnDebrisFromBricks(
          bricksRef.current,
          destroyedIds,
          impact,
          () => nextProjectileIdRef.current++,
          burstKind === 'blast' ? 48 : 18,
        )
        debrisRef.current = [...debrisRef.current.slice(-40), ...newDebris]
        onDestroyBricksRef.current?.(destroyedIds)
      }
    }

    // All-class F active skills
    let visualsDirty = false
    if (skillRequestedRef.current) {
      skillRequestedRef.current = false
      const now = performance.now() / 1000
      if (now - lastSkillTimeRef.current >= CATAPULT_COOLDOWN_SECONDS) {
        lastSkillTimeRef.current = now
        const horizLen = Math.hypot(forwardVec.x, forwardVec.z)
        const fx = horizLen > 1e-6 ? forwardVec.x / horizLen : Math.sin(next.rotationRadians)
        const fz = horizLen > 1e-6 ? forwardVec.z / horizLen : Math.cos(next.rotationRadians)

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
          burstsRef.current.push({
            id: nextProjectileIdRef.current++,
            kind: 'heal',
            x: next.x,
            y: next.y + 0.5,
            z: next.z,
            radius: 3.4,
            age: 0,
          })
          if (repaired !== false) playHealRepairSound()
          visualsDirty = true
        } else {
          // Knight melee cleave
          activeEntity.transform.rotationRadians = Math.atan2(fx, fz)
          stateRef.current = { ...next, rotationRadians: activeEntity.transform.rotationRadians }
          playSwordSwingSound()
          const impact: CatapultVec3 = {
            x: next.x + fx * KNIGHT_CLEAVE_RANGE,
            y: next.y + characterHeight * 0.55,
            z: next.z + fz * KNIGHT_CLEAVE_RANGE,
          }
          triggerImpactDestruction(impact, KNIGHT_CLEAVE_RADIUS, false, 'cleave')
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
            triggerImpactDestruction(impact, 1.15, false, 'cleave')
          }
        } else if (moved.age < 5) {
          surviving.push(moved)
        }
      }
      bouldersRef.current = surviving
      visualsDirty = true
    }

    // Step impact bursts
    if (burstsRef.current.length > 0) {
      burstsRef.current = burstsRef.current
        .map((burst) => ({ ...burst, age: burst.age + Math.min(deltaSeconds, 0.05) }))
        .filter((burst) => burst.age < 0.48)
      visualsDirty = true
    }

    // Step tumbling colored brick debris
    if (debrisRef.current.length > 0) {
      debrisRef.current = stepDebrisFragments(debrisRef.current, deltaSeconds)
      visualsDirty = true
    }

    if (visualsDirty) {
      setRenderBoulders([...bouldersRef.current])
      setRenderBursts([...burstsRef.current])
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
      || burstsRef.current.length > 0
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
      {renderBoulders.map((boulder) => (
        boulder.kind === 'arrow' ? (
          <mesh
            key={boulder.id}
            position={[boulder.x, boulder.y, boulder.z]}
            rotation={[Math.PI / 2, Math.atan2(boulder.vx, boulder.vz), 0]}
            raycast={() => null}
          >
            <cylinderGeometry args={[0.05, 0.05, 1.1, 8]} />
            <meshStandardMaterial color="#b45309" roughness={0.6} />
          </mesh>
        ) : (
          <mesh
            key={boulder.id}
            position={[boulder.x, boulder.y, boulder.z]}
            rotation={[boulder.age * 7, boulder.age * 5, 0]}
            castShadow
            raycast={() => null}
          >
            <dodecahedronGeometry args={[0.58, 1]} />
            <meshStandardMaterial color="#57534e" roughness={0.92} />
          </mesh>
        )
      ))}
      {renderBursts.map((burst) => {
        const t = Math.min(1, burst.age / 0.48)
        const scale = 0.55 + t * (burst.radius * 1.15)
        const color = burst.kind === 'heal'
          ? '#facc15'
          : burst.kind === 'cleave'
            ? '#38bdf8'
            : t < 0.35 ? '#fb923c' : '#cbd5e1'
        return (
          <mesh key={burst.id} position={[burst.x, burst.y, burst.z]} scale={[scale, scale, scale]} raycast={() => null}>
            <sphereGeometry args={[1, 14, 12]} />
            <meshBasicMaterial color={color} transparent opacity={(1 - t) * 0.5} depthWrite={false} />
          </mesh>
        )
      })}
      {renderDebris.map((fragment) => {
        const fade = fragment.age > 1.35 ? Math.max(0, 1 - (fragment.age - 1.35) / 0.55) : 1
        return (
          <mesh
            key={fragment.id}
            position={[fragment.x, fragment.y, fragment.z]}
            rotation={[fragment.rx, fragment.ry, fragment.rz]}
            scale={[fragment.sx, fragment.sy, fragment.sz]}
            raycast={() => null}
          >
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial
              color={fragment.color}
              roughness={0.5}
              transparent={fade < 1}
              opacity={fade}
            />
          </mesh>
        )
      })}
    </group>
  )
}

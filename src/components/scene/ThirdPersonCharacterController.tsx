import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { BufferAttribute, BufferGeometry, LineBasicMaterial, Line as ThreeLine, Vector3, type Mesh } from 'three'
import type { OrbitControls } from 'three-stdlib'
import { worldEntityDefinitionById } from '../../data/worldEntityDefinitions'
import {
  CATAPULT_BLAST_RADIUS,
  CATAPULT_COOLDOWN_SECONDS,
  computeCatapultLaunchVelocity,
  sampleCatapultTrajectory,
  stepCatapultBoulder,
  type ActiveBoulder,
  type CatapultVec3,
} from '../../lib/catapultBallistics'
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
  x: number
  y: number
  z: number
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
  onCatapultImpact,
  onExit,
}: {
  entity?: WorldEntity
  bricks: PlacedBrick[]
  selectedId?: string
  onDeleteSelected?: () => void
  onCatapultImpact?: (impact: CatapultVec3, blastRadius: number) => void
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
  const onExitRef = useRef(onExit)
  const selectedIdRef = useRef(selectedId)
  const onDeleteSelectedRef = useRef(onDeleteSelected)
  const onCatapultImpactRef = useRef(onCatapultImpact)
  onExitRef.current = onExit
  selectedIdRef.current = selectedId
  onDeleteSelectedRef.current = onDeleteSelected
  onCatapultImpactRef.current = onCatapultImpact
  entityRef.current = entity
  const forwardVec = useMemo(() => new Vector3(), [])
  const cameraOffsetRef = useRef(new Vector3())
  const lastTargetRef = useRef(new Vector3())

  // Catapult ballistics state
  const bouldersRef = useRef<ActiveBoulder[]>([])
  const burstsRef = useRef<ImpactBurst[]>([])
  const [renderBoulders, setRenderBoulders] = useState<ActiveBoulder[]>([])
  const [renderBursts, setRenderBursts] = useState<ImpactBurst[]>([])
  const nextProjectileIdRef = useRef(1)
  const lastFireTimeRef = useRef(0)
  const fireRequestedRef = useRef(false)
  const reticleRef = useRef<Mesh>(null)

  const entityId = entity?.id
  const isCatapult = entity?.definitionId === 'catapult'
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
      setRenderBoulders([])
      setRenderBursts([])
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
        onDeleteSelectedRef.current?.()
        return
      }
      if (isCatapult && event.code === 'KeyF') {
        event.preventDefault()
        fireRequestedRef.current = true
        invalidate()
        return
      }
      if (updateKey(event.code, true)) {
        event.preventDefault()
        invalidate()
      }
    }
    const onKeyUp = (event: KeyboardEvent) => {
      if (updateKey(event.code, false)) invalidate()
    }
    const onCustomFire = () => {
      if (!isCatapult) return
      fireRequestedRef.current = true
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
    window.addEventListener('brick-flow-catapult-fire', onCustomFire)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('brick-flow-catapult-fire', onCustomFire)
      onBlur()
      if (orbit) orbit.enablePan = prevEnablePan
      const currentEntity = entityRef.current
      if (currentEntity) currentEntity.behaviorState = 'idle'
    }
  }, [camera, entityId, initialCameraDistance, initialCameraHeight, invalidate, isCatapult, orbit, shoulderOffsetY])

  useFrame((_threeState, deltaSeconds) => {
    const activeEntity = entityRef.current
    const current = stateRef.current
    if (!activeEntity || !current || !collider) return

    // Always capture the current orbit offset relative to the character's last locked center
    // so any OrbitControls rotation/zoom pivots strictly around the character.
    if (orbit) {
      cameraOffsetRef.current.subVectors(camera.position, lastTargetRef.current)
    }

    camera.getWorldDirection(forwardVec)
    const keys = keysRef.current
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

    // Catapult aiming arc, firing, flying boulders, and impact bursts
    if (isCatapult) {
      const origin: CatapultVec3 = {
        x: next.x,
        y: next.y + characterHeight * 0.92,
        z: next.z,
      }
      const launchVel = computeCatapultLaunchVelocity({ x: forwardVec.x, y: forwardVec.y, z: forwardVec.z })

      // Update aiming arc in-place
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

      // Launch boulder when F is pressed (with cooldown)
      let visualsDirty = false
      if (fireRequestedRef.current) {
        fireRequestedRef.current = false
        const now = performance.now() / 1000
        if (now - lastFireTimeRef.current >= CATAPULT_COOLDOWN_SECONDS) {
          lastFireTimeRef.current = now
          // Face the launch direction
          activeEntity.transform.rotationRadians = Math.atan2(launchVel.x, launchVel.z)
          stateRef.current = { ...next, rotationRadians: activeEntity.transform.rotationRadians }
          bouldersRef.current.push({
            id: nextProjectileIdRef.current++,
            x: origin.x,
            y: origin.y,
            z: origin.z,
            vx: launchVel.x,
            vy: launchVel.y,
            vz: launchVel.z,
            age: 0,
          })
          visualsDirty = true
        }
      }

      // Step flying boulders
      if (bouldersRef.current.length > 0) {
        const surviving: ActiveBoulder[] = []
        for (const boulder of bouldersRef.current) {
          const { boulder: moved, impact } = stepCatapultBoulder(boulder, collider, deltaSeconds)
          if (impact) {
            burstsRef.current.push({ id: nextProjectileIdRef.current++, x: impact.x, y: impact.y, z: impact.z, age: 0 })
            onCatapultImpactRef.current?.(impact, CATAPULT_BLAST_RADIUS)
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
          .filter((burst) => burst.age < 0.45)
        visualsDirty = true
      }

      if (visualsDirty) {
        setRenderBoulders([...bouldersRef.current])
        setRenderBursts([...burstsRef.current])
      }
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
    ) {
      invalidate()
    }
  })

  if (!isCatapult) return null

  return (
    <group>
      <primitive object={aimingLine} />
      <mesh ref={reticleRef} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
        <ringGeometry args={[CATAPULT_BLAST_RADIUS * 0.72, CATAPULT_BLAST_RADIUS * 0.92, 28]} />
        <meshBasicMaterial color="#f59e0b" transparent opacity={0.55} depthWrite={false} />
      </mesh>
      {renderBoulders.map((boulder) => (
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
      ))}
      {renderBursts.map((burst) => {
        const t = Math.min(1, burst.age / 0.45)
        const scale = 0.6 + t * (CATAPULT_BLAST_RADIUS * 1.15)
        return (
          <mesh key={burst.id} position={[burst.x, burst.y, burst.z]} scale={[scale, scale, scale]} raycast={() => null}>
            <sphereGeometry args={[1, 14, 12]} />
            <meshBasicMaterial color={t < 0.35 ? '#fb923c' : '#cbd5e1'} transparent opacity={(1 - t) * 0.55} depthWrite={false} />
          </mesh>
        )
      })}
    </group>
  )
}

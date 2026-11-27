import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Vector3 } from 'three'
import type { OrbitControls } from 'three-stdlib'
import { worldEntityDefinitionById } from '../../data/worldEntityDefinitions'
import {
  createThirdPersonCollider,
  stepThirdPersonPhysics,
  type ThirdPersonState,
} from '../../lib/thirdPersonPhysics'
import type { PlacedBrick } from '../../types/bricks'
import type { WorldEntity } from '../../types/world'

const THIRD_PERSON_CAMERA_DISTANCE = 6.8
const THIRD_PERSON_CAMERA_HEIGHT = 2.6

const isEditableElement = (target: EventTarget | null) =>
  target instanceof HTMLElement
  && (target.isContentEditable || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')

export const ThirdPersonCharacterController = ({
  entity,
  bricks,
  selectedId,
  onDeleteSelected,
  onExit,
}: {
  entity?: WorldEntity
  bricks: PlacedBrick[]
  selectedId?: string
  onDeleteSelected?: () => void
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
  onExitRef.current = onExit
  selectedIdRef.current = selectedId
  onDeleteSelectedRef.current = onDeleteSelected
  entityRef.current = entity
  const forwardVec = useMemo(() => new Vector3(), [])
  const cameraOffsetRef = useRef(new Vector3())
  const lastTargetRef = useRef(new Vector3())

  const entityId = entity?.id
  const definition = entity ? worldEntityDefinitionById.get(entity.definitionId) : undefined
  const characterHeight = definition?.visual.heightStuds ?? 2.0
  const shoulderOffsetY = characterHeight * 0.78

  // Initialize state and snap camera into close-up 3rd-person view centered on the character
  useEffect(() => {
    const activeEntity = entityRef.current
    if (!entityId || !activeEntity) {
      stateRef.current = undefined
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
        backX * THIRD_PERSON_CAMERA_DISTANCE,
        THIRD_PERSON_CAMERA_HEIGHT,
        backZ * THIRD_PERSON_CAMERA_DISTANCE,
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
      if (updateKey(event.code, true)) {
        event.preventDefault()
        invalidate()
      }
    }
    const onKeyUp = (event: KeyboardEvent) => {
      if (updateKey(event.code, false)) invalidate()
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
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      onBlur()
      if (orbit) orbit.enablePan = prevEnablePan
      const currentEntity = entityRef.current
      if (currentEntity) currentEntity.behaviorState = 'idle'
    }
  }, [camera, entityId, invalidate, orbit, shoulderOffsetY])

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

    if (next.moving || !next.grounded || Math.abs(dx) > 1e-5 || Math.abs(dy) > 1e-5 || Math.abs(dz) > 1e-5 || keys.jump) {
      invalidate()
    }
  })

  return null
}

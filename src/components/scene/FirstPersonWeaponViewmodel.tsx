import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Group, Mesh, Object3D, PerspectiveCamera, Vector3 } from 'three'
import { createWorldEntityVisual, loadMinifigureMoulds } from '../../lib/worldEntityVisual'

const disableRaycastRecursive = (obj: Object3D) => {
  obj.traverse((child) => {
    child.userData.ignoreFirstPersonRaycast = true
    if (child instanceof Mesh) {
      child.raycast = () => null
      child.castShadow = false
      child.receiveShadow = false
    }
  })
}

const cloneEquipment = (entityVisual: Group, name: string, yaw = Math.PI) => {
  const equipment = entityVisual.getObjectByName(name)?.clone(true)
  if (!equipment) return undefined
  equipment.position.set(0, 0, 0)
  equipment.rotation.y = yaw
  disableRaycastRecursive(equipment)
  return equipment
}

export const FirstPersonWeaponViewmodel = ({
  roleId,
  factionId = 'blue',
  watching = false,
}: {
  roleId: string
  factionId?: string
  watching?: boolean
}) => {
  const rootRef = useRef<Group>(null)
  const rightMountRef = useRef<Group>(null)
  const leftMountRef = useRef<Group>(null)
  const prevCamPosRef = useRef<Vector3>()
  const walkPhaseRef = useRef(0)
  const swingProgressRef = useRef(1)
  const isBlockingRef = useRef(false)
  const blockBlendRef = useRef(0)
  const [mouldsReady, setMouldsReady] = useState(false)
  const { camera, invalidate } = useThree()

  useEffect(() => {
    let canceled = false
    void loadMinifigureMoulds().then(() => {
      if (!canceled) {
        setMouldsReady(true)
      }
    }).catch(() => { /* Keep empty if moulds fail to load. */ })
    return () => { canceled = true }
  }, [roleId])

  const { rightVisual, leftVisual } = useMemo(() => {
    if (!mouldsReady) return { rightVisual: undefined, leftVisual: undefined }
    const entityVisual = createWorldEntityVisual(roleId, factionId, false)

    return {
      rightVisual: roleId === 'catapult'
        ? cloneEquipment(entityVisual, 'crew-handle')
        : cloneEquipment(entityVisual, 'weapon', roleId === 'archer' ? Math.PI / 2 : Math.PI),
      leftVisual: cloneEquipment(entityVisual, 'shield'),
    }
  }, [factionId, mouldsReady, roleId])

  useEffect(() => {
    // Spectators only inherit the actor’s equipment and locomotion bob.
    if (watching) return
    const onSwing = () => {
      swingProgressRef.current = 0
      invalidate()
    }
    const onBlock = (event: Event) => {
      isBlockingRef.current = Boolean((event as CustomEvent<{ blocking?: boolean }>).detail?.blocking)
      invalidate()
    }
    window.addEventListener('brick-flow-fp-hand-action', onSwing)
    window.addEventListener('brick-flow-fp-shield-block', onBlock)
    return () => {
      window.removeEventListener('brick-flow-fp-hand-action', onSwing)
      window.removeEventListener('brick-flow-fp-shield-block', onBlock)
    }
  }, [invalidate, watching])

  const syncPose = useCallback((deltaSeconds: number) => {
    const root = rootRef.current
    const rightMount = rightMountRef.current
    if (!root || !rightMount) return

    root.position.copy(camera.position)
    root.quaternion.copy(camera.quaternion)

    const dt = Math.min(deltaSeconds, 0.05)
    let moveSpeed = 0
    if (prevCamPosRef.current) {
      const dx = camera.position.x - prevCamPosRef.current.x
      const dz = camera.position.z - prevCamPosRef.current.z
      moveSpeed = Math.hypot(dx, dz) / Math.max(dt, 1e-4)
      prevCamPosRef.current.copy(camera.position)
    } else {
      prevCamPosRef.current = camera.position.clone()
    }

    if (moveSpeed > 0.35) {
      walkPhaseRef.current += dt * Math.min(15, moveSpeed * 1.65)
    }
    const bobAmp = Math.min(1, moveSpeed / 6) * 0.011
    const bobX = Math.cos(walkPhaseRef.current) * bobAmp
    const bobY = Math.abs(Math.sin(walkPhaseRef.current)) * bobAmp

    let swingArc = 0
    if (swingProgressRef.current < 1) {
      swingProgressRef.current = Math.min(1, swingProgressRef.current + dt * 4.8)
      swingArc = Math.sin(swingProgressRef.current * Math.PI)
      invalidate()
    }

    // Camera-relative offsets keep equipment in the lower corners as the viewport changes.
    const viewHalfHeight = camera instanceof PerspectiveCamera ? Math.tan(camera.fov * Math.PI / 360) : 0.7
    const viewHalfWidth = viewHalfHeight * (camera instanceof PerspectiveCamera ? camera.aspect : 1)
    const sideOffset = (depth: number) => -depth * Math.max(0, Math.min(viewHalfWidth * 0.82, viewHalfWidth - 0.16))
    const bottomOffset = (depth: number, fraction: number) => depth * viewHalfHeight * fraction - bobY

    if (roleId === 'archer') {
      const depth = -0.76 + swingArc * 0.075
      rightMount.position.set(
        sideOffset(depth) + bobX + swingArc * 0.015,
        bottomOffset(depth, 0.76) + swingArc * 0.05,
        depth,
      )
      rightMount.rotation.set(0.08 + swingArc * 0.16, -0.18, 0.08 - swingArc * 0.06)
    } else if (roleId === 'priest' || roleId === 'mage') {
      const depth = -0.78 - swingArc * 0.04
      rightMount.position.set(
        sideOffset(depth) + bobX - swingArc * 0.025,
        bottomOffset(depth, 0.74) + swingArc * 0.1,
        depth,
      )
      rightMount.rotation.set(-0.18 - swingArc * 0.35, -0.2, 0.14)
    } else if (roleId === 'catapult') {
      const depth = -0.82 + swingArc * 0.05
      rightMount.position.set(
        sideOffset(depth) + bobX,
        bottomOffset(depth, 0.91) + swingArc * 0.08,
        depth,
      )
      rightMount.rotation.set(0.12 - swingArc * 0.65, -0.05, 0.015)
    } else {
      const depth = -0.76 - swingArc * 0.07
      rightMount.position.set(
        sideOffset(depth) + bobX - swingArc * 0.18,
        bottomOffset(depth, 0.91) + swingArc * 0.14,
        depth,
      )
      rightMount.rotation.set(-0.28 - swingArc * 0.72, -0.38 + swingArc * 0.95, 0.2 + swingArc * 0.55)
    }

    const leftMount = leftMountRef.current
    if (leftMount) {
      const targetBlock = isBlockingRef.current ? 1 : 0
      if (Math.abs(blockBlendRef.current - targetBlock) > 0.002) {
        blockBlendRef.current += (targetBlock - blockBlendRef.current) * Math.min(1, dt * 14)
        invalidate()
      }
      const b = blockBlendRef.current
      const depth = -0.8 + b * 0.08 + swingArc * 0.02
      leftMount.position.set(
        -sideOffset(depth) + b * 0.09 - bobX * (0.8 - b * 0.5) + swingArc * 0.03 * (1 - b),
        bottomOffset(depth, 0.87) + b * 0.18 + swingArc * 0.015 * (1 - b),
        depth,
      )
      leftMount.rotation.set(
        0.08 - b * 0.06,
        0.65 - b * 0.48 - swingArc * 0.12 * (1 - b),
        -0.06 + b * 0.04,
      )
    }
  }, [camera, invalidate, roleId])

  // On a paused, demand-rendered scene the loader can finish after the
  // last frame. Position the new mounts before publishing the next frame.
  useLayoutEffect(() => {
    if (!rightVisual) return
    syncPose(0)
    invalidate()
  }, [rightVisual, syncPose, invalidate])
  useFrame((_, deltaSeconds) => syncPose(deltaSeconds))

  if (!rightVisual) return null
  const scale = roleId === 'catapult' ? 0.24 : roleId === 'priest' || roleId === 'mage' ? 0.135 : 0.155

  return (
    <group ref={rootRef} name="first-person-weapon" renderOrder={42} userData={{ ignoreFirstPersonRaycast: true }}>
      <group ref={rightMountRef} position={[0.25, -0.14, -0.58]} scale={[scale, scale, scale]}>
        <primitive object={rightVisual} dispose={null} />
      </group>
      {leftVisual && (
        <group ref={leftMountRef} position={[-0.29, -0.16, -0.62]} scale={[scale, scale, scale]}>
          <primitive object={leftVisual} dispose={null} />
        </group>
      )}
    </group>
  )
}

import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Group, Mesh, Vector3 } from 'three'
import { createWorldEntityVisual, loadMinifigureMoulds } from '../../lib/worldEntityVisual'

const disableRaycastRecursive = (obj: Group) => {
  obj.traverse((child) => {
    child.userData.ignoreFirstPersonRaycast = true
    if (child instanceof Mesh) {
      child.raycast = () => null
      child.castShadow = false
      child.receiveShadow = false
    }
  })
}

/**
 * WYSIWYG first-person weapon viewmodel: directly reuses the exact LDraw arm,
 * hand (`3820`), weapon, and Knight crest shield from `createWorldEntityVisual`
 * so what you hold in first-person matches the 3D minifigure 1:1.
 */
export const FirstPersonWeaponViewmodel = ({
  roleId,
  factionId = 'blue',
}: {
  roleId: string
  factionId?: string
}) => {
  const rootRef = useRef<Group>(null)
  const rightHandRef = useRef<Group>(null)
  const leftHandRef = useRef<Group>(null)
  const prevCamPosRef = useRef<Vector3>()
  const walkPhaseRef = useRef(0)
  const swingProgressRef = useRef(1)
  const [mouldsReady, setMouldsReady] = useState(roleId === 'catapult')
  const { invalidate } = useThree()

  useEffect(() => {
    if (roleId === 'catapult') {
      setMouldsReady(true)
      return
    }
    let canceled = false
    void loadMinifigureMoulds().then(() => {
      if (!canceled) {
        setMouldsReady(true)
        invalidate()
      }
    }).catch(() => { /* Keep empty if moulds fail to load. */ })
    return () => { canceled = true }
  }, [invalidate, roleId])

  const { rightVisual, leftVisual } = useMemo(() => {
    if (!mouldsReady) return { rightVisual: undefined, leftVisual: undefined }
    const entityVisual = createWorldEntityVisual(roleId, factionId, false)

    if (roleId === 'catapult') {
      // Reuse the exact catapult throwing arm and stone meshes (last 2 children)
      const catapultArmGroup = new Group()
      const children = entityVisual.children.slice(-2)
      for (const child of children) {
        const cloned = child.clone(true)
        cloned.position.y -= 2.2
        cloned.position.z -= 0.4
        catapultArmGroup.add(cloned)
      }
      catapultArmGroup.rotation.y = Math.PI
      disableRaycastRecursive(catapultArmGroup)
      return { rightVisual: catapultArmGroup, leftVisual: undefined }
    }

    const rightArm = entityVisual.getObjectByName('right-arm') as Group | null
    const leftArm = roleId === 'knight' ? (entityVisual.getObjectByName('left-arm') as Group | null) : null

    let rightGroup: Group | undefined
    if (rightArm) {
      rightArm.removeFromParent()
      rightArm.position.set(0, 0, 0)
      rightArm.rotation.set(-0.28, 0, 0)
      const wrapper = new Group()
      // Rotate from entity +Z forward to camera -Z forward and shift hand/weapon to pivot
      rightArm.position.set(0, 1.12, -0.55)
      wrapper.rotation.y = Math.PI
      wrapper.add(rightArm)
      disableRaycastRecursive(wrapper)
      rightGroup = wrapper
    }

    let leftGroup: Group | undefined
    if (leftArm) {
      leftArm.removeFromParent()
      leftArm.position.set(0, 0, 0)
      leftArm.rotation.set(-0.32, 0, 0)
      const wrapper = new Group()
      leftArm.position.set(0, 1.05, -0.55)
      wrapper.rotation.y = Math.PI
      wrapper.add(leftArm)
      disableRaycastRecursive(wrapper)
      leftGroup = wrapper
    }

    return { rightVisual: rightGroup, leftVisual: leftGroup }
  }, [factionId, mouldsReady, roleId])

  useEffect(() => {
    const onSwing = () => {
      swingProgressRef.current = 0
      invalidate()
    }
    window.addEventListener('brick-flow-fp-hand-action', onSwing)
    return () => window.removeEventListener('brick-flow-fp-hand-action', onSwing)
  }, [invalidate])

  useFrame(({ camera }, deltaSeconds) => {
    const root = rootRef.current
    const rightHand = rightHandRef.current
    if (!root || !rightHand) return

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
      walkPhaseRef.current += dt * 9.5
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

    if (roleId === 'archer') {
      rightHand.position.set(
        0.25 + bobX + swingArc * 0.015,
        -0.15 - bobY + swingArc * 0.01,
        -0.62 + swingArc * 0.075,
      )
      rightHand.rotation.set(
        0.1 + swingArc * 0.16,
        -0.18,
        0.06 - swingArc * 0.06,
      )
    } else if (roleId === 'priest') {
      rightHand.position.set(
        0.26 + bobX - swingArc * 0.025,
        -0.17 - bobY + swingArc * 0.05,
        -0.64 - swingArc * 0.04,
      )
      rightHand.rotation.set(
        -0.12 - swingArc * 0.35,
        -0.22,
        0.1,
      )
    } else if (roleId === 'catapult') {
      rightHand.position.set(
        0.28 + bobX,
        -0.18 - bobY - swingArc * 0.02,
        -0.66 + swingArc * 0.05,
      )
      rightHand.rotation.set(
        0.12 - swingArc * 0.65,
        -0.32,
        0.06,
      )
    } else {
      // Knight right arm & sword
      rightHand.position.set(
        0.27 + bobX - swingArc * 0.18,
        -0.16 - bobY - swingArc * 0.03,
        -0.62 - swingArc * 0.07,
      )
      rightHand.rotation.set(
        -0.14 - swingArc * 0.72,
        -0.28 + swingArc * 0.95,
        0.14 + swingArc * 0.55,
      )
    }

    const leftHand = leftHandRef.current
    if (leftHand) {
      // Knight left arm & printed crest shield resting on bottom-left
      leftHand.position.set(
        -0.29 - bobX * 0.8 + swingArc * 0.03,
        -0.19 - bobY + swingArc * 0.015,
        -0.64 + swingArc * 0.02,
      )
      leftHand.rotation.set(
        0.08,
        0.48 - swingArc * 0.12,
        -0.08,
      )
    }
  })

  if (!rightVisual) return null
  const scale = roleId === 'catapult' ? 0.09 : roleId === 'priest' ? 0.135 : 0.155

  return (
    <group ref={rootRef} renderOrder={42} userData={{ ignoreFirstPersonRaycast: true }}>
      <group ref={rightHandRef} position={[0.27, -0.16, -0.62]} scale={[scale, scale, scale]}>
        <primitive object={rightVisual} dispose={null} />
      </group>
      {leftVisual && (
        <group ref={leftHandRef} position={[-0.29, -0.19, -0.64]} scale={[scale, scale, scale]}>
          <primitive object={leftVisual} dispose={null} />
        </group>
      )}
    </group>
  )
}

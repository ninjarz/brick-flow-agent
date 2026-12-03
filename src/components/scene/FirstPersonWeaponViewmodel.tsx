import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Group, Mesh, Vector3 } from 'three'
import { createWorldEntityVisual, loadMinifigureMoulds } from '../../lib/worldEntityVisual'

// Keep the weapon and shield near the edges of the wider combat view.
const handScreenSpread = 1.5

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
 * WYSIWYG first-person weapon viewmodel: extracts ONLY the weapon meshes
 * (and Knight shield, excluding arm & hand parts) directly from
 * `createWorldEntityVisual` so first-person weapons match the 3D characters 1:1.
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
  const isBlockingRef = useRef(false)
  const blockBlendRef = useRef(0)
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
      const catapultArmGroup = new Group()
      const arm = entityVisual.getObjectByName('throwing-arm')
      if (arm) {
        arm.position.set(0, 0, 0)
        catapultArmGroup.add(arm)
      }
      catapultArmGroup.rotation.y = Math.PI
      disableRaycastRecursive(catapultArmGroup)
      return { rightVisual: catapultArmGroup, leftVisual: undefined }
    }

    const rightArm = entityVisual.getObjectByName('right-arm') as Group | null
    const leftArm = roleId === 'knight' ? (entityVisual.getObjectByName('left-arm') as Group | null) : null

    // Extract the named 'weapon' and 'shield' groups directly from the merged arms
    let rightGroup: Group | undefined
    const weaponNode = rightArm?.getObjectByName('weapon')
    if (weaponNode) {
      const weaponOnly = new Group()
      const cloned = weaponNode.clone(true)
      cloned.position.set(0, roleId === 'priest' || roleId === 'mage' ? -0.45 : 0, 0)
      cloned.rotation.set(0, 0, 0)
      weaponOnly.add(cloned)
      // The world bow lies in the character's YZ plane. Turn it across
      // the camera so the bow limbs and bowstring are both visible.
      weaponOnly.rotation.y = roleId === 'archer' ? Math.PI / 2 : Math.PI
      disableRaycastRecursive(weaponOnly)
      rightGroup = weaponOnly
    }

    let leftGroup: Group | undefined
    const shieldNode = leftArm?.getObjectByName('shield')
    if (shieldNode) {
      const shieldOnly = new Group()
      for (const child of shieldNode.children) {
        const cloned = child.clone(true)
        cloned.position.x -= 0.12
        cloned.position.y += 0.85
        cloned.position.z -= 0.84
        shieldOnly.add(cloned)
      }
      shieldOnly.rotation.y = Math.PI
      disableRaycastRecursive(shieldOnly)
      leftGroup = shieldOnly
    }

    return { rightVisual: rightGroup, leftVisual: leftGroup }
  }, [factionId, mouldsReady, roleId])

  useEffect(() => {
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
        -0.12 - bobY + swingArc * 0.01,
        -0.58 + swingArc * 0.075,
      )
      rightHand.rotation.set(
        0.08 + swingArc * 0.16,
        -0.18,
        0.08 - swingArc * 0.06,
      )
    } else if (roleId === 'priest' || roleId === 'mage') {
      rightHand.position.set(
        0.25 + bobX - swingArc * 0.025,
        -0.14 - bobY + swingArc * 0.05,
        -0.6 - swingArc * 0.04,
      )
      rightHand.rotation.set(
        -0.18 - swingArc * 0.35,
        -0.2,
        0.14,
      )
    } else if (roleId === 'catapult') {
      rightHand.position.set(
        0.26 + bobX,
        -0.15 - bobY - swingArc * 0.02,
        -0.64 + swingArc * 0.05,
      )
      rightHand.rotation.set(
        0.12 - swingArc * 0.65,
        -0.32,
        0.06,
      )
    } else {
      // Knight broadsword held at a clean bottom-right ready angle
      rightHand.position.set(
        0.25 + bobX - swingArc * 0.18,
        -0.14 - bobY - swingArc * 0.03,
        -0.58 - swingArc * 0.07,
      )
      rightHand.rotation.set(
        -0.28 - swingArc * 0.72,
        -0.38 + swingArc * 0.95,
        0.2 + swingArc * 0.55,
      )
    }

    rightHand.position.x *= handScreenSpread
    rightHand.position.y = rightHand.position.y * handScreenSpread - 0.035
    rightHand.position.z -= 0.18
    if (roleId === 'archer') {
      rightHand.position.x += 0.10
      rightHand.position.y += 0.25
    }

    const leftHand = leftHandRef.current
    if (leftHand) {
      const targetBlock = isBlockingRef.current ? 1 : 0
      if (Math.abs(blockBlendRef.current - targetBlock) > 0.002) {
        blockBlendRef.current += (targetBlock - blockBlendRef.current) * Math.min(1, dt * 14)
        invalidate()
      }
      const b = blockBlendRef.current
      // Knight printed crest shield: rests at bottom-left, raises squarely in front when holding right-click to block
      leftHand.position.set(
        -0.29 + b * 0.16 - bobX * (0.8 - b * 0.5) + swingArc * 0.03 * (1 - b),
        -0.16 + b * 0.085 - bobY * (1 - b * 0.6) + swingArc * 0.015 * (1 - b),
        -0.62 + b * 0.08 + swingArc * 0.02,
      )
      leftHand.position.x *= handScreenSpread
      leftHand.position.y = leftHand.position.y * handScreenSpread - 0.035
      leftHand.position.z -= 0.18
      leftHand.rotation.set(
        0.08 - b * 0.06,
        0.65 - b * 0.48 - swingArc * 0.12 * (1 - b),
        -0.06 + b * 0.04,
      )
    }
  })

  if (!rightVisual) return null
  const scale = roleId === 'catapult' ? 0.09 : roleId === 'priest' || roleId === 'mage' ? 0.135 : 0.155

  return (
    <group ref={rootRef} name="first-person-weapon" renderOrder={42} userData={{ ignoreFirstPersonRaycast: true }}>
      <group ref={rightHandRef} position={[0.25, -0.14, -0.58]} scale={[scale, scale, scale]}>
        <primitive object={rightVisual} dispose={null} />
      </group>
      {leftVisual && (
        <group ref={leftHandRef} position={[-0.29, -0.16, -0.62]} scale={[scale, scale, scale]}>
          <primitive object={leftVisual} dispose={null} />
        </group>
      )}
    </group>
  )
}

import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { DoubleSide, type Group, type Mesh, Vector3 } from 'three'

/**
 * First-person bottom-right 3D weapon viewmodel for slot 0 (weapon mode):
 * - Knight: silver broadsword with golden crossguard & diagonal slash swing
 * - Archer: curved wooden recurve bow with emerald-fletched nocked arrow & recoil snap
 * - Priest: ivory-and-gold holy staff with glowing spinning crystal orb & cast lift
 * - Catapult: wooden siege release lever with amber counterweight & heavy kickback
 */
export const FirstPersonWeaponViewmodel = ({ roleId }: { roleId: string }) => {
  const rootRef = useRef<Group>(null)
  const handRef = useRef<Group>(null)
  const orbRef = useRef<Mesh>(null)
  const prevCamPosRef = useRef<Vector3>()
  const walkPhaseRef = useRef(0)
  const swingProgressRef = useRef(1)
  const { invalidate } = useThree()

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
    const hand = handRef.current
    if (!root || !hand) return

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
    const bobAmp = Math.min(1, moveSpeed / 6) * 0.02
    const bobX = Math.cos(walkPhaseRef.current) * bobAmp
    const bobY = Math.abs(Math.sin(walkPhaseRef.current)) * bobAmp

    let swingArc = 0
    if (swingProgressRef.current < 1) {
      swingProgressRef.current = Math.min(1, swingProgressRef.current + dt * 4.6)
      swingArc = Math.sin(swingProgressRef.current * Math.PI)
      invalidate()
    }

    if (orbRef.current) {
      orbRef.current.rotation.y += dt * 2.2
      orbRef.current.rotation.x += dt * 1.1
    }

    if (roleId === 'archer') {
      hand.position.set(
        0.38 + bobX + swingArc * 0.03,
        -0.25 - bobY + swingArc * 0.02,
        -0.78 + swingArc * 0.14,
      )
      hand.rotation.set(
        0.08 + swingArc * 0.18,
        -0.18,
        0.06 - swingArc * 0.08,
      )
    } else if (roleId === 'priest') {
      hand.position.set(
        0.42 + bobX - swingArc * 0.05,
        -0.34 - bobY + swingArc * 0.12,
        -0.82 - swingArc * 0.1,
      )
      hand.rotation.set(
        0.16 - swingArc * 0.36,
        -0.24,
        0.12,
      )
    } else if (roleId === 'catapult') {
      hand.position.set(
        0.44 + bobX,
        -0.34 - bobY - swingArc * 0.05,
        -0.82 + swingArc * 0.12,
      )
      hand.rotation.set(
        0.22 - swingArc * 0.65,
        -0.32,
        0.08,
      )
    } else {
      // Knight broadsword diagonal sweeping cleave
      hand.position.set(
        0.44 + bobX - swingArc * 0.28,
        -0.32 - bobY - swingArc * 0.08,
        -0.82 - swingArc * 0.16,
      )
      hand.rotation.set(
        0.22 - swingArc * 0.72,
        -0.35 + swingArc * 0.95,
        0.18 + swingArc * 0.62,
      )
    }
  })

  return (
    <group ref={rootRef} renderOrder={42} userData={{ ignoreFirstPersonRaycast: true }}>
      <group ref={handRef} position={[0.44, -0.32, -0.82]}>
        {roleId === 'archer' ? (
          <group>
            {/* Curved wooden recurve bow limbs */}
            <mesh position={[0, 0.14, 0]} rotation={[0, 0, -0.22]} raycast={() => null}>
              <cylinderGeometry args={[0.018, 0.022, 0.34, 8]} />
              <meshStandardMaterial color="#78350f" roughness={0.68} />
            </mesh>
            <mesh position={[0, -0.14, 0]} rotation={[0, 0, 0.22]} raycast={() => null}>
              <cylinderGeometry args={[0.022, 0.018, 0.34, 8]} />
              <meshStandardMaterial color="#78350f" roughness={0.68} />
            </mesh>
            {/* Leather grip */}
            <mesh raycast={() => null}>
              <cylinderGeometry args={[0.025, 0.025, 0.11, 8]} />
              <meshStandardMaterial color="#451a03" roughness={0.85} />
            </mesh>
            {/* Taut bowstring */}
            <mesh position={[0.04, 0, 0.04]} raycast={() => null}>
              <cylinderGeometry args={[0.004, 0.004, 0.56, 6]} />
              <meshBasicMaterial color="#e2e8f0" />
            </mesh>
            {/* Nocked emerald-fletched arrow */}
            <group position={[-0.02, 0.02, -0.06]} rotation={[Math.PI / 2, 0, 0]}>
              <mesh raycast={() => null}>
                <cylinderGeometry args={[0.009, 0.009, 0.48, 8]} />
                <meshStandardMaterial color="#92400e" roughness={0.65} />
              </mesh>
              <mesh position={[0, -0.26, 0]} rotation={[Math.PI, 0, 0]} raycast={() => null}>
                <coneGeometry args={[0.026, 0.07, 6]} />
                <meshStandardMaterial color="#e2e8f0" metalness={0.7} roughness={0.25} />
              </mesh>
              <mesh position={[0, 0.2, 0]} raycast={() => null}>
                <coneGeometry args={[0.032, 0.07, 4]} />
                <meshBasicMaterial color="#34d399" />
              </mesh>
            </group>
          </group>
        ) : roleId === 'priest' ? (
          <group>
            {/* Ivory & gold holy staff shaft */}
            <mesh position={[0, -0.04, 0]} raycast={() => null}>
              <cylinderGeometry args={[0.02, 0.024, 0.64, 10]} />
              <meshStandardMaterial color="#f1f5f9" roughness={0.35} metalness={0.12} />
            </mesh>
            {/* Golden collar & prongs */}
            <mesh position={[0, 0.28, 0]} raycast={() => null}>
              <torusGeometry args={[0.055, 0.012, 8, 20]} />
              <meshStandardMaterial color="#eab308" metalness={0.65} roughness={0.25} />
            </mesh>
            {/* Glowing spinning golden crystal orb */}
            <mesh ref={orbRef} position={[0, 0.35, 0]} raycast={() => null}>
              <octahedronGeometry args={[0.068, 0]} />
              <meshStandardMaterial color="#fef08a" emissive="#facc15" emissiveIntensity={1.1} roughness={0.18} />
            </mesh>
            <mesh position={[0, 0.35, 0]} raycast={() => null}>
              <sphereGeometry args={[0.095, 12, 10]} />
              <meshBasicMaterial color="#fde047" transparent opacity={0.26} depthWrite={false} />
            </mesh>
          </group>
        ) : roleId === 'catapult' ? (
          <group>
            {/* Wooden siege launch lever */}
            <mesh position={[0, 0.04, 0]} raycast={() => null}>
              <boxGeometry args={[0.06, 0.42, 0.06]} />
              <meshStandardMaterial color="#78350f" roughness={0.78} />
            </mesh>
            {/* Iron band & stone cup */}
            <mesh position={[0, 0.24, -0.04]} raycast={() => null}>
              <cylinderGeometry args={[0.075, 0.055, 0.07, 12]} />
              <meshStandardMaterial color="#475569" metalness={0.55} roughness={0.4} />
            </mesh>
            {/* Mini boulder seated in cup */}
            <mesh position={[0, 0.28, -0.04]} raycast={() => null}>
              <dodecahedronGeometry args={[0.06, 0]} />
              <meshStandardMaterial color="#57534e" roughness={0.92} />
            </mesh>
            <mesh position={[0, 0.28, -0.04]} raycast={() => null}>
              <ringGeometry args={[0.065, 0.088, 18]} />
              <meshBasicMaterial color="#fb923c" transparent opacity={0.6} side={DoubleSide} depthWrite={false} />
            </mesh>
          </group>
        ) : (
          <group>
            {/* Knight broadsword: leather grip + golden pommel + crossguard + metallic blade */}
            <mesh position={[0, -0.14, 0]} raycast={() => null}>
              <cylinderGeometry args={[0.02, 0.022, 0.16, 8]} />
              <meshStandardMaterial color="#451a03" roughness={0.85} />
            </mesh>
            <mesh position={[0, -0.23, 0]} raycast={() => null}>
              <sphereGeometry args={[0.032, 10, 8]} />
              <meshStandardMaterial color="#eab308" metalness={0.7} roughness={0.28} />
            </mesh>
            <mesh position={[0, -0.05, 0]} raycast={() => null}>
              <boxGeometry args={[0.18, 0.032, 0.04]} />
              <meshStandardMaterial color="#eab308" metalness={0.72} roughness={0.25} />
            </mesh>
            {/* Tapered silver blade */}
            <mesh position={[0, 0.2, 0]} raycast={() => null}>
              <boxGeometry args={[0.052, 0.46, 0.016]} />
              <meshStandardMaterial color="#e2e8f0" metalness={0.78} roughness={0.2} />
            </mesh>
            {/* Cyan energy edge highlight */}
            <mesh position={[0, 0.2, 0]} raycast={() => null}>
              <boxGeometry args={[0.06, 0.44, 0.008]} />
              <meshBasicMaterial color="#38bdf8" transparent opacity={0.28} depthWrite={false} />
            </mesh>
            {/* Blade tip */}
            <mesh position={[0, 0.46, 0]} scale={[1, 1, 0.35]} raycast={() => null}>
              <coneGeometry args={[0.036, 0.08, 4]} />
              <meshStandardMaterial color="#f1f5f9" metalness={0.8} roughness={0.18} />
            </mesh>
          </group>
        )}
      </group>
    </group>
  )
}

import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import {
  CatmullRomCurve3,
  DoubleSide,
  ExtrudeGeometry,
  Shape,
  TubeGeometry,
  Vector3,
  type Group,
  type Mesh,
} from 'three'

const createSculptedSwordBladeGeometry = () => {
  const shape = new Shape()
  shape.moveTo(-0.022, 0)
  shape.lineTo(0.022, 0)
  shape.lineTo(0.017, 0.205)
  shape.lineTo(0, 0.265)
  shape.lineTo(-0.017, 0.205)
  shape.closePath()
  const geo = new ExtrudeGeometry(shape, {
    depth: 0.008,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.004,
    bevelSegments: 2,
  })
  geo.translate(0, 0, -0.004)
  return geo
}

const createWingedCrossguardGeometry = () => {
  const shape = new Shape()
  shape.moveTo(-0.068, 0.012)
  shape.quadraticCurveTo(-0.032, -0.004, 0, -0.006)
  shape.quadraticCurveTo(0.032, -0.004, 0.068, 0.012)
  shape.lineTo(0.062, -0.012)
  shape.quadraticCurveTo(0.025, -0.022, 0, -0.024)
  shape.quadraticCurveTo(-0.025, -0.022, -0.062, -0.012)
  shape.closePath()
  const geo = new ExtrudeGeometry(shape, {
    depth: 0.018,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.003,
    bevelSegments: 2,
  })
  geo.translate(0, 0, -0.009)
  return geo
}

const createRecurveBowGeometry = () => {
  const curve = new CatmullRomCurve3([
    new Vector3(0.02, -0.18, 0.045),
    new Vector3(0.006, -0.12, -0.018),
    new Vector3(0, -0.05, -0.036),
    new Vector3(0, 0, -0.024),
    new Vector3(0, 0.05, -0.036),
    new Vector3(0.006, 0.12, -0.018),
    new Vector3(0.02, 0.18, 0.045),
  ])
  return new TubeGeometry(curve, 28, 0.0095, 8, false)
}

/**
 * First-person bottom-right 3D weapon viewmodel for slot 0 (weapon mode),
 * tuned for the editor's 42° FOV with sculpted silhouettes, LEGO-style hand grip,
 * and bright non-blackened materials that read clearly without an HDR envmap.
 */
export const FirstPersonWeaponViewmodel = ({ roleId }: { roleId: string }) => {
  const rootRef = useRef<Group>(null)
  const handRef = useRef<Group>(null)
  const orbRef = useRef<Mesh>(null)
  const haloRef = useRef<Mesh>(null)
  const prevCamPosRef = useRef<Vector3>()
  const walkPhaseRef = useRef(0)
  const swingProgressRef = useRef(1)
  const { invalidate } = useThree()

  const geometries = useMemo(() => ({
    swordBlade: createSculptedSwordBladeGeometry(),
    swordGuard: createWingedCrossguardGeometry(),
    bowLimbs: createRecurveBowGeometry(),
  }), [])

  useEffect(() => () => {
    geometries.swordBlade.dispose()
    geometries.swordGuard.dispose()
    geometries.bowLimbs.dispose()
  }, [geometries])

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
    const bobAmp = Math.min(1, moveSpeed / 6) * 0.011
    const bobX = Math.cos(walkPhaseRef.current) * bobAmp
    const bobY = Math.abs(Math.sin(walkPhaseRef.current)) * bobAmp

    let swingArc = 0
    if (swingProgressRef.current < 1) {
      swingProgressRef.current = Math.min(1, swingProgressRef.current + dt * 4.8)
      swingArc = Math.sin(swingProgressRef.current * Math.PI)
      invalidate()
    }

    if (orbRef.current) {
      orbRef.current.rotation.y += dt * 2.1
      orbRef.current.rotation.x += dt * 1.0
    }
    if (haloRef.current) {
      haloRef.current.rotation.z -= dt * 1.4
    }

    if (roleId === 'archer') {
      hand.position.set(
        0.24 + bobX + swingArc * 0.018,
        -0.115 - bobY + swingArc * 0.012,
        -0.58 + swingArc * 0.085,
      )
      hand.rotation.set(
        0.04 + swingArc * 0.14,
        -0.16,
        0.1 - swingArc * 0.06,
      )
    } else if (roleId === 'priest') {
      hand.position.set(
        0.245 + bobX - swingArc * 0.025,
        -0.145 - bobY + swingArc * 0.055,
        -0.58 - swingArc * 0.045,
      )
      hand.rotation.set(
        -0.12 - swingArc * 0.32,
        -0.24,
        0.16,
      )
    } else if (roleId === 'catapult') {
      hand.position.set(
        0.25 + bobX,
        -0.15 - bobY - swingArc * 0.028,
        -0.58 + swingArc * 0.06,
      )
      hand.rotation.set(
        0.14 - swingArc * 0.58,
        -0.34,
        0.08,
      )
    } else {
      // Knight broadsword held at a 3/4 heroic guard angle on the bottom-right
      hand.position.set(
        0.255 + bobX - swingArc * 0.19,
        -0.145 - bobY - swingArc * 0.035,
        -0.58 - swingArc * 0.075,
      )
      hand.rotation.set(
        -0.24 - swingArc * 0.65,
        -0.52 + swingArc * 1.05,
        0.26 + swingArc * 0.58,
      )
    }
  })

  return (
    <group ref={rootRef} renderOrder={42} userData={{ ignoreFirstPersonRaycast: true }}>
      <group ref={handRef} position={[0.255, -0.145, -0.58]}>
        {/* Stylized LEGO minifigure hand cuff gripping the weapon */}
        <group position={[0, -0.028, 0.008]} rotation={[0.15, 0.2, 0]}>
          <mesh raycast={() => null}>
            <torusGeometry args={[0.022, 0.0085, 8, 16, Math.PI * 1.45]} />
            <meshStandardMaterial color="#f5c994" roughness={0.42} metalness={0.04} />
          </mesh>
          <mesh position={[0.012, -0.032, 0.016]} rotation={[0.28, 0, -0.18]} raycast={() => null}>
            <cylinderGeometry args={[0.02, 0.023, 0.055, 10]} />
            <meshStandardMaterial
              color={roleId === 'priest' ? '#e7ddc1' : roleId === 'archer' ? '#345745' : roleId === 'catapult' ? '#78350f' : '#6b2330'}
              roughness={0.55}
            />
          </mesh>
        </group>

        {roleId === 'archer' ? (
          <group>
            {/* Sculpted walnut recurve bow limbs */}
            <mesh geometry={geometries.bowLimbs} raycast={() => null}>
              <meshStandardMaterial color="#92400e" roughness={0.52} metalness={0.08} />
            </mesh>
            {/* Leather riser wrap & golden limb tips */}
            <mesh position={[0, 0, -0.024]} raycast={() => null}>
              <cylinderGeometry args={[0.013, 0.013, 0.052, 10]} />
              <meshStandardMaterial color="#451a03" roughness={0.78} />
            </mesh>
            <mesh position={[0.02, 0.18, 0.045]} raycast={() => null}>
              <sphereGeometry args={[0.012, 8, 8]} />
              <meshStandardMaterial color="#fbbf24" roughness={0.3} metalness={0.25} />
            </mesh>
            <mesh position={[0.02, -0.18, 0.045]} raycast={() => null}>
              <sphereGeometry args={[0.012, 8, 8]} />
              <meshStandardMaterial color="#fbbf24" roughness={0.3} metalness={0.25} />
            </mesh>
            {/* Taut bowstring */}
            <mesh position={[0.02, 0, 0.045]} raycast={() => null}>
              <cylinderGeometry args={[0.0022, 0.0022, 0.36, 6]} />
              <meshBasicMaterial color="#f8fafc" />
            </mesh>
            {/* Nocked emerald-fletched arrow */}
            <group position={[-0.014, 0.014, -0.04]} rotation={[Math.PI / 2, 0, 0]}>
              <mesh raycast={() => null}>
                <cylinderGeometry args={[0.0048, 0.0048, 0.28, 8]} />
                <meshStandardMaterial color="#b45309" roughness={0.55} />
              </mesh>
              <mesh position={[0, -0.155, 0]} rotation={[Math.PI, 0, 0]} raycast={() => null}>
                <coneGeometry args={[0.015, 0.042, 4]} />
                <meshStandardMaterial color="#f1f5f9" roughness={0.24} metalness={0.25} />
              </mesh>
              <mesh position={[0, 0.115, 0]} raycast={() => null}>
                <boxGeometry args={[0.028, 0.042, 0.003]} />
                <meshStandardMaterial color="#10b981" emissive="#059669" emissiveIntensity={0.35} roughness={0.4} />
              </mesh>
              <mesh position={[0, 0.115, 0]} rotation={[0, Math.PI / 2, 0]} raycast={() => null}>
                <boxGeometry args={[0.028, 0.042, 0.003]} />
                <meshStandardMaterial color="#34d399" emissive="#059669" emissiveIntensity={0.35} roughness={0.4} />
              </mesh>
            </group>
          </group>
        ) : roleId === 'priest' ? (
          <group>
            {/* Carved ivory-and-oak holy staff */}
            <mesh position={[0, 0.04, 0]} raycast={() => null}>
              <cylinderGeometry args={[0.0105, 0.0125, 0.32, 12]} />
              <meshStandardMaterial color="#f5f0e1" roughness={0.36} metalness={0.08} />
            </mesh>
            {/* Golden neck rings */}
            <mesh position={[0, 0.165, 0]} raycast={() => null}>
              <cylinderGeometry args={[0.016, 0.013, 0.022, 12]} />
              <meshStandardMaterial color="#f59e0b" roughness={0.28} metalness={0.28} />
            </mesh>
            {/* Ornate crescent cradle */}
            <mesh position={[0, 0.215, 0]} rotation={[0, 0, Math.PI]} raycast={() => null}>
              <torusGeometry args={[0.036, 0.0075, 8, 22, Math.PI * 1.28]} />
              <meshStandardMaterial color="#fbbf24" emissive="#b45309" emissiveIntensity={0.22} roughness={0.26} metalness={0.28} />
            </mesh>
            {/* Floating golden halo ring */}
            <mesh ref={haloRef} position={[0, 0.22, 0]} rotation={[0.35, 0.2, 0]} raycast={() => null}>
              <torusGeometry args={[0.052, 0.003, 6, 28]} />
              <meshBasicMaterial color="#fde047" transparent opacity={0.78} />
            </mesh>
            {/* Glowing spinning crystal orb */}
            <mesh ref={orbRef} position={[0, 0.22, 0]} raycast={() => null}>
              <octahedronGeometry args={[0.028, 0]} />
              <meshStandardMaterial color="#fef9c3" emissive="#facc15" emissiveIntensity={1.25} roughness={0.16} />
            </mesh>
            <mesh position={[0, 0.22, 0]} raycast={() => null}>
              <sphereGeometry args={[0.044, 12, 10]} />
              <meshBasicMaterial color="#fde047" transparent opacity={0.24} depthWrite={false} />
            </mesh>
          </group>
        ) : roleId === 'catapult' ? (
          <group>
            {/* Timber & brass siege release lever */}
            <mesh position={[0, 0.055, 0]} raycast={() => null}>
              <boxGeometry args={[0.026, 0.22, 0.026]} />
              <meshStandardMaterial color="#92400e" roughness={0.65} />
            </mesh>
            {/* Brass reinforcement collars */}
            <mesh position={[0, 0.02, 0]} raycast={() => null}>
              <boxGeometry args={[0.032, 0.018, 0.032]} />
              <meshStandardMaterial color="#f59e0b" roughness={0.32} metalness={0.28} />
            </mesh>
            <mesh position={[0, 0.145, 0]} raycast={() => null}>
              <boxGeometry args={[0.034, 0.022, 0.034]} />
              <meshStandardMaterial color="#f59e0b" roughness={0.32} metalness={0.28} />
            </mesh>
            {/* Forged iron boulder cup */}
            <mesh position={[0, 0.175, -0.022]} raycast={() => null}>
              <cylinderGeometry args={[0.04, 0.028, 0.038, 12]} />
              <meshStandardMaterial color="#64748b" roughness={0.42} metalness={0.25} />
            </mesh>
            {/* Glowing mini siege stone */}
            <mesh position={[0, 0.198, -0.022]} raycast={() => null}>
              <dodecahedronGeometry args={[0.032, 0]} />
              <meshStandardMaterial color="#78716c" roughness={0.85} />
            </mesh>
            <mesh position={[0, 0.198, -0.022]} rotation={[Math.PI / 2, 0, 0]} raycast={() => null}>
              <ringGeometry args={[0.036, 0.048, 20]} />
              <meshBasicMaterial color="#fb923c" transparent opacity={0.72} side={DoubleSide} depthWrite={false} />
            </mesh>
          </group>
        ) : (
          <group>
            {/* Wrapped leather hilt */}
            <mesh position={[0, -0.042, 0]} raycast={() => null}>
              <cylinderGeometry args={[0.011, 0.0125, 0.072, 10]} />
              <meshStandardMaterial color="#5c2d16" roughness={0.76} />
            </mesh>
            {/* Golden pommel */}
            <mesh position={[0, -0.086, 0]} raycast={() => null}>
              <octahedronGeometry args={[0.018, 0]} />
              <meshStandardMaterial color="#fbbf24" emissive="#b45309" emissiveIntensity={0.2} roughness={0.26} metalness={0.28} />
            </mesh>
            {/* Sculpted winged golden crossguard */}
            <mesh geometry={geometries.swordGuard} position={[0, 0.002, 0]} raycast={() => null}>
              <meshStandardMaterial color="#fbbf24" emissive="#b45309" emissiveIntensity={0.18} roughness={0.26} metalness={0.28} />
            </mesh>
            {/* Sapphire crest jewel on crossguard */}
            <mesh position={[0, -0.008, 0.011]} raycast={() => null}>
              <octahedronGeometry args={[0.011, 0]} />
              <meshStandardMaterial color="#38bdf8" emissive="#0284c7" emissiveIntensity={0.85} roughness={0.15} />
            </mesh>
            {/* Beveled bright steel broadsword blade (low metalness so faces stay luminous) */}
            <mesh geometry={geometries.swordBlade} position={[0, 0.005, 0]} raycast={() => null}>
              <meshStandardMaterial color="#e2e8f0" emissive="#94a3b8" emissiveIntensity={0.14} roughness={0.24} metalness={0.22} />
            </mesh>
            {/* Center fuller ridge & faint azure arcane sheen */}
            <mesh position={[0, 0.105, 0]} raycast={() => null}>
              <boxGeometry args={[0.007, 0.165, 0.016]} />
              <meshStandardMaterial color="#bae6fd" emissive="#38bdf8" emissiveIntensity={0.45} roughness={0.2} />
            </mesh>
          </group>
        )}
      </group>
    </group>
  )
}

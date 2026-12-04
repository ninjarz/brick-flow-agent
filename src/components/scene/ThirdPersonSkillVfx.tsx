import { ImpactDust } from './ImpactDust'
import { useMemo } from 'react'
import { CylinderGeometry, DoubleSide, Quaternion, Vector3 } from 'three'
import type { ActiveBoulder, CatapultVec3, DebrisFragment } from '../../lib/catapultBallistics'
import { worldLightningEffectSeconds } from '../../lib/worldProjectiles'
import { DebrisBatch } from './DebrisBatch'

export type SkillVfxEvent = {
  id: number
  kind: 'blast' | 'collapse-dust' | 'cleave' | 'arrow-hit' | 'shield-block' | 'lightning' | 'heal' | 'ping-move' | 'ping-attack'
  x: number
  y: number
  z: number
  yaw: number
  pitch?: number
  radius: number
  age: number
  end?: CatapultVec3
}

const UP_AXIS = new Vector3(0, 1, 0)
const lightningSegmentGeometry = new CylinderGeometry(1, 1, 1, 5)
const tempDir = new Vector3()
const tempQuat = new Quaternion()

const getArrowQuaternion = (vx: number, vy: number, vz: number): [number, number, number, number] => {
  tempDir.set(vx, vy, vz)
  if (tempDir.lengthSq() < 1e-6) return [0, 0, 0, 1]
  tempDir.normalize()
  tempQuat.setFromUnitVectors(UP_AXIS, tempDir)
  return [tempQuat.x, tempQuat.y, tempQuat.z, tempQuat.w]
}

const SPARK_OFFSETS: [number, number, number][] = [
  [0.9, 0.2, 0.4],
  [-0.85, 0.5, 0.6],
  [0.5, 0.8, -0.8],
  [-0.6, 0.3, -0.75],
  [1.1, 0.65, -0.2],
  [-1.05, 0.75, 0.15],
  [0.15, 0.95, 0.95],
  [-0.2, 0.4, -1.05],
]

const LightningArc = ({ fx, end }: { fx: SkillVfxEvent; end: CatapultVec3 }) => {
  const source = new Vector3(fx.x, fx.y, fx.z)
  const target = new Vector3(end.x, end.y, end.z)
  const axis = target.clone().sub(source)
  const length = axis.length()
  if (length < 0.001 || fx.age < 0) return null
  axis.divideScalar(length)
  const across = axis.clone().cross(Math.abs(axis.y) > 0.9 ? new Vector3(1, 0, 0) : UP_AXIS).normalize()
  const upward = axis.clone().cross(across)
  const count = Math.min(12, Math.max(4, Math.ceil(length * 1.5)))
  const flicker = Math.floor(fx.age * 24)
  const opacity = Math.max(0, 1 - fx.age / worldLightningEffectSeconds)
  const points = Array.from({ length: count + 1 }, (_, index) => {
    const t = index / count
    const amplitude = Math.sin(Math.PI * t) * Math.min(0.28, length * 0.09)
    return source.clone().lerp(target, t)
      .addScaledVector(across, Math.sin(fx.id + index * 9.7 + flicker * 3.4) * amplitude)
      .addScaledVector(upward, Math.cos(fx.id + index * 6.3 + flicker * 2.2) * amplitude)
  })
  return (
    <group name="lightning-arc">
      {points.slice(1).map((point, index) => {
        const from = points[index]
        const midpoint = from.clone().lerp(point, 0.5)
        const direction = point.clone().sub(from)
        const segmentLength = direction.length()
        const rotation = new Quaternion().setFromUnitVectors(UP_AXIS, direction.normalize())
        return (
          <group key={index} position={midpoint} quaternion={rotation}>
            <mesh geometry={lightningSegmentGeometry} scale={[0.043, segmentLength + 0.025, 0.043]} raycast={() => null}>
              <meshBasicMaterial color="#eefcff" transparent opacity={opacity} depthWrite={false} />
            </mesh>
            <mesh geometry={lightningSegmentGeometry} scale={[0.105, segmentLength + 0.04, 0.105]} raycast={() => null}>
              <meshBasicMaterial color="#67b5ff" transparent opacity={opacity * 0.4} depthWrite={false} />
            </mesh>
          </group>
        )
      })}
      <mesh position={target} scale={0.16 + opacity * 0.1} raycast={() => null}>
        <octahedronGeometry args={[1, 0]} />
        <meshBasicMaterial color="#bcecff" transparent opacity={opacity * 0.75} depthWrite={false} />
      </mesh>
    </group>
  )
}

export const ThirdPersonSkillVfx = ({
  projectiles,
  effects,
  debris,
}: {
  projectiles: ActiveBoulder[]
  effects: SkillVfxEvent[]
  debris: DebrisFragment[]
}) => {
  const trailSteps = useMemo(() => [0.025, 0.055, 0.09, 0.13], [])

  return (
    <group>
      {/* Projectiles with velocity-aligned arrows and smoky boulder wakes */}
      {projectiles.map((proj) => {
        if (proj.kind === 'arrow') {
          const quat = getArrowQuaternion(proj.vx, proj.vy, proj.vz)
          return (
            <group key={proj.id}>
              <group position={[proj.x, proj.y, proj.z]} quaternion={quat}>
                {/* Wooden arrow shaft */}
                <mesh raycast={() => null}>
                  <cylinderGeometry args={[0.032, 0.032, 1.15, 8]} />
                  <meshStandardMaterial color="#92400e" roughness={0.65} />
                </mesh>
                {/* Metallic arrowhead */}
                <mesh position={[0, 0.64, 0]} raycast={() => null}>
                  <coneGeometry args={[0.085, 0.24, 6]} />
                  <meshStandardMaterial color="#e2e8f0" metalness={0.6} roughness={0.25} />
                </mesh>
                {/* Glowing emerald fletching */}
                <mesh position={[0, -0.46, 0]} raycast={() => null}>
                  <coneGeometry args={[0.12, 0.26, 4]} />
                  <meshBasicMaterial color="#34d399" transparent opacity={0.9} />
                </mesh>
              </group>
              {/* Emerald wind trail behind arrow */}
              {trailSteps.map((dt, idx) => (
                <mesh
                  key={idx}
                  position={[proj.x - proj.vx * dt, proj.y - proj.vy * dt, proj.z - proj.vz * dt]}
                  raycast={() => null}
                >
                  <sphereGeometry args={[0.09 - idx * 0.016, 8, 6]} />
                  <meshBasicMaterial color="#6ee7b7" transparent opacity={0.55 - idx * 0.12} depthWrite={false} />
                </mesh>
              ))}
            </group>
          )
        }

        // Catapult spinning boulder with fiery/smoky wake
        return (
          <group key={proj.id}>
            <mesh
              position={[proj.x, proj.y, proj.z]}
              rotation={[proj.age * 7, proj.age * 5, proj.age * 3]}
              castShadow
              raycast={() => null}
            >
              <dodecahedronGeometry args={[0.62, 1]} />
              <meshStandardMaterial color="#57534e" roughness={0.9} metalness={0.05} />
            </mesh>
            {trailSteps.map((dt, idx) => (
              <mesh
                key={idx}
                position={[
                  proj.x - proj.vx * dt,
                  proj.y - proj.vy * dt + dt * dt * 12,
                  proj.z - proj.vz * dt,
                ]}
                raycast={() => null}
              >
                <sphereGeometry args={[0.42 - idx * 0.07, 8, 6]} />
                <meshBasicMaterial
                  color={idx === 0 ? '#fb923c' : '#94a3b8'}
                  transparent
                  opacity={0.42 - idx * 0.09}
                  depthWrite={false}
                />
              </mesh>
            ))}
          </group>
        )
      })}

      {/* Multi-layered class skill impact effects */}
      {effects.map((fx) => {
        if (fx.kind === 'cleave') {
          // Knight sweeping crescent sword slash arc tilted along 3D look pitch + flying cyan sparks
          const duration = 0.34
          const t = Math.min(1, fx.age / duration)
          const sweepOffset = -0.95 + t * 1.9
          const alpha = Math.pow(1 - t, 1.3)
          return (
            <group key={fx.id} position={[fx.x, fx.y, fx.z]} rotation={[0, fx.yaw, 0]}>
              <group rotation={[-(fx.pitch ?? 0), 0, 0]}>
                <group rotation={[0, sweepOffset, 0]}>
                  <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
                    <ringGeometry args={[1.05, 2.35, 24, 1, -Math.PI * 0.44, Math.PI * 0.88]} />
                    <meshBasicMaterial color="#38bdf8" transparent opacity={alpha * 0.82} side={DoubleSide} depthWrite={false} />
                  </mesh>
                  <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.04, 0]} raycast={() => null}>
                    <ringGeometry args={[1.55, 2.15, 24, 1, -Math.PI * 0.36, Math.PI * 0.72]} />
                    <meshBasicMaterial color="#f0f9ff" transparent opacity={alpha * 0.95} side={DoubleSide} depthWrite={false} />
                  </mesh>
                </group>
                {SPARK_OFFSETS.slice(0, 6).map(([sx, sy, sz], idx) => (
                  <mesh
                    key={idx}
                    position={[sx * (0.6 + t * 1.7), sy * (0.4 + t * 1.1), Math.abs(sz) * (0.6 + t * 1.7)]}
                    scale={[0.14 * (1 - t), 0.14 * (1 - t), 0.14 * (1 - t)]}
                    raycast={() => null}
                  >
                    <octahedronGeometry args={[1, 0]} />
                    <meshBasicMaterial color="#bae6fd" transparent opacity={alpha} depthWrite={false} />
                  </mesh>
                ))}
              </group>
            </group>
          )
        }

        if (fx.kind === 'heal') {
          // Priest golden light pillar + expanding rune ring + rising light motes
          const duration = 0.85
          const t = Math.min(1, fx.age / duration)
          const fade = Math.sin(Math.min(1, t) * Math.PI)
          const ringScale = 0.5 + t * fx.radius
          return (
            <group key={fx.id} position={[fx.x, fx.y, fx.z]}>
              {/* Vertical translucent golden light pillar */}
              <mesh position={[0, 2.6, 0]} scale={[1.15 - t * 0.35, 1, 1.15 - t * 0.35]} raycast={() => null}>
                <cylinderGeometry args={[1.25, 1.45, 5.2, 20, 1, true]} />
                <meshBasicMaterial color="#fde047" transparent opacity={fade * 0.32} side={DoubleSide} depthWrite={false} />
              </mesh>
              {/* Expanding ground halo ring */}
              <mesh rotation={[-Math.PI / 2, 0, t * 2]} position={[0, 0.12, 0]} scale={[ringScale, ringScale, 1]} raycast={() => null}>
                <ringGeometry args={[0.78, 1.0, 32]} />
                <meshBasicMaterial color="#facc15" transparent opacity={(1 - t) * 0.88} side={DoubleSide} depthWrite={false} />
              </mesh>
              {/* Rising golden motes */}
              {SPARK_OFFSETS.map(([sx, sy, sz], idx) => (
                <mesh
                  key={idx}
                  position={[sx * (0.8 + t * 1.2), 0.3 + sy * 1.5 + t * 3.8, sz * (0.8 + t * 1.2)]}
                  scale={[0.15 * (1 - t * 0.5), 0.15 * (1 - t * 0.5), 0.15 * (1 - t * 0.5)]}
                  raycast={() => null}
                >
                  <octahedronGeometry args={[1, 0]} />
                  <meshBasicMaterial color="#fef08a" transparent opacity={(1 - t) * 0.95} depthWrite={false} />
                </mesh>
              ))}
            </group>
          )
        }

        if (fx.kind === 'lightning' && fx.end) return <LightningArc key={fx.id} fx={fx} end={fx.end} />

        if (fx.kind === 'shield-block') {
          if (fx.age < 0 || fx.age >= 0.2) return null
          const t = fx.age / 0.2
          const alpha = (1 - t) * (1 - t)
          const ringScale = 0.18 + t * 0.46
          return (
            <group key={fx.id} position={[fx.x, fx.y, fx.z]} rotation={[0, fx.yaw, 0]}>
              <mesh scale={[ringScale, ringScale, 1]} raycast={() => null}>
                <ringGeometry args={[0.62, 0.86, 18]} />
                <meshBasicMaterial color="#fef08a" transparent opacity={alpha * 0.65} side={DoubleSide} depthWrite={false} />
              </mesh>
              {SPARK_OFFSETS.slice(0, 4).map(([sx, sy, sz], idx) => (
                <mesh
                  key={idx}
                  position={[sx * t * 0.72, sy * t * 0.65, Math.abs(sz) * t * 0.55]}
                  scale={[0.075 * alpha, 0.075 * alpha, 0.075 * alpha]}
                  raycast={() => null}
                >
                  <octahedronGeometry args={[1, 0]} />
                  <meshBasicMaterial color={idx % 2 === 0 ? '#fef08a' : '#bae6fd'} transparent opacity={alpha * 0.85} depthWrite={false} />
                </mesh>
              ))}
            </group>
          )
        }

        if (fx.kind === 'arrow-hit') {
          const t = Math.min(1, fx.age / 0.36)
          const alpha = 1 - t
          const scale = 0.35 + t * 1.4
          return (
            <group key={fx.id} position={[fx.x, fx.y, fx.z]}>
              <mesh rotation={[-Math.PI / 2, 0, 0]} scale={[scale, scale, 1]} raycast={() => null}>
                <ringGeometry args={[.6, .95, 20]} />
                <meshBasicMaterial color="#34d399" transparent opacity={alpha * 0.85} side={DoubleSide} depthWrite={false} />
              </mesh>
              {SPARK_OFFSETS.slice(0, 5).map(([sx, sy, sz], idx) => (
                <mesh
                  key={idx}
                  position={[sx * t * 1.5, sy * t * 1.4, sz * t * 1.5]}
                  scale={[0.11 * alpha, 0.11 * alpha, 0.11 * alpha]}
                  raycast={() => null}
                >
                  <octahedronGeometry args={[1, 0]} />
                  <meshBasicMaterial color="#a7f3d0" transparent opacity={alpha} depthWrite={false} />
                </mesh>
              ))}
            </group>
          )
        }

        if (fx.kind === 'ping-move' || fx.kind === 'ping-attack') {
          const duration = 3.2
          const t = Math.min(1, fx.age / duration)
          const alpha = t < 0.12 ? t / 0.12 : Math.max(0, 1 - (t - 0.12) / 0.88)
          const pulse = 1 + Math.sin(fx.age * 7) * 0.12
          const color = fx.kind === 'ping-attack' ? '#ef4444' : '#38bdf8'
          const accent = fx.kind === 'ping-attack' ? '#fecaca' : '#bae6fd'
          return (
            <group key={fx.id} position={[fx.x, fx.y, fx.z]}>
              {/* Vertical tactical light beam */}
              <mesh position={[0, 4.5, 0]} raycast={() => null}>
                <cylinderGeometry args={[0.14, 0.28, 9, 12, 1, true]} />
                <meshBasicMaterial color={color} transparent opacity={alpha * 0.42} side={DoubleSide} depthWrite={false} />
              </mesh>
              {/* Pulsing ground ring */}
              <mesh position={[0, 0.08, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={[pulse, pulse, 1]} raycast={() => null}>
                <ringGeometry args={[0.9, 1.32, 28]} />
                <meshBasicMaterial color={color} transparent opacity={alpha * 0.9} side={DoubleSide} depthWrite={false} />
              </mesh>
              {/* Floating diamond beacon */}
              <mesh position={[0, 3.2 + Math.sin(fx.age * 5) * 0.35, 0]} rotation={[0, fx.age * 2.4, 0]} raycast={() => null}>
                <octahedronGeometry args={[0.45, 0]} />
                <meshBasicMaterial color={accent} transparent opacity={alpha * 0.95} depthWrite={false} />
              </mesh>
            </group>
          )
        }

        if (fx.kind === 'collapse-dust') {
          return <ImpactDust key={fx.id} {...fx} progress={Math.min(1, fx.age / 1.45)} seed={fx.id} heated={false} />
        }

        // A fast flash and ring lead into the longer-lived dust plume.
        const duration = 0.68
        const t = Math.min(1, fx.age / duration)
        const flashAlpha = t < 0.25 ? 1 - t / 0.25 : 0
        const ringScale = 0.6 + t * (fx.radius * 1.35)
        return (
          <group key={fx.id} position={[fx.x, fx.y, fx.z]}>
            {flashAlpha > 0.01 && (
              <mesh scale={[0.9 + t * 4.5, 0.9 + t * 4.5, 0.9 + t * 4.5]} raycast={() => null}>
                <icosahedronGeometry args={[0.7, 1]} />
                <meshBasicMaterial color="#fef08a" transparent opacity={flashAlpha * 0.9} depthWrite={false} />
              </mesh>
            )}
            {/* Shockwave torus ring */}
            {t < 1 && <mesh rotation={[Math.PI / 2, 0, 0]} scale={[ringScale, ringScale, Math.max(0.2, 1 - t)]} raycast={() => null}>
              <torusGeometry args={[1, 0.11, 8, 28]} />
              <meshBasicMaterial color="#f97316" transparent opacity={(1 - t) * 0.85} depthWrite={false} />
            </mesh>}
            <ImpactDust x={0} y={0} z={0} progress={Math.min(1, fx.age / .95)} radius={fx.radius} seed={fx.id} heated />
          </group>
        )
      })}

      {/* Tumbling colored LEGO brick debris with grainy mist sublimation */}
      <DebrisBatch fragments={debris} />
    </group>
  )
}

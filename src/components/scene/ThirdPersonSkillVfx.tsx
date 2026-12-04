import { worldMasonryDustSeconds } from '../../lib/worldDestruction'
import { ImpactDust } from './ImpactDust'
import { DoubleSide } from 'three'
import type { ActiveBoulder, CatapultVec3, DebrisFragment } from '../../lib/catapultBallistics'
import { LightningBatch } from './LightningBatch'
import { ProjectileBatch } from './ProjectileBatch'
import { DebrisBatch } from './DebrisBatch'

export type SkillVfxEvent = {
  id: number
  kind: 'blast' | 'collapse-dust' | 'masonry-dust' | 'cleave' | 'arrow-hit' | 'shield-block' | 'lightning' | 'heal' | 'revive' | 'ping-move' | 'ping-attack'
  x: number
  y: number
  z: number
  yaw: number
  pitch?: number
  radius: number
  age: number
  end?: CatapultVec3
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

export const ThirdPersonSkillVfx = ({
  projectiles,
  effects,
  debris,
}: {
  projectiles: ActiveBoulder[]
  effects: SkillVfxEvent[]
  debris: DebrisFragment[]
}) => {
  return (
    <group>
      <LightningBatch effects={effects} />
      <ProjectileBatch projectiles={projectiles} />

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

        if (fx.kind === 'heal' || fx.kind === 'revive') {
          const revive = fx.kind === 'revive'
          const t = Math.min(1, fx.age / (revive ? 1.2 : .85))
          const fade = Math.sin(t * Math.PI)
          const ringScale = 0.5 + t * fx.radius
          return (
            <group key={fx.id} name={revive ? 'world-revive-light' : 'world-heal-light'} position={[fx.x, fx.y, fx.z]}>
              {revive && (
                <mesh position={[0, 2.9, 0]} scale={[1.15 - t * .35, 1, 1.15 - t * .35]} raycast={() => null}>
                  <cylinderGeometry args={[1.05, 1.45, 5.8, 16, 1, true]} />
                  <meshBasicMaterial color="#fde047" transparent opacity={fade * .42}
                    side={DoubleSide} depthWrite={false} />
                </mesh>
              )}
              <mesh rotation={[-Math.PI / 2, 0, t * 2]} position={[0, .12, 0]} scale={[ringScale, ringScale, 1]} raycast={() => null}>
                <ringGeometry args={[.78, 1, 32]} />
                <meshBasicMaterial color={revive ? '#facc15' : '#34d399'} transparent opacity={(1 - t) * .88}
                  side={DoubleSide} depthWrite={false} />
              </mesh>
              {SPARK_OFFSETS.slice(0, revive ? 8 : 4).map(([sx, sy, sz], idx) => (
                <mesh key={idx}
                  position={[sx * (.8 + t), .3 + sy * 1.5 + t * (revive ? 4.8 : 2.8), sz * (.8 + t)]}
                  scale={.16 * (1 - t * .5)} raycast={() => null}>
                  <octahedronGeometry args={[1, 0]} />
                  <meshBasicMaterial color={revive ? '#fef08a' : '#a7f3d0'}
                    transparent opacity={(1 - t) * .95} depthWrite={false} />
                </mesh>
              ))}
            </group>
          )
        }

        if (fx.kind === 'lightning') return null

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

        if (fx.kind === 'collapse-dust' || fx.kind === 'masonry-dust') {
          const masonry = fx.kind === 'masonry-dust'
          return <ImpactDust key={fx.id} {...fx} progress={Math.min(1, fx.age / (masonry ? worldMasonryDustSeconds : 1.45))}
            seed={fx.id} heated={false} masonry={masonry} />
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

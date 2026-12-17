import type { MutableRefObject } from 'react'
import { ImpactDustBatch } from './ImpactDust'
import { DoubleSide } from 'three'
import type { ActiveBoulder, CatapultVec3, DebrisFragment } from '../../lib/catapultBallistics'
import { LightningBatch } from './LightningBatch'
import { ProjectileBatch } from './ProjectileBatch'
import { CombatSparkBatch } from './CombatSparkBatch'
import { CombatRingBatch } from './CombatRingBatch'
import { DebrisBatch } from './DebrisBatch'
import type { MeleeStroke } from '../../lib/worldMeleePresentation'
import type { WorldMasonryDustShape } from '../../lib/worldDestruction'
import type { RangedSigil } from './rangedSigils'

export type SkillVfxEvent = {
  id: number
  sigil?: RangedSigil
  kind: 'ranged-windup' | 'ranged-impact' | 'blast' | 'fire-blast' | 'quake-slam' | 'necro-slash' | 'pike-thrust' | 'collapse-dust' | 'masonry-dust' | 'cleave' | 'arrow-hit' | 'shield-block' | 'lightning' | 'heal' | 'revive' | 'ping-move' | 'ping-attack'
  x: number
  y: number
  z: number
  yaw: number
  pitch?: number
  radius: number
  age: number
  color?: string
  accentColor?: string
  masonryShape?: WorldMasonryDustShape
  end?: CatapultVec3
  melee?: MeleeStroke
}

export const ThirdPersonSkillVfx = ({
  projectiles,
  effects,
  debris,
  projectilesRef,
  effectsRef,
  debrisRef,
}: {
  projectiles: ActiveBoulder[]
  effects: SkillVfxEvent[]
  debris: DebrisFragment[]
  projectilesRef?: MutableRefObject<ActiveBoulder[]>
  effectsRef?: MutableRefObject<SkillVfxEvent[]>
  debrisRef?: MutableRefObject<DebrisFragment[]>
}) => {
  return (
    <group>
      <LightningBatch effects={effects} effectsRef={effectsRef} />
      <ProjectileBatch projectiles={projectiles} projectilesRef={projectilesRef} effects={effects} effectsRef={effectsRef} />
      <CombatSparkBatch effects={effects} effectsRef={effectsRef} />
      <CombatRingBatch effects={effects} effectsRef={effectsRef} />
      <ImpactDustBatch effects={effects} effectsRef={effectsRef} />

      {/* Tactical command pings (player-placed only) */}
      {effects.map((fx) => {
        if (fx.kind !== 'ping-move' && fx.kind !== 'ping-attack') return null
        const duration = 3.2
        const t = Math.min(1, fx.age / duration)
        const alpha = t < 0.12 ? t / 0.12 : Math.max(0, 1 - (t - 0.12) / 0.88)
        const pulse = 1 + Math.sin(fx.age * 7) * 0.12
        const color = fx.kind === 'ping-attack' ? '#ef4444' : '#38bdf8'
        const accent = fx.kind === 'ping-attack' ? '#fecaca' : '#bae6fd'
        return (
          <group key={fx.id} position={[fx.x, fx.y, fx.z]}>
            <mesh position={[0, 4.5, 0]} raycast={() => null}>
              <cylinderGeometry args={[0.14, 0.28, 9, 12, 1, true]} />
              <meshBasicMaterial color={color} transparent opacity={alpha * 0.42} side={DoubleSide} depthWrite={false} />
            </mesh>
            <mesh position={[0, 0.08, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={[pulse, pulse, 1]} raycast={() => null}>
              <ringGeometry args={[0.9, 1.32, 28]} />
              <meshBasicMaterial color={color} transparent opacity={alpha * 0.9} side={DoubleSide} depthWrite={false} />
            </mesh>
            <mesh position={[0, 3.2 + Math.sin(fx.age * 5) * 0.35, 0]} rotation={[0, fx.age * 2.4, 0]} raycast={() => null}>
              <octahedronGeometry args={[0.45, 0]} />
              <meshBasicMaterial color={accent} transparent opacity={alpha * 0.95} depthWrite={false} />
            </mesh>
          </group>
        )
      })}

      {/* Tumbling colored LEGO brick debris with grainy mist sublimation */}
      <DebrisBatch fragments={debris} fragmentsRef={debrisRef} />
    </group>
  )
}

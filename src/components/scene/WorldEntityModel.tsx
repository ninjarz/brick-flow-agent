import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import type { Group } from 'three'
import { createWorldEntityVisual, loadMinifigureMoulds } from '../../lib/worldEntityVisual'
import type { WorldEntity } from '../../types/world'

export const WorldEntityModel = ({ entity, ghost, paused }: { entity: WorldEntity; ghost: boolean; paused: boolean }) => {
  const [ready, setReady] = useState(false)
  const { invalidate } = useThree()
  const time = useRef(0)
  useEffect(() => {
    if (entity.definitionId === 'catapult') return
    let canceled = false
    void loadMinifigureMoulds().then(() => {
      if (!canceled) { setReady(true); invalidate() }
    }).catch(() => { /* Keep the placement silhouette if local mould loading fails. */ })
    return () => { canceled = true }
  }, [invalidate, entity.definitionId])
  const model = useMemo(() => ready || entity.definitionId === 'catapult' ? createWorldEntityVisual(entity.definitionId, entity.factionId, ghost) : undefined, [ready, entity.definitionId, entity.factionId, ghost])
  const joints = useMemo(() => model ? ['left-leg', 'right-leg', 'left-arm', 'right-arm'].map(name => model.getObjectByName(name) as Group) : [], [model])
  useFrame((_state, delta) => {
    if (!model || entity.definitionId === 'catapult' || paused || ghost) return
    time.current += Math.min(delta, .05)
    const isTumbling = Boolean(entity.physics && (Math.abs(entity.physics.vy) > 1.5 || entity.physics.tumbleUntilSeconds))
    if (isTumbling && entity.health > 0) {
      // TABS-style airborne flail while blasted through the air
      const flail = Math.sin(time.current * 24) * 1.05
      joints[0].rotation.x = flail
      joints[1].rotation.x = -flail
      joints[2].rotation.x = -1.35 + flail * 0.5
      joints[3].rotation.x = -1.35 - flail * 0.5
      return
    }
    const walking = entity.health > 0 && entity.behaviorState === 'moving'
    const swing = walking ? Math.sin(time.current * 9) * .38 : 0
    joints[0].rotation.x = swing
    joints[1].rotation.x = -swing
    joints[2].rotation.x = entity.definitionId === 'knight' && entity.combat.isBlocking
      ? -.85 + Math.sin(time.current * 6) * .05
      : -swing * .65
    joints[3].rotation.x = swing * .65
    if (entity.health > 0 && (entity.behaviorState === 'attacking' || entity.behaviorState === 'reviving')) {
      if (entity.definitionId === 'archer') {
        // Arm raised to -0.65 cancels weapon mount +0.65 so the bow stands cleanly vertical toward the target
        joints[3].rotation.x = -.65 + Math.sin(time.current * 5) * .06
      } else if (entity.definitionId === 'priest') {
        // Arm raised to -0.58 holds the staff upright & slightly forward while casting
        joints[3].rotation.x = -.58 + Math.sin(time.current * 4.5) * .12
      } else {
        // Knight: clear wind-up -> fast forward downward slash toward opponent -> recovery
        const phase = (time.current * 1.9) % 1
        let slashAngle: number
        if (phase < 0.35) {
          const t = phase / 0.35
          slashAngle = -.32 - t * .68 // wind up to -1.00
        } else if (phase < 0.58) {
          const t = (phase - 0.35) / 0.23
          slashAngle = -1.0 + t * 1.36 // fast forward chop to +0.36
        } else {
          const t = (phase - 0.58) / 0.42
          slashAngle = .36 - t * .68 // recover smoothly to -0.32
        }
        joints[3].rotation.x = slashAngle
        // Hold shield arm defensively forward
        joints[2].rotation.x = -.42 + Math.sin(time.current * 3.8) * .06
      }
    }
  })
  if (model) return <primitive object={model} dispose={null} />
  return <group>
    <mesh position={[0, 2.7, 0]}><boxGeometry args={[1.9, 1.8, 1]} /><meshStandardMaterial color={ghost ? '#22d3ee' : '#64748b'} transparent={ghost} opacity={ghost ? .38 : 1} depthWrite={!ghost} /></mesh>
    <mesh position={[0, 4.1, 0]}><cylinderGeometry args={[.65, .65, 1.4, 16]} /><meshStandardMaterial color={ghost ? '#22d3ee' : '#ffcd42'} transparent={ghost} opacity={ghost ? .38 : 1} depthWrite={!ghost} /></mesh>
  </group>
}

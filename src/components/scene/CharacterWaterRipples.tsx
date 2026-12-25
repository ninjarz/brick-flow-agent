import { memo, useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { buildWaterSurfaceIndex, createWaterRippleController } from '../../lib/waterRipples'
import { playWaterStepSfx } from '../../lib/soundEffects'
import type { PlacedBrick } from '../../types/bricks'
import type { WorldEntity } from '../../types/world'
import type { LanternLightRigUniforms } from './useBrickLighting'

export const CharacterWaterRipples = memo(function CharacterWaterRipples({
  bricks,
  worldEntities,
  controlledEntityId,
  rig,
  sunlit,
}: {
  bricks: readonly PlacedBrick[]
  worldEntities?: readonly WorldEntity[]
  controlledEntityId?: string
  rig: LanternLightRigUniforms
  sunlit: boolean
}) {
  const invalidate = useThree(state => state.invalidate)
  const waterIndex = useMemo(() => (sunlit ? buildWaterSurfaceIndex(bricks) : undefined), [bricks, sunlit])
  const ripples = useMemo(createWaterRippleController, [])
  const lastStepByEntityRef = useRef(new Map<string, { x: number; z: number }>())
  const entitiesRef = useRef(worldEntities)
  entitiesRef.current = worldEntities

  useEffect(() => {
    const map = lastStepByEntityRef.current
    return () => {
      ripples.clear()
      map.clear()
      rig.uWaterRippleCount.value = 0
    }
  }, [ripples, rig])

  useFrame(({ camera }) => {
    if (!sunlit || !waterIndex || waterIndex.cellCount === 0) return
    const now = performance.now() * 0.001
    const entities = entitiesRef.current
    const prevSteps = lastStepByEntityRef.current

    if (entities && entities.length > 0) {
      for (let i = 0; i < entities.length; i += 1) {
        const entity = entities[i]
        if (entity.health <= 0) continue
        const { x, y, z } = entity.transform
        const waterY = waterIndex.getWaterY(x, z)
        if (waterY === undefined || y > waterY + 0.95) {
          prevSteps.delete(entity.id)
          continue
        }
        const prev = prevSteps.get(entity.id)
        if (!prev) {
          prevSteps.set(entity.id, { x, z })
          ripples.pushRipple(x, z, now, 0.78)
          const dx = camera.position.x - x
          const dz = camera.position.z - z
          if (entity.id === controlledEntityId || dx * dx + dz * dz < 48 * 48) {
            playWaterStepSfx(0.55)
          }
          continue
        }
        const dist = Math.hypot(x - prev.x, z - prev.z)
        if (dist >= 0.95) {
          prev.x = x
          prev.z = z
          ripples.pushRipple(x, z, now, Math.min(1.05, 0.68 + dist * 0.14))
          if (entity.id === controlledEntityId) {
            playWaterStepSfx(0.75)
          } else {
            const dx = camera.position.x - x
            const dz = camera.position.z - z
            if (dx * dx + dz * dz < 42 * 42) {
              playWaterStepSfx(0.42)
            }
          }
        }
      }
    }

    const active = ripples.syncUniforms(now, rig.uWaterRipples.value, rig.uWaterRippleCount)
    if (active && (typeof document === 'undefined' || !document.hidden)) {
      invalidate()
    }
  })

  return null
})

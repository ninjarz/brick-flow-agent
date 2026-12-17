import { useFrame, useThree } from '@react-three/fiber'
import { useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import type { Group, Vector3 } from 'three'
import type { PlacedBrick } from '../../types/bricks'
import type { WorldVoyage } from '../../types/world'
import { getWorldVoyageOffset } from '../../lib/worldVoyage'
import { BrickLighting, useBrickLighting } from './useBrickLighting'

/** One parent transform moves the hull, details, outlines and pick volumes.
 * The deck and its riders use the same easing (WorldEntityScene); direct
 * controls instead use the exact simulation position of the collider. */
export const VoyageGroup = ({ voyage, bricks, offset, snap, moveBounds, sunlit, projected, children }: {
  voyage: WorldVoyage
  bricks: PlacedBrick[]
  offset: Vector3
  snap: boolean
  moveBounds: (offset: Vector3) => void
  sunlit: boolean
  projected: boolean
  children: ReactNode
}) => {
  const group = useRef<Group>(null)
  const fresh = useRef(true)
  const invalidate = useThree(state => state.invalidate)
  const target = getWorldVoyageOffset(voyage)
  const manifest = useMemo(() => ({ brickIds: bricks.map(brick => brick.id) }), [bricks])
  const lighting = useBrickLighting(sunlit ? bricks : undefined, projected)
  // Paused seeks and the final landing have no continuous animation loop.
  useLayoutEffect(() => {
    if (snap || voyage.phase !== 'sailing') invalidate()
  }, [invalidate, snap, voyage.phase, target.x, target.z])
  useFrame((_, dt) => {
    if (!group.current) return
    if (fresh.current || snap || voyage.phase !== 'sailing') offset.copy(target)
    else offset.lerp(target, 1 - Math.exp(-Math.min(dt, .05) * 18))
    fresh.current = false
    group.current.position.copy(offset)
    moveBounds(offset)
    if (lighting) lighting.uniforms.uProbeOrigin.value.addVectors(lighting.localOrigin, offset)
  }, -4)
  return <group name="world-voyage" ref={group} userData={manifest}>
    <BrickLighting.Provider value={lighting}>{children}</BrickLighting.Provider>
  </group>
}

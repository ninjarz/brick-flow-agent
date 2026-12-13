import type { BrickBounds } from './ldrawBounds'
import { shadowBrickThreshold } from './scenePerformance'

// World-space sun: west/front, above the roof. Never rotate it with the camera.
export const sunDirection = { x: -1.12, y: 1, z: .62 } as const

export type SceneLightingLevel = 'off' | 'standard' | 'soft'

export const nextSceneLightingLevel = (level: SceneLightingLevel): SceneLightingLevel =>
  level === 'off' ? 'standard' : level === 'standard' ? 'soft' : 'off'

// Reuse the current light rig, projected mask and cached probes. Intensity
// controls never change the renderer's shadow tier or add passes.
export const softShadowStrength = .6

export const getLightMode = (enabled: boolean, mode: string, brickCount: number) => {
  if (!enabled || mode === 'voxel' || mode === 'xray') return 'studio'
  return brickCount < shadowBrickThreshold ? 'sun' : 'projected'
}

// Large actor-free editor models can soften baked probes without changing
// the smaller real-shadow scenes or the original story lighting.
export const usesSoftModelShadows = (mode: ReturnType<typeof getLightMode>, stageView: boolean, actorCount: number) =>
  mode === 'projected' && !stageView && actorCount === 0

// Recenter the haze on distant overviews; zooming out must not erase the map.
export const getHazeRange = (distance: number, span: number) => ({
  near: Math.max(3, distance - span * .22),
  far: Math.max(20, distance + span * 1.65),
})

/** Silhouette of the visible brick bounds projected along the sun onto y=0.
 * Using both elevations keeps openings open and upper levels offset. */
export const projectSunShadow = (b: BrickBounds) => {
  const dx = -sunDirection.x / sunDirection.y
  const dz = -sunDirection.z / sunDirection.y
  const low = Math.max(0, b.minY)
  const high = Math.max(low, b.maxY)
  return [
    [b.minX + low * dx, b.minZ + low * dz],
    [b.minX + low * dx, b.maxZ + low * dz],
    [b.maxX + low * dx, b.maxZ + low * dz],
    [b.maxX + high * dx, b.maxZ + high * dz],
    [b.maxX + high * dx, b.minZ + high * dz],
    [b.minX + high * dx, b.minZ + high * dz],
  ] as const
}

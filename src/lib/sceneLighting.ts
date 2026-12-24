import type { BrickBounds } from './ldrawBounds'
import { shadowBrickThreshold } from './scenePerformance'

// World-space sun: west/front, above the roof. Never rotate it with the camera.
export const sunDirection = { x: -1.12, y: 1, z: .62 } as const

export const sceneLightingLevels = ['off', 'standard', 'building'] as const
export type SceneLightingLevel = typeof sceneLightingLevels[number]

export const defaultSceneLightingLevel: SceneLightingLevel = 'building'
const sceneLightingStorageKey = 'brick-flow-agent:scene-lighting:v1'

export function readSceneLightingPreference(): SceneLightingLevel {
  try {
    const saved = window.localStorage.getItem(sceneLightingStorageKey)
    if (saved === 'off' || saved === 'standard' || saved === 'building') return saved
  } catch { /* Storage access is optional. */ }
  return defaultSceneLightingLevel
}

export function writeSceneLightingPreference(level: SceneLightingLevel) {
  try { window.localStorage.setItem(sceneLightingStorageKey, level) } catch { /* In-session changes still work. */ }
}

export const getLightMode = (enabled: boolean, mode: string, brickCount: number) => {
  if (!enabled || mode === 'voxel' || mode === 'xray') return 'studio'
  return brickCount < shadowBrickThreshold ? 'sun' : 'projected'
}

// Large actor-free editor models can soften baked probes without changing
// the smaller real-shadow scenes or the original story lighting.
export const usesSoftModelShadows = (mode: ReturnType<typeof getLightMode>, stageView: boolean, actorCount: number) =>
  mode === 'projected' && !stageView && actorCount === 0

/** A building pass replaces (never stacks with) the projected floor and
 * directional probes. Keep the same contact shading and warm light rig. */
export const getLightingPlan = (level: SceneLightingLevel, view: string, count: number, stage: boolean, actors: number) => {
  const standard = getLightMode(level !== 'off', view, count)
  const activeLightingLevel = standard === 'studio' ? 'off' : level
  return {
    activeLightingLevel,
    lightMode: activeLightingLevel === 'building' ? 'surface' : standard,
    softModelShadows: usesSoftModelShadows(standard, stage, actors),
  } as const
}

/** Frame all visible casters, not the editor's current camera selection or
 * the padded ground grid. A bounding sphere also covers narrow tall towers. */
export const fitBuildingShadow = <T>(bricks: readonly T[], boundsFor: (brick: T) => BrickBounds | undefined) => {
  let x0 = Infinity, y0 = 0, z0 = Infinity, x1 = -Infinity, y1 = 0, z1 = -Infinity
  for (const brick of bricks) {
    const box = boundsFor(brick)
    if (!box) continue
    x0 = Math.min(x0, box.minX); x1 = Math.max(x1, box.maxX)
    y0 = Math.min(y0, box.minY); y1 = Math.max(y1, box.maxY)
    z0 = Math.min(z0, box.minZ); z1 = Math.max(z1, box.maxZ)
  }
  if (x0 > x1) return
  return {
    centerX: (x0 + x1) / 2, centerY: (y0 + y1) / 2, centerZ: (z0 + z1) / 2,
    extent: Math.max(8, Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + 2),
  }
}

// Recenter the haze on distant overviews; zooming out must not erase the map,
// while close-up architectural inspection on wide corridor maps stays crisp.
export const getHazeRange = (distance: number, span: number) => ({
  near: Math.max(3, distance * .35, distance - span * .22),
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

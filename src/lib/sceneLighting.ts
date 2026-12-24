import type { BrickBounds } from './ldrawBounds'
import { shadowBrickThreshold } from './scenePerformance'

// World-space sun: west/front, above the roof. Never rotate it with the camera.
export const sunDirection = { x: -1.12, y: 1, z: .62 } as const

export const sceneLightingLevels = ['off', 'standard', 'building'] as const
export type SceneLightingLevel = typeof sceneLightingLevels[number]

export const sceneTimeOfDays = ['dawn', 'noon', 'dusk', 'night'] as const
export type SceneTimeOfDay = typeof sceneTimeOfDays[number]

export type SceneAtmospherePreset = {
  sunDirection: { readonly x: number; readonly y: number; readonly z: number }
  hemiSky: string
  hemiGround: string
  hemiIntensity: number
  fillColor: string
  fillIntensity: number
  sunColor: string
  sunIntensity: number
  skyHorizon: readonly [number, number, number]
  skyZenith: readonly [number, number, number]
  skyGround: readonly [number, number, number]
  sunGlowColor: readonly [number, number, number]
  fogColor: string
  lanternGlow: number
}

export const sceneAtmospherePresets: Record<SceneTimeOfDay, SceneAtmospherePreset> = {
  dawn: {
    sunDirection: { x: 1.35, y: 0.52, z: 0.72 },
    hemiSky: '#c7dff5',
    hemiGround: '#f6d4b8',
    hemiIntensity: 1.18,
    fillColor: '#a8cbe8',
    fillIntensity: 0.44,
    sunColor: '#ffcf9e',
    sunIntensity: 2.75,
    skyHorizon: [0.99, 0.84, 0.74],
    skyZenith: [0.42, 0.61, 0.84],
    skyGround: [0.68, 0.75, 0.80],
    sunGlowColor: [0.55, 0.32, 0.16],
    fogColor: '#dce0e6',
    lanternGlow: 0.22,
  },
  noon: {
    sunDirection,
    hemiSky: '#d3e4f8',
    hemiGround: '#ffd09f',
    hemiIntensity: 1.32,
    fillColor: '#bdd9f8',
    fillIntensity: 0.48,
    sunColor: '#ffd595',
    sunIntensity: 3.38,
    skyHorizon: [0.98, 0.87, 0.73],
    skyZenith: [0.40, 0.69, 0.89],
    skyGround: [0.66, 0.78, 0.81],
    sunGlowColor: [0.47, 0.28, 0.12],
    fogColor: '#d4e4ec',
    lanternGlow: 0,
  },
  dusk: {
    sunDirection: { x: -1.48, y: 0.38, z: 0.56 },
    hemiSky: '#9890be',
    hemiGround: '#e69b6c',
    hemiIntensity: 1.02,
    fillColor: '#8d9bd6',
    fillIntensity: 0.52,
    sunColor: '#ff9e58',
    sunIntensity: 3.10,
    skyHorizon: [0.98, 0.58, 0.38],
    skyZenith: [0.24, 0.30, 0.56],
    skyGround: [0.46, 0.43, 0.52],
    sunGlowColor: [0.76, 0.32, 0.10],
    fogColor: '#d2a89a',
    lanternGlow: 0.78,
  },
  night: {
    sunDirection: { x: 0.85, y: 1.05, z: -0.78 },
    hemiSky: '#3b5785',
    hemiGround: '#242b3c',
    hemiIntensity: 0.72,
    fillColor: '#698cc4',
    fillIntensity: 0.38,
    sunColor: '#a8c6f2',
    sunIntensity: 1.15,
    skyHorizon: [0.16, 0.24, 0.38],
    skyZenith: [0.05, 0.09, 0.18],
    skyGround: [0.11, 0.15, 0.22],
    sunGlowColor: [0.26, 0.34, 0.48],
    fogColor: '#1e2c42',
    lanternGlow: 1.55,
  },
}

export const defaultSceneTimeOfDay: SceneTimeOfDay = 'noon'
const sceneTimeOfDayStorageKey = 'brick-flow-agent:scene-time-of-day:v1'

export function readSceneTimeOfDayPreference(): SceneTimeOfDay {
  try {
    const saved = window.localStorage.getItem(sceneTimeOfDayStorageKey)
    if (saved === 'dawn' || saved === 'noon' || saved === 'dusk' || saved === 'night') return saved
  } catch { /* Storage access is optional. */ }
  return defaultSceneTimeOfDay
}

export function writeSceneTimeOfDayPreference(timeOfDay: SceneTimeOfDay) {
  try { window.localStorage.setItem(sceneTimeOfDayStorageKey, timeOfDay) } catch { /* In-session changes still work. */ }
}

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

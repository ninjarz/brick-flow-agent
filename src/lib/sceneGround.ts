import { Color, Vector3, Vector4, type CanvasTexture } from 'three'
import { sceneAtmospherePresets, type SceneTimeOfDay } from './sceneLighting'

export const sceneGroundModes = ['grid', 'studio', 'clay', 'meadow'] as const
export type SceneGroundMode = (typeof sceneGroundModes)[number]

export const sceneGroundMaterialIndex: Record<SceneGroundMode, number> = {
  grid: 0,
  studio: 1,
  clay: 2,
  meadow: 3,
}

export const MAX_MEADOW_ACTORS = 8

/** Share the optional ground shadow with the instanced vegetation. Only
 * meadow opts in; there is no extra render pass or texture. */
export type MeadowProjectedShade = {
  uMeadowShadeMap: { value: CanvasTexture | null }
  uMeadowShadeFrame: { value: Vector3 }
  uMeadowShadeActive: { value: number }
}

export type MeadowTimePalette = {
  sunTint: string
  ambientTint: string
  shadowTint: string
  horizonTint: string
  backlight: number
  windStrength: number
  groundBrightness: number
}

export const meadowTimeOfDayPalettes: Record<SceneTimeOfDay, MeadowTimePalette> = {
  dawn: {
    sunTint: '#ffd29e',
    ambientTint: '#7ca89a',
    shadowTint: '#2b4252',
    horizonTint: '#d6dce0',
    backlight: 0.56,
    windStrength: 0.80,
    groundBrightness: 0.86,
  },
  noon: {
    sunTint: '#fff0b8',
    ambientTint: '#84be7c',
    shadowTint: '#2d504b',
    horizonTint: '#b8d6df',
    backlight: 0.42,
    windStrength: 1.0,
    groundBrightness: 1.0,
  },
  dusk: {
    sunTint: '#ff9d52',
    ambientTint: '#686485',
    shadowTint: '#262d47',
    horizonTint: '#cfa498',
    backlight: 0.68,
    windStrength: 0.90,
    groundBrightness: 0.74,
  },
  night: {
    sunTint: '#5c84bc',
    ambientTint: '#1f364a',
    shadowTint: '#0e1928',
    horizonTint: '#1d2b42',
    backlight: 0.18,
    windStrength: 0.68,
    groundBrightness: 0.30,
  },
}

/** Shared GPU uniforms synchronizing traveling wind waves, time-of-day grading,
 * smooth focus fade-in/out, and cursor/character parting across SceneGround and SceneMeadow. */
export type MeadowEnvironmentUniforms = {
  uMeadowTime: { value: number }
  uMeadowWindStrength: { value: number }
  uMeadowSunDir: { value: Vector3 }
  uMeadowSunColor: { value: Color }
  uMeadowAmbientColor: { value: Color }
  uMeadowShadowTint: { value: Color }
  uMeadowHorizonColor: { value: Color }
  uMeadowBacklight: { value: number }
  uMeadowGroundBrightness: { value: number }
  /** (focusX, focusZ, nearFade 0..1, nearFadeOuterRadius) for zero-pop GPU grass fading. */
  uMeadowLiveFocus: { value: Vector4 }
  /** Tier 0 (ultra-dense close-up plush), Tier 1 (courtyard), Tier 2 (mid-far valley). */
  uClipTier0: { value: Vector4 }
  uClipTier1: { value: Vector4 }
  uClipTier2: { value: Vector4 }
  uMeadowCursor: { value: Vector4 }
  uMeadowActors: { value: Vector4[] }
  uMeadowActorCount: { value: number }
  /** Non-uniform pointer hover state written by SceneGround and smoothed by SceneMeadow. */
  cursorTarget: { x: number; y: number; z: number; active: boolean }
}

export function createMeadowEnvironmentUniforms(timeOfDay: SceneTimeOfDay = 'noon'): MeadowEnvironmentUniforms {
  const palette = meadowTimeOfDayPalettes[timeOfDay]
  const atmo = sceneAtmospherePresets[timeOfDay]
  const sunDir = new Vector3(atmo.sunDirection.x, atmo.sunDirection.y, atmo.sunDirection.z).normalize()
  return {
    uMeadowTime: { value: 0 },
    uMeadowWindStrength: { value: palette.windStrength },
    uMeadowSunDir: { value: sunDir },
    uMeadowSunColor: { value: new Color(palette.sunTint) },
    uMeadowAmbientColor: { value: new Color(palette.ambientTint) },
    uMeadowShadowTint: { value: new Color(palette.shadowTint) },
    uMeadowHorizonColor: { value: new Color(palette.horizonTint) },
    uMeadowBacklight: { value: palette.backlight },
    uMeadowGroundBrightness: { value: palette.groundBrightness },
    uMeadowLiveFocus: { value: new Vector4(0, 0, 0, 22) },
    uClipTier0: { value: new Vector4(0, 0, 34, 1) },
    uClipTier1: { value: new Vector4(0, 0, 118, 0) },
    uClipTier2: { value: new Vector4(0, 0, 255, 0) },
    uMeadowCursor: { value: new Vector4(0, 0, 0, 0) },
    uMeadowActors: { value: Array.from({ length: MAX_MEADOW_ACTORS }, () => new Vector4(0, 0, 0, 0)) },
    uMeadowActorCount: { value: 0 },
    cursorTarget: { x: 0, y: 0, z: 0, active: false },
  }
}

export function syncMeadowEnvironmentTimeOfDay(env: MeadowEnvironmentUniforms, timeOfDay: SceneTimeOfDay, sunlit: boolean) {
  const activeTime: SceneTimeOfDay = sunlit ? timeOfDay : 'noon'
  const palette = meadowTimeOfDayPalettes[activeTime]
  const atmo = sceneAtmospherePresets[activeTime]
  env.uMeadowSunDir.value.set(atmo.sunDirection.x, atmo.sunDirection.y, atmo.sunDirection.z).normalize()
  env.uMeadowSunColor.value.set(palette.sunTint)
  env.uMeadowAmbientColor.value.set(palette.ambientTint)
  env.uMeadowShadowTint.value.set(palette.shadowTint)
  env.uMeadowHorizonColor.value.set(palette.horizonTint)
  env.uMeadowBacklight.value = sunlit ? palette.backlight : 0.25
  env.uMeadowWindStrength.value = palette.windStrength
  env.uMeadowGroundBrightness.value = palette.groundBrightness
}

/** Shared diagonal rolling wind-wave field used by both turf sheen and 3D grass blades. */
export const MEADOW_WIND_GLSL = `
  vec2 meadowWindSample(vec2 worldXZ, float t) {
    float waveCoord = dot(worldXZ, vec2(0.145, 0.095));
    float crossWarp = sin(worldXZ.x * 0.045 - worldXZ.y * 0.075 + t * 0.38) * 1.45;
    float gust1 = sin(waveCoord - t * 2.15 + crossWarp);
    float gust2 = sin(dot(worldXZ, vec2(0.28, 0.17)) - t * 3.15 + crossWarp * 0.55);
    float surge = pow(clamp(0.5 + 0.5 * (gust1 * 0.68 + gust2 * 0.32), 0.0, 1.0), 1.65);
    float flutter = sin(t * 4.8 + worldXZ.x * 1.55 + worldXZ.y * 2.15) * 0.5 + 0.5;
    return vec2(surge, flutter);
  }
`

/** Integrate the visible stripe over its projected pixel instead of sampling
 * a point. Filter each axis independently so grazing one axis does not make
 * the other vanish. Fade periodic detail before it reaches two pixels/cell. */
export const groundGridCoverageGLSL = `
  float gridLine(vec2 coordinate, vec2 worldPerPixel, float spacing) {
    vec2 scaled = coordinate / spacing;
    vec2 footprint = max(worldPerPixel / spacing, vec2(0.0001));
    vec2 distanceToLine = abs(fract(scaled - .5) - .5);
    vec2 stripeHalfWidth = clamp(footprint * .44, vec2(.003), vec2(.16));
    vec2 low = max(distanceToLine - footprint * .5, -stripeHalfWidth);
    vec2 high = min(distanceToLine + footprint * .5, stripeHalfWidth);
    vec2 coverage = clamp((high - low) / footprint, 0., 1.);
    coverage *= 1. - smoothstep(vec2(.23), vec2(.5), footprint);
    return 1. - (1. - coverage.x) * (1. - coverage.y);
  }
`

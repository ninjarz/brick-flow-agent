import type { CanvasTexture, Vector3 } from 'three'

export const sceneGroundModes = ['grid', 'studio', 'clay', 'meadow'] as const
export type SceneGroundMode = (typeof sceneGroundModes)[number]

export const sceneGroundMaterialIndex: Record<SceneGroundMode, number> = {
  grid: 0,
  studio: 1,
  clay: 2,
  meadow: 3,
}

/** Share the optional ground shadow with the instanced vegetation. Only
 * meadow opts in; there is no extra render pass or texture. */
export type MeadowProjectedShade = {
  uMeadowShadeMap: { value: CanvasTexture | null }
  uMeadowShadeFrame: { value: Vector3 }
  uMeadowShadeActive: { value: number }
}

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

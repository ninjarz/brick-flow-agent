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

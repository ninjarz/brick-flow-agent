import type { BrickStructure, PlacedBrick } from '../types/bricks'

import { LEGACY_JOURNEY_WEST_ID, LONG_ROAD_ID } from '../data/worldScenarioIds'

function usesLandmarkDetail(scenarioId: string | null, visual: string | null) {
  return (scenarioId === LONG_ROAD_ID || scenarioId === LEGACY_JOURNEY_WEST_ID) && visual === 'landmark'
}

/**
 * Lighter linked previews never change saved graphics settings. Landmark
 * mode is opt-in on Long Road only, and independent of play / save state.
 */
export function getLinkedSceneVisuals(params: Pick<URLSearchParams, 'get'>, hasLinkedScene: boolean) {
  if (!hasLinkedScene) return
  const preset = { view: 'borderless', lighting: 'off', deferDetailed: true } as const
  if (params.get('visual') === 'lightweight') return preset
  if (usesLandmarkDetail(params.get('scenario'), params.get('visual'))) {
    return { ...preset, landmark: params.get('landmark') ?? 'overview' }
  }
}

/** Match the camera to the visible detail selection. Only the explicit Long Road
 * detail mode falls back to the panorama when a link lacks a usable stop. */
export function resolveLinkedSceneLandmark<T extends { canonicalId: string }>(
  scenarioId: string, visual: string | null, requested: string | null, visible: readonly T[],
): T | 'overview' | undefined {
  const match = requested && visible.find(stop => stop.canonicalId === requested)
  if (match) return match
  if (scenarioId === LONG_ROAD_ID && (requested === 'overview' || usesLandmarkDetail(scenarioId, visual))) return 'overview'
}

/** Pool every tour stop once, with the installed (not URL) IDs. The large
 * non-tour backdrop stays resident through switches and canceled uploads. */
export function getTourBrickIds(structures: readonly BrickStructure[] | undefined, guide: readonly { id: string }[]) {
  const stops = new Set(guide.map(stop => stop.id))
  return new Set(structures?.flatMap(group => stops.has(group.id) ? group.brickIds : []))
}

/** Only visible terrain goes in; neither hidden roofs nor removed pieces
 * can reappear via a stale structure. Reuse each piece and pose by identity. */
export function splitPreviewBricks(visible: PlacedBrick[], ids: ReadonlySet<string>) {
  const selected: PlacedBrick[] = [], rest: PlacedBrick[] = []
  for (const brick of visible) (ids.has(brick.id) ? selected : rest).push(brick)
  return { selected, rest }
}

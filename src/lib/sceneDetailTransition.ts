import type { PlacedBrick } from '../types/bricks'

export type SceneDetailSource = {
  sourceBricks: readonly PlacedBrick[]
  frameKey?: string
  tourIds?: ReadonlySet<string>
  landmarkIds?: readonly string[]
}

export const isSameSceneDetailSource = (current: SceneDetailSource, previous?: SceneDetailSource) =>
  previous?.sourceBricks === current.sourceBricks
  && previous.frameKey === current.frameKey
  && previous.tourIds === current.tourIds
  && (!current.tourIds || previous.landmarkIds === current.landmarkIds)

/** A visibility mask can remove hundreds of pieces without changing the map.
 * Base staging on the unfiltered plan plus the explicit map/tour destination. */
export function shouldStageSceneDetail(current: SceneDetailSource, previous: SceneDetailSource | undefined, visibleCount: number) {
  if (isSameSceneDetailSource(current, previous)) return false
  if (current.tourIds || previous?.tourIds) return true
  return visibleCount >= 800 && (
    previous?.frameKey !== current.frameKey || Math.abs(current.sourceBricks.length - (previous?.sourceBricks.length ?? 0)) > 128
  )
}

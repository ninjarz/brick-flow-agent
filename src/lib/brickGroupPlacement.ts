import { translateRigidBrickGroup } from './rigidBrickGroup'
import type { MoveDelta } from './keyboardMoveSession'
import {
  createBrickCollisionIndex,
  createPlanSpatialState,
  getBrickBounds,
  getBrickRawOverlapScore,
  getNearestHorizontalSearchOffsets,
  hasBrickCollision,
  isBrickAboveGround,
  isBrickSupported,
} from './planUtils'
import { getGuaranteedClearDropDistance } from './brickDropBroadPhase'
import { getStructuralCacheVersion } from './structuralGrid'
import { brickById } from '../data/basicBricks'
import { STUD_PITCH_WORLD, WORLD_SNAP_STEP_STUDS, getBrickWorldFrame, roundToGrid, translateBrickPose } from './brickUnits'
import { MATH_EPSILON } from './precision'
import type { PlacedBrick } from '../types/bricks'

export type StationaryPlanSpatialData = {
  excludedKey: string
  stationaryBricks: PlacedBrick[]
  spatialState: ReturnType<typeof createPlanSpatialState>
}

export const rotationRepositionSearchRadiusStuds = 5
const boundsTolerance = MATH_EPSILON

const liftBrickGroupAboveGround = (bricks: PlacedBrick[]) => {
  const minY = bricks.reduce((lowest, brick) => {
    const bounds = getBrickBounds(brick)
    return bounds ? Math.min(lowest, bounds.minY) : lowest
  }, Infinity)
  if (!Number.isFinite(minY) || minY >= -boundsTolerance) return bricks

  const liftSteps = Math.ceil(Math.max(0, -minY) / WORLD_SNAP_STEP_STUDS)
  const liftStuds = liftSteps * WORLD_SNAP_STEP_STUDS
  return bricks.map((brick) => ({
    ...brick,
    pose: translateBrickPose(brick.pose, { yStud: liftStuds }),
  }))
}

export const findNearestOpenBrickGroupAround = (
  rotatedBricks: PlacedBrick[],
  allBricks: PlacedBrick[],
  selectedIds: Set<string>,
  stationaryData?: StationaryPlanSpatialData,
  rigid = false,
) => {
  const stationaryBricks = stationaryData?.stationaryBricks ?? allBricks.filter((brick) => !selectedIds.has(brick.id))
  const stationaryCollisionIndex = stationaryData?.spatialState.collisionIndex ?? createBrickCollisionIndex(stationaryBricks)

  for (const offset of getNearestHorizontalSearchOffsets(rotationRepositionSearchRadiusStuds)) {
    const candidateBricks = liftBrickGroupAboveGround(rotatedBricks.map((brick) => ({
      ...brick,
      pose: { ...brick.pose, xStud: brick.pose.xStud + (offset.xStud ?? 0), zStud: brick.pose.zStud + (offset.zStud ?? 0) },
    })))

    if (candidateBricks.some((brick) => !isBrickAboveGround(brick))) continue
    if (candidateBricks.some((brick) => hasBrickCollision(brick, stationaryBricks, stationaryCollisionIndex))) continue

    if (!rigid) {
      const groupCollisionIndex = createBrickCollisionIndex(candidateBricks)
      if (candidateBricks.some((brick) => hasBrickCollision(brick, candidateBricks, groupCollisionIndex))) continue
    }
    return candidateBricks
  }

  return undefined
}

export type HorizontalDropPoint = {
  x: number
  z: number
  /** Height of the surface under the pointer, when the placement has a ray hit. */
  surfaceY?: number
}

export const getBrickGroupDragPointerOffset = (
  bricks: PlacedBrick[],
  anchorBrickId: string,
  point: HorizontalDropPoint,
) => {
  const anchor = bricks.find((brick) => brick.id === anchorBrickId) ?? bricks[0]
  const definition = anchor ? brickById.get(anchor.brickId) : undefined
  if (!anchor || !definition) return { x: 0, z: 0 }
  const frame = getBrickWorldFrame(definition, anchor.pose)
  return { x: frame.x - point.x, z: frame.z - point.z }
}

export const offsetBrickGroupDragPoint = (
  point: HorizontalDropPoint,
  offset?: HorizontalDropPoint,
) => ({
  x: point.x + (offset?.x ?? 0),
  z: point.z + (offset?.z ?? 0),
})

const translateBrickGroup = (
  bricks: PlacedBrick[],
  delta: { xStud?: number; yStud?: number; zStud?: number },
) => bricks.map((brick) => ({
  ...brick,
  pose: translateBrickPose(brick.pose, delta),
}))

const canPlaceDroppedGroup = (
  bricks: PlacedBrick[],
  stationaryBricks: PlacedBrick[],
  stationaryCollisionIndex: ReturnType<typeof createBrickCollisionIndex>,
  checkIndices?: number[],
  groupMinY?: number,
) => {
  if (groupMinY !== undefined && groupMinY < -boundsTolerance) return false
  if (checkIndices) {
    for (let i = 0; i < checkIndices.length; i++) {
      const brick = bricks[checkIndices[i]]
      if (getBrickRawOverlapScore(brick, stationaryBricks, stationaryCollisionIndex) > boundsTolerance) return false
    }
    return true
  }
  return bricks.every((brick) => (
    isBrickAboveGround(brick) &&
    getBrickRawOverlapScore(brick, stationaryBricks, stationaryCollisionIndex) <= boundsTolerance
  ))
}

/**
 * Aligns the anchor brick's horizontal centre to the pointer. A ray hit lets
 * the selection try the pointed surface and then higher supports. Without a
 * hit, the whole rigid selection descends from above.
 * The source array is never mutated, so callers can use the result as a ghost
 * preview and commit it only after explicit confirmation.
 */
const dropBrickGroupAtPointUncached = (
  bricks: PlacedBrick[],
  anchorBrickId: string,
  point: HorizontalDropPoint,
  stationaryData: Pick<StationaryPlanSpatialData, 'stationaryBricks' | 'spatialState'>,
) => {
  const anchor = bricks.find((brick) => brick.id === anchorBrickId) ?? bricks[0]
  const anchorDefinition = anchor ? brickById.get(anchor.brickId) : undefined
  if (!anchor || !anchorDefinition || bricks.length === 0) return undefined

  const anchorFrame = getBrickWorldFrame(anchorDefinition, anchor.pose)
  const horizontallyAligned = translateBrickGroup(bricks, {
    // Preserve any intentional sub-grid geometry inside the assembly, while
    // keeping repeated drag operations aligned with the whole-stud world grid.
    xStud: roundToGrid(point.x - anchorFrame.x, STUD_PITCH_WORLD),
    zStud: roundToGrid(point.z - anchorFrame.z, STUD_PITCH_WORLD),
  })
  const groupBounds = horizontallyAligned.map(getBrickBounds).filter((bounds) => Boolean(bounds))
  if (groupBounds.length !== horizontallyAligned.length) return undefined

  let groupMinY = Infinity, groupMinX = Infinity, groupMaxX = -Infinity, groupMinZ = Infinity, groupMaxZ = -Infinity
  for (let i = 0; i < groupBounds.length; i++) {
    const bounds = groupBounds[i]!
    if (bounds.minY < groupMinY) groupMinY = bounds.minY
    if (bounds.minX < groupMinX) groupMinX = bounds.minX
    if (bounds.maxX > groupMaxX) groupMaxX = bounds.maxX
    if (bounds.minZ < groupMinZ) groupMinZ = bounds.minZ
    if (bounds.maxZ > groupMaxZ) groupMaxZ = bounds.maxZ
  }
  const { stationaryBricks, spatialState: { collisionIndex } } = stationaryData
  const getHeightShift = (y: number) => {
    if (y === 0 && groupMinY > boundsTolerance && groupMinY < WORLD_SNAP_STEP_STUDS) return -groupMinY
    return Math.ceil((y - groupMinY - boundsTolerance) / WORLD_SNAP_STEP_STUDS) * WORLD_SNAP_STEP_STUDS
  }
  const placeAtHeight = (y: number) => translateBrickGroup(horizontallyAligned, { yStud: getHeightShift(y) })

  const supportHeights: number[] = []
  let stationaryMinX = Infinity, stationaryMaxX = -Infinity, stationaryMinZ = Infinity, stationaryMaxZ = -Infinity
  for (let i = 0; i < stationaryBricks.length; i++) {
    const bounds = getBrickBounds(stationaryBricks[i])
    if (!bounds) continue
    if (bounds.minX < groupMaxX - boundsTolerance && bounds.maxX > groupMinX + boundsTolerance
      && bounds.minZ < groupMaxZ - boundsTolerance && bounds.maxZ > groupMinZ + boundsTolerance) {
      supportHeights.push(bounds.maxY)
      if (bounds.minX < stationaryMinX) stationaryMinX = bounds.minX
      if (bounds.maxX > stationaryMaxX) stationaryMaxX = bounds.maxX
      if (bounds.minZ < stationaryMinZ) stationaryMinZ = bounds.minZ
      if (bounds.maxZ > stationaryMaxZ) stationaryMaxZ = bounds.maxZ
    }
  }

  // Only bricks whose XZ footprint overlaps the stationary bricks in this region
  // can possibly collide or rest on them. Sort lowest-first so collisions reject immediately.
  const overlapIndices: number[] = []
  if (supportHeights.length > 0) {
    for (let i = 0; i < groupBounds.length; i++) {
      const bounds = groupBounds[i]!
      if (bounds.minX < stationaryMaxX - boundsTolerance && bounds.maxX > stationaryMinX + boundsTolerance
        && bounds.minZ < stationaryMaxZ - boundsTolerance && bounds.maxZ > stationaryMinZ + boundsTolerance) {
        overlapIndices.push(i)
      }
    }
    overlapIndices.sort((a, b) => groupBounds[a]!.minY - groupBounds[b]!.minY)
  }

  // Fast path: dragging a large structure onto open ground with no stationary overlap.
  if (overlapIndices.length === 0) return placeAtHeight(0)

  const surfaceY = point.surfaceY
  if (surfaceY === 0) {
    const groundShift = getHeightShift(0)
    const ground = translateBrickGroup(horizontallyAligned, { yStud: groundShift })
    if (canPlaceDroppedGroup(ground, stationaryBricks, collisionIndex, overlapIndices, groupMinY + groundShift)) return ground
  }
  if (surfaceY !== undefined) {
    // Rendered studs extend above their bearing plane. Include that plane
    // when the pointer hits the top of a stud.
    const lowest = surfaceY - 0.2 - boundsTolerance
    const heights = [...new Set(supportHeights)].filter(y => y >= lowest).sort((a, b) => a - b)
    for (const y of heights) {
      const shift = getHeightShift(y)
      const atHeight = translateBrickGroup(horizontallyAligned, { yStud: shift })
      if (canPlaceDroppedGroup(atHeight, stationaryBricks, collisionIndex, overlapIndices, groupMinY + shift) &&
          overlapIndices.some(index => isBrickSupported(
            atHeight[index], stationaryData.spatialState.bricks, collisionIndex, undefined, stationaryData.spatialState,
          ))) return atHeight
    }
  }
  const stationaryMaxY = Math.max(0, ...supportHeights)
  const startShift = stationaryMaxY + WORLD_SNAP_STEP_STUDS - groupMinY
  let candidate = translateBrickGroup(horizontallyAligned, { yStud: startShift })
  let candidateMinY = groupMinY + startShift

  const clearDistance = getGuaranteedClearDropDistance(candidate, candidateMinY, stationaryData)
  const clearSteps = Math.max(0, Math.floor((clearDistance - boundsTolerance) / WORLD_SNAP_STEP_STUDS))
  if (clearSteps > 0) {
    const dropDelta = -clearSteps * WORLD_SNAP_STEP_STUDS
    candidate = translateBrickGroup(candidate, { yStud: dropDelta })
    candidateMinY += dropDelta
  }

  if (!canPlaceDroppedGroup(candidate, stationaryData.stationaryBricks, collisionIndex, overlapIndices, candidateMinY)) return undefined

  // The fallback descends from above and stops at the first obstacle.
  const maxDropSteps = Math.ceil((stationaryMaxY + 1) / WORLD_SNAP_STEP_STUDS) + 2
  for (let step = clearSteps; step < maxDropSteps; step += 1) {
    const lowered = translateBrickGroup(candidate, { yStud: -WORLD_SNAP_STEP_STUDS })
    // normalizeYStud clamps at ground level. Once any member can no longer
    // descend by the same delta, the rigid group has landed; continuing would
    // compress upper layers into the grounded brick.
    if (lowered.some((brick, index) => brick.pose.yStud === candidate[index].pose.yStud)) break
    const nextMinY = candidateMinY - WORLD_SNAP_STEP_STUDS
    if (!canPlaceDroppedGroup(lowered, stationaryData.stationaryBricks, collisionIndex, overlapIndices, nextMinY)) break
    candidate = lowered
    candidateMinY = nextMinY
  }

  return candidate
}

// Pointer surfaces change at tenths of a stud, but rigid assemblies snap by
// whole studs. Reuse those identical collision queries within one placement.
const dropResults = new WeakMap<PlacedBrick[], WeakMap<StationaryPlanSpatialData['spatialState'], Map<string, PlacedBrick[] | undefined>>>()
export const dropBrickGroupAtPoint = (
  bricks: PlacedBrick[],
  anchorBrickId: string,
  point: HorizontalDropPoint,
  stationaryData: Pick<StationaryPlanSpatialData, 'stationaryBricks' | 'spatialState'>,
) => {
  const anchor = bricks.find(brick => brick.id === anchorBrickId) ?? bricks[0]
  const definition = anchor && brickById.get(anchor.brickId)
  if (!anchor || !definition) return undefined
  const frame = getBrickWorldFrame(definition, anchor.pose)
  const key = `${getStructuralCacheVersion()}:${anchorBrickId}:${roundToGrid(point.x-frame.x,STUD_PITCH_WORLD)},${roundToGrid(point.z-frame.z,STUD_PITCH_WORLD)}:${point.surfaceY ?? ''}`
  let byStationary = dropResults.get(bricks)
  if (!byStationary) { byStationary = new WeakMap(); dropResults.set(bricks, byStationary) }
  let results = byStationary.get(stationaryData.spatialState)
  if (!results) { results = new Map(); byStationary.set(stationaryData.spatialState, results) }
  if (results.has(key)) return results.get(key)?.map(brick => ({ ...brick, pose: { ...brick.pose } }))
  const result = dropBrickGroupAtPointUncached(bricks, anchorBrickId, point, stationaryData)
  if (results.size >= 8) results.delete(results.keys().next().value!)
  results.set(key, result?.map(brick => ({ ...brick, pose: { ...brick.pose } })))
  return result
}

/** Validate every requested grid step, so batching cannot jump through a wall. */
export const moveBrickGroupAlongSteps = (from: PlacedBrick[], steps: MoveDelta[], stationaryBricks: PlacedBrick[], collisionIndex: ReturnType<typeof createBrickCollisionIndex>) => {
  let accepted = from
  for (const delta of steps) {
    const candidate = translateRigidBrickGroup(accepted, delta)
    if (candidate.every(brick => isBrickAboveGround(brick) && !hasBrickCollision(brick, stationaryBricks, collisionIndex))) accepted = candidate
  }
  return accepted
}

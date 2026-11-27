import type { BrickPose, BuildPlan, PlacedBrick } from '../types/bricks'

/**
 * Single Source of Truth for geometric & floating-point tolerances across the editor.
 *
 * Hierarchy (strictly ordered):
 *   MATH_EPSILON (1e-6) < COLLISION_CONTACT_TOLERANCE (0.002) < GROUND_CONTACT_TOLERANCE (0.005) << SNAP_STEP (0.1)
 */
export const MATH_EPSILON = 1e-6
export const SURFACE_CONNECTION_TOLERANCE = 0.001
export const COLLISION_CONTACT_TOLERANCE = 0.002
export const GROUND_CONTACT_TOLERANCE = 0.005
export const MATRIX_CLEAN_EPSILON = 1e-6

export type OrientationTuple = NonNullable<BrickPose['orientationMatrix']>

/**
 * Gram-Schmidt orthonormalization for a row-major 3x3 orientation tuple.
 * Preserves handedness (det = +1 stays +1; reflected LDraw det = -1 stays -1)
 * and snaps near-0 / near-±1 entries to exact integers to prevent drift across
 * repeated rotations.
 */
export const orthonormalizeOrientationTuple = (m: OrientationTuple): OrientationTuple => {
  // Columns of row-major 3x3 matrix
  let x0 = m[0], x1 = m[3], x2 = m[6]
  let y0 = m[1], y1 = m[4], y2 = m[7]
  let z0 = m[2], z1 = m[5], z2 = m[8]

  const det =
    x0 * (y1 * z2 - y2 * z1)
    - y0 * (x1 * z2 - x2 * z1)
    + z0 * (x1 * y2 - x2 * y1)
  const handedness = det < 0 ? -1 : 1

  const xLen = Math.hypot(x0, x1, x2)
  if (xLen < MATH_EPSILON) return [1, 0, 0, 0, 1, 0, 0, 0, 1]
  x0 /= xLen; x1 /= xLen; x2 /= xLen

  const xyDot = x0 * y0 + x1 * y1 + x2 * y2
  y0 -= xyDot * x0; y1 -= xyDot * x1; y2 -= xyDot * x2
  const yLen = Math.hypot(y0, y1, y2)
  if (yLen < MATH_EPSILON) return [1, 0, 0, 0, 1, 0, 0, 0, 1]
  y0 /= yLen; y1 /= yLen; y2 /= yLen

  // Recompute third column via cross product with preserved handedness
  z0 = (x1 * y2 - x2 * y1) * handedness
  z1 = (x2 * y0 - x0 * y2) * handedness
  z2 = (x0 * y1 - x1 * y0) * handedness

  const clean = (v: number) => {
    if (Math.abs(v) < MATRIX_CLEAN_EPSILON) return 0
    if (Math.abs(v - 1) < MATRIX_CLEAN_EPSILON) return 1
    if (Math.abs(v + 1) < MATRIX_CLEAN_EPSILON) return -1
    return v
  }

  return [
    clean(x0), clean(y0), clean(z0),
    clean(x1), clean(y1), clean(z1),
    clean(x2), clean(y2), clean(z2),
  ]
}

const isNearZeroFloor = (y: number) => Math.abs(y) > 0 && Math.abs(y) <= GROUND_CONTACT_TOLERANCE

/**
 * Normalizes a single brick's pose:
 * - Snaps sub-millimeter floor residue (|yStud| <= GROUND_CONTACT_TOLERANCE) to exact 0.
 * - Orthonormalizes orientationMatrix when present so repeated rotations never accumulate drift.
 */
export const normalizeBrickPosePrecision = (pose: BrickPose): BrickPose => {
  const nextY = isNearZeroFloor(pose.yStud) ? 0 : pose.yStud
  const nextMatrix = pose.orientationMatrix
    ? orthonormalizeOrientationTuple(pose.orientationMatrix)
    : undefined

  const matrixChanged = Boolean(
    pose.orientationMatrix && nextMatrix && nextMatrix.some((v, i) => v !== pose.orientationMatrix![i]),
  )
  if (nextY === pose.yStud && !matrixChanged) return pose

  return {
    ...pose,
    yStud: nextY,
    ...(nextMatrix ? { orientationMatrix: nextMatrix } : {}),
  }
}

/**
 * Entry-point precision cleaner for imported/loaded build plans.
 * Preserves referential identity when all bricks are already clean.
 */
export const normalizePlanPrecision = (plan: BuildPlan): BuildPlan => {
  let changed = false
  const bricks: PlacedBrick[] = plan.bricks.map((brick) => {
    const nextPose = normalizeBrickPosePrecision(brick.pose)
    if (nextPose === brick.pose) return brick
    changed = true
    return { ...brick, pose: nextPose }
  })
  return changed ? { ...plan, bricks } : plan
}

import type { Box3, Matrix4 } from 'three'

/**
 * Test the actual endpoint box in clip space, not its large bounding sphere.
 * A homogeneous plane is linear over the local box; its maximum is at the
 * positive vertex. A pixel gutter keeps the ribbon and round caps for any
 * segment that can extend into the viewport. Close/behind-camera cells are
 * deliberately left alone because LineMaterial trims those segments itself.
 */
export function isLDrawLineBoxOffscreen(
  box: Box3, clipFromLocal: Matrix4, width: number, height: number, lineWidth: number,
): boolean {
  if (box.isEmpty() || !(width > 0 && height > 0 && Number.isFinite(lineWidth))) return false
  const e = clipFromLocal.elements
  const { min, max } = box
  const extreme = (x: number, y: number, z: number, d: number, positive: boolean) =>
    x * ((x >= 0) === positive ? max.x : min.x)
    + y * ((y >= 0) === positive ? max.y : min.y)
    + z * ((z >= 0) === positive ? max.z : min.z) + d
  // Do not second-guess the perspective near-plane trimming or an unusual
  // mirrored projection. Non-finite transforms fail open as well.
  if (!(extreme(e[3] + e[2], e[7] + e[6], e[11] + e[10], e[15] + e[14], false) > 1e-5)) return false

  const pad = Math.max(4, lineWidth * 3)
  const xGutter = 1 + 2 * pad / width
  const yGutter = 1 + 2 * pad / height
  const outside = (offset: 0 | 1, sign: number, gutter: number) =>
    extreme(
      gutter * e[3] + sign * e[offset],
      gutter * e[7] + sign * e[4 + offset],
      gutter * e[11] + sign * e[8 + offset],
      gutter * e[15] + sign * e[12 + offset],
      true,
    ) < -1e-5

  return outside(0, 1, xGutter) || outside(0, -1, xGutter)
    || outside(1, 1, yGutter) || outside(1, -1, yGutter)
}

/** Screen-pixel density of a stud at the nearest point of the local box.
 * Returns infinity for unsupported/non-finite camera projections so the
 * caller keeps the full, rounded line mesh. */
export function getLDrawLinePixelDensity(
  box: Box3, viewFromLocal: Matrix4, projection: Matrix4, viewportWidth: number, viewportHeight: number,
): number {
  if (box.isEmpty() || !(viewportWidth > 0 && viewportHeight > 0)) return Infinity
  const p = projection.elements
  const pixelsAtUnitDepth = Math.max(viewportHeight * Math.abs(p[5]), viewportWidth * Math.abs(p[0])) / 2
  if (!(pixelsAtUnitDepth > 0 && Number.isFinite(pixelsAtUnitDepth))) return Infinity
  if (p[11] === 0 && p[15] === 1) return pixelsAtUnitDepth
  if (p[11] !== -1 || p[15] !== 0) return Infinity
  const v = viewFromLocal.elements
  const nearestZ = v[14]
    + v[2] * (v[2] >= 0 ? box.max.x : box.min.x)
    + v[6] * (v[6] >= 0 ? box.max.y : box.min.y)
    + v[10] * (v[10] >= 0 ? box.max.z : box.min.z)
  return nearestZ < 0 ? pixelsAtUnitDepth / -nearestZ : Infinity
}

/** Distant body ink retains the same core quad, width, position and shader.
 * Hysteresis avoids flipping endcap detail on every small camera movement. */
export const shouldCompactLDrawLineInk = (density: number, wasCompact: boolean): boolean =>
  Number.isFinite(density) && density <= (wasCompact ? 5.25 : 4.75)

// Three r168 / three-stdlib use two cap triangles, two body, then two cap.
// Match the whole layout before trimming; a future layout update fails open.
const roundedLineIndex = [0, 2, 1, 2, 3, 1, 2, 4, 3, 4, 5, 3, 4, 6, 5, 6, 7, 5]
export const hasLDrawRoundedLineIndex = (index: ArrayLike<number> | undefined): boolean =>
  index?.length === roundedLineIndex.length && roundedLineIndex.every((n, i) => index[i] === n)

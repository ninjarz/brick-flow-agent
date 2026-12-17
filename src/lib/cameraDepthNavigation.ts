import { Box3, PerspectiveCamera, Raycaster, Vector2, Vector3 } from 'three'

export const MIN_CAMERA_ORBIT_DISTANCE = 4
export const MAX_CAMERA_ORBIT_DISTANCE = 180
export const CAMERA_WHEEL_DOLLY_SPEED = 0.11
export const getCameraWheelLimit = (sceneSpan: number) =>
  Math.max(MAX_CAMERA_ORBIT_DISTANCE, Number.isFinite(sceneSpan) ? sceneSpan * 2.25 : 0)

export const MIN_CAMERA_NAV_DEPTH = 3.5
export const MAX_CAMERA_NAV_DEPTH = 95

const tempRaycaster = new Raycaster()
const tempHit = new Vector3()
const tempForward = new Vector3()
const tempRight = new Vector3()
const tempUp = new Vector3()
const tempDelta = new Vector3()
const ZOOM_LIMIT_EPSILON = 1e-7

/**
 * Samples the visual depth (projected along the camera's forward axis) under
 * the given NDC pointer: prefers the nearest scene bound hit, then the y=0
 * ground plane, and finally falls back to the current camera-to-target distance.
 */
export const sampleViewportFocusDepth = (
  camera: PerspectiveCamera,
  pointerNdc: Vector2,
  bounds: readonly Box3[],
  fallbackDistance: number,
  maxDepth = MAX_CAMERA_NAV_DEPTH,
) => {
  camera.updateMatrixWorld()
  tempRaycaster.setFromCamera(pointerNdc, camera)
  const ray = tempRaycaster.ray
  camera.getWorldDirection(tempForward)

  let nearestDistSq = Infinity
  for (let i = 0; i < bounds.length; i += 1) {
    if (!ray.intersectBox(bounds[i], tempHit)) continue
    const dSq = camera.position.distanceToSquared(tempHit)
    if (dSq < nearestDistSq) nearestDistSq = dSq
  }

  let depth: number | undefined
  if (Number.isFinite(nearestDistSq)) {
    const point = ray.at(Math.sqrt(nearestDistSq), tempHit)
    const candidate = point.sub(camera.position).dot(tempForward)
    if (candidate > camera.near * 2) depth = candidate
  }

  // Fallback to ground plane y = 0 when pointing at open floor
  if (depth === undefined && Math.abs(ray.direction.y) > 1e-4) {
    const tGround = -ray.origin.y / ray.direction.y
    if (tGround > camera.near * 2) {
      const point = ray.at(tGround, tempHit)
      const candidate = point.sub(camera.position).dot(tempForward)
      if (candidate > camera.near * 2) depth = candidate
    }
  }

  const raw = depth ?? fallbackDistance
  return Math.max(MIN_CAMERA_NAV_DEPTH, Math.min(maxDepth, raw))
}

/**
 * Translate the perspective camera along the cursor ray. Both wheel
 * directions use the same ratio at the orbit plane; equal and opposite
 * deltas are exact inverses until a real travel limit intervenes.
 * Bounds underneath the cursor are intentionally NOT used for this:
 * a changing hit point, or different rates per sign, ratchets the view.
 */
export const computeDepthZoomStep = (
  camera: PerspectiveCamera,
  target: Vector3,
  pointerNdc: Vector2,
  wheelDeltaY: number,
  zoomSpeed = CAMERA_WHEEL_DOLLY_SPEED,
  maxDistance = MAX_CAMERA_ORBIT_DISTANCE,
): { position: Vector3; target: Vector3 } => {
  const unchanged = () => ({ position: camera.position.clone(), target: target.clone() })
  if (!Number.isFinite(wheelDeltaY) || !wheelDeltaY) return unchanged()
  // Preserve normal event coalescing: 4 × 120 is exactly the same as one
  // delta of 480. The outer cap only guards aberrant device/page deltas.
  const exponent = Math.max(-1.5, Math.min(1.5, wheelDeltaY * zoomSpeed / 120))
  camera.getWorldDirection(tempForward)
  const depth = tempDelta.copy(target).sub(camera.position).dot(tempForward)
  if (!(depth > ZOOM_LIMIT_EPSILON)) return unchanged()
  if (exponent > 0 && depth >= maxDistance - ZOOM_LIMIT_EPSILON) return unchanged()
  const desired = depth * Math.exp(exponent)
  const nextDepth = exponent > 0 ? Math.min(maxDistance, desired) : desired
  const axial = depth - nextDepth

  tempRaycaster.setFromCamera(pointerNdc, camera)
  const rayDir = tempRaycaster.ray.direction
  const rayForward = rayDir.dot(tempForward)
  if (!(rayForward > ZOOM_LIMIT_EPSILON)) return unchanged()
  const move = rayDir.clone().multiplyScalar(axial / rayForward)
  const nextPosition = camera.position.clone().add(move)
  const nextTarget = target.clone().add(move).addScaledVector(tempForward, -axial)
  // Retain close-range dolly-through and the protected orbit radius.
  if (nextDepth < MIN_CAMERA_ORBIT_DISTANCE) {
    nextTarget.copy(nextPosition).addScaledVector(tempForward, MIN_CAMERA_ORBIT_DISTANCE)
  }
  return { position: nextPosition, target: nextTarget }
}

/**
 * Computes an exact 1:1 screen-space pan delta at the sampled visual depth:
 * dragging 100px on screen moves the grabbed world surface by 100px on screen.
 */
export const computeScreenSpacePanDelta = (
  camera: PerspectiveCamera,
  deltaClientX: number,
  deltaClientY: number,
  viewportHeightPx: number,
  panDepth: number,
): Vector3 => {
  if (viewportHeightPx <= 0) return new Vector3()
  camera.updateMatrixWorld()
  const clampedDepth = Math.max(MIN_CAMERA_NAV_DEPTH, Math.min(MAX_CAMERA_NAV_DEPTH, panDepth))
  const viewHeightWorld = 2 * clampedDepth * Math.tan((camera.getEffectiveFOV() * Math.PI) / 360)
  const worldPerPixel = viewHeightWorld / viewportHeightPx

  tempRight.setFromMatrixColumn(camera.matrixWorld, 0).normalize()
  tempUp.setFromMatrixColumn(camera.matrixWorld, 1).normalize()

  tempDelta.set(0, 0, 0)
  tempDelta.addScaledVector(tempRight, -deltaClientX * worldPerPixel)
  tempDelta.addScaledVector(tempUp, deltaClientY * worldPerPixel)
  return tempDelta.clone()
}

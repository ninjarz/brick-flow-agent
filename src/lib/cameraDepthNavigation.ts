import { Box3, PerspectiveCamera, Raycaster, Vector2, Vector3 } from 'three'

export const MIN_CAMERA_ORBIT_DISTANCE = 4
export const MAX_CAMERA_ORBIT_DISTANCE = 180
export const MIN_CAMERA_NAV_DEPTH = 3.5
export const MAX_CAMERA_NAV_DEPTH = 95

const tempRaycaster = new Raycaster()
const tempHit = new Vector3()
const tempForward = new Vector3()
const tempRight = new Vector3()
const tempUp = new Vector3()
const tempDelta = new Vector3()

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
  return Math.max(MIN_CAMERA_NAV_DEPTH, Math.min(MAX_CAMERA_NAV_DEPTH, raw))
}

/**
 * Applies a viewport-scale-adaptive Zoom-to-Cursor step:
 * - Travel step scales with the visual depth under the cursor (fine near small bricks, brisk over big castles).
 * - Preserves camera orientation (no accidental rotation drift when zooming off-center).
 * - When zooming closer than MIN_CAMERA_ORBIT_DISTANCE, smoothly pushes the orbit target forward
 *   so zooming naturally transitions into dolly displacement (never hits an invisible air wall or freezes pan/WASD).
 */
export const computeDepthZoomStep = (
  camera: PerspectiveCamera,
  target: Vector3,
  pointerNdc: Vector2,
  wheelDeltaY: number,
  bounds: readonly Box3[],
  zoomSpeed = 0.14,
): { position: Vector3; target: Vector3 } => {
  const currentDist = Math.max(camera.near * 2, camera.position.distanceTo(target))
  const focusDepth = sampleViewportFocusDepth(camera, pointerNdc, bounds, currentDist)

  // Normalize both smooth trackpad deltas and discrete notched mouse wheel steps
  const steps = Math.max(-3, Math.min(3, wheelDeltaY / 120))
  const travel = -steps * focusDepth * zoomSpeed

  camera.updateMatrixWorld()
  tempRaycaster.setFromCamera(pointerNdc, camera)
  const rayDir = tempRaycaster.ray.direction
  camera.getWorldDirection(tempForward)

  const move = rayDir.clone().multiplyScalar(travel)
  const forwardComponent = move.dot(tempForward)
  const lateralMove = move.clone().addScaledVector(tempForward, -forwardComponent)

  const nextPosition = camera.position.clone().add(move)
  // Shift target laterally with the camera so viewing direction stays locked on the exact same azimuth/elevation
  const nextTarget = target.clone().add(lateralMove)

  const forwardToTarget = nextTarget.clone().sub(nextPosition).dot(tempForward)
  if (forwardToTarget < MIN_CAMERA_ORBIT_DISTANCE) {
    // Push target forward (dolly push-through) so orbit distance never collapses toward 0
    nextTarget.copy(nextPosition).addScaledVector(tempForward, MIN_CAMERA_ORBIT_DISTANCE)
  } else if (forwardToTarget > MAX_CAMERA_ORBIT_DISTANCE && travel < 0) {
    // Clamp maximum zoom-out orbit distance smoothly
    const clampedForward = Math.max(0, forwardToTarget - MAX_CAMERA_ORBIT_DISTANCE)
    nextPosition.addScaledVector(tempForward, clampedForward)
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

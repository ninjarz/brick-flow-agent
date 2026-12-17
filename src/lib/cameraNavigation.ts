import { OrthographicCamera, PerspectiveCamera, Vector3, type Camera } from 'three'

/** Shared by the two manual controls so neither can overwrite the other's pose. */
export type ManualCameraInput = {
  keyboardActive: boolean
  translateWheelGoal?: (delta: Vector3) => void
}

// Catch up through an ordinary slow frame, but don't teleport the view
// after pausing, backgrounding, or a debugger stop.
export const getManualCameraFrameTime = (seconds: number) =>
  Number.isFinite(seconds) ? Math.min(.15, Math.max(0, seconds)) : 0

/** World-space size of the current view at the orbit target, including zoom. */
export const getCameraViewHeight = (camera: Camera, target: Vector3, visibleDepth = 0) => {
  if (camera instanceof OrthographicCamera) return Math.abs(camera.top - camera.bottom) / camera.zoom
  if (camera instanceof PerspectiveCamera) return 2 * Math.max(visibleDepth, camera.position.distanceTo(target)) * Math.tan(camera.getEffectiveFOV() * Math.PI / 360)
  return 0
}

// Traverse 40% of the current view height per second at the navigation depth.
const KEYBOARD_CAMERA_VIEW_HEIGHTS_PER_SECOND = .4

export const getCameraNavigationDelta = (camera: Camera, target: Vector3, keys: ReadonlySet<string>, seconds: number, visibleDepth = 0) => {
  const forward = camera.getWorldDirection(new Vector3()); forward.y = 0
  if (forward.lengthSq() < 1e-10) forward.set(0, 1, 0).applyQuaternion(camera.quaternion).setY(0)
  forward.normalize()
  const right = new Vector3(1, 0, 0).applyQuaternion(camera.quaternion).setY(0).normalize()
  const direction = new Vector3().addScaledVector(forward, Number(keys.has('w')) - Number(keys.has('s')))
    .addScaledVector(right, Number(keys.has('d')) - Number(keys.has('a')))
  return direction.normalize().multiplyScalar(getCameraViewHeight(camera, target, visibleDepth) * KEYBOARD_CAMERA_VIEW_HEIGHTS_PER_SECOND * seconds)
}

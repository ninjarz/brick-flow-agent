import { Vector3 } from 'three'
import { MAX_CAMERA_ORBIT_DISTANCE } from './cameraDepthNavigation'
import { getBattleShotDistance, type BattleFocusShot } from './worldBattleFocus'

export const getSceneCameraFrameRequestKey = (
  explicitFrameKey: string | undefined,
  brickIds: readonly string[],
) => explicitFrameKey ?? brickIds.join('|')

export const SCENE_CAMERA_NEAR = 0.1

// Retain the near-view clip distance while preserving depth precision over large maps.
export const getSceneCameraNear = (cameraHeight: number, allowFarViewDepth: boolean) =>
  allowFarViewDepth ? Math.min(8, Math.max(SCENE_CAMERA_NEAR, (cameraHeight - 80) / 16)) : SCENE_CAMERA_NEAR

// Compact editor models must stay inside the render frustum at the wheel
// limit. Leave room past the orbit pivot for the back of the scene; preserve
// the original projection for large maps where the fit already covers it.
export const getSceneCameraFar = (frameSize: number) =>
  Math.max(100, frameSize * 8, MAX_CAMERA_ORBIT_DISTANCE + Math.max(16, frameSize * 2))

/** The opening view and a later animated visit must land on the same composition. */
export const getFocusCameraPosition = (
  focus: BattleFocusShot,
  heading: { x: number; z: number },
  verticalFov: number,
  aspect: number,
) => {
  const offset = new Vector3()
  const horizontal = Math.hypot(heading.x, heading.z)
  if (focus.azimuthDegrees !== undefined && Number.isFinite(focus.azimuthDegrees)) {
    const angle = focus.azimuthDegrees * Math.PI / 180
    const pitch = focus.elevationDegrees
    const rise = pitch !== undefined && Number.isFinite(pitch)
      ? Math.tan(Math.max(15, Math.min(70, pitch)) * Math.PI / 180) : 1.02
    offset.set(Math.sin(angle), rise, Math.cos(angle))
  } else if (horizontal > .01) offset.set(heading.x / horizontal, 1.16, heading.z / horizontal)
  else offset.set(Math.SQRT1_2, 1.16, Math.SQRT1_2)
  const distance = focus.overviewHalfExtents
    ? getWideOverviewDistance(focus.overviewHalfExtents, offset, verticalFov, aspect)
    : getBattleShotDistance(focus.radius, verticalFov, aspect)
  return offset.setLength(distance).add(focus)
}


/**
 * Fit each real corner independently in the horizontal and vertical planes.
 * A sphere fitted to the vertical FOV wastes most of the landscape viewport
 * on a long, thin map. This accounts for perspective depth at each corner.
 */
export function getWideOverviewDistance(
  half: { x: number; y: number; z: number }, offset: Vector3, verticalFov: number, aspect: number,
) {
  const back = offset.clone().normalize()
  const right = new Vector3().crossVectors(new Vector3(0, 1, 0), back).normalize()
  const up = new Vector3().crossVectors(back, right)
  const vertical = Math.tan(verticalFov * Math.PI / 360)
  const xLimit = vertical * Math.max(.1, aspect) * .92
  const yLimit = vertical * .83
  const corner = new Vector3()
  let distance = 27
  for (const x of [-half.x, half.x]) for (const y of [-half.y, half.y]) for (const z of [-half.z, half.z]) {
    corner.set(x, y, z)
    distance = Math.max(distance, corner.dot(back) + Math.max(
      2, Math.abs(corner.dot(right)) / xLimit, Math.abs(corner.dot(up)) / yLimit,
    ))
  }
  return distance
}

export const getFocusTravelProgress = (progress: number, frameSeconds: number, elapsedSeconds: number, duration: number, landmarkTour: boolean) =>
  Math.min(1, landmarkTour
    // The guide is a finite interpolation between two authored positions.
    // It can skip frames without slowing down or overshooting the camera.
    ? Math.max(progress, elapsedSeconds / duration)
    // Keep the prior integration for automatic battle and character focus.
    : progress + Math.min(frameSeconds, .075) / duration)

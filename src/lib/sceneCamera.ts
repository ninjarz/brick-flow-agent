import { Vector3 } from 'three'
import { getBattleShotDistance, type BattleFocusShot } from './worldBattleFocus'

export const getSceneCameraFrameRequestKey = (
  explicitFrameKey: string | undefined,
  brickIds: readonly string[],
) => explicitFrameKey ?? brickIds.join('|')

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
  return offset.setLength(getBattleShotDistance(focus.radius, verticalFov, aspect)).add(focus)
}

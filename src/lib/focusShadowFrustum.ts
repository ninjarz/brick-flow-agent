import { Vector3 } from 'three'

export type ShadowFrustumFrame = {
  centerX: number
  centerY: number
  centerZ: number
  extent: number
  isFull: boolean
}

const FOCUS_TIERS = [
  { extent: 68, enterDist: 62, exitDist: 78 },
  { extent: 116, enterDist: 112, exitDist: 136 },
  { extent: 196, enterDist: 188, exitDist: 224 },
] as const

const tmpSun = new Vector3()
const tmpRight = new Vector3()
const tmpUp = new Vector3()
const tmpPoint = new Vector3()
const worldUp = new Vector3(0, 1, 0)
const fallbackUp = new Vector3(0, 0, 1)

/**
 * Computes a texel-snapped, hysteresis-stabilized shadow frustum for large worlds:
 * - Overview views use the full scene `buildingFrame` so the whole diorama casts shadows.
 * - Close/mid courtyard views tighten the orthographic shadow box around the active
 *   viewpoint (3x-9x higher shadow texel density) with a generous center deadzone so
 *   panning and orbiting inside a courtyard triggers ZERO shadow map re-renders or shimmer.
 */
export function computeFocusedShadowFrustum(
  fullFrame: { centerX: number; centerY: number; centerZ: number; extent: number },
  cameraPos: { x: number; y: number; z: number },
  cameraForward: { x: number; y: number; z: number },
  orbitTarget: { x: number; y: number; z: number } | undefined,
  sunDir: { x: number; y: number; z: number },
  previous: ShadowFrustumFrame | undefined,
  shadowMapSize = 2048,
): ShadowFrustumFrame {
  if (fullFrame.extent <= 125) {
    if (
      previous?.isFull
      && previous.centerX === fullFrame.centerX
      && previous.centerY === fullFrame.centerY
      && previous.centerZ === fullFrame.centerZ
      && previous.extent === fullFrame.extent
    ) {
      return previous
    }
    return { ...fullFrame, isFull: true }
  }

  let focusX: number
  let focusZ: number
  let viewDist: number
  if (orbitTarget) {
    focusX = orbitTarget.x
    focusZ = orbitTarget.z
    viewDist = Math.hypot(cameraPos.x - orbitTarget.x, cameraPos.y - orbitTarget.y, cameraPos.z - orbitTarget.z)
  } else {
    const horizLen = Math.hypot(cameraForward.x, cameraForward.z)
    const dx = horizLen > 1e-4 ? cameraForward.x / horizLen : 0
    const dz = horizLen > 1e-4 ? cameraForward.z / horizLen : -1
    const ahead = Math.min(36, Math.max(16, cameraPos.y * 1.1 + 14))
    focusX = cameraPos.x + dx * ahead
    focusZ = cameraPos.z + dz * ahead
    viewDist = Math.max(28, cameraPos.y * 1.45 + 22)
  }

  // Pick discrete extent tier with hysteresis to prevent zoom-boundary thrashing.
  let chosenExtent = fullFrame.extent
  let isFull = true
  for (const tier of FOCUS_TIERS) {
    if (tier.extent >= fullFrame.extent * 0.82) continue
    const wasThisOrTighter = previous && !previous.isFull && previous.extent <= tier.extent + 1
    const threshold = wasThisOrTighter ? tier.exitDist : tier.enterDist
    if (viewDist <= threshold) {
      chosenExtent = tier.extent
      isFull = false
      break
    }
  }

  if (isFull) {
    if (
      previous?.isFull
      && previous.centerX === fullFrame.centerX
      && previous.centerY === fullFrame.centerY
      && previous.centerZ === fullFrame.centerZ
      && previous.extent === fullFrame.extent
    ) {
      return previous
    }
    return { ...fullFrame, isFull: true }
  }

  // Keep the cached shadow frustum completely static while panning inside the deadzone.
  if (previous && !previous.isFull && previous.extent === chosenExtent) {
    const deadzone = chosenExtent * 0.34
    const moveDist = Math.hypot(focusX - previous.centerX, focusZ - previous.centerZ)
    if (moveDist <= deadzone) {
      return previous
    }
  }

  // Snap focus center onto the light-space texel grid to eliminate sub-texel shadow swimming.
  tmpSun.set(sunDir.x, sunDir.y, sunDir.z).normalize()
  const refUp = Math.abs(tmpSun.y) > 0.98 ? fallbackUp : worldUp
  tmpRight.crossVectors(refUp, tmpSun).normalize()
  tmpUp.crossVectors(tmpSun, tmpRight).normalize()

  const texelWorld = (2 * chosenExtent) / Math.max(256, shadowMapSize)
  tmpPoint.set(focusX, fullFrame.centerY, focusZ)
  const u = Math.round(tmpPoint.dot(tmpRight) / texelWorld) * texelWorld
  const v = Math.round(tmpPoint.dot(tmpUp) / texelWorld) * texelWorld
  const w = tmpPoint.dot(tmpSun)
  const snappedX = tmpRight.x * u + tmpUp.x * v + tmpSun.x * w
  const snappedY = tmpRight.y * u + tmpUp.y * v + tmpSun.y * w
  const snappedZ = tmpRight.z * u + tmpUp.z * v + tmpSun.z * w

  return {
    centerX: snappedX,
    centerY: snappedY,
    centerZ: snappedZ,
    extent: chosenExtent,
    isFull: false,
  }
}

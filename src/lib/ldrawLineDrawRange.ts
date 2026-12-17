import { Matrix4 } from 'three'
import type { LineSegments2 } from 'three-stdlib'
import { getLDrawLinePixelDensity, hasLDrawRoundedLineIndex, isLDrawLineBoxOffscreen, shouldCompactLDrawLineInk } from './ldrawLineVisibility'

const viewFromLocal = new Matrix4()
const clipFromLocal = new Matrix4()

export const shouldSimplifyLDrawMicroInk = (density: number, wasDistant: boolean) =>
  Number.isFinite(density) && density <= (wasDistant ? 4 : 3.5)

/** Three supplies the final camera just before drawing. Tighten a cell's
 * sphere result with its exact endpoint box and omit caps only on opt-in
 * distant terrain ink. The shared geometry is never permanently mutated. */
export function limitLDrawLineDrawRange(object: LineSegments2, compactDistantInk: boolean, structuralSegments?: () => number) {
  const geometry = object.geometry, material = object.material
  const before = object.onBeforeRender, after = object.onAfterRender
  const mayCompact = compactDistantInk && !material.worldUnits && !material.dashed
    && hasLDrawRoundedLineIndex(geometry.index?.array)
  let previousInstances: number | undefined, previousCount: number | undefined
  let compact = false, distant = false
  object.onBeforeRender = (renderer, scene, camera, drawnGeometry, drawMaterial, group) => {
    before.call(object, renderer, scene, camera, drawnGeometry, drawMaterial, group)
    if (!geometry.boundingBox || drawnGeometry !== geometry) return
    viewFromLocal.multiplyMatrices(camera.matrixWorldInverse, object.matrixWorld)
    clipFromLocal.multiplyMatrices(camera.projectionMatrix, viewFromLocal)
    const { x, y } = material.resolution
    if (isLDrawLineBoxOffscreen(geometry.boundingBox, clipFromLocal, x, y, material.linewidth)) {
      previousInstances = geometry.instanceCount
      geometry.instanceCount = 0
    } else if (mayCompact) {
      const density = getLDrawLinePixelDensity(geometry.boundingBox, viewFromLocal, camera.projectionMatrix, x, y)
      compact = shouldCompactLDrawLineInk(density, compact)
      // Suppress <= .21-stud interior facets only below ~one pixel. Use
      // the nearest depth of the full box and retain the previous band
      // through small camera movements. Never enlarge a staging probe.
      const prefix = structuralSegments?.() ?? Infinity
      distant = compact && Number.isFinite(prefix) && shouldSimplifyLDrawMicroInk(density * object.matrixWorld.getMaxScaleOnAxis(), distant)
      if (distant && prefix < geometry.instanceCount && geometry.drawRange.start === 0 && geometry.drawRange.count >= 18) {
        previousInstances = geometry.instanceCount
        geometry.instanceCount = prefix
      }
      if (compact && geometry.drawRange.start === 0 && geometry.drawRange.count >= 18) {
        previousCount = geometry.drawRange.count
        geometry.setDrawRange(6, 6)
      }
    }
  }
  object.onAfterRender = (renderer, scene, camera, drawnGeometry, drawMaterial, group) => {
    if (previousInstances !== undefined) { geometry.instanceCount = previousInstances; previousInstances = undefined }
    if (previousCount !== undefined) { geometry.setDrawRange(0, previousCount); previousCount = undefined }
    after.call(object, renderer, scene, camera, drawnGeometry, drawMaterial, group)
  }
}

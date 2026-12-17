import { Box3, InstancedBufferAttribute, Sphere, type InterleavedBufferAttribute } from 'three'
import { LineSegmentsGeometry } from 'three-stdlib'

/** Immutable packed endpoints need one bounds scan; the box sphere is conservative. */
export class LDrawLineGeometry extends LineSegmentsGeometry {
  private packedBounds?: Box3

  /** setPositions calls computeBoundingBox synchronously. Use the packer's
   * exact Float32 bounds once, never for later position edits/recomputes. */
  setPackedPositions(points: Float32Array, bounds: Box3) {
    this.packedBounds = bounds
    try { this.setPositions(points) } finally { this.packedBounds = undefined }
    return this
  }

  setBrickBounds(boxMins?: Float32Array, boxMaxs?: Float32Array) {
    if (boxMins && boxMaxs) {
      this.setAttribute('aPeekBoxMin', new InstancedBufferAttribute(boxMins, 3))
      this.setAttribute('aPeekBoxMax', new InstancedBufferAttribute(boxMaxs, 3))
    }
    return this
  }

  override computeBoundingBox() {
    if (this.packedBounds) { this.boundingBox = this.packedBounds; return }
    const start = this.getAttribute('instanceStart') as InterleavedBufferAttribute | undefined
    this.boundingBox ??= new Box3()
    if (!start) { this.boundingBox.makeEmpty(); return }
    this.boundingBox.setFromArray(start.data.array)
  }

  override computeBoundingSphere() {
    this.boundingSphere ??= new Sphere()
    if (!this.boundingBox) this.computeBoundingBox()
    this.boundingBox!.getBoundingSphere(this.boundingSphere)
  }
}

import { Box3, InstancedBufferAttribute, Sphere, type InterleavedBufferAttribute } from 'three'
import { LineSegmentsGeometry } from 'three-stdlib'

/** Immutable packed endpoints need one bounds scan; the box sphere is conservative. */
export class LDrawLineGeometry extends LineSegmentsGeometry {
  setBrickBounds(boxMins?: Float32Array, boxMaxs?: Float32Array) {
    if (boxMins && boxMaxs) {
      this.setAttribute('aPeekBoxMin', new InstancedBufferAttribute(boxMins, 3))
      this.setAttribute('aPeekBoxMax', new InstancedBufferAttribute(boxMaxs, 3))
    }
    return this
  }

  override computeBoundingBox() {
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

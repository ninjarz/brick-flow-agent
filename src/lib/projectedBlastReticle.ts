import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  LineBasicMaterial,
  LineLoop,
  Mesh,
  MeshBasicMaterial,
  Plane,
  Raycaster,
  Vector3,
  type Object3D,
  type Scene,
} from 'three'

const RETICLE_SEGMENTS = 28
const PROBE_BACKOFF = 2.6
const PROBE_MAX_DIST = 5.8
const SURFACE_LIFT = 0.06
const GROUND_PLANE = new Plane(new Vector3(0, 1, 0), 0)
const UP = new Vector3(0, 1, 0)
const RIGHT = new Vector3(1, 0, 0)

export type ProjectedBlastReticleRig = {
  ribbonMesh: Mesh
  outlineLoop: LineLoop
  update: (
    scene: Scene,
    raycaster: Raycaster,
    impactPoint: [number, number, number],
    prevPoint: [number, number, number],
    radius: number,
    shouldIgnore: (object: Object3D) => boolean,
  ) => void
  dispose: () => void
}

/**
 * Creates a pre-allocated, zero-allocation-per-frame catapult blast reticle that
 * projects and drapes onto arbitrary irregular surfaces (vertical walls, pitched roofs,
 * battlements, steps, and ground).
 */
export const createProjectedBlastReticle = (): ProjectedBlastReticleRig => {
  const ribbonPositions = new Float32Array(RETICLE_SEGMENTS * 2 * 3)
  const ribbonIndices: number[] = []
  for (let i = 0; i < RETICLE_SEGMENTS; i++) {
    const next = (i + 1) % RETICLE_SEGMENTS
    const i0 = i * 2
    const i1 = i * 2 + 1
    const n0 = next * 2
    const n1 = next * 2 + 1
    ribbonIndices.push(i0, i1, n0, i1, n1, n0)
  }
  const ribbonGeo = new BufferGeometry()
  ribbonGeo.setAttribute('position', new BufferAttribute(ribbonPositions, 3))
  ribbonGeo.setIndex(ribbonIndices)
  const ribbonMat = new MeshBasicMaterial({
    color: '#f59e0b',
    transparent: true,
    opacity: 0.56,
    side: DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  })
  const ribbonMesh = new Mesh(ribbonGeo, ribbonMat)
  ribbonMesh.frustumCulled = false
  ribbonMesh.renderOrder = 32
  ribbonMesh.raycast = () => undefined

  const outlinePositions = new Float32Array(RETICLE_SEGMENTS * 3)
  const outlineGeo = new BufferGeometry()
  outlineGeo.setAttribute('position', new BufferAttribute(outlinePositions, 3))
  const outlineMat = new LineBasicMaterial({
    color: '#fef08a',
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  })
  const outlineLoop = new LineLoop(outlineGeo, outlineMat)
  outlineLoop.frustumCulled = false
  outlineLoop.renderOrder = 33
  outlineLoop.raycast = () => undefined

  // Reusable scratch vectors (zero per-frame allocations)
  const impactVec = new Vector3()
  const prevVec = new Vector3()
  const incomingDir = new Vector3()
  const centerVec = new Vector3()
  const normalVec = new Vector3()
  const tangentU = new Vector3()
  const tangentV = new Vector3()
  const projDir = new Vector3()
  const probeOrigin = new Vector3()
  const hitNormal = new Vector3()
  const groundPt = new Vector3()
  const sampleOut = new Vector3()

  let lastKey = ''
  let lastUpdateMs = 0

  const projectSample = (
    scene: Scene,
    raycaster: Raycaster,
    cosA: number,
    sinA: number,
    r: number,
    shouldIgnore: (object: Object3D) => boolean,
    out: Vector3,
  ) => {
    const ox = (tangentU.x * cosA + tangentV.x * sinA) * r
    const oy = (tangentU.y * cosA + tangentV.y * sinA) * r
    const oz = (tangentU.z * cosA + tangentV.z * sinA) * r
    probeOrigin.set(
      centerVec.x + ox + normalVec.x * PROBE_BACKOFF,
      centerVec.y + oy + normalVec.y * PROBE_BACKOFF,
      centerVec.z + oz + normalVec.z * PROBE_BACKOFF,
    )
    raycaster.set(probeOrigin, projDir)
    raycaster.near = 0
    raycaster.far = PROBE_MAX_DIST
    const hit = raycaster.intersectObjects(scene.children, true).find((h) => !shouldIgnore(h.object))
    if (hit) {
      if (hit.face) {
        hitNormal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld).normalize()
        if (hitNormal.dot(projDir) > 0) hitNormal.negate()
      } else {
        hitNormal.copy(normalVec)
      }
      out.set(
        hit.point.x + hitNormal.x * SURFACE_LIFT,
        hit.point.y + hitNormal.y * SURFACE_LIFT,
        hit.point.z + hitNormal.z * SURFACE_LIFT,
      )
      return
    }
    if (raycaster.ray.intersectPlane(GROUND_PLANE, groundPt)) {
      const dist = groundPt.distanceTo(probeOrigin)
      if (dist <= PROBE_MAX_DIST) {
        out.set(groundPt.x, Math.max(SURFACE_LIFT, groundPt.y + SURFACE_LIFT), groundPt.z)
        return
      }
    }
    // Fallback to tangent plane when overhanging empty air (e.g. roof eaves or open window)
    out.set(
      centerVec.x + ox + normalVec.x * SURFACE_LIFT,
      Math.max(SURFACE_LIFT, centerVec.y + oy + normalVec.y * SURFACE_LIFT),
      centerVec.z + oz + normalVec.z * SURFACE_LIFT,
    )
  }

  const update: ProjectedBlastReticleRig['update'] = (
    scene,
    raycaster,
    impactPoint,
    prevPoint,
    radius,
    shouldIgnore,
  ) => {
    const key = `${Math.round(impactPoint[0] * 6)}:${Math.round(impactPoint[1] * 6)}:${Math.round(impactPoint[2] * 6)}`
    const now = performance.now()
    if (key === lastKey || now - lastUpdateMs < 28) return
    lastKey = key
    lastUpdateMs = now

    const prevNear = raycaster.near
    const prevFar = raycaster.far
    try {
      impactVec.set(impactPoint[0], impactPoint[1], impactPoint[2])
      prevVec.set(prevPoint[0], prevPoint[1], prevPoint[2])
      incomingDir.subVectors(impactVec, prevVec)
      if (incomingDir.lengthSq() < 1e-6) {
        incomingDir.set(0, -1, 0)
      } else {
        incomingDir.normalize()
      }

      // Probe the exact impact surface normal along the boulder's incoming trajectory
      probeOrigin.copy(impactVec).addScaledVector(incomingDir, -1.5)
      raycaster.set(probeOrigin, incomingDir)
      raycaster.near = 0
      raycaster.far = 3.6
      const centerHit = raycaster.intersectObjects(scene.children, true).find((h) => !shouldIgnore(h.object))
      if (centerHit) {
        centerVec.copy(centerHit.point)
        if (centerHit.face) {
          normalVec.copy(centerHit.face.normal).transformDirection(centerHit.object.matrixWorld).normalize()
          if (normalVec.dot(incomingDir) > 0) normalVec.negate()
        } else {
          normalVec.copy(UP)
        }
      } else {
        centerVec.copy(impactVec)
        normalVec.copy(UP)
      }

      const refAxis = Math.abs(normalVec.y) < 0.92 ? UP : RIGHT
      tangentU.crossVectors(refAxis, normalVec).normalize()
      tangentV.crossVectors(normalVec, tangentU).normalize()
      projDir.copy(normalVec).negate()

      const rInner = radius * 0.74
      const rOuter = radius * 0.94

      for (let i = 0; i < RETICLE_SEGMENTS; i++) {
        const theta = (i / RETICLE_SEGMENTS) * Math.PI * 2
        const cosA = Math.cos(theta)
        const sinA = Math.sin(theta)

        projectSample(scene, raycaster, cosA, sinA, rInner, shouldIgnore, sampleOut)
        const innerOffset = i * 6
        ribbonPositions[innerOffset] = sampleOut.x
        ribbonPositions[innerOffset + 1] = sampleOut.y
        ribbonPositions[innerOffset + 2] = sampleOut.z

        projectSample(scene, raycaster, cosA, sinA, rOuter, shouldIgnore, sampleOut)
        ribbonPositions[innerOffset + 3] = sampleOut.x
        ribbonPositions[innerOffset + 4] = sampleOut.y
        ribbonPositions[innerOffset + 5] = sampleOut.z

        const outlineOffset = i * 3
        outlinePositions[outlineOffset] = sampleOut.x
        outlinePositions[outlineOffset + 1] = sampleOut.y
        outlinePositions[outlineOffset + 2] = sampleOut.z
      }

      ;(ribbonGeo.getAttribute('position') as BufferAttribute).needsUpdate = true
      ;(outlineGeo.getAttribute('position') as BufferAttribute).needsUpdate = true
    } finally {
      raycaster.near = prevNear
      raycaster.far = prevFar
    }
  }

  const dispose = () => {
    ribbonGeo.dispose()
    ribbonMat.dispose()
    outlineGeo.dispose()
    outlineMat.dispose()
  }

  return { ribbonMesh, outlineLoop, update, dispose }
}

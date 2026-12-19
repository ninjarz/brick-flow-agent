import { Box3, Color, InstancedMesh, Matrix3, Matrix4, Mesh, Vector3, Vector4, type DataTexture, type Intersection, type Material, type Raycaster, type WebGLProgramParametersWithUniforms } from 'three'

export const CAMERA_PEEK_CUT_DEPTH = 7.5
export const CAMERA_PEEK_INNER_TAN = 0.27
export const CAMERA_PEEK_OUTER_TAN = 0.48
export const CAMERA_PEEK_RAYCAST_ALPHA_THRESHOLD = 0.999
// The oblique Black Pine shot looks through Banana Cave from 62 studs.
// Cover play zoom, then taper to a local 32-stud window at overview scale.
export const actorPeekReach = (depth: number) => 32 + 36 * Math.max(0, Math.min(1, (80 - depth) / 12))

export type CameraPeekActor = { x: number; y: number; z: number; height: number }

// A manual selection has its own slot. The active lead plus up to six
// speakers share the same shader, mesh batches and raycast predicate.
export const maxStoryApertures = 7
export const createPeekActorSlots = () => Array.from({ length: maxStoryApertures }, () => ({
  basis: new Matrix3(), aperture: new Vector4(), startDepth: 0,
}))

export type CameraPeekUniforms = {
  uPeekCameraPos: { value: Vector3 }
  uPeekCameraForward: { value: Vector3 }
  uPeekCameraRight: { value: Vector3 }
  uPeekCameraUp: { value: Vector3 }
  uPeekCutDepth: { value: number }
  uPeekInnerTan: { value: number }
  uPeekOuterTan: { value: number }
  uPeekEnabled: { value: number }
  uPeekVisualMix: { value: number }
  uPeekActorMix: { value: number }
  uPeekActorBasis: { value: Matrix3 }
  /** Eye-to-torso distance (zero when inactive), floor height, inner and outer tangents. */
  uPeekActor: { value: Vector4 }
  uPeekActorStart: { value: number }
  uPeekExtraCount: { value: number }
  uPeekOthers: { value: ReturnType<typeof createPeekActorSlots> }
  uPeekDrawRim: { value: number }
  uPeekHasExempt: { value: number }
  uPeekExemptMin: { value: Vector3 }
  uPeekExemptMax: { value: Vector3 }
  uPeekFogColor: { value: Color }
  uReticleActive: { value: number }
  uReticleCenter: { value: Vector3 }
  uReticleRadius: { value: number }
  uReticleColor: { value: Color }
}

/** Shared GPU uniform objects updated once per rendered frame from the active camera. */
export const cameraPeekUniforms: CameraPeekUniforms = {
  uPeekCameraPos: { value: new Vector3(0, 0, 0) },
  uPeekCameraForward: { value: new Vector3(0, 0, -1) },
  uPeekCameraRight: { value: new Vector3(1, 0, 0) },
  uPeekCameraUp: { value: new Vector3(0, 1, 0) },
  uPeekCutDepth: { value: CAMERA_PEEK_CUT_DEPTH },
  uPeekInnerTan: { value: CAMERA_PEEK_INNER_TAN },
  uPeekOuterTan: { value: CAMERA_PEEK_OUTER_TAN },
  uPeekEnabled: { value: 0 },
  uPeekVisualMix: { value: 1 },
  uPeekActorMix: { value: 1 },
  uPeekActorBasis: { value: new Matrix3() },
  uPeekActor: { value: new Vector4(0, 0, 0, 0) },
  uPeekActorStart: { value: 0 },
  uPeekExtraCount: { value: 0 },
  uPeekOthers: { value: createPeekActorSlots() },
  uPeekDrawRim: { value: 0 },
  uPeekHasExempt: { value: 0 },
  uPeekExemptMin: { value: new Vector3(0, 0, 0) },
  uPeekExemptMax: { value: new Vector3(0, 0, 0) },
  uPeekFogColor: { value: new Color('#eef2f5') },
  uReticleActive: { value: 0 },
  uReticleCenter: { value: new Vector3(0, 0, 0) },
  uReticleRadius: { value: 3.2 },
  uReticleColor: { value: new Color('#ffad1f') },
}

export const updateBlastReticleUniforms = (
  active: boolean,
  x = 0,
  y = 0,
  z = 0,
  radius = 3.2,
  colorHex = '#ffad1f',
  target: CameraPeekUniforms = cameraPeekUniforms,
) => {
  target.uReticleActive.value = active ? 1 : 0
  if (!active) return
  target.uReticleCenter.value.set(x, y, z)
  target.uReticleRadius.value = radius
  target.uReticleColor.value.set(colorHex)
}

const tempForward = new Vector3()
const tempRight = new Vector3()
const tempUp = new Vector3()
const tempWorldUp = new Vector3(0, 1, 0)
const tempFallbackUp = new Vector3(0, 0, 1)
const tempCenter = new Vector3()
const tempToCenter = new Vector3()
const tempHalfX = new Vector3()
const tempHalfY = new Vector3()
const tempHalfZ = new Vector3()
const defaultLocalMin = new Vector3(-0.5, -0.5, -0.5)
const defaultLocalMax = new Vector3(0.5, 0.5, 0.5)

/** Update the camera basis vectors driving the circular near-field cutaway. */
export const updateCameraPeekSphere = (
  cameraPosition: Vector3,
  cameraForward: Vector3,
  enabled: boolean,
  target: CameraPeekUniforms = cameraPeekUniforms,
  cameraMatrixWorld?: Matrix4,
  actor?: CameraPeekActor,
  drawRim = false,
) => {
  target.uPeekEnabled.value = enabled ? 1 : 0
  target.uPeekActor.value.x = 0
  target.uPeekExtraCount.value = 0
  target.uPeekDrawRim.value = 0
  if (!enabled) return
  target.uPeekCameraPos.value.copy(cameraPosition)
  tempForward.copy(cameraForward).normalize()
  target.uPeekCameraForward.value.copy(tempForward)
  if (cameraMatrixWorld) {
    const e = cameraMatrixWorld.elements
    tempRight.set(e[0], e[1], e[2]).normalize()
    tempUp.set(e[4], e[5], e[6]).normalize()
  } else {
    const refUp = Math.abs(tempForward.y) > 0.99 ? tempFallbackUp : tempWorldUp
    tempRight.crossVectors(tempForward, refUp).normalize()
    tempUp.crossVectors(tempRight, tempForward).normalize()
  }
  target.uPeekCameraRight.value.copy(tempRight)
  target.uPeekCameraUp.value.copy(tempUp)

  if (actor) appendCameraPeekActor(actor, drawRim, target)
}

/** Precompute each active body-sized window once per frame, never per brick. */
export const appendCameraPeekActor = (
  actor: CameraPeekActor,
  drawRim: boolean,
  target: CameraPeekUniforms = cameraPeekUniforms,
  story?: { radius: number; scale: number },
) => {
  if (!target.uPeekEnabled.value || target.uPeekExtraCount.value >= maxStoryApertures) return
  tempForward.set(actor.x, actor.y + actor.height * .52, actor.z).sub(target.uPeekCameraPos.value)
  const depth = tempForward.length()
  if (!Number.isFinite(depth) || depth < .1 || tempForward.dot(target.uPeekCameraForward.value) <= 0) return
  const extra = target.uPeekActor.value.x > 0 ? target.uPeekOthers.value[target.uPeekExtraCount.value++] : undefined
  const basis = extra?.basis ?? target.uPeekActorBasis.value
  const aperture = extra?.aperture ?? target.uPeekActor.value
  tempForward.divideScalar(depth)
  tempRight.crossVectors(tempForward, Math.abs(tempForward.y) > .99 ? tempFallbackUp : tempWorldUp).normalize()
  tempUp.crossVectors(tempRight, tempForward)
  basis.set(
    tempRight.x, tempRight.y, tempRight.z,
    tempUp.x, tempUp.y, tempUp.z,
    tempForward.x, tempForward.y, tempForward.z,
  )
  const radius = story?.radius ?? Math.min(4.2, Math.max(1.6, actor.height * .68))
  const scale = (story?.scale ?? 1) / depth
  // Include studs on the supporting plate, even for actors spawned at y=0.
  aperture.set(depth, actor.y + .7, radius * scale, (radius + (story ? 1.1 : 2.3)) * scale)
  const start = Math.max(0, depth - actorPeekReach(depth))
  if (extra) extra.startDepth = start
  else target.uPeekActorStart.value = start
  target.uPeekDrawRim.value = drawRim ? 1 : 0
}

export const updateCameraPeekExemptBounds = (
  exemptBounds?: Box3,
  target: CameraPeekUniforms = cameraPeekUniforms,
) => {
  if (!exemptBounds || exemptBounds.isEmpty()) {
    target.uPeekHasExempt.value = 0
    return
  }
  target.uPeekHasExempt.value = 1
  target.uPeekExemptMin.value.copy(exemptBounds.min)
  target.uPeekExemptMax.value.copy(exemptBounds.max)
}

const smoothstep = (edge0: number, edge1: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

/**
 * Computes whole-brick visibility alpha in [0, 1]:
 * - 0.0: foreground brick touches the central clear circle -> completely hidden.
 * - (0, 1): the body is hidden but its edge lines remain.
 * - 1.0: the brick stays solid.
 */
export const getBrickObbCameraPeekAlpha = (
  worldMatrix: Matrix4,
  localBox: Box3,
  uniforms: CameraPeekUniforms = cameraPeekUniforms,
) => {
  if (uniforms.uPeekEnabled.value <= 0.5) return 1
  const e = worldMatrix.elements
  const lcx = (localBox.min.x + localBox.max.x) * 0.5
  const lcy = (localBox.min.y + localBox.max.y) * 0.5
  const lcz = (localBox.min.z + localBox.max.z) * 0.5
  const lhx = (localBox.max.x - localBox.min.x) * 0.5
  const lhy = (localBox.max.y - localBox.min.y) * 0.5
  const lhz = (localBox.max.z - localBox.min.z) * 0.5

  tempCenter.set(
    e[0] * lcx + e[4] * lcy + e[8] * lcz + e[12],
    e[1] * lcx + e[5] * lcy + e[9] * lcz + e[13],
    e[2] * lcx + e[6] * lcy + e[10] * lcz + e[14],
  )
  if (uniforms.uPeekHasExempt.value > 0.5) {
    const exMin = uniforms.uPeekExemptMin.value
    const exMax = uniforms.uPeekExemptMax.value
    if (
      tempCenter.x >= exMin.x && tempCenter.x <= exMax.x
      && tempCenter.y >= exMin.y && tempCenter.y <= exMax.y
      && tempCenter.z >= exMin.z && tempCenter.z <= exMax.z
    ) return 1
  }
  tempHalfX.set(e[0] * lhx, e[1] * lhx, e[2] * lhx)
  tempHalfY.set(e[4] * lhy, e[5] * lhy, e[6] * lhy)
  tempHalfZ.set(e[8] * lhz, e[9] * lhz, e[10] * lhz)

  tempToCenter.subVectors(tempCenter, uniforms.uPeekCameraPos.value)
  const fwd = uniforms.uPeekCameraForward.value
  const right = uniforms.uPeekCameraRight.value
  const up = uniforms.uPeekCameraUp.value

  const cz = tempToCenter.dot(fwd)
  const ez = Math.abs(tempHalfX.dot(fwd)) + Math.abs(tempHalfY.dot(fwd)) + Math.abs(tempHalfZ.dot(fwd))
  const nearestDepth = cz - ez
  const actor = uniforms.uPeekActor.value
  if (cz + ez <= 0 || (!actor.x && nearestDepth >= uniforms.uPeekCutDepth.value)) return 1

  const cx = tempToCenter.dot(right)
  const cy = tempToCenter.dot(up)
  const ex = Math.abs(tempHalfX.dot(right)) + Math.abs(tempHalfY.dot(right)) + Math.abs(tempHalfZ.dot(right))
  const ey = Math.abs(tempHalfX.dot(up)) + Math.abs(tempHalfY.dot(up)) + Math.abs(tempHalfZ.dot(up))
  const nearestX = Math.max(0, Math.abs(cx) - ex)
  const nearestY = Math.max(0, Math.abs(cy) - ey)
  const minAngTan = Math.hypot(nearestX, nearestY) / Math.max(0.5, cz)

  const lensAlpha = nearestDepth >= uniforms.uPeekCutDepth.value ? 1
    : smoothstep(uniforms.uPeekInnerTan.value, uniforms.uPeekOuterTan.value, minAngTan)
  if (!actor.x) return lensAlpha
  let alpha = actorPeekAlpha(uniforms.uPeekActorBasis.value, actor, uniforms.uPeekActorStart.value,
    uniforms.uPeekCameraPos.value.y, lensAlpha)
  alpha = lensAlpha + (alpha - lensAlpha) * uniforms.uPeekActorMix.value
  for (let i = 0; i < uniforms.uPeekExtraCount.value && alpha > 0; i++) {
    const extra = uniforms.uPeekOthers.value[i]
    alpha = Math.min(alpha, actorPeekAlpha(extra.basis, extra.aperture, extra.startDepth,
      uniforms.uPeekCameraPos.value.y, lensAlpha))
  }
  return alpha
}

// Keep the world-space scratch vectors intact for the next actor's projection.
const along = (v: Vector3, basis: Matrix3, row: number) => {
  const b = basis.elements
  return v.x * b[row] + v.y * b[row + 3] + v.z * b[row + 6]
}
const extent = (basis: Matrix3, row: number) => Math.abs(along(tempHalfX, basis, row))
  + Math.abs(along(tempHalfY, basis, row)) + Math.abs(along(tempHalfZ, basis, row))

const actorPeekAlpha = (basis: Matrix3, actor: Vector4, start: number, cameraY: number, lensAlpha: number) => {
  const top = tempCenter.y + Math.abs(tempHalfX.y) + Math.abs(tempHalfY.y) + Math.abs(tempHalfZ.y)
  if (top <= actor.y) {
    // A low uphill terrace can block the lens without supporting this actor.
    if (cameraY >= top) return 1
    const x = Math.abs(tempToCenter.x - basis.elements[2] * actor.x)
    const z = Math.abs(tempToCenter.z - basis.elements[8] * actor.x)
    if (x <= .25 + Math.abs(tempHalfX.x) + Math.abs(tempHalfY.x) + Math.abs(tempHalfZ.x)
      && z <= .25 + Math.abs(tempHalfX.z) + Math.abs(tempHalfY.z) + Math.abs(tempHalfZ.z)) return 1
  }
  // Centres can lie behind the eye or the actor while the brick still blocks
  // the shot. Intersect its signed depth interval with the actual segment.
  const z = along(tempToCenter, basis, 2)
  const ez = extent(basis, 2)
  if (z - ez >= actor.x) return 1
  const far = Math.min(actor.x, z + ez)
  if (far <= start) return lensAlpha
  const dx = Math.max(0, Math.abs(along(tempToCenter, basis, 0)) - extent(basis, 0))
  const dy = Math.max(0, Math.abs(along(tempToCenter, basis, 1)) - extent(basis, 1))
  const angle = Math.hypot(dx, dy) / Math.max(.5, far)
  // Keep lateral scenery at the subject plane unless it overlaps the body itself.
  if (z >= actor.x && angle >= actor.z) return 1
  return Math.min(lensAlpha, smoothstep(actor.z, actor.w, angle))
}

/** Returns true when a brick's OBB is hidden/dissolved enough to allow clicking through it. */
export const isBrickObbInsideCameraPeek = (
  worldMatrix: Matrix4,
  localBox: Box3,
  uniforms: CameraPeekUniforms = cameraPeekUniforms,
) => {
  if (uniforms.uPeekEnabled.value <= 0.5) return false
  const alpha = getBrickObbCameraPeekAlpha(worldMatrix, localBox, uniforms)
  return 1 - (1 - alpha) * uniforms.uPeekVisualMix.value < CAMERA_PEEK_RAYCAST_ALPHA_THRESHOLD
}

// Quick previews and unbatched glass have no LDraw picking BVH. Filter only
// actual hits, leaving the original picking behaviour intact when unselected.
const peekHitMatrix = new Matrix4()
const unitBox = new Box3(defaultLocalMin, defaultLocalMax)
export function raycastPeekInstances(this: InstancedMesh, ray: Raycaster, hits: Intersection[]) {
  let write = hits.length
  InstancedMesh.prototype.raycast.call(this, ray, hits)
  if (!cameraPeekUniforms.uPeekActor.value.x) return
  for (let i = write; i < hits.length; i++) {
    const hit = hits[i]
    this.getMatrixAt(hit.instanceId!, peekHitMatrix)
    if (!isBrickObbInsideCameraPeek(peekHitMatrix.premultiply(this.matrixWorld), unitBox)) hits[write++] = hit
  }
  hits.length = write
}

export function raycastPeekMesh(this: Mesh, ray: Raycaster, hits: Intersection[]) {
  if (cameraPeekUniforms.uPeekActor.value.x && this.geometry.boundingBox
    && isBrickObbInsideCameraPeek(this.matrixWorld, this.geometry.boundingBox)) return
  Mesh.prototype.raycast.call(this, ray, hits)
}

const PEEK_VERTEX_PARS = /* glsl */ `
uniform vec3 uPeekCameraPos;
uniform vec3 uPeekCameraForward;
uniform vec3 uPeekCameraRight;
uniform vec3 uPeekCameraUp;
uniform float uPeekCutDepth;
uniform float uPeekInnerTan;
uniform float uPeekOuterTan;
uniform float uPeekEnabled;
uniform float uPeekActorMix;
uniform mat3 uPeekActorBasis;
uniform vec4 uPeekActor;
uniform float uPeekActorStart;
uniform float uPeekHasExempt;
uniform vec3 uPeekExemptMin;
uniform vec3 uPeekExemptMax;
varying vec3 vPeekWorldPos;
varying float vPeekAlpha;

struct PeekActor { mat3 basis; vec4 aperture; float startDepth; };
uniform int uPeekExtraCount;
uniform PeekActor uPeekOthers[${maxStoryApertures}];

float actorPeekAlpha(mat3 basis, vec4 actor, float startDepth, vec3 toCenter,
                     vec3 halfX, vec3 halfY, vec3 halfZ, float top, float lensAlpha) {
  if (top <= actor.y) {
    if (uPeekCameraPos.y >= top) return 1.0;
    vec2 feet = vec2(basis[0].z, basis[2].z) * actor.x;
    vec2 footprint = abs(halfX.xz) + abs(halfY.xz) + abs(halfZ.xz) + vec2(0.25);
    if (all(lessThanEqual(abs(toCenter.xz - feet), footprint))) return 1.0;
  }
  vec3 at = basis * toCenter;
  vec3 extent = abs(basis * halfX) + abs(basis * halfY) + abs(basis * halfZ);
  if (at.z - extent.z >= actor.x) return 1.0;
  float farDepth = min(actor.x, at.z + extent.z);
  if (farDepth <= startDepth) return lensAlpha;
  float angle = length(max(vec2(0.0), abs(at.xy) - extent.xy)) / max(0.5, farDepth);
  if (at.z >= actor.x && angle >= actor.z) return 1.0;
  return min(lensAlpha, smoothstep(actor.z, actor.w, angle));
}

float computePeekAlpha(vec3 center, vec3 halfX, vec3 halfY, vec3 halfZ) {
  if (uPeekEnabled <= 0.5) return 1.0;
  if (uPeekHasExempt > 0.5 && all(greaterThanEqual(center, uPeekExemptMin)) && all(lessThanEqual(center, uPeekExemptMax))) return 1.0;
  vec3 toCenter = center - uPeekCameraPos;
  float cz = dot(toCenter, uPeekCameraForward);
  float ez = abs(dot(halfX, uPeekCameraForward)) + abs(dot(halfY, uPeekCameraForward)) + abs(dot(halfZ, uPeekCameraForward));
  if (cz + ez <= 0.0) return 1.0;
  float lensAlpha = 1.0;
  if (cz - ez < uPeekCutDepth) {
    float cx = dot(toCenter, uPeekCameraRight);
    float cy = dot(toCenter, uPeekCameraUp);
    float ex = abs(dot(halfX, uPeekCameraRight)) + abs(dot(halfY, uPeekCameraRight)) + abs(dot(halfZ, uPeekCameraRight));
    float ey = abs(dot(halfX, uPeekCameraUp)) + abs(dot(halfY, uPeekCameraUp)) + abs(dot(halfZ, uPeekCameraUp));
    float nearestX = max(0.0, abs(cx) - ex);
    float nearestY = max(0.0, abs(cy) - ey);
    float minAngTan = length(vec2(nearestX, nearestY)) / max(0.5, cz);
    lensAlpha = smoothstep(uPeekInnerTan, uPeekOuterTan, minAngTan);
  }
  if (uPeekActor.x <= 0.0) return lensAlpha;
  float top = center.y + abs(halfX.y) + abs(halfY.y) + abs(halfZ.y);
  float alpha = actorPeekAlpha(uPeekActorBasis, uPeekActor, uPeekActorStart, toCenter, halfX, halfY, halfZ, top, lensAlpha);
  alpha = mix(lensAlpha, alpha, uPeekActorMix);
  for (int i = 0; i < ${maxStoryApertures}; i++) {
    if (i >= uPeekExtraCount || alpha <= 0.0) break;
    alpha = min(alpha, actorPeekAlpha(uPeekOthers[i].basis, uPeekOthers[i].aperture, uPeekOthers[i].startDepth,
      toCenter, halfX, halfY, halfZ, top, lensAlpha));
  }
  return alpha;
}
`

const PEEK_FRAGMENT_PARS = /* glsl */ `
uniform float uPeekEnabled;
uniform float uPeekVisualMix;
uniform vec3 uPeekFogColor;
uniform float uReticleActive;
uniform vec3 uReticleCenter;
uniform float uReticleRadius;
uniform vec3 uReticleColor;
varying vec3 vPeekWorldPos;
varying float vPeekAlpha;
// Stable per-pixel coverage keeps depth writes and existing draw batches intact.
float peekCoverageRank() {
  vec2 p = mod(floor(gl_FragCoord.xy), 4.0);
  vec2 lo = mod(p, 2.0);
  vec2 hi = floor(p * 0.5);
  float a = mod(lo.x + lo.y, 2.0) * 2.0 + lo.y;
  float b = mod(hi.x + hi.y, 2.0) * 2.0 + hi.y;
  return (4.0 * a + b + 0.5) / 16.0;
}

`

/**
 * Inside the clear circle or outer wireframe ring: solid brick body is hidden (discard)
 * so the inner circle is completely open and the outer ring shows crisp CAD wireframe only.
 * Also projects the catapult/priest spherical skill reticle directly onto arbitrary brick surfaces.
 */
const PEEK_BODY_FRAGMENT_DISSOLVE = /* glsl */ `
if (uPeekEnabled > 0.5 && vPeekAlpha < 0.999) {
  float solidCoverage = mix(1.0, smoothstep(0.52, 0.995, vPeekAlpha), uPeekVisualMix);
  float rank = peekCoverageRank();
  #ifdef PEEK_LOCAL_BOX
    // Derivatives must be evaluated before entering the per-pixel coverage branch.
    vec3 gradient = fwidth(vPeekBoxCoord);
  #endif
  if (rank > solidCoverage) {
    #ifdef PEEK_LOCAL_BOX
      // Sketch the existing local-box rim only, without adding a draw call.
      if (uPeekDrawRim < 0.5 || vPeekAlpha <= 0.001
          || rank > solidCoverage + (1.0 - solidCoverage) * smoothstep(0.0, 0.28, vPeekAlpha)) discard;
      vec3 edgePixels = abs(1.0 - abs(vPeekBoxCoord)) / max(gradient, vec3(0.00001));
      edgePixels += step(gradient, vec3(0.00001)) * 2.0;
      if (min(min(edgePixels.x, edgePixels.y), edgePixels.z) > 1.1) discard;
      gl_FragColor = vec4(0.045, 0.105, 0.18, 1.0);
    #else
      discard;
    #endif
  }
}
if (uReticleActive > 0.5) {
  float retDist = length(vPeekWorldPos - uReticleCenter);
  if (retDist <= uReticleRadius + 0.14) {
    float retRing = smoothstep(uReticleRadius - 0.34, uReticleRadius - 0.16, retDist)
      * (1.0 - smoothstep(uReticleRadius - 0.04, uReticleRadius + 0.08, retDist));
    float retCore = 1.0 - smoothstep(0.0, 0.28, retDist);
    float retFill = (1.0 - smoothstep(0.0, uReticleRadius, retDist)) * 0.18;
    float retBlend = clamp(retRing * 0.88 + retCore * 0.75 + retFill, 0.0, 0.92);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, uReticleColor, retBlend);
  }
}
`

/**
 * Edge lines vanish inside the central clear circle (vPeekAlpha == 0),
 * and stay crisp as architectural wireframe in the outer ring (0 < vPeekAlpha < 1).
 */
const PEEK_LINE_FRAGMENT_DISSOLVE = /* glsl */ `
if (uPeekEnabled > 0.5 && vPeekAlpha < 0.999) {
  float rimCoverage = vPeekAlpha <= 0.001 ? 0.0 : smoothstep(0.0, 0.28, vPeekAlpha);
  if (peekCoverageRank() > mix(1.0, rimCoverage, uPeekVisualMix)) discard;
  gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.08, 0.14, 0.24),
    (1.0 - vPeekAlpha) * uPeekVisualMix);
}
`

const attachSharedUniforms = (shader: WebGLProgramParametersWithUniforms) => {
  shader.uniforms.uPeekCameraPos = cameraPeekUniforms.uPeekCameraPos
  shader.uniforms.uPeekCameraForward = cameraPeekUniforms.uPeekCameraForward
  shader.uniforms.uPeekCameraRight = cameraPeekUniforms.uPeekCameraRight
  shader.uniforms.uPeekCameraUp = cameraPeekUniforms.uPeekCameraUp
  shader.uniforms.uPeekCutDepth = cameraPeekUniforms.uPeekCutDepth
  shader.uniforms.uPeekInnerTan = cameraPeekUniforms.uPeekInnerTan
  shader.uniforms.uPeekOuterTan = cameraPeekUniforms.uPeekOuterTan
  shader.uniforms.uPeekEnabled = cameraPeekUniforms.uPeekEnabled
  shader.uniforms.uPeekVisualMix = cameraPeekUniforms.uPeekVisualMix
  shader.uniforms.uPeekActorMix = cameraPeekUniforms.uPeekActorMix
  shader.uniforms.uPeekActorBasis = cameraPeekUniforms.uPeekActorBasis
  shader.uniforms.uPeekActor = cameraPeekUniforms.uPeekActor
  shader.uniforms.uPeekActorStart = cameraPeekUniforms.uPeekActorStart
  shader.uniforms.uPeekExtraCount = cameraPeekUniforms.uPeekExtraCount
  shader.uniforms.uPeekOthers = cameraPeekUniforms.uPeekOthers
  shader.uniforms.uPeekDrawRim = cameraPeekUniforms.uPeekDrawRim
  shader.uniforms.uPeekHasExempt = cameraPeekUniforms.uPeekHasExempt
  shader.uniforms.uPeekExemptMin = cameraPeekUniforms.uPeekExemptMin
  shader.uniforms.uPeekExemptMax = cameraPeekUniforms.uPeekExemptMax
  shader.uniforms.uPeekFogColor = cameraPeekUniforms.uPeekFogColor
  shader.uniforms.uReticleActive = cameraPeekUniforms.uReticleActive
  shader.uniforms.uReticleCenter = cameraPeekUniforms.uReticleCenter
  shader.uniforms.uReticleRadius = cameraPeekUniforms.uReticleRadius
  shader.uniforms.uReticleColor = cameraPeekUniforms.uReticleColor
}

export const cameraPeekStandardProgramCacheKey = () => 'camera-peek-wireframe-standard-v10'
export const cameraPeekMergedStandardProgramCacheKey = () => 'camera-peek-wireframe-merged-v10'
export const cameraPeekLineProgramCacheKey = () => 'camera-peek-wireframe-line-v12'

/** The same local box drives a detailed mould, a quick preview box and its wire. */
export const createCameraPeekStandardCompile = (localBox?: Box3, wire = false) => {
  const minVec = localBox ? localBox.min.clone() : defaultLocalMin.clone()
  const maxVec = localBox ? localBox.max.clone() : defaultLocalMax.clone()
  return (shader: WebGLProgramParametersWithUniforms) => {
    attachSharedUniforms(shader)
    shader.uniforms.uPeekLocalMin = { value: minVec }
    shader.uniforms.uPeekLocalMax = { value: maxVec }
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uPeekLocalMin;
        uniform vec3 uPeekLocalMax;
        varying vec3 vPeekBoxCoord;
        ${PEEK_VERTEX_PARS}`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        mat4 peekBrickMat = modelMatrix;
        #ifdef USE_INSTANCING
          peekBrickMat = modelMatrix * instanceMatrix;
        #endif
        vPeekWorldPos = (peekBrickMat * vec4(transformed, 1.0)).xyz;
        vec3 peekLocalCenter = (uPeekLocalMin + uPeekLocalMax) * 0.5;
        vec3 peekLocalHalf = (uPeekLocalMax - uPeekLocalMin) * 0.5;
        vPeekBoxCoord = (transformed - peekLocalCenter) / max(peekLocalHalf, vec3(0.00001));
        vec3 peekWorldCenter = (peekBrickMat * vec4(peekLocalCenter, 1.0)).xyz;
        vPeekAlpha = computePeekAlpha(
          peekWorldCenter,
          peekBrickMat[0].xyz * peekLocalHalf.x,
          peekBrickMat[1].xyz * peekLocalHalf.y,
          peekBrickMat[2].xyz * peekLocalHalf.z
        );`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        #define PEEK_LOCAL_BOX
        varying vec3 vPeekBoxCoord;
        uniform float uPeekDrawRim;
        ${PEEK_FRAGMENT_PARS}`,
      )
      .replace(
        '#include <tonemapping_fragment>',
        `${wire ? PEEK_LINE_FRAGMENT_DISSOLVE : PEEK_BODY_FRAGMENT_DISSOLVE}\n#include <tonemapping_fragment>`,
      )
  }
}

/** Default OBB compiler for single bricks without an explicit boundingBox. */
export const applyCameraPeekToStandardShader = createCameraPeekStandardCompile()
export const applyCameraPeekToBoxWireShader = createCameraPeekStandardCompile(undefined, true)

/** Merged prints disappear together with their supporting brick. */
export const applyCameraPeekToMergedStandardShader = (shader: WebGLProgramParametersWithUniforms) => {
  attachSharedUniforms(shader)
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      `#include <common>
      attribute vec3 aPeekBoxMin;
      attribute vec3 aPeekBoxMax;
      ${PEEK_VERTEX_PARS}`,
    )
    .replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      vPeekWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
      vec3 peekWorldMin = (modelMatrix * vec4(aPeekBoxMin, 1.0)).xyz;
      vec3 peekWorldMax = (modelMatrix * vec4(aPeekBoxMax, 1.0)).xyz;
      vec3 peekLo = min(peekWorldMin, peekWorldMax);
      vec3 peekHi = max(peekWorldMin, peekWorldMax);
      vec3 peekCenter = (peekLo + peekHi) * 0.5;
      vec3 peekHalf = (peekHi - peekLo) * 0.5;
      vPeekAlpha = computePeekAlpha(peekCenter, vec3(peekHalf.x, 0.0, 0.0), vec3(0.0, peekHalf.y, 0.0), vec3(0.0, 0.0, peekHalf.z));`,
    )
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>\n${PEEK_FRAGMENT_PARS}`,
    )
    .replace(
      '#include <tonemapping_fragment>',
      `${PEEK_BODY_FRAGMENT_DISSOLVE}\n#include <tonemapping_fragment>`,
    )
}

/** Merged lines carry per-segment bounds. Individual glass uses its mould's local box. */
type InkTable = { value: DataTexture | null }
const compilePeekLines = (shader: WebGLProgramParametersWithUniforms, localBox?: Box3, table?: InkTable) => {
  attachSharedUniforms(shader)
  if (table) shader.uniforms.uPeekBrickTable = table
  if (localBox) {
    shader.uniforms.aPeekBoxMin = { value: localBox.min }
    shader.uniforms.aPeekBoxMax = { value: localBox.max }
  }
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      `#include <common>
      ${table ? `
      attribute float aPeekBrickIndex;
      uniform highp sampler2D uPeekBrickTable;` : `
      ${localBox ? 'uniform' : 'attribute'} vec3 aPeekBoxMin;
      ${localBox ? 'uniform' : 'attribute'} vec3 aPeekBoxMax;`}
      ${PEEK_VERTEX_PARS}`,
    )
    .replace(
      'vec4 end = modelViewMatrix * vec4( instanceEnd, 1.0 );',
      `vec4 end = modelViewMatrix * vec4( instanceEnd, 1.0 );
      vec3 peekLocalPos = ( position.y < 0.5 ) ? instanceStart : instanceEnd;
      vPeekWorldPos = ( modelMatrix * vec4( peekLocalPos, 1.0 ) ).xyz;
      ${table ? `
      vPeekAlpha = 1.0;
      if (uPeekEnabled > 0.5) {
      int brickIndex = int(aPeekBrickIndex);
      ivec2 coord = ivec2((brickIndex % 256) * 2, brickIndex / 256);
      vec3 aPeekBoxMin = texelFetch(uPeekBrickTable, coord, 0).xyz;
      vec3 aPeekBoxMax = texelFetch(uPeekBrickTable, coord + ivec2(1, 0), 0).xyz;` : ''}
      vec3 peekWorldMin = ( modelMatrix * vec4( aPeekBoxMin, 1.0 ) ).xyz;
      vec3 peekWorldMax = ( modelMatrix * vec4( aPeekBoxMax, 1.0 ) ).xyz;
      vec3 peekLo = min( peekWorldMin, peekWorldMax );
      vec3 peekHi = max( peekWorldMin, peekWorldMax );
      vec3 peekCenter = ( peekLo + peekHi ) * 0.5;
      vec3 peekHalf = ( peekHi - peekLo ) * 0.5;
      vPeekAlpha = ${localBox ? 'uPeekActor.x <= 0.0 ? 1.0 :' : ''} computePeekAlpha( peekCenter, vec3( peekHalf.x, 0.0, 0.0 ), vec3( 0.0, peekHalf.y, 0.0 ), vec3( 0.0, 0.0, peekHalf.z ) );
      ${table ? '}' : ''}`,
    )
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>\n${PEEK_FRAGMENT_PARS}`,
    )
    .replace(
      '#include <tonemapping_fragment>',
      `${PEEK_LINE_FRAGMENT_DISSOLVE}\n#include <tonemapping_fragment>`,
    )
}

const compileMouldLines = (shader: WebGLProgramParametersWithUniforms, table?: InkTable) => {
  compilePeekLines(shader, undefined, table)
  // Use the nearer endpoint for the whole stroke. Unlike a cell-wide
  // distance this stays continuous across cell boundaries and camera orbits.
  // The CPU can omit .21-stud facets at <= 4 px/stud once they are invisible.
  shader.vertexShader = shader.vertexShader
    .replace('dir = normalize( dir );', `
      float inkDensity = 0.5 * resolution.y * abs(projectionMatrix[1][1])
        / max(0.0001, min(clipStart.w, clipEnd.w));
      float inkNear = smoothstep(5.25, 14.0, inkDensity);
      // Cap off-axis perspective stretch so the CPU micro-edge cutoff
      // never removes strokes that are still visible.
      float inkLength = min(length(dir) * resolution.y * 0.5, length(end.xyz - start.xyz) * inkDensity);
      float inkDetail = mix(smoothstep(0.86, 1.75, inkLength), 1.0, inkNear);
      float inkWidth = mix(inkDensity / (inkDensity + 3.6), 1.0, inkNear) * inkDetail;
      dir = normalize( dir );`)
    .replace('offset += - dir;', 'offset -= dir * inkNear;')
    .replace('offset += dir;', 'offset += dir * inkNear;')
    .replace('offset *= linewidth;', 'offset *= linewidth * inkWidth;')
  // LineSegments2 expands an edge across its supporting faces without
  // changing depth. At glancing angles that cuts holes in the 1px stroke.
  // Pull only the mould ink forward by 0.45 screen pixels in view depth,
  // capped at .035 stud so distant back edges stay behind the front wall.
  // Keep clip.xy, depth testing, selection and the camera cutaway intact.
  shader.vertexShader = shader.vertexShader.replace('gl_Position = clip;', `
    if (perspective && clip.w > 0.0) {
      clip.z += projectionMatrix[3][2] * min(0.9 / (projectionMatrix[1][1] * resolution.y), 0.035 / clip.w);
    }
    gl_Position = clip;`)
}
export const applyCameraPeekToLineShader = (shader: WebGLProgramParametersWithUniforms) => compileMouldLines(shader)
export const attachIndexedPeekToLineMaterial = <T extends Material>(material: T, table: InkTable, enabled = cameraPeekUniforms.uPeekEnabled): T => {
  material.onBeforeCompile = shader => {
    compileMouldLines(shader, table)
    shader.uniforms.uPeekEnabled = enabled
  }
  material.customProgramCacheKey = () => cameraPeekLineProgramCacheKey() + '-indexed'
  return material
}
export const createCameraPeekLocalLineCompile = (localBox: Box3) =>
  (shader: WebGLProgramParametersWithUniforms) => compilePeekLines(shader, localBox)

export const attachCameraPeekToStandardMaterial = <T extends Material>(material: T, localBox?: Box3): T => {
  material.onBeforeCompile = createCameraPeekStandardCompile(localBox)
  material.customProgramCacheKey = cameraPeekStandardProgramCacheKey
  return material
}

export const attachCameraPeekToMergedStandardMaterial = <T extends Material>(material: T): T => {
  material.onBeforeCompile = applyCameraPeekToMergedStandardShader
  material.customProgramCacheKey = cameraPeekMergedStandardProgramCacheKey
  return material
}

export const attachCameraPeekToLineMaterial = <T extends Material>(material: T): T => {
  material.onBeforeCompile = applyCameraPeekToLineShader
  material.customProgramCacheKey = cameraPeekLineProgramCacheKey
  return material
}

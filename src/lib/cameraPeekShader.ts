import { Box3, Color, Matrix4, Vector3, type Material, type WebGLProgramParametersWithUniforms } from 'three'

export const CAMERA_PEEK_FORWARD_OFFSET = 2.0
export const CAMERA_PEEK_INNER_RADIUS = 3.2
export const CAMERA_PEEK_OUTER_RADIUS = 6.2
export const CAMERA_PEEK_RAYCAST_THRESHOLD = 0.45

export type CameraPeekUniforms = {
  uPeekCenter: { value: Vector3 }
  uPeekInnerRadius: { value: number }
  uPeekOuterRadius: { value: number }
  uPeekEnabled: { value: number }
  uPeekFogColor: { value: Color }
}

/** Shared GPU uniform objects updated once per rendered frame from the active camera. */
export const cameraPeekUniforms: CameraPeekUniforms = {
  uPeekCenter: { value: new Vector3(0, 0, 0) },
  uPeekInnerRadius: { value: CAMERA_PEEK_INNER_RADIUS },
  uPeekOuterRadius: { value: CAMERA_PEEK_OUTER_RADIUS },
  uPeekEnabled: { value: 0 },
  uPeekFogColor: { value: new Color('#eef2f5') },
}

const tempForward = new Vector3()
const tempDelta = new Vector3()
const tempAxisX = new Vector3()
const tempAxisY = new Vector3()
const tempAxisZ = new Vector3()
const tempLocalPeek = new Vector3()
const tempClamped = new Vector3()
const defaultLocalMin = new Vector3(-0.5, -0.5, -0.5)
const defaultLocalMax = new Vector3(0.5, 0.5, 0.5)

/** Position the cutaway sphere directly in front of the camera lens. */
export const updateCameraPeekSphere = (
  cameraPosition: Vector3,
  cameraForward: Vector3,
  enabled: boolean,
  target: CameraPeekUniforms = cameraPeekUniforms,
) => {
  target.uPeekEnabled.value = enabled ? 1 : 0
  if (!enabled) return
  tempForward.copy(cameraForward).normalize()
  target.uPeekCenter.value.copy(cameraPosition).addScaledVector(tempForward, CAMERA_PEEK_FORWARD_OFFSET)
}

const getCutRadius = (uniforms: CameraPeekUniforms) => {
  const inner = uniforms.uPeekInnerRadius.value
  const outer = uniforms.uPeekOuterRadius.value
  return inner + (outer - inner) * CAMERA_PEEK_RAYCAST_THRESHOLD
}

/** Exact distance from the peek sphere center to a brick's oriented bounding box. */
export const getBrickObbCameraPeekDistance = (
  worldMatrix: Matrix4,
  localBox: Box3,
  uniforms: CameraPeekUniforms = cameraPeekUniforms,
) => {
  const e = worldMatrix.elements
  tempDelta.set(
    uniforms.uPeekCenter.value.x - e[12],
    uniforms.uPeekCenter.value.y - e[13],
    uniforms.uPeekCenter.value.z - e[14],
  )
  tempAxisX.set(e[0], e[1], e[2])
  tempAxisY.set(e[4], e[5], e[6])
  tempAxisZ.set(e[8], e[9], e[10])
  const lenSqX = Math.max(1e-8, tempAxisX.lengthSq())
  const lenSqY = Math.max(1e-8, tempAxisY.lengthSq())
  const lenSqZ = Math.max(1e-8, tempAxisZ.lengthSq())
  tempLocalPeek.set(
    tempDelta.dot(tempAxisX) / lenSqX,
    tempDelta.dot(tempAxisY) / lenSqY,
    tempDelta.dot(tempAxisZ) / lenSqZ,
  )
  tempClamped.copy(tempLocalPeek).clamp(localBox.min, localBox.max)
  const dx = (tempLocalPeek.x - tempClamped.x) * Math.sqrt(lenSqX)
  const dy = (tempLocalPeek.y - tempClamped.y) * Math.sqrt(lenSqY)
  const dz = (tempLocalPeek.z - tempClamped.z) * Math.sqrt(lenSqZ)
  return Math.hypot(dx, dy, dz)
}

/** Returns true when a brick's OBB is dissolved enough to allow clicking through it. */
export const isBrickObbInsideCameraPeek = (
  worldMatrix: Matrix4,
  localBox: Box3,
  uniforms: CameraPeekUniforms = cameraPeekUniforms,
) => {
  if (uniforms.uPeekEnabled.value <= 0.5) return false
  return getBrickObbCameraPeekDistance(worldMatrix, localBox, uniforms) < getCutRadius(uniforms)
}

/** Returns true when a world-space point lies inside the dissolved portion of the peek sphere. */
export const isPointInsideCameraPeek = (
  point: Vector3,
  uniforms: CameraPeekUniforms = cameraPeekUniforms,
) => {
  if (uniforms.uPeekEnabled.value <= 0.5) return false
  const cutRadius = getCutRadius(uniforms)
  return point.distanceToSquared(uniforms.uPeekCenter.value) < cutRadius * cutRadius
}

const PEEK_FRAGMENT_PARS = /* glsl */ `
uniform float uPeekInnerRadius;
uniform float uPeekOuterRadius;
uniform float uPeekEnabled;
uniform vec3 uPeekFogColor;
varying vec3 vPeekWorldPos;
varying float vPeekBrickDist;
`

/** Whole-brick grainy mist dissolve: every pixel of a touched brick shares vPeekBrickDist. */
const PEEK_BODY_FRAGMENT_DISSOLVE = /* glsl */ `
if (uPeekEnabled > 0.5 && vPeekBrickDist < uPeekOuterRadius) {
  float peekT = clamp((vPeekBrickDist - uPeekInnerRadius) / max(0.001, uPeekOuterRadius - uPeekInnerRadius), 0.0, 1.0);
  if (peekT <= 0.001) discard;
  vec2 peekPx = gl_FragCoord.xy;
  float peekIgn = fract(52.9829189 * fract(dot(peekPx, vec2(0.06711056, 0.00583715))));
  float peekWorldGrain = fract(sin(dot(floor(vPeekWorldPos * 24.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  float peekGrain = mix(peekIgn, peekWorldGrain, 0.35);
  float peekDensity = smoothstep(0.0, 1.0, peekT);
  if (peekDensity <= peekGrain) discard;
  float peekMist = pow(1.0 - peekDensity, 1.35) * (0.72 + 0.28 * peekWorldGrain);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, uPeekFogColor, clamp(peekMist, 0.0, 0.88));
}
`

/** Edge lines fade out ahead of the brick body so fading bricks never leave hollow wireframe cages. */
const PEEK_LINE_FRAGMENT_DISSOLVE = /* glsl */ `
if (uPeekEnabled > 0.5 && vPeekBrickDist < uPeekOuterRadius) {
  float peekT = clamp((vPeekBrickDist - uPeekInnerRadius) / max(0.001, uPeekOuterRadius - uPeekInnerRadius), 0.0, 1.0);
  float peekLineDensity = smoothstep(0.35, 0.94, peekT);
  if (peekLineDensity <= 0.001) discard;
  vec2 peekPx = gl_FragCoord.xy;
  float peekIgn = fract(52.9829189 * fract(dot(peekPx, vec2(0.06711056, 0.00583715))));
  if (peekLineDensity <= peekIgn) discard;
  gl_FragColor.rgb = mix(gl_FragColor.rgb, uPeekFogColor, clamp(1.0 - peekLineDensity, 0.0, 0.85));
}
`

const attachSharedUniforms = (shader: WebGLProgramParametersWithUniforms) => {
  shader.uniforms.uPeekCenter = cameraPeekUniforms.uPeekCenter
  shader.uniforms.uPeekInnerRadius = cameraPeekUniforms.uPeekInnerRadius
  shader.uniforms.uPeekOuterRadius = cameraPeekUniforms.uPeekOuterRadius
  shader.uniforms.uPeekEnabled = cameraPeekUniforms.uPeekEnabled
  shader.uniforms.uPeekFogColor = cameraPeekUniforms.uPeekFogColor
}

export const cameraPeekStandardProgramCacheKey = () => 'camera-peek-obb-standard-v2'
export const cameraPeekMergedStandardProgramCacheKey = () => 'camera-peek-merged-standard-v2'
export const cameraPeekLineProgramCacheKey = () => 'camera-peek-aabb-line-v2'

/** Injects whole-brick OBB grainy-mist cutaway into MeshStandardMaterial (instanced or single). */
export const createCameraPeekStandardCompile = (localBox?: Box3) => {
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
        uniform vec3 uPeekCenter;
        uniform vec3 uPeekLocalMin;
        uniform vec3 uPeekLocalMax;
        varying vec3 vPeekWorldPos;
        varying float vPeekBrickDist;`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        mat4 peekBrickMat = modelMatrix;
        #ifdef USE_INSTANCING
          peekBrickMat = modelMatrix * instanceMatrix;
        #endif
        vPeekWorldPos = (peekBrickMat * vec4(transformed, 1.0)).xyz;
        vec3 peekDelta = uPeekCenter - peekBrickMat[3].xyz;
        vec3 peekAx = peekBrickMat[0].xyz;
        vec3 peekAy = peekBrickMat[1].xyz;
        vec3 peekAz = peekBrickMat[2].xyz;
        vec3 peekLenSq = max(vec3(1e-8), vec3(dot(peekAx, peekAx), dot(peekAy, peekAy), dot(peekAz, peekAz)));
        vec3 peekLocal = vec3(dot(peekDelta, peekAx), dot(peekDelta, peekAy), dot(peekDelta, peekAz)) / peekLenSq;
        vec3 peekClamped = clamp(peekLocal, uPeekLocalMin, uPeekLocalMax);
        vPeekBrickDist = length((peekLocal - peekClamped) * sqrt(peekLenSq));`,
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
}

/** Default OBB compiler for single bricks without an explicit boundingBox. */
export const applyCameraPeekToStandardShader = createCameraPeekStandardCompile()

/** Injects whole-brick AABB grainy-mist cutaway into merged print meshes using aPeekBoxMin/Max attributes. */
export const applyCameraPeekToMergedStandardShader = (shader: WebGLProgramParametersWithUniforms) => {
  attachSharedUniforms(shader)
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      `#include <common>
      uniform vec3 uPeekCenter;
      attribute vec3 aPeekBoxMin;
      attribute vec3 aPeekBoxMax;
      varying vec3 vPeekWorldPos;
      varying float vPeekBrickDist;`,
    )
    .replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      vPeekWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
      vec3 peekWorldMin = (modelMatrix * vec4(aPeekBoxMin, 1.0)).xyz;
      vec3 peekWorldMax = (modelMatrix * vec4(aPeekBoxMax, 1.0)).xyz;
      vec3 peekLo = min(peekWorldMin, peekWorldMax);
      vec3 peekHi = max(peekWorldMin, peekWorldMax);
      vPeekBrickDist = distance(uPeekCenter, clamp(uPeekCenter, peekLo, peekHi));`,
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

/** Injects whole-brick AABB dissolve into three-stdlib LineMaterial (LineSegments2). */
export const applyCameraPeekToLineShader = (shader: WebGLProgramParametersWithUniforms) => {
  attachSharedUniforms(shader)
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      `#include <common>
      uniform vec3 uPeekCenter;
      attribute vec3 aPeekBoxMin;
      attribute vec3 aPeekBoxMax;
      varying vec3 vPeekWorldPos;
      varying float vPeekBrickDist;`,
    )
    .replace(
      'vec4 end = modelViewMatrix * vec4( instanceEnd, 1.0 );',
      `vec4 end = modelViewMatrix * vec4( instanceEnd, 1.0 );
      vec3 peekLocalPos = ( position.y < 0.5 ) ? instanceStart : instanceEnd;
      vPeekWorldPos = ( modelMatrix * vec4( peekLocalPos, 1.0 ) ).xyz;
      vec3 peekWorldMin = ( modelMatrix * vec4( aPeekBoxMin, 1.0 ) ).xyz;
      vec3 peekWorldMax = ( modelMatrix * vec4( aPeekBoxMax, 1.0 ) ).xyz;
      vec3 peekLo = min( peekWorldMin, peekWorldMax );
      vec3 peekHi = max( peekWorldMin, peekWorldMax );
      vPeekBrickDist = distance( uPeekCenter, clamp( uPeekCenter, peekLo, peekHi ) );`,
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

import { Color, Vector3, type Material, type WebGLProgramParametersWithUniforms } from 'three'

export const CAMERA_PEEK_FORWARD_OFFSET = 2.4
export const CAMERA_PEEK_INNER_RADIUS = 4.6
export const CAMERA_PEEK_OUTER_RADIUS = 9.2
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

/** Returns true when a world-space hit point lies inside the dissolved portion of the peek sphere. */
export const isPointInsideCameraPeek = (
  point: Vector3,
  uniforms: CameraPeekUniforms = cameraPeekUniforms,
) => {
  if (uniforms.uPeekEnabled.value <= 0.5) return false
  const inner = uniforms.uPeekInnerRadius.value
  const outer = uniforms.uPeekOuterRadius.value
  const cutRadius = inner + (outer - inner) * CAMERA_PEEK_RAYCAST_THRESHOLD
  return point.distanceToSquared(uniforms.uPeekCenter.value) < cutRadius * cutRadius
}

const PEEK_FRAGMENT_PARS = /* glsl */ `
uniform vec3 uPeekCenter;
uniform float uPeekInnerRadius;
uniform float uPeekOuterRadius;
uniform float uPeekEnabled;
uniform vec3 uPeekFogColor;
varying vec3 vPeekWorldPos;
`

const PEEK_FRAGMENT_DISSOLVE = /* glsl */ `
if (uPeekEnabled > 0.5) {
  float peekDist = distance(vPeekWorldPos, uPeekCenter);
  if (peekDist < uPeekOuterRadius) {
    float peekT = clamp((peekDist - uPeekInnerRadius) / max(0.001, uPeekOuterRadius - uPeekInnerRadius), 0.0, 1.0);
    vec2 peekPx = gl_FragCoord.xy;
    float peekIgn = fract(52.9829189 * fract(dot(peekPx, vec2(0.06711056, 0.00583715))));
    float peekWorldGrain = fract(sin(dot(floor(vPeekWorldPos * 24.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    float peekGrain = mix(peekIgn, peekWorldGrain, 0.35);
    float peekDensity = smoothstep(0.0, 1.0, peekT);
    if (peekDensity <= peekGrain) discard;
    float peekMist = pow(1.0 - peekDensity, 1.45) * (0.76 + 0.24 * peekWorldGrain);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, uPeekFogColor, clamp(peekMist, 0.0, 0.90));
  }
}
`

const attachUniforms = (shader: WebGLProgramParametersWithUniforms) => {
  shader.uniforms.uPeekCenter = cameraPeekUniforms.uPeekCenter
  shader.uniforms.uPeekInnerRadius = cameraPeekUniforms.uPeekInnerRadius
  shader.uniforms.uPeekOuterRadius = cameraPeekUniforms.uPeekOuterRadius
  shader.uniforms.uPeekEnabled = cameraPeekUniforms.uPeekEnabled
  shader.uniforms.uPeekFogColor = cameraPeekUniforms.uPeekFogColor
}

export const cameraPeekStandardProgramCacheKey = () => 'camera-peek-standard-v1'
export const cameraPeekLineProgramCacheKey = () => 'camera-peek-line-v1'

/** Injects the grainy-mist spherical cutaway into MeshStandardMaterial (instanced or single). */
export const applyCameraPeekToStandardShader = (shader: WebGLProgramParametersWithUniforms) => {
  attachUniforms(shader)
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      `#include <common>\nvarying vec3 vPeekWorldPos;`,
    )
    .replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      vec4 peekWorldPosition = vec4( transformed, 1.0 );
      #ifdef USE_INSTANCING
        peekWorldPosition = instanceMatrix * peekWorldPosition;
      #endif
      peekWorldPosition = modelMatrix * peekWorldPosition;
      vPeekWorldPos = peekWorldPosition.xyz;`,
    )
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>\n${PEEK_FRAGMENT_PARS}`,
    )
    .replace(
      '#include <tonemapping_fragment>',
      `${PEEK_FRAGMENT_DISSOLVE}\n#include <tonemapping_fragment>`,
    )
}

/** Injects the same grainy-mist spherical cutaway into three-stdlib LineMaterial (LineSegments2). */
export const applyCameraPeekToLineShader = (shader: WebGLProgramParametersWithUniforms) => {
  attachUniforms(shader)
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      `#include <common>\nvarying vec3 vPeekWorldPos;`,
    )
    .replace(
      'vec4 end = modelViewMatrix * vec4( instanceEnd, 1.0 );',
      `vec4 end = modelViewMatrix * vec4( instanceEnd, 1.0 );
      vec3 peekLocalPos = ( position.y < 0.5 ) ? instanceStart : instanceEnd;
      vPeekWorldPos = ( modelMatrix * vec4( peekLocalPos, 1.0 ) ).xyz;`,
    )
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>\n${PEEK_FRAGMENT_PARS}`,
    )
    .replace(
      '#include <tonemapping_fragment>',
      `${PEEK_FRAGMENT_DISSOLVE}\n#include <tonemapping_fragment>`,
    )
}

export const attachCameraPeekToStandardMaterial = <T extends Material>(material: T): T => {
  material.onBeforeCompile = applyCameraPeekToStandardShader
  material.customProgramCacheKey = cameraPeekStandardProgramCacheKey
  return material
}

export const attachCameraPeekToLineMaterial = <T extends Material>(material: T): T => {
  material.onBeforeCompile = applyCameraPeekToLineShader
  material.customProgramCacheKey = cameraPeekLineProgramCacheKey
  return material
}

import { ShaderChunk, type WebGLProgramParametersWithUniforms } from 'three'

// Three r168 PCFSoft weights a 4x4 footprint. Comparing every tap against
// the centre depth makes even a flat face shadow itself on a large map.
// Evaluate the receiver plane at each texel centre instead. Keep the stock
// weights, taps, frustum test and bias, and leave Three's global chunks alone.
const receiverShadow = ShaderChunk.shadowmap_pars_fragment
  .replace('float getShadow(', `
    #if defined(SHADOWMAP_TYPE_PCF_SOFT) && NUM_DIR_LIGHT_SHADOWS > 0
      uniform mat4 directionalShadowMatrix[ NUM_DIR_LIGHT_SHADOWS ];
    #endif
    float getShadow(`)
  .replace('shadowCoord.z += shadowBias;', `
    shadowCoord.z += shadowBias;
    // Differentiate before the frustum branch. On close-ups, subtracting
    // whole-map UVs loses precision, so transform the view-space tangents
    // into the single orthographic sun's texture space instead.
    vec2 dz = vec2(0.0);
    #if defined(SHADOWMAP_TYPE_PCF_SOFT) && NUM_DIR_LIGHT_SHADOWS > 0
      mat3 toShadow = mat3(directionalShadowMatrix[0]) * transpose(mat3(viewMatrix));
      vec3 plane = cross(toShadow * dFdx(vViewPosition), toShadow * dFdy(vViewPosition));
      // Bound the gradient to two depth units per UV at grazing incidence.
      dz = -plane.xy * sign(plane.z) / max(abs(plane.z), max(0.5 * length(plane.xy), 1e-30));
    #endif
  `)
  .replace(/texture2DCompare\( shadowMap, (uv[^\n]*?), shadowCoord\.z \)/g,
    'texture2DCompare( shadowMap, $1, shadowCoord.z + dot(dz, $1 - shadowCoord.xy) )')

export const applyBuildingShadow = (shader: WebGLProgramParametersWithUniforms) => {
  shader.fragmentShader = shader.fragmentShader.replace('#include <shadowmap_pars_fragment>', receiverShadow)
}

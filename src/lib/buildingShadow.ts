import { ShaderChunk, type WebGLProgramParametersWithUniforms } from 'three'

// Three r168 PCFSoft weights a 4x4 footprint. Comparing every tap against
// the centre depth makes even a flat face shadow itself on a large map.
// Evaluate the receiver plane at each texel centre analytically from the
// surface normal (zero screen-space dFdx/dFdy derivatives — completely
// invariant to camera rotation/panning and free of Metal/ANGLE quad-edge
// or conditional-derivative flicker).
const receiverShadow = ShaderChunk.shadowmap_pars_fragment
  .replace('float getShadow(', `
    #if defined(SHADOWMAP_TYPE_PCF_SOFT) && NUM_DIR_LIGHT_SHADOWS > 0
      uniform mat4 directionalShadowMatrix[ NUM_DIR_LIGHT_SHADOWS ];
      vec3 buildingShadowNormal;
      vec2 buildingShadowPlaneGradient( vec3 viewNormal ) {
        vec3 worldNormal = normalize( viewNormal * mat3( viewMatrix ) );
        mat3 sm = mat3( directionalShadowMatrix[ 0 ] );
        vec3 r0 = vec3( sm[ 0 ][ 0 ], sm[ 1 ][ 0 ], sm[ 2 ][ 0 ] );
        vec3 r1 = vec3( sm[ 0 ][ 1 ], sm[ 1 ][ 1 ], sm[ 2 ][ 1 ] );
        vec3 r2 = vec3( sm[ 0 ][ 2 ], sm[ 1 ][ 2 ], sm[ 2 ][ 2 ] );
        vec3 plane = vec3(
          dot( worldNormal, r0 ) / max( dot( r0, r0 ), 1e-20 ),
          dot( worldNormal, r1 ) / max( dot( r1, r1 ), 1e-20 ),
          dot( worldNormal, r2 ) / max( dot( r2, r2 ), 1e-20 )
        );
        float absZ = abs( plane.z );
        float xyLen = length( plane.xy );
        float grazingFade = smoothstep( 0.02, 0.14, absZ / max( length( plane ), 1e-12 ) );
        float sgn = plane.z >= 0.0 ? 1.0 : -1.0;
        return ( -plane.xy * sgn / max( absZ, max( 0.5 * xyLen, 1e-12 ) ) ) * grazingFade;
      }
    #endif
    float getShadow(`)
  .replace('shadowCoord.z += shadowBias;', `
    shadowCoord.z += shadowBias;
    vec2 dz = vec2( 0.0 );
    #if defined(SHADOWMAP_TYPE_PCF_SOFT) && NUM_DIR_LIGHT_SHADOWS > 0
      dz = buildingShadowPlaneGradient( buildingShadowNormal );
    #endif
  `)
  .replace(/texture2DCompare\( shadowMap, (uv[^\n]*?), shadowCoord\.z \)/g,
    'texture2DCompare( shadowMap, $1, shadowCoord.z + dot(dz, $1 - shadowCoord.xy) )')

export const applyBuildingShadow = (shader: WebGLProgramParametersWithUniforms) => {
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <shadowmap_pars_fragment>', receiverShadow)
    .replace('#include <lights_fragment_begin>', `
      #if defined(SHADOWMAP_TYPE_PCF_SOFT) && NUM_DIR_LIGHT_SHADOWS > 0
        buildingShadowNormal = normal;
      #endif
      #include <lights_fragment_begin>
    `)
}

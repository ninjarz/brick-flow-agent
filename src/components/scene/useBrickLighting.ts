import { createContext, useContext, useLayoutEffect, useMemo } from 'react'
import { Data3DTexture, DataTexture, FloatType, LinearFilter, MeshStandardMaterial, NearestFilter, RGBAFormat, RGFormat, Vector2, Vector3, Vector4, type InstancedMesh, type WebGLProgramParametersWithUniforms } from 'three'
import { getBrickLightField } from '../../lib/brickLightField'
import { applyBuildingShadow } from '../../lib/buildingShadow'
import { cameraPeekUniforms } from '../../lib/cameraPeekShader'
import { sceneAtmospherePresets, type SceneTimeOfDay } from '../../lib/sceneLighting'
import type { PlacedBrick } from '../../types/bricks'

const emptyLampDataTex = new DataTexture(new Float32Array(4), 1, 1, RGBAFormat, FloatType)
emptyLampDataTex.minFilter = NearestFilter
emptyLampDataTex.magFilter = NearestFilter
emptyLampDataTex.flipY = false
emptyLampDataTex.needsUpdate = true

const emptyLampGridTex = new DataTexture(new Float32Array(8), 2, 1, RGBAFormat, FloatType)
emptyLampGridTex.minFilter = NearestFilter
emptyLampGridTex.magFilter = NearestFilter
emptyLampGridTex.flipY = false
emptyLampGridTex.needsUpdate = true

export const MAX_WATER_RIPPLES = 8

export type LanternLightRigUniforms = {
  uLanternGlow: { value: number }
  uLampCount: { value: number }
  uLampDataTex: { value: DataTexture }
  uLampGridTex: { value: DataTexture }
  uLampGridOrigin: { value: Vector2 }
  uLampGridSize: { value: Vector2 }
  uLampGridInvCell: { value: number }
  uSceneTime: { value: number }
  uWaterActive: { value: number }
  uWaterSunDir: { value: Vector3 }
  uWaterSunColor: { value: Vector3 }
  uRainIntensity: { value: number }
  uSnowIntensity: { value: number }
  uWetness: { value: number }
  /** Active character wading ripples: (x, z, ageSeconds, strength). */
  uWaterRipples: { value: Vector4[] }
  uWaterRippleCount: { value: number }
  /** Soft inspection fill light around the currently selected character: (x, y, z, strength). */
  uFocusActorLight: { value: Vector4 }
}

export const createLanternLightRigUniforms = (): LanternLightRigUniforms => {
  const noon = sceneAtmospherePresets.noon
  return {
    uLanternGlow: { value: 0 },
    uLampCount: { value: 0 },
    uLampDataTex: { value: emptyLampDataTex },
    uLampGridTex: { value: emptyLampGridTex },
    uLampGridOrigin: { value: new Vector2(0, 0) },
    uLampGridSize: { value: new Vector2(1, 1) },
    uLampGridInvCell: { value: 1 / 12 },
    uSceneTime: { value: 0 },
    uWaterActive: { value: 0 },
    uWaterSunDir: { value: new Vector3(noon.sunDirection.x, noon.sunDirection.y, noon.sunDirection.z).normalize() },
    uWaterSunColor: { value: new Vector3(1.0, 0.92, 0.74) },
    uRainIntensity: { value: 0 },
    uSnowIntensity: { value: 0 },
    uWetness: { value: 0 },
    uWaterRipples: { value: Array.from({ length: MAX_WATER_RIPPLES }, () => new Vector4(0, 0, 99, 0)) },
    uWaterRippleCount: { value: 0 },
    uFocusActorLight: { value: new Vector4(0, 0, 0, 0) },
  }
}

export const resetLanternLightRigGrid = (rig: LanternLightRigUniforms) => {
  rig.uLampCount.value = 0
  rig.uLampDataTex.value = emptyLampDataTex
  rig.uLampGridTex.value = emptyLampGridTex
  rig.uLampGridOrigin.value.set(0, 0)
  rig.uLampGridSize.value.set(1, 1)
  rig.uLampGridInvCell.value = 1 / 12
}

const defaultLanternRig = createLanternLightRigUniforms()

const createLighting = (softModelShadows: boolean, warm: boolean) => {
  const key = warm ? 'brick-hearth-v4' : 'brick-contact-v6'
  const noon = sceneAtmospherePresets.noon
  const uniforms = {
    // Rounded moulds can be well inside their box-shaped occupancy cells.
    // Bound the compounded contact and projected shade, not the albedo.
    uProbeStrength: { value: softModelShadows ? new Vector2(.84, .90) : new Vector2(1, 1) },
    uBrickLight: { value: null as Data3DTexture | null },
    uProbeOrigin: { value: new Vector3() },
    uProbeScale: { value: new Vector3() },
    uProbeOffset: { value: new Vector3() },
    uBrickSun: { value: new Vector3(noon.sunDirection.x, noon.sunDirection.y, noon.sunDirection.z).normalize() },
  }
  const onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, uniforms)
    shader.fragmentShader = `
      uniform highp sampler3D uBrickLight;
      uniform vec2 uProbeStrength;
      uniform vec3 uProbeOrigin, uProbeScale, uProbeOffset, uBrickSun;
    ` + shader.fragmentShader.replace('#include <aomap_fragment>', `
      #include <aomap_fragment>
      // Sample just outside the face, in world space. Camera movement never
      // moves the light or requires a bake. Texture order is X, Z, height.
      vec3 probePoint = cameraPosition - vViewPosition * mat3(viewMatrix);
      vec3 probeNormal = normal * mat3(viewMatrix);
      vec3 probe = (probePoint - uProbeOrigin) * uProbeScale + probeNormal * uProbeOffset;
      vec2 shade = texture(uBrickLight, probe.xzy).rg * uProbeStrength;
      vec3 contact = mix(vec3(1.), vec3(.32,.40,.49), shade.r);
      reflectedLight.indirectDiffuse *= contact;
      // The rig has no environment map. A restrained sky reflection on
      // grazing plastic keeps a black hull legible without lifting whites.
      float rim = 1. - saturate(dot(normal, geometryViewDir));
      vec3 skyFill = mix(vec3(.91,.68,.50), vec3(.62,.78,.92), .5 + .5 * probeNormal.y);
      reflectedLight.indirectSpecular += skyFill * contact * (.014 + .024 * rim * rim);
      ${warm ? `
        // A faint neutral reflection keeps the black moulds around a
        // flame legible. No additive screen-space bloom or extra light.
        reflectedLight.indirectDiffuse += (diffuseColor.rgb + .06) * vec3(.88,.31,.065) * shade.g;
        reflectedLight.directDiffuse *= contact;
      ` : `
        float sunBlock = shade.g * smoothstep(.0,.5,dot(probeNormal, uBrickSun));
        vec3 sunlight = mix(vec3(1.), vec3(.20,.32,.48), sunBlock);
        reflectedLight.directDiffuse *= contact * sunlight;
        reflectedLight.directSpecular *= sunlight;
      `}
    `)
  }
  return { softModelShadows, uniforms, localOrigin: new Vector3(), hooks: { onBeforeCompile, customProgramCacheKey: () => key } }
}

export type LanternGlowOptions = {
  emissiveLamps?: boolean
  isCharacter?: boolean
}

export const TILED_NIGHT_LAMP_GLSL = `
  uniform float uLanternGlow;
  uniform int uLampCount;
  uniform highp sampler2D uLampDataTex;
  uniform highp sampler2D uLampGridTex;
  uniform vec2 uLampGridOrigin;
  uniform vec2 uLampGridSize;
  uniform float uLampGridInvCell;

  vec3 sampleOneNightLamp(float rawIdx, vec3 fragPos, vec3 worldNormal, float wrapMin) {
    int idx = int(rawIdx + 0.5) - 1;
    vec4 lp = texelFetch(uLampDataTex, ivec2(idx, 0), 0);
    vec3 toLamp = lp.xyz - fragPos;
    float distSq = dot(toLamp, toLamp);
    float rawR = lp.w;
    float radius = abs(rawR);
    if (distSq >= radius * radius || radius <= 0.1) return vec3(0.0);
    float dist = sqrt(distSq);
    float falloff = 1.0 - dist / radius;
    float att = falloff * falloff * (1.0 + 0.35 * falloff);
    vec3 dir = toLamp / max(dist, 0.001);
    float ndotl = wrapMin + (1.0 - wrapMin) * max(0.0, dot(worldNormal, dir));
    vec3 lampCol = rawR >= 0.0 ? vec3(1.0, 0.58, 0.22) : vec3(0.56, 0.80, 1.0);
    return lampCol * (att * ndotl);
  }

  vec3 evalTiledNightLamps(vec3 fragPos, vec3 worldNormal, float wrapMin) {
    vec2 gf = floor((fragPos.xz - uLampGridOrigin) * uLampGridInvCell);
    if (gf.x < 0.0 || gf.y < 0.0 || gf.x >= uLampGridSize.x || gf.y >= uLampGridSize.y) return vec3(0.0);
    ivec2 cell = ivec2(gf);
    vec4 t0 = texelFetch(uLampGridTex, ivec2(cell.x * 2, cell.y), 0);
    if (t0.x < 0.5) return vec3(0.0);
    vec3 acc = sampleOneNightLamp(t0.x, fragPos, worldNormal, wrapMin);
    if (t0.y >= 0.5) acc += sampleOneNightLamp(t0.y, fragPos, worldNormal, wrapMin);
    if (t0.z >= 0.5) acc += sampleOneNightLamp(t0.z, fragPos, worldNormal, wrapMin);
    if (t0.w >= 0.5) {
      acc += sampleOneNightLamp(t0.w, fragPos, worldNormal, wrapMin);
      vec4 t1 = texelFetch(uLampGridTex, ivec2(cell.x * 2 + 1, cell.y), 0);
      if (t1.x >= 0.5) acc += sampleOneNightLamp(t1.x, fragPos, worldNormal, wrapMin);
      if (t1.y >= 0.5) acc += sampleOneNightLamp(t1.y, fragPos, worldNormal, wrapMin);
      if (t1.z >= 0.5) acc += sampleOneNightLamp(t1.z, fragPos, worldNormal, wrapMin);
      if (t1.w >= 0.5) acc += sampleOneNightLamp(t1.w, fragPos, worldNormal, wrapMin);
    }
    return acc;
  }
`

export const applyLanternGlow = (
  shader: WebGLProgramParametersWithUniforms,
  rig: LanternLightRigUniforms,
  options?: LanternGlowOptions,
) => {
  const emissiveLamps = options?.emissiveLamps ?? true
  const isCharacter = options?.isCharacter ?? false
  shader.uniforms.uLanternGlow = rig.uLanternGlow
  shader.uniforms.uLampCount = rig.uLampCount
  shader.uniforms.uLampDataTex = rig.uLampDataTex
  shader.uniforms.uLampGridTex = rig.uLampGridTex
  shader.uniforms.uLampGridOrigin = rig.uLampGridOrigin
  shader.uniforms.uLampGridSize = rig.uLampGridSize
  shader.uniforms.uLampGridInvCell = rig.uLampGridInvCell
  shader.uniforms.uSceneTime = rig.uSceneTime
  shader.uniforms.uWaterActive = rig.uWaterActive
  shader.uniforms.uWaterSunDir = rig.uWaterSunDir
  shader.uniforms.uWaterSunColor = rig.uWaterSunColor
  shader.uniforms.uRainIntensity = rig.uRainIntensity
  shader.uniforms.uSnowIntensity = rig.uSnowIntensity
  shader.uniforms.uWetness = rig.uWetness
  shader.uniforms.uWaterRipples = rig.uWaterRipples
  shader.uniforms.uWaterRippleCount = rig.uWaterRippleCount
  shader.uniforms.uFocusActorLight = rig.uFocusActorLight
  if (isCharacter) {
    shader.uniforms.uReticleActive = cameraPeekUniforms.uReticleActive
    shader.uniforms.uReticleCenter = cameraPeekUniforms.uReticleCenter
    shader.uniforms.uReticleRadius = cameraPeekUniforms.uReticleRadius
    shader.uniforms.uReticleColor = cameraPeekUniforms.uReticleColor
  }
  if (shader.fragmentShader.includes('evalTiledNightLamps')) return

  const header = TILED_NIGHT_LAMP_GLSL + `
    uniform float uSceneTime;
    uniform float uWaterActive;
    uniform vec3 uWaterSunDir;
    uniform vec3 uWaterSunColor;
    uniform float uRainIntensity;
    uniform float uSnowIntensity;
    uniform float uWetness;
    uniform vec4 uWaterRipples[${MAX_WATER_RIPPLES}];
    uniform int uWaterRippleCount;
    uniform vec4 uFocusActorLight;
    ${isCharacter ? `
    uniform float uReticleActive;
    uniform vec3 uReticleCenter;
    uniform float uReticleRadius;
    uniform vec3 uReticleColor;
    ` : ''}

    float snowHash2(vec2 p) {
      vec3 k = fract(vec3(p.xyx) * 0.1031);
      k += dot(k, k.yzx + 33.33);
      return fract((k.x + k.y) * k.z);
    }

    float snowNoise2(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(snowHash2(i), snowHash2(i + vec2(1.0, 0.0)), u.x),
        mix(snowHash2(i + vec2(0.0, 1.0)), snowHash2(i + vec2(1.0, 1.0)), u.x),
        u.y
      );
    }
  `

  const emissivePatch = `
    #include <emissivemap_fragment>
    if (uLanternGlow > 0.001) {
      float warmLamp = smoothstep(.70, .86, diffuseColor.r) * smoothstep(.24, .46, diffuseColor.g) * (1. - smoothstep(.18, .36, diffuseColor.b));
      totalEmissiveRadiance += vec3(1.0, 0.58, 0.16) * warmLamp * uLanternGlow;
    }
  `

  const bouncePatch = isCharacter ? `
    #include <lights_fragment_end>
    if (uLanternGlow > 0.001 || uFocusActorLight.w > 0.001) {
      vec3 lanternFragPos = cameraPosition - vViewPosition * mat3(viewMatrix);
      vec3 lanternNormal = normalize(normal * mat3(viewMatrix));
      if (uLanternGlow > 0.001) {
        float nightFactor = min(1.0, uLanternGlow);
        float charRim = pow(1.0 - saturate(dot(normal, geometryViewDir)), 2.2);
        // Soft cool moonlit rim so dark robes & silhouettes stay legible anywhere at night.
        reflectedLight.indirectSpecular += vec3(0.42, 0.58, 0.84) * (charRim * 0.16 * nightFactor);
        if (uLampCount > 0) {
          // Wider wrap keeps minifigure faces, armor and weapons warmly lit under overhead lanterns.
          vec3 warmAccum = evalTiledNightLamps(lanternFragPos, lanternNormal, 0.44);
          vec3 cappedWarm = warmAccum / (vec3(1.0) + warmAccum * 0.42);
          reflectedLight.indirectDiffuse += (diffuseColor.rgb + vec3(0.03)) * cappedWarm * (1.42 * min(1.45, uLanternGlow));
          reflectedLight.indirectSpecular += vec3(1.0, 0.74, 0.40) * cappedWarm * (0.12 * min(1.3, uLanternGlow));
        }
      }
      if (uFocusActorLight.w > 0.001) {
        // Gentle warm inspection fill light centered on the selected character so faces & props
        // stay clear and legible even when standing inside a deep dark interior or roof cutaway.
        float distFocus = length(lanternFragPos - uFocusActorLight.xyz);
        if (distFocus < 7.2) {
          float falloff = 1.0 - smoothstep(1.2, 7.2, distFocus);
          float viewWrap = 0.52 + 0.48 * saturate(dot(normal, geometryViewDir));
          float softRim = pow(1.0 - saturate(dot(normal, geometryViewDir)), 2.4);
          float fillStr = falloff * falloff * uFocusActorLight.w;
          reflectedLight.indirectDiffuse += (diffuseColor.rgb + vec3(0.045)) * vec3(1.0, 0.86, 0.68) * (fillStr * viewWrap * 0.62);
          reflectedLight.indirectSpecular += vec3(1.0, 0.88, 0.70) * (fillStr * softRim * 0.16);
        }
      }
    }
  ` : `
    #include <lights_fragment_end>
    float waterMask = smoothstep(.32, .62, diffuseColor.b - max(diffuseColor.r, diffuseColor.g * 0.85));
    float waterWaveMod = 1.0;
    if (uWaterActive > 0.5 && waterMask > 0.02) {
      vec3 wFragPos = cameraPosition - vViewPosition * mat3(viewMatrix);
      vec3 wNormal = normalize(normal * mat3(viewMatrix));
      // Restrict animated ripples strictly to low horizontal water tiles (ponds/canals/rivers)
      // so blue roofs or elevated decorative bricks stay crisp LEGO plastic.
      float pondSurface = smoothstep(0.72, 0.90, wNormal.y) * (1.0 - smoothstep(2.6, 4.2, wFragPos.y));
      if (pondSurface > 0.01) {
        float t = uSceneTime;
        float r1 = sin(wFragPos.x * 2.15 + wFragPos.z * 1.45 - t * 2.25);
        float r2 = cos(wFragPos.x * 1.35 - wFragPos.z * 2.45 + t * 1.65);
        float extraRipple = 0.0;
        // Procedural concentric raindrop rings across ponds when rain weather is active.
        if (uRainIntensity > 0.05) {
          vec2 rc = floor(wFragPos.xz * 0.85);
          vec2 rl = fract(wFragPos.xz * 0.85) - 0.5;
          float h = fract(sin(dot(rc, vec2(127.1, 311.7))) * 43758.5453);
          float phase = fract(t * (0.95 + h * 0.55) + h * 7.3);
          vec2 dropOff = (vec2(h, fract(h * 17.3)) - 0.5) * 0.55;
          float dist = length(rl - dropOff);
          float ring = exp(-pow((dist - phase * 0.48) * 14.0, 2.0)) * (1.0 - phase);
          extraRipple += ring * 0.65 * uRainIntensity;
        }
        // Character wading concentric splash rings.
        if (uWaterRippleCount > 0) {
          for (int ri = 0; ri < ${MAX_WATER_RIPPLES}; ri++) {
            if (ri >= uWaterRippleCount) break;
            vec4 rp = uWaterRipples[ri];
            float age = rp.z;
            if (age >= 0.0 && age < 1.35 && rp.w > 0.01) {
              float d = length(wFragPos.xz - rp.xy);
              float front = 0.45 + age * 3.1;
              if (d < front + 0.9) {
                float wave = sin((d - front) * 9.5) * exp(-abs(d - front) * 2.8);
                float env = smoothstep(0.0, 0.08, age) * pow(1.0 - age / 1.35, 1.4) * rp.w;
                extraRipple += wave * env * 0.75;
              }
            }
          }
        }
        vec3 rippleN = normalize(vec3((r1 - r2) * 0.085 + extraRipple * 0.14, 1.0, (r1 + r2) * 0.085 - extraRipple * 0.14));
        vec3 viewW = normalize(cameraPosition - wFragPos);
        float fresnel = pow(1.0 - max(0.0, dot(rippleN, viewW)), 2.5);
        vec3 reflSun = reflect(-uWaterSunDir, rippleN);
        float sparkle = pow(max(0.0, dot(reflSun, viewW)), 26.0);
        float caustic = (r1 * r2) * 0.5 + 0.5;
        float wStr = waterMask * pondSurface;
        // Subtle turquoise shallow-water modulation & delicate sunlit shoreline shimmer.
        float shoreWave = sin(wFragPos.x * 3.1 - t * 1.4) * cos(wFragPos.z * 3.1 + t * 1.1);
        float shallowTint = smoothstep(-0.3, 0.85, shoreWave);
        reflectedLight.indirectDiffuse += mix(vec3(0.04, 0.14, 0.18), vec3(0.16, 0.28, 0.30), shallowTint * 0.45) * (diffuseColor.rgb * (0.65 + 0.65 * caustic) * wStr);
        reflectedLight.indirectSpecular += uWaterSunColor * ((fresnel * 0.26 + sparkle * 0.64 + max(0.0, extraRipple) * 0.54) * wStr);
        waterWaveMod = 0.72 + 0.52 * caustic;
      }
    }
    if (uSnowIntensity > 0.01 || uWetness > 0.01) {
      vec3 wxPos = cameraPosition - vViewPosition * mat3(viewMatrix);
      vec3 wxNormal = normalize(normal * mat3(viewMatrix));
      if (uSnowIntensity > 0.01 && waterMask < 0.35) {
        // Zero-draw-call translucent patchy snow dusting on upward-facing roofs, eaves & paving:
        // Smooth multi-scale world-space noise produces organic random opacity (zero pan-shimmer)
        // while keeping original brick colors (crimson roofs, dark tiles, green foliage, tan stone) clearly legible.
        float upMask = smoothstep(0.54, 0.88, wxNormal.y);
        float macroDrift = snowNoise2(wxPos.xz * 0.14 + vec2(wxPos.y * 0.17, -wxPos.y * 0.11));
        float midPatch = snowNoise2(wxPos.xz * 0.48 + vec2(7.3 + wxPos.y * 0.23, 19.1 - wxPos.y * 0.19));
        float microVar = snowNoise2(wxPos.xz * 1.35 + vec2(wxPos.y * 0.71, 4.7));
        float organicRand = clamp(macroDrift * 0.46 + midPatch * 0.34 + microVar * 0.20, 0.0, 1.0);
        float elevFactor = mix(0.80, 1.14, smoothstep(1.2, 9.0, wxPos.y));
        float slopeFavor = mix(1.0, 1.12, smoothstep(0.86, 0.62, wxNormal.y));
        float snowAlpha = clamp(upMask * mix(0.08, 0.56, smoothstep(0.16, 0.88, organicRand)) * elevFactor * slopeFavor * uSnowIntensity, 0.0, 0.58);
        float sunLit = 0.55 + 0.45 * clamp(dot(wxNormal, uWaterSunDir), 0.0, 1.0);
        vec3 snowCol = mix(vec3(0.84, 0.90, 0.98), vec3(0.97, 0.99, 1.0), sunLit);
        // Preserve cast shadows & contact AO so shaded snow stays cool blue rather than glowing flat white.
        float directLum = max(reflectedLight.directDiffuse.r, max(reflectedLight.directDiffuse.g, reflectedLight.directDiffuse.b));
        float shadowKeep = smoothstep(0.02, 0.28, directLum);
        vec3 snowDirect = snowCol * (0.48 * mix(0.28, 1.0, shadowKeep));
        vec3 snowIndirect = mix(vec3(0.76, 0.84, 0.95), snowCol, 0.5) * 0.44;
        reflectedLight.directDiffuse = mix(reflectedLight.directDiffuse, snowDirect, snowAlpha * 0.88);
        reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, snowIndirect, snowAlpha * 0.82);
        float snowGlint = pow(max(0.0, dot(reflect(-uWaterSunDir, wxNormal), normalize(cameraPosition - wxPos))), 10.0);
        reflectedLight.indirectSpecular += vec3(0.94, 0.97, 1.0) * (snowGlint * midPatch * snowAlpha * 0.11);
      }
      if (uWetness > 0.01 && waterMask < 0.35) {
        // Rain-slick wet sheen: slightly deeper wet albedo + grazing sky Fresnel specular on exposed tops.
        float wetUp = smoothstep(0.45, 0.88, wxNormal.y) * uWetness;
        reflectedLight.directDiffuse *= mix(1.0, 0.84, wetUp);
        reflectedLight.indirectDiffuse *= mix(1.0, 0.86, wetUp);
        float wetFresnel = pow(1.0 - saturate(dot(normal, geometryViewDir)), 2.8);
        reflectedLight.indirectSpecular += vec3(0.68, 0.78, 0.90) * (wetFresnel * wetUp * 0.28);
      }
    }
    if (uLanternGlow > 0.001) {
      float waterRim = pow(1.0 - saturate(dot(normal, geometryViewDir)), 2.5);
      reflectedLight.indirectSpecular += vec3(0.32, 0.48, 0.72) * (waterMask * waterRim * 0.22 * min(1.0, uLanternGlow));
      if (uLampCount > 0) {
        vec3 lanternFragPos = cameraPosition - vViewPosition * mat3(viewMatrix);
        vec3 lanternNormal = normalize(normal * mat3(viewMatrix));
        // Wrap diffuse so eaves, pillars and paving all catch warm glow softly.
        vec3 warmAccum = evalTiledNightLamps(lanternFragPos, lanternNormal, 0.32);
        vec3 cappedWarm = warmAccum / (vec3(1.0) + warmAccum * 0.28);
        reflectedLight.indirectDiffuse += (diffuseColor.rgb + vec3(0.08)) * cappedWarm * (1.55 * min(1.5, uLanternGlow));
        reflectedLight.indirectSpecular += vec3(1.0, 0.70, 0.34) * cappedWarm * ((0.12 + waterMask * 0.32 * waterWaveMod) * min(1.4, uLanternGlow));
      }
    }
  `

  let frag = shader.fragmentShader
  if (emissiveLamps) {
    frag = frag.replace('#include <emissivemap_fragment>', emissivePatch)
  }
  frag = frag.replace('#include <lights_fragment_end>', bouncePatch)
  if (isCharacter) {
    frag = frag.replace('#include <dithering_fragment>', `
      #include <dithering_fragment>
      if (uReticleActive > 0.5) {
        vec3 retWorldPos = cameraPosition - vViewPosition * mat3(viewMatrix);
        float retDist = length(retWorldPos - uReticleCenter);
        if (retDist <= uReticleRadius + 0.14) {
          float retRing = smoothstep(uReticleRadius - 0.34, uReticleRadius - 0.16, retDist)
            * (1.0 - smoothstep(uReticleRadius - 0.04, uReticleRadius + 0.08, retDist));
          float retCore = 1.0 - smoothstep(0.0, 0.28, retDist);
          float retFill = (1.0 - smoothstep(0.0, uReticleRadius, retDist)) * 0.22;
          float retBlend = clamp(retRing * 0.88 + retCore * 0.78 + retFill, 0.0, 0.92);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, uReticleColor, retBlend);
        }
      }
    `)
  }
  shader.fragmentShader = header + frag
}

export const cloneMaterialWithLanternGlow = <T extends MeshStandardMaterial>(
  source: T,
  rig: LanternLightRigUniforms,
  options?: LanternGlowOptions,
): T => {
  const copy = source.clone() as T
  const prevCompile = source.onBeforeCompile
  const prevCacheKey = source.customProgramCacheKey
  const suffix = options?.isCharacter ? '-char-lamp-v5' : '-lamp-v4'
  copy.onBeforeCompile = (shader, renderer) => {
    prevCompile?.call(copy, shader, renderer)
    applyLanternGlow(shader, rig, options)
  }
  copy.customProgramCacheKey = () => (prevCacheKey ? prevCacheKey.call(copy) : '') + suffix
  return copy
}

// Large worlds can skip the contact volume and still receive sun shadows.
export const BuildingShadows = createContext(false)
export const BrickLighting = createContext<ReturnType<typeof createLighting> | null>(null)
export const LanternGlow = createContext<LanternLightRigUniforms>(defaultLanternRig)

export const useBrickLighting = (
  bricks: PlacedBrick[] | undefined,
  directional: boolean,
  softModelShadows = false,
  timeOfDay: SceneTimeOfDay = 'noon',
) => {
  const field = useMemo(() => bricks && getBrickLightField(bricks, directional, softModelShadows), [bricks, directional, softModelShadows])
  const active = Boolean(field)
  const warm = field?.warm ?? false
  const lighting = useMemo(() => active ? createLighting(softModelShadows, warm) : null, [active, softModelShadows, warm])
  useLayoutEffect(() => {
    if (!lighting) return
    const preset = sceneAtmospherePresets[timeOfDay]
    lighting.uniforms.uBrickSun.value.set(preset.sunDirection.x, preset.sunDirection.y, preset.sunDirection.z).normalize()
  }, [lighting, timeOfDay])
  useLayoutEffect(() => {
    if (!field || !lighting) return
    const { width, height, depth, originX, originY, originZ, dy, data } = field
    const texture = new Data3DTexture(data, width, depth, height)
    texture.format = RGFormat
    texture.minFilter = texture.magFilter = LinearFilter
    texture.needsUpdate = true
    const { uniforms } = lighting
    uniforms.uBrickLight.value = texture
    lighting.localOrigin.set(originX, originY, originZ)
    uniforms.uProbeOrigin.value.copy(lighting.localOrigin)
    uniforms.uProbeScale.value.set(1 / width, 1 / (height * dy), 1 / depth)
    uniforms.uProbeOffset.value.set(.62 / width, .62 / height, .62 / depth)
    return () => { uniforms.uBrickLight.value = null; texture.dispose() }
  }, [field, lighting])
  return lighting
}

// Keep the cache's studio material pristine, including its camera cutaway
// and picking behaviour. Visibility changes update the shared volume only.
export const useLitBrickBatch = (mesh: InstancedMesh, print: boolean) => {
  const lighting = useContext(BrickLighting)
  const building = useContext(BuildingShadows)
  const lanternRig = useContext(LanternGlow)
  useLayoutEffect(() => {
    if ((!lighting && !building) || print) return
    const studio = mesh.material as MeshStandardMaterial
    const lit = studio.clone()
    lit.onBeforeCompile = (shader, renderer) => {
      studio.onBeforeCompile(shader, renderer)
      lighting?.hooks.onBeforeCompile(shader)
      if (building) applyBuildingShadow(shader)
      applyLanternGlow(shader, lanternRig)
    }
    lit.customProgramCacheKey = () => studio.customProgramCacheKey()
      + (lighting ? '-' + lighting.hooks.customProgramCacheKey() : '') + (building ? '-plane-v2' : '') + '-lamp-v8'
    mesh.material = lit
    return () => { mesh.material = studio; lit.dispose() }
  }, [mesh, print, lighting, building, lanternRig])
}

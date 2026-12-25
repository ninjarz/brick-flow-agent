import { memo, useContext, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { CanvasTexture, Color, CustomBlending, DoubleSide, GLSL3, OneFactor, OneMinusSrcAlphaFactor, SrcAlphaFactor, Vector2, Vector3, type Group, type ShaderMaterial } from 'three'
import { getBrickBounds } from '../../lib/planUtils'
import { colorOpacity } from '../../data/basicBricks'
import { projectSunShadow, type SceneTimeOfDay } from '../../lib/sceneLighting'
import {
  groundGridCoverageGLSL,
  MEADOW_WIND_GLSL,
  meadowTimeOfDayPalettes,
  sceneGroundMaterialIndex,
  type MeadowEnvironmentUniforms,
  type MeadowProjectedShade,
  type SceneGroundMode,
} from '../../lib/sceneGround'
import type { PlacedBrick } from '../../types/bricks'
import { LanternGlow, TILED_NIGHT_LAMP_GLSL } from './useBrickLighting'

const vertexShader = `
  out vec3 vRay;
  void main() {
    vRay = vec3(position.x / projectionMatrix[0][0], position.y / projectionMatrix[1][1], -1.0) * mat3(viewMatrix);
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`
const fragmentShader = `
  in vec3 vRay;
  out vec4 outColor;
  uniform vec2 uCenter;
  uniform float uFadeStart;
  uniform float uFadeEnd;
  uniform int uGroundMode;
  uniform bool uMeadowContact;
  uniform sampler2D uContact;
  uniform float uMeadowTime;
  uniform float uMeadowWindStrength;
  uniform vec3 uMeadowSunDir;
  uniform vec3 uMeadowSunColor;
  uniform vec3 uMeadowAmbientColor;
  uniform vec3 uMeadowShadowTint;
  uniform vec3 uMeadowHorizonColor;
  uniform float uMeadowGroundBrightness;
  #ifdef SUNLIT
  uniform sampler2D uShade;
  uniform bool uProjected;
  #ifdef VESSEL_SHADOW
  uniform sampler2D uVesselShade;
  uniform vec3 uVesselFrame, uVesselOffset;
  #endif
  #endif
  ${TILED_NIGHT_LAMP_GLSL}
  ${MEADOW_WIND_GLSL}
  float fieldHash(vec2 p) {
    vec3 k = fract(vec3(p.xyx) * .1031);
    k += dot(k,k.yzx + 33.33);
    return fract((k.x + k.y) * k.z);
  }
  float fieldNoise(vec2 p) {
    vec2 cell = floor(p);
    vec2 blend = smoothstep(vec2(0.), vec2(1.), fract(p));
    return mix(mix(fieldHash(cell), fieldHash(cell + vec2(1.,0.)), blend.x),
               mix(fieldHash(cell + vec2(0.,1.)), fieldHash(cell + vec2(1.,1.)), blend.x), blend.y);
  }
  ${groundGridCoverageGLSL}
  void main() {
    vec3 ray = normalize(vRay);
    if (abs(ray.y) < 0.0001) discard;
    float rayT = (-0.01 - cameraPosition.y) / ray.y;
    if (rayT <= 0.0) discard;
    vec2 vWorldGridPosition = cameraPosition.xz + ray.xz * rayT;
    float distanceFromCenter = length(vWorldGridPosition - uCenter);
    float eyeSlope = abs(ray.y);
    float fade = 1.0 - smoothstep(uFadeStart, uFadeEnd, distanceFromCenter);
    // Analytic ray-plane meadow stretches seamlessly to the atmospheric horizon
    // without ever getting clipped by camera.far, even when zoomed far out.
    if (uGroundMode == 3 && cameraPosition.y > 0.) {
      float horizonAngleFade = smoothstep(0.002, 0.042, eyeSlope);
      float worldFade = 1.0 - smoothstep(max(220., uFadeEnd * 2.8), max(560., uFadeEnd * 6.5), distanceFromCenter);
      fade = worldFade * horizonAngleFade;
    }
    if (fade <= 0.001) discard;
    vec2 uv = (vWorldGridPosition - uCenter) / (2. * uFadeEnd) + .5;
    float shade = 0.;
    #ifdef SUNLIT
    if (uProjected) {
      #ifdef SOFT_MODEL_SHADOWS
      // Reuse the existing 1024² union mask's mip chain. The fine level
      // anchors the feet and the wider level softens the outer silhouette.
      shade = mix(textureLod(uShade, uv, 1.5).a, textureLod(uShade, uv, 3.).a, .55);
      #else
      vec2 d = vec2(.0008, .0008);
      shade = (texture(uShade, uv+d).a + texture(uShade, uv-d).a
        + texture(uShade, uv+vec2(d.x,-d.y)).a + texture(uShade, uv+vec2(-d.x,d.y)).a) * .25;
      #endif
    }
    #ifdef VESSEL_SHADOW
    vec2 hullUV = (vWorldGridPosition - uVesselFrame.xy - uVesselOffset.xz) / (2. * uVesselFrame.z) + .5;
    if (all(greaterThan(hullUV, vec2(0.))) && all(lessThan(hullUV, vec2(1.)))) {
      shade = max(shade, textureLod(uVesselShade, hullUV, 1.3).a);
    }
    #endif
    #endif
    vec3 lanternPool = vec3(0.0);
    if (uLanternGlow > 0.001 && uLampCount > 0) {
      vec3 rawWarm = evalTiledNightLamps(vec3(vWorldGridPosition.x, 0.2, vWorldGridPosition.y), vec3(0.0, 1.0, 0.0), 0.52);
      lanternPool = rawWarm / (vec3(1.0) + rawWarm * 0.34);
    }
    // Ground material is a choice. Lighting only overlays shadows; it no
    // longer replaces the edit grid or changes the selected material.
    if (uGroundMode == 1) {
      vec3 toEye = cameraPosition - vec3(vWorldGridPosition.x, 0., vWorldGridPosition.y);
      float slope = abs(toEye.y) * inversesqrt(max(.0001, dot(toEye, toEye)));
      vec3 floorTint = mix(vec3(.69,.78,.76), vec3(.51,.66,.73), smoothstep(-.14,.73,uv.x-uv.y*.44));
      floorTint = mix(vec3(.82,.85,.83), floorTint, smoothstep(.04,.76,slope));
      floorTint *= mix(vec3(1.0), uMeadowAmbientColor * 1.15, 1.0 - uMeadowGroundBrightness);
      floorTint = mix(floorTint, uMeadowShadowTint, shade * .62);
      if (uLanternGlow > 0.001) {
        floorTint += (floorTint + vec3(0.07)) * lanternPool * (1.25 * min(1.5, uLanternGlow));
      }
      outColor = vec4(floorTint, fade*.95);
      return;
    }
    if (uGroundMode == 3) {
      vec2 p = vWorldGridPosition;
      float broad = fieldNoise(p * .078 + vec2(8.7, 4.0));
      float banks = fieldNoise(vec2(p.x + p.y * .28, p.y - p.x * .28) * .036 + vec2(21., 14.));
      float moss = fieldNoise(p * .29 + vec2(4.3, 11.2));
      float tufts = fieldNoise(p * .84 + vec2(9.4, 4.5));
      // 1-tap directional sun derivative replaces 6-tap finite-difference relief (5x fewer noise ops/pixel!).
      float broadSun = fieldNoise((p + uMeadowSunDir.xz * 2.2) * .078 + vec2(8.7, 4.0));
      float hillSun = clamp(0.55 + (broad - broadSun) * 1.45, 0.0, 1.0);

      vec2 sweep = vec2(p.x - p.y * .24, p.y + p.x * .24);
      float pixel = max(length(dFdx(p)), length(dFdy(p)));
      float nap = 0.0;
      if (pixel < 0.36) {
        // Soft multi-directional velvety moss & plush undergrowth stipple up close
        // (replaces harsh single-axis tick marks so close-up ground feels cushiony & furry).
        float fineVelvet = (fieldNoise(p * 3.6 + vec2(2.1, 7.8)) - 0.5) * 0.085
          + (fieldNoise(p * 7.8 + vec2(11.3, 4.2)) - 0.5) * 0.055;
        vec2 brushSpace = sweep * vec2(4.2, 3.2);
        vec2 brushCell = floor(brushSpace);
        float seed = fieldHash(brushCell + vec2(11., 9.));
        vec2 tip = fract(brushSpace) - .5 - (vec2(seed, fieldHash(brushCell + 8.4)) - .5) * .46;
        float tuftDot = 1. - smoothstep(.08, .38, length(tip * vec2(1.25, 0.85)));
        float fineFade = 1. - smoothstep(.08, .36, pixel);
        nap += (fineVelvet + tuftDot * (seed * .09 - .042)) * mix(.55, 1.0, tufts) * fineFade;
      }
      if (pixel > 0.04 && pixel < 1.05) {
        vec2 midSpace = sweep * vec2(1.45, 1.05);
        vec2 midCell = floor(midSpace);
        float midSeed = fieldHash(midCell + vec2(29., 17.));
        vec2 midTip = fract(midSpace) - .5 - (vec2(midSeed, fieldHash(midCell + 13.7)) - .5) * .44;
        float midMark = (1. - smoothstep(.06, .24, abs(midTip.x - (midSeed - .22) * midTip.y)))
          * (1. - smoothstep(.12, .45, abs(midTip.y)));
        nap += midMark * (midSeed * .10 - .050) * mix(.52, 1.0, moss) * smoothstep(.04, .18, pixel) * (1. - smoothstep(.42, 1.05, pixel));
      }

      // Macro-landscape biomes + slow-drifting cloud shadows so far & ultra-far
      // overviews read like painted rolling countryside instead of uniform green.
      float macro = fieldNoise(p * .0075 + vec2(3.1, 12.7));
      float macroSwell = smoothstep(.18, .84, macro * .62 + banks * .38);
      float turfBlend = smoothstep(.10, .86, broad * .44 + banks * .32 + moss * .24);
      vec3 shadedTurf = mix(vec3(.185, .385, .265), vec3(.245, .455, .285), macroSwell);
      vec3 brightTurf = mix(vec3(.455, .645, .315), vec3(.585, .715, .310), macroSwell);
      vec3 surface = mix(shadedTurf, brightTurf, turfBlend);
      surface *= 0.89 + 0.22 * hillSun;
      surface += (tufts - .5) * vec3(.036, .042, .022) + nap * 1.25;

      // Soft drifting cloud-shadow dappling across the sunlit meadow valley.
      float cloudField = fieldNoise(p * .0088 + vec2(uMeadowTime * 0.022, uMeadowTime * 0.011));
      float cloudDapple = smoothstep(0.46, 0.82, cloudField) * smoothstep(0.35, 0.90, uMeadowGroundBrightness);
      surface = mix(surface, surface * vec3(0.76, 0.86, 0.88), cloudDapple * 0.34);

      // Subtle warm earth flecks where grass cover thins.
      float dry = smoothstep(.62, .86, fieldNoise(p * .14 + vec2(37., 11.)) * .71 + moss * .29);
      surface = mix(surface, vec3(.535, .475, .315), dry * .22);

      // Tiny painterly micro-wildflower flecks (skipped automatically on distant fragments).
      if (pixel < 0.34) {
        vec2 flCell = floor(p * 1.65);
        vec2 flLocal = fract(p * 1.65) - 0.5;
        float flRand = fieldHash(flCell + vec2(23.1, 7.4));
        if (flRand > 0.78) {
          float flowerPatch = smoothstep(.58, .85, moss * 0.6 + broad * 0.4);
          vec2 flOffset = (vec2(flRand, fieldHash(flCell + 14.2)) - 0.5) * 0.58;
          float flDot = (1.0 - smoothstep(0.04, 0.125, length(flLocal - flOffset)))
            * flowerPatch * (1.0 - dry) * (1.0 - smoothstep(0.08, 0.34, pixel));
          vec3 flCol = flRand > 0.91 ? vec3(0.98, 0.96, 0.84)
            : flRand > 0.84 ? vec3(0.98, 0.82, 0.32)
            : vec3(0.95, 0.72, 0.80);
          surface = mix(surface, flCol, flDot * 0.62);
        }
      }

      // Synchronized traveling wind-wave sheen across the meadow turf!
      vec2 wind = meadowWindSample(p, uMeadowTime);
      float windSheen = wind.x * uMeadowWindStrength * (1.0 - dry * 0.55) * (1.0 - shade * 0.72);
      vec3 gustHighlight = mix(vec3(.66, .84, .34), uMeadowSunColor, 0.25);
      surface = mix(surface, gustHighlight, windSheen * 0.22);

      // Feathered Tiny Glade soil-and-moss skirt hugging building footings.
      if (uMeadowContact && all(greaterThan(uv, vec2(0.))) && all(lessThan(uv, vec2(1.)))) {
        float contactFine = textureLod(uContact, uv, 1.1).a;
        float contactSoft = textureLod(uContact, uv, 2.7).a;
        float contact = mix(contactFine, contactSoft, .52);
        float innerSoil = smoothstep(0.28, 0.78, contact);
        float outerMoss = smoothstep(0.04, 0.44, contact) * (1.0 - innerSoil * 0.85);
        float pebble = fieldNoise(p * 3.8 + vec2(5.1, 14.3));
        vec3 soilColor = mix(vec3(.335, .295, .205), vec3(.465, .400, .275), pebble);
        surface = mix(surface, vec3(.205, .375, .230), outerMoss * 0.46);
        surface = mix(surface, soilColor, innerSoil * (.64 + moss * .16));
        surface *= 1.0 - innerSoil * 0.18;
      }

      // Time-of-day atmospheric grading (noon -> dawn -> dusk -> moonlit night).
      vec3 dayLight = mix(uMeadowAmbientColor, uMeadowSunColor, 0.48 + 0.36 * hillSun);
      surface = mix(surface * dayLight * 1.14, surface, uMeadowGroundBrightness * 0.52);
      surface *= mix(0.45, 1.0, uMeadowGroundBrightness);

      // Projected building shadows tinted by time-of-day shadow hue.
      surface = mix(surface, uMeadowShadowTint * mix(0.85, 1.0, uMeadowGroundBrightness), shade * .68);

      // 2D Tiled Night Lantern warm glow pools across grass & foundation soil.
      if (uLanternGlow > 0.001 && uLampCount > 0) {
        surface += (surface + vec3(0.085, 0.062, 0.032)) * lanternPool * (1.85 * min(1.5, uLanternGlow));
      }

      // Smooth aerial perspective melting seamlessly into the sky horizon haze.
      float aerialDist = smoothstep(max(45., uFadeStart * .45), max(260., uFadeEnd * 2.4), rayT);
      float aerialAngle = 1.0 - smoothstep(0.005, 0.13, eyeSlope);
      float aerial = max(aerialDist * 0.68, aerialAngle * 0.88);
      surface = mix(surface, uMeadowHorizonColor, clamp(aerial, 0.0, 0.94));
      outColor = vec4(surface, fade);
      return;
    }
    if (uGroundMode == 2) {
      vec2 p = vWorldGridPosition;
      float clouds = fieldNoise(p * .085 + vec2(8.7,4.0));
      float detail = fieldNoise(p * .55);
      float grain = (fieldNoise(p * 3.1) - .5) * (1. - smoothstep(.16,.52,max(length(dFdx(p)),length(dFdy(p)))));
      float brush = smoothstep(.18,.86,clouds*.77+detail*.23);
      vec3 surface = mix(vec3(.70,.58,.42),vec3(.86,.76,.56),brush) + grain*.055;
      surface *= mix(uMeadowAmbientColor * 1.1, vec3(1.0), uMeadowGroundBrightness);
      vec3 shadowTint = mix(uMeadowShadowTint, vec3(.40,.39,.40), uMeadowGroundBrightness);
      surface = mix(surface, shadowTint, shade*.60);
      if (uLanternGlow > 0.001 && uLampCount > 0) {
        surface += (surface + vec3(0.07)) * lanternPool * (1.45 * min(1.5, uLanternGlow));
      }
      outColor = vec4(surface, fade*.97);
      return;
    }
    vec2 pixelSize = fwidth(vWorldGridPosition);
    float minor = gridLine(vWorldGridPosition, pixelSize, 1.0);
    float major = gridLine(vWorldGridPosition, pixelSize, 5.0);
    vec3 color = mix(vec3(0.843,0.871,0.902), vec3(0.710,0.757,0.804), minor * 0.58);
    color = mix(color, vec3(0.514,0.588,0.663), major * 0.82);
    color *= mix(uMeadowAmbientColor * 1.15, vec3(1.0), uMeadowGroundBrightness);
    color = mix(color, mix(uMeadowShadowTint, vec3(.36,.43,.53), uMeadowGroundBrightness), shade*.57);
    if (uLanternGlow > 0.001 && uLampCount > 0) {
      color += (color + vec3(0.05)) * lanternPool * (1.15 * min(1.5, uLanternGlow));
    }
    outColor = vec4(color, (0.72 + minor * 0.12 + major * 0.13) * fade);
  }
`

function projectedShade(shadowBricks: PlacedBrick[], centerX: number, centerZ: number, radius: number, pixels: number) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = pixels
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.translate(pixels / 2, pixels / 2)
  ctx.scale(pixels / (2 * radius), pixels / (2 * radius))
  ctx.translate(-centerX, -centerZ)
  for (const brick of shadowBricks) {
    if (colorOpacity[brick.color] < 1) continue
    const bounds = getBrickBounds(brick)
    if (!bounds || bounds.maxY <= 0) continue
    ctx.beginPath()
    for (const [x, z] of projectSunShadow(bounds)) ctx.lineTo(x, z)
    ctx.fill()
  }
  const texture = new CanvasTexture(canvas)
  texture.flipY = false
  return texture
}

/** Two triangles keep background picking available across the visible ground.
 * The world-aligned grid fades only beyond the padded scene bounds. */
export const SceneGround = memo(function SceneGround({
  receiveShadow, fade, onBackgroundClick, sunlit, timeOfDay = 'noon', mode = 'grid',
  shadowBricks, vesselShadow, vesselOffset, meadowBricks, meadowShadows, meadowEnv, softModelShadows = false,
}: {
  receiveShadow: boolean
  sunlit?: boolean
  timeOfDay?: SceneTimeOfDay
  mode?: SceneGroundMode
  softModelShadows?: boolean
  shadowBricks?: PlacedBrick[]
  vesselShadow?: PlacedBrick[]
  vesselOffset?: Vector3
  meadowBricks?: readonly PlacedBrick[]
  meadowShadows?: MeadowProjectedShade
  meadowEnv?: MeadowEnvironmentUniforms
  fade: { centerX: number; centerZ: number; start: number; end: number }
  onBackgroundClick: () => boolean
}) {
  const hasVessel = Boolean(vesselShadow?.length && vesselOffset)
  const variant = hasVessel ? 'voyage' : softModelShadows ? 'model' : sunlit ? 'sun' : 'studio'
  const invalidate = useThree(state => state.invalidate)
  const lanternRig = useContext(LanternGlow)
  const group = useRef<Group>(null)
  const material = useRef<ShaderMaterial>(null)
  const fallbackSunDir = useMemo(() => new Vector3(-0.69, 0.62, 0.38), [])
  const uniforms = useMemo(() => {
    const noon = meadowTimeOfDayPalettes.noon
    return {
      uCenter: { value: new Vector2() },
      uFadeStart: { value: 0 },
      uFadeEnd: { value: 1 },
      uProjected: { value: false },
      uGroundMode: { value: 0 },
      uShade: { value: null as CanvasTexture | null },
      uVesselShade: { value: null as CanvasTexture | null },
      uVesselFrame: { value: new Vector3(0, 0, 1) },
      uVesselOffset: { value: new Vector3() },
      uMeadowContact: { value: false },
      uContact: { value: null as CanvasTexture | null },
      uMeadowTime: meadowEnv ? meadowEnv.uMeadowTime : { value: 0 },
      uMeadowWindStrength: meadowEnv ? meadowEnv.uMeadowWindStrength : { value: 1 },
      uMeadowSunDir: meadowEnv ? meadowEnv.uMeadowSunDir : { value: fallbackSunDir },
      uMeadowSunColor: meadowEnv ? meadowEnv.uMeadowSunColor : { value: new Color(noon.sunTint) },
      uMeadowAmbientColor: meadowEnv ? meadowEnv.uMeadowAmbientColor : { value: new Color(noon.ambientTint) },
      uMeadowShadowTint: meadowEnv ? meadowEnv.uMeadowShadowTint : { value: new Color(noon.shadowTint) },
      uMeadowHorizonColor: meadowEnv ? meadowEnv.uMeadowHorizonColor : { value: new Color(noon.horizonTint) },
      uMeadowGroundBrightness: meadowEnv ? meadowEnv.uMeadowGroundBrightness : { value: 1 },
      uLanternGlow: lanternRig.uLanternGlow,
      uLampCount: lanternRig.uLampCount,
      uLampDataTex: lanternRig.uLampDataTex,
      uLampGridTex: lanternRig.uLampGridTex,
      uLampGridOrigin: lanternRig.uLampGridOrigin,
      uLampGridSize: lanternRig.uLampGridSize,
      uLampGridInvCell: lanternRig.uLampGridInvCell,
    }
  }, [fallbackSunDir, lanternRig, meadowEnv])
  // A single small mask gives the set a soft soil/skirt along its footing.
  // No grass pass, brick geometry or collision is changed by this decal.
  useLayoutEffect(() => {
    if (!meadowBricks?.length) return
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 512
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.translate(256, 256)
    ctx.scale(256 / fade.end, 256 / fade.end)
    ctx.translate(-fade.centerX, -fade.centerZ)
    for (const brick of meadowBricks) {
      if ((colorOpacity[brick.color] ?? 1) < 1) continue
      const b = getBrickBounds(brick)
      if (!b || b.minY > .50 || b.maxY < -.02) continue
      ctx.fillRect(b.minX - .55, b.minZ - .55, b.maxX - b.minX + 1.10, b.maxZ - b.minZ + 1.10)
    }
    const texture = new CanvasTexture(canvas)
    texture.flipY = false
    uniforms.uContact.value = texture
    uniforms.uMeadowContact.value = true
    if (material.current) material.current.uniformsNeedUpdate = true
    invalidate()
    return () => {
      uniforms.uMeadowContact.value = false
      uniforms.uContact.value = null
      texture.dispose()
    }
  }, [meadowBricks, fade.centerX, fade.centerZ, fade.end, uniforms, invalidate])
  // Keep the moving silhouette out of the stationary atlas. Bake a small
  // local mask once; motion changes only the shared offset uniform.
  useLayoutEffect(() => {
    if (!vesselShadow?.length || !vesselOffset) return
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
    for (const brick of vesselShadow) {
      const bounds = getBrickBounds(brick)
      if (!bounds) continue
      for (const [x, z] of projectSunShadow(bounds)) {
        minX = Math.min(minX, x); maxX = Math.max(maxX, x)
        minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z)
      }
    }
    if (!Number.isFinite(minX)) return
    const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2
    const radius = Math.max(maxX - minX, maxZ - minZ) / 2 + 1
    const texture = projectedShade(vesselShadow, cx, cz, radius, 256)
    if (!texture) return
    uniforms.uVesselShade.value = texture
    uniforms.uVesselFrame.value.set(cx, cz, radius)
    uniforms.uVesselOffset.value = vesselOffset
    if (material.current) material.current.uniformsNeedUpdate = true
    invalidate()
    return () => { uniforms.uVesselShade.value = null; texture.dispose() }
  }, [vesselShadow, vesselOffset, uniforms, invalidate])
  // One union mask, not thousands of translucent decals. Rebuilt when the
  // visible plan changes, never for camera motion, actor updates or hovering.
  useLayoutEffect(() => {
    if (!shadowBricks?.length) return
    const texture = projectedShade(shadowBricks, fade.centerX, fade.centerZ, fade.end, 1024)
    if (!texture) return
    uniforms.uShade.value = texture
    uniforms.uProjected.value = true
    if (meadowShadows) {
      meadowShadows.uMeadowShadeMap.value = texture
      meadowShadows.uMeadowShadeFrame.value.set(fade.centerX, fade.centerZ, fade.end)
      meadowShadows.uMeadowShadeActive.value = 1
      invalidate()
    }
    if (material.current) material.current.uniformsNeedUpdate = true
    return () => {
      uniforms.uShade.value = null
      uniforms.uProjected.value = false
      if (meadowShadows) {
        meadowShadows.uMeadowShadeActive.value = 0
        meadowShadows.uMeadowShadeMap.value = null
      }
      texture.dispose()
    }
  }, [shadowBricks, fade.centerX, fade.centerZ, fade.end, meadowShadows, uniforms, invalidate])
  useLayoutEffect(() => {
    // Keep the uniform container stable: replacing it can leave the compiled
    // material uploading the original scene's small fade radius.
    uniforms.uCenter.value.set(fade.centerX, fade.centerZ)
    uniforms.uFadeStart.value = fade.start
    uniforms.uFadeEnd.value = fade.end
    uniforms.uGroundMode.value = sceneGroundMaterialIndex[mode]
    if (material.current) material.current.uniformsNeedUpdate = true
    invalidate()
  }, [fade.centerX, fade.centerZ, fade.start, fade.end, mode, timeOfDay, sunlit, uniforms, invalidate])
  useFrame(({ camera }) => {
    if (!group.current) return
    group.current.position.set(camera.position.x, 0, camera.position.z)
    group.current.scale.set(camera.far * 2 + 2, 1, camera.far * 2 + 2)
  })
  const release = (event: ThreeEvent<PointerEvent>) => {
    // The plane is also behind every brick. Only a release whose nearest hit
    // is the ground is a background gesture, regardless of click synthesis.
    if (event.button === 0 && event.intersections[0]?.object === event.object && onBackgroundClick()) event.stopPropagation()
  }
  const handlePointerMove = mode === 'meadow' && meadowEnv ? (event: ThreeEvent<PointerEvent>) => {
    meadowEnv.cursorTarget.x = event.point.x
    meadowEnv.cursorTarget.y = event.point.y
    meadowEnv.cursorTarget.z = event.point.z
    meadowEnv.cursorTarget.active = true
  } : undefined
  const handlePointerOut = mode === 'meadow' && meadowEnv ? () => {
    meadowEnv.cursorTarget.active = false
  } : undefined
  const shadowColor = !sunlit ? '#000000' : timeOfDay === 'night' ? '#0e192b' : timeOfDay === 'dusk' ? '#2c2944' : '#243957'
  const shadowOpacity = !sunlit ? .14 : timeOfDay === 'night' ? .26 : .39
  return <>
    {/* Full-screen analytical ray-plane ground shader: never clipped by camera.far,
        keeping background models grounded and melting smoothly into the horizon. */}
    <mesh renderOrder={-1000} frustumCulled={false} raycast={() => null}>
      <planeGeometry args={[2, 2]} />
      <shaderMaterial key={variant} ref={material} uniforms={uniforms} vertexShader={vertexShader} glslVersion={GLSL3}
        fragmentShader={(hasVessel ? '#define VESSEL_SHADOW\n' : '') + (sunlit ? '#define SUNLIT\n' : '') + (softModelShadows ? '#define SOFT_MODEL_SHADOWS\n' : '') + fragmentShader}
        transparent={false} blending={CustomBlending} blendSrc={SrcAlphaFactor} blendDst={OneMinusSrcAlphaFactor} blendSrcAlpha={OneFactor} blendDstAlpha={OneMinusSrcAlphaFactor} depthTest={false} depthWrite={false} side={DoubleSide} toneMapped={false} />
    </mesh>
    <group ref={group}>
      {receiveShadow && <mesh rotation={[-Math.PI/2,0,0]} position={[0,-.02,0]} receiveShadow raycast={() => null}>
        <planeGeometry args={[1,1]} /><shadowMaterial transparent color={shadowColor} opacity={shadowOpacity} depthWrite={false} />
      </mesh>}
      {/* Invisible hit plane keeps background deselection and cursor grass parting working identically. */}
      <mesh rotation={[-Math.PI/2,0,0]} position={[0,-.01,0]} onPointerUp={release}
        onPointerMove={handlePointerMove} onPointerOut={handlePointerOut}>
        <planeGeometry args={[1,1]} />
        <meshBasicMaterial transparent opacity={0} depthTest={false} depthWrite={false} colorWrite={false} side={DoubleSide} />
      </mesh>
    </group>
  </>
})

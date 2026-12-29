import { memo, useContext, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { CanvasTexture, Color, CustomBlending, DoubleSide, GLSL3, OneFactor, OneMinusSrcAlphaFactor, SrcAlphaFactor, Vector2, Vector3, type Group, type ShaderMaterial } from 'three'
import { getBrickBounds } from '../../lib/planUtils'
import { colorOpacity } from '../../data/basicBricks'
import { projectSunShadow, type SceneTimeOfDay } from '../../lib/sceneLighting'
import {
  createSandTrailController,
  MAX_SAND_TRAIL_POINTS,
} from '../../lib/sandTrail'
import { playSandBrushSfx } from '../../lib/soundEffects'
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
import type { WorldEntity } from '../../types/world'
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
  uniform vec4 uSandTrail[${MAX_SAND_TRAIL_POINTS}];
  uniform int uSandTrailCount;
  uniform vec4 uSandTrailBounds;
  uniform float uSnowIntensity;
  uniform float uWetness;
  float sampleSandTrailField(vec2 q) {
    float field = 0.0;
    for (int i = 0; i < ${MAX_SAND_TRAIL_POINTS}; i++) {
      if (i >= uSandTrailCount) break;
      vec4 cur = uSandTrail[i];
      float strengthB = abs(cur.z);
      float rad = max(0.35, cur.w);
      vec2 delta;
      float segStrength = strengthB;
      if (cur.z > 0.0 && i > 0) {
        vec4 prev = uSandTrail[i - 1];
        vec2 a = prev.xy;
        vec2 b = cur.xy;
        vec2 ab = b - a;
        float abLenSq = max(0.0001, dot(ab, ab));
        float h = clamp(dot(q - a, ab) / abLenSq, 0.0, 1.0);
        delta = q - (a + ab * h);
        segStrength = mix(abs(prev.z), strengthB, h);
        rad = mix(max(0.35, prev.w), rad, h);
      } else {
        delta = q - cur.xy;
      }
      float dNorm = length(delta) / (rad * 1.55);
      if (dNorm < 1.0) {
        // Smooth C1 bell falloff so overlapping segments merge without any joint ribs or endcap rings.
        float profile = 1.0 - dNorm * dNorm * (3.0 - 2.0 * dNorm);
        field = max(field, profile * segStrength);
      }
    }
    return field;
  }
  float sandTrailHeightFromField(float f) {
    float groove = smoothstep(0.30, 0.88, f);
    float berm = smoothstep(0.03, 0.26, f) * (1.0 - smoothstep(0.26, 0.56, f));
    return -groove + berm * 0.44;
  }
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
    // Analytic ray-plane meadow and desert sand stretch infinitely all the way to the true
    // geometric horizon (eyeSlope -> 0) with zero circular cutoff ring or bright halo!
    if ((uGroundMode == 3 || uGroundMode == 2) && cameraPosition.y > 0.) {
      fade = smoothstep(0.0004, 0.014, eyeSlope);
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

      // Coherent 2-octave drifting cloud-shadow waves synced with GPU grass blades.
      vec2 cloudDrift = vec2(uMeadowTime * 0.026, uMeadowTime * 0.014);
      float cloudField = fieldNoise(p * .0072 + cloudDrift) * 0.68
        + fieldNoise(p * .0175 + cloudDrift * 1.45 + vec2(11.3, 5.7)) * 0.32;
      float cloudDapple = smoothstep(0.45, 0.78, cloudField) * smoothstep(0.30, 0.88, uMeadowGroundBrightness);

      // Continental-scale painted countryside for high-altitude & ultra-far overviews
      // (fades in only when pixel > 0.35 so close-up grass-to-ground matching stays 100% seamless).
      float farView = smoothstep(0.35, 2.4, pixel);
      if (farView > 0.01) {
        float contA = fieldNoise(p * 0.0017 + vec2(6.4, 19.2));
        float contB = fieldNoise(p * 0.0046 + vec2(27.1, 3.8));
        float contElev = contA * 0.65 + contB * 0.35;
        float contSunElev = fieldNoise((p + uMeadowSunDir.xz * 42.0) * 0.0017 + vec2(6.4, 19.2)) * 0.65
          + fieldNoise((p + uMeadowSunDir.xz * 18.0) * 0.0046 + vec2(27.1, 3.8)) * 0.35;
        float contSlopeSun = clamp(0.54 + (contElev - contSunElev) * 3.6, 0.0, 1.0);

        // Soft organic world biomes: sunlit golden plains, emerald rolling hills, deep pine groves.
        float biomeField = fieldNoise(p * 0.0023 + vec2(43.5, 11.8));
        float goldenPlain = smoothstep(0.60, 0.84, biomeField) * smoothstep(0.30, 0.72, contElev);
        float pineGrove = smoothstep(0.58, 0.82, 1.0 - biomeField * 0.72 - contA * 0.28);
        float canopyGrain = 0.86 + 0.28 * fieldNoise(p * 0.065 + vec2(15.2, 8.9));

        vec3 contCol = surface;
        contCol = mix(contCol, vec3(0.58, 0.61, 0.27), goldenPlain * 0.52);
        contCol = mix(contCol, vec3(0.145, 0.325, 0.225) * canopyGrain, pineGrove * 0.62);
        contCol *= 0.82 + 0.34 * contSlopeSun;

        // Broad sweeping continent-scale cloud shadows gliding slowly across the hills.
        float macroCloud = fieldNoise(p * 0.0022 + cloudDrift * 0.45 + vec2(5.1, 21.4));
        float macroShadow = smoothstep(0.48, 0.78, macroCloud) * smoothstep(0.30, 0.88, uMeadowGroundBrightness);
        cloudDapple = max(cloudDapple, macroShadow * farView * 0.92);

        surface = mix(surface, contCol, farView * 0.86);
      }
      surface = mix(surface, surface * vec3(0.66, 0.78, 0.84), cloudDapple * 0.44);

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

      // Translucent organic snow dusting & rain wetness harmonization on meadow turf.
      if (uSnowIntensity > 0.01) {
        float driftPatch = broad * 0.46 + moss * 0.34 + tufts * 0.20;
        float turfSnow = smoothstep(0.28, 0.86, driftPatch) * uSnowIntensity;
        surface = mix(surface, vec3(0.89, 0.93, 0.98), turfSnow * 0.48);
      }
      if (uWetness > 0.01) {
        surface *= mix(1.0, 0.84, uWetness);
        float puddleSheen = smoothstep(0.62, 0.90, 1.0 - broad) * (1.0 - eyeSlope) * uWetness;
        surface += vec3(0.22, 0.28, 0.34) * (puddleSheen * 0.32);
      }

      // Projected building shadows tinted by time-of-day shadow hue.
      surface = mix(surface, uMeadowShadowTint * mix(0.85, 1.0, uMeadowGroundBrightness), shade * .68);

      // 2D Tiled Night Lantern warm glow pools across grass & foundation soil.
      if (uLanternGlow > 0.001 && uLampCount > 0) {
        surface += (surface + vec3(0.085, 0.062, 0.032)) * lanternPool * (1.85 * min(1.5, uLanternGlow));
      }

      // Crisp blue-sage aerial perspective melting seamlessly into SceneAtmosphere's distant hills.
      float aerialDist = smoothstep(max(180., uFadeStart * 1.1), max(900., uFadeEnd * 4.2), rayT);
      float aerialAngle = 1.0 - smoothstep(0.002, 0.115, eyeSlope);
      float aerial = max(aerialDist * 0.56, aerialAngle * 0.94);
      surface = mix(surface, uMeadowHorizonColor, clamp(aerial, 0.0, 0.97));
      outColor = vec4(surface, fade);
      return;
    }
    if (uGroundMode == 2) {
      vec2 p = vWorldGridPosition;
      float pixel = max(length(dFdx(p)), length(dFdy(p)));

      // Sweeping macro desert dunes + secondary wind-carved sand swells.
      float duneMacro = fieldNoise(p * .013 + vec2(4.2, 9.8));
      float duneMid = fieldNoise(vec2(p.x * 0.85 + p.y * 0.42, p.y * 0.85 - p.x * 0.42) * .048 + vec2(12.4, 5.1));
      float duneShift = fieldNoise(vec2(p.x * 0.85 + p.y * 0.42, p.y * 0.85 - p.x * 0.42) * .048 + vec2(12.4, 5.1) + uMeadowSunDir.xz * 0.16);
      float duneSun = clamp(0.56 + (duneMid - duneShift) * 2.1, 0.0, 1.0);
      float detail = fieldNoise(p * .46 + vec2(3.1, 7.4));

      // Interactive fading cursor sand trail (whisper-soft continuous heightfield with organic sand grain wobble).
      float trailField = 0.0;
      float trailGroove = 0.0;
      float trailBerm = 0.0;
      float trailSlope = 0.0;
      if (uSandTrailCount > 0 && p.x >= uSandTrailBounds.x - 0.55 && p.x <= uSandTrailBounds.z + 0.55 && p.y >= uSandTrailBounds.y - 0.55 && p.y <= uSandTrailBounds.w + 0.55) {
        // Organic edge distortion + wind-blown grain dissolution so each stroke feels handmade and breezy.
        vec2 sandWarp = (vec2(
          fieldNoise(p * 0.72 + vec2(3.1, 8.7)),
          fieldNoise(p * 0.72 + vec2(17.4, 5.2))
        ) - 0.5) * 0.62
        + (vec2(
          fieldNoise(p * 2.1 + vec2(11.3, 2.9)),
          fieldNoise(p * 2.1 + vec2(6.8, 19.1))
        ) - 0.5) * 0.22;
        vec2 warpedP = p + sandWarp;
        float rawField = sampleSandTrailField(warpedP);
        if (rawField > 0.002) {
          float wispNoise = fieldNoise(p * 1.15 + vec2(uMeadowTime * 0.85, -uMeadowTime * 0.35));
          float grainDissolve = mix(0.68, 1.16, wispNoise);
          // Let fainter/older parts break up organically into wind-drifted wisps as they fade out.
          trailField = clamp(rawField * grainDissolve - (1.0 - rawField) * (1.0 - wispNoise) * 0.14, 0.0, 1.0);
          if (trailField > 0.002) {
            vec2 sunXZ = normalize(uMeadowSunDir.xz + vec2(0.0001));
            float h0 = sandTrailHeightFromField(trailField);
            float fSunRaw = sampleSandTrailField(warpedP + sunXZ * 0.28);
            float fSun = clamp(fSunRaw * grainDissolve - (1.0 - fSunRaw) * (1.0 - wispNoise) * 0.14, 0.0, 1.0);
            float hSun = sandTrailHeightFromField(fSun);
            trailGroove = smoothstep(0.24, 0.90, trailField);
            trailBerm = smoothstep(0.03, 0.28, trailField) * (1.0 - smoothstep(0.28, 0.58, trailField));
            trailSlope = clamp((h0 - hSun) * 2.6, -1.0, 1.0);
          }
        }
      }

      // Fine aeolian wind ripples (gently softened inside cursor trails).
      float rippleSlope = 0.0;
      if (pixel < 0.42) {
        vec2 rippleSpace = vec2(p.x * 0.84 + p.y * 0.54, p.y * 0.84 - p.x * 0.54);
        float ripplePhase = rippleSpace.x * 3.4 + sin(rippleSpace.y * 0.42 + duneMid * 4.5) * 1.35;
        float rippleAtten = (1.0 - smoothstep(0.08, 0.42, pixel)) * (1.0 - trailGroove * 0.58);
        rippleSlope = cos(ripplePhase) * rippleAtten;
      }

      float grain = 0.0;
      float sparkle = 0.0;
      if (pixel < 0.38) {
        float gFade = 1.0 - smoothstep(0.08, 0.38, pixel);
        grain = (fieldNoise(p * 3.8 + vec2(1.7, 9.2)) - 0.5) * 0.068 * gFade;
        // Subtle Journey-style sunlit quartz crystal sparkles on close-up sand.
        vec2 spCell = floor(p * 4.6);
        float spHash = fieldHash(spCell + vec2(17.3, 31.9));
        if (spHash > 0.962) {
          vec3 viewW = normalize(cameraPosition - vec3(p.x, 0.0, p.y));
          float glintAngle = pow(max(0.0, dot(reflect(-uMeadowSunDir, normalize(vec3(rippleSlope * 0.14, 1.0, (spHash - 0.98) * 18.0))), viewW)), 12.0);
          sparkle = smoothstep(0.962, 0.996, spHash) * (0.28 + 0.72 * glintAngle) * gFade * (1.0 - shade * 0.85);
        }
      }

      // Rich warm storybook desert sand palette (velvety apricot-ochre hollows -> luminous golden crests).
      float brush = smoothstep(.14, .88, duneMacro * .44 + duneMid * .36 + detail * .20);
      vec3 shadowSand = vec3(.72, .56, .40);
      vec3 sunlitSand = vec3(.93, .80, .58);
      vec3 surface = mix(shadowSand, sunlitSand, brush);
      surface *= 0.88 + 0.22 * duneSun;
      surface += rippleSlope * vec3(0.042, 0.034, 0.022) + grain;

      // Delicate 3D cursor sand brush: subtle sunken veil + airy sunlit/shadowed sand wisps.
      if (trailField > 0.002) {
        vec3 deepTrough = surface * vec3(0.86, 0.81, 0.75);
        surface = mix(surface, deepTrough, clamp(trailGroove * 0.44, 0.0, 0.46));
        surface += vec3(0.024, 0.019, 0.012) * trailBerm;
        surface += vec3(0.095, 0.076, 0.048) * max(0.0, trailSlope);
        surface -= vec3(0.072, 0.058, 0.042) * max(0.0, -trailSlope);
      }

      // Soft wind-blown sand drifts & contact AO hugging building foundations.
      if (uMeadowContact && all(greaterThan(uv, vec2(0.))) && all(lessThan(uv, vec2(1.)))) {
        float contact = mix(textureLod(uContact, uv, 1.2).a, textureLod(uContact, uv, 2.8).a, .55);
        float innerAO = smoothstep(0.32, 0.82, contact);
        float driftHalo = smoothstep(0.05, 0.45, contact) * (1.0 - innerAO * 0.85);
        surface = mix(surface, vec3(.93, .83, .64), driftHalo * 0.24);
        surface *= 1.0 - innerAO * 0.24;
      }

      // Time-of-day grading (apricot noon -> champagne dawn -> blazing terracotta dusk -> moonlit silver-blue night).
      vec3 sandDayTint = mix(uMeadowAmbientColor * vec3(1.12, 1.04, 0.96), uMeadowSunColor, 0.52 + 0.34 * duneSun);
      surface = mix(surface * sandDayTint * 1.06, surface, uMeadowGroundBrightness * 0.55);
      surface *= mix(0.46, 1.0, uMeadowGroundBrightness);

      // Sunlit silica glints.
      surface += uMeadowSunColor * (sparkle * 0.55 * mix(0.35, 1.0, uMeadowGroundBrightness));

      // Translucent snow dusting & damp sand sheen on desert floor.
      if (uSnowIntensity > 0.01) {
        float sandSnow = smoothstep(0.34, 0.88, duneMid * 0.58 + detail * 0.42) * uSnowIntensity;
        surface = mix(surface, vec3(0.91, 0.94, 0.98), sandSnow * 0.42);
      }
      if (uWetness > 0.01) {
        surface *= mix(1.0, 0.80, uWetness);
        surface += vec3(0.18, 0.22, 0.26) * ((1.0 - eyeSlope) * uWetness * 0.18);
      }

      // Projected building shadows tinted warmly/coolly by time of day.
      vec3 shadowTint = mix(uMeadowShadowTint * vec3(1.05, 0.98, 0.94), vec3(.44, .38, .35), uMeadowGroundBrightness * 0.65);
      surface = mix(surface, shadowTint, shade * .62);

      // 2D Tiled Night Lantern warm pools across sand ripples & cursor trails!
      if (uLanternGlow > 0.001 && uLampCount > 0) {
        surface += (surface + vec3(0.08, 0.06, 0.04)) * lanternPool * (1.70 * min(1.5, uLanternGlow));
      }

      // Seamless desert-horizon atmospheric haze melting into SceneAtmosphere's distant hills.
      vec3 sandHorizon = mix(uMeadowHorizonColor, vec3(0.92, 0.84, 0.72), uMeadowGroundBrightness * 0.42);
      float aerialDist = smoothstep(max(45., uFadeStart * .45), max(260., uFadeEnd * 2.4), rayT);
      float aerialAngle = 1.0 - smoothstep(0.005, 0.13, eyeSlope);
      float aerial = max(aerialDist * 0.70, aerialAngle * 0.88);
      surface = mix(surface, sandHorizon, clamp(aerial, 0.0, 0.94));
      outColor = vec4(surface, fade);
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
  shadowBricks, vesselShadow, vesselOffset, meadowBricks, meadowShadows, meadowEnv, worldEntities, controlledEntityId, softModelShadows = false,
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
  worldEntities?: readonly WorldEntity[]
  controlledEntityId?: string
  fade: { centerX: number; centerZ: number; start: number; end: number }
  onBackgroundClick: () => boolean
}) {
  const hasVessel = Boolean(vesselShadow?.length && vesselOffset)
  const variant = hasVessel ? 'voyage' : softModelShadows ? 'model' : sunlit ? 'sun' : 'studio'
  const invalidate = useThree(state => state.invalidate)
  const lanternRig = useContext(LanternGlow)
  const sandTrail = useMemo(() => createSandTrailController(), [])
  const sandFootstepsRef = useRef(new Map<string, { x: number; z: number }>())
  const worldEntitiesRef = useRef(worldEntities)
  worldEntitiesRef.current = worldEntities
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
      uSandTrail: sandTrail.uniforms.uSandTrail,
      uSandTrailCount: sandTrail.uniforms.uSandTrailCount,
      uSandTrailBounds: sandTrail.uniforms.uSandTrailBounds,
      uLanternGlow: lanternRig.uLanternGlow,
      uLampCount: lanternRig.uLampCount,
      uLampDataTex: lanternRig.uLampDataTex,
      uLampGridTex: lanternRig.uLampGridTex,
      uLampGridOrigin: lanternRig.uLampGridOrigin,
      uLampGridSize: lanternRig.uLampGridSize,
      uLampGridInvCell: lanternRig.uLampGridInvCell,
      uSnowIntensity: lanternRig.uSnowIntensity,
      uWetness: lanternRig.uWetness,
    }
  }, [fallbackSunDir, lanternRig, meadowEnv, sandTrail])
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
    if (mode !== 'clay') sandTrail.clear()
    if (material.current) material.current.uniformsNeedUpdate = true
    invalidate()
  }, [fade.centerX, fade.centerZ, fade.start, fade.end, mode, timeOfDay, sunlit, variant, uniforms, sandTrail, invalidate])
  useFrame(({ camera }) => {
    if (group.current) {
      group.current.position.set(camera.position.x, 0, camera.position.z)
      group.current.scale.set(camera.far * 2 + 2, 1, camera.far * 2 + 2)
    }
    if (mode === 'clay') {
      const now = performance.now() * 0.001
      // Stamp subtle fading sand footsteps under walking ground-level characters (player & nearby NPCs).
      const entities = worldEntitiesRef.current
      if (entities && entities.length > 0) {
        const steps = sandFootstepsRef.current
        for (let i = 0; i < entities.length; i += 1) {
          const entity = entities[i]
          if (entity.health <= 0) continue
          const { x, y, z } = entity.transform
          if (y > 1.25 || y < -0.5) continue
          const dxCam = camera.position.x - x
          const dzCam = camera.position.z - z
          if (entity.id !== controlledEntityId && dxCam * dxCam + dzCam * dzCam > 85 * 85) continue
          const prev = steps.get(entity.id)
          if (!prev) {
            steps.set(entity.id, { x, z })
            continue
          }
          const stepDist = Math.hypot(x - prev.x, z - prev.z)
          if (stepDist >= 0.85) {
            prev.x = x
            prev.z = z
            if (stepDist < 12) {
              const scale = entity.visualScale ?? 1
              sandTrail.endStroke()
              sandTrail.pushPoint(x, z, now, 0.78 * scale)
              sandTrail.endStroke()
            }
          }
        }
      }
      const active = sandTrail.syncUniforms(now)
      if (active && (typeof document === 'undefined' || !document.hidden)) {
        invalidate()
      }
    }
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
  } : mode === 'clay' ? (event: ThreeEvent<PointerEvent>) => {
    if (event.intersections[0]?.object !== event.object) {
      sandTrail.endStroke()
      return
    }
    // Scale trail width gently with camera distance so drawing in sand feels natural both up close and at overview range.
    const now = performance.now() * 0.001
    const radius = Math.min(3.2, Math.max(0.85, event.distance * 0.028))
    if (sandTrail.pushPoint(event.point.x, event.point.z, now, radius)) {
      sandTrail.syncUniforms(now)
      playSandBrushSfx(Math.min(1, Math.hypot(event.movementX, event.movementY) / 18))
      invalidate()
    }
  } : undefined
  const handlePointerOut = mode === 'meadow' && meadowEnv ? () => {
    meadowEnv.cursorTarget.active = false
  } : mode === 'clay' ? () => {
    sandTrail.endStroke()
  } : undefined
  const shadowColor = !sunlit ? '#000000' : timeOfDay === 'night' ? '#0e192b' : timeOfDay === 'dusk' ? '#2c2944' : '#243957'
  const shadowOpacity = !sunlit ? .14 : timeOfDay === 'night' ? .26 : .39
  const shadowPlaneSpan = Math.max(240, fade.end * 2.4)
  return <>
    {/* Full-screen analytical ray-plane ground shader: never clipped by camera.far,
        keeping background models grounded and melting smoothly into the horizon. */}
    {/* Key the mesh (not the child shaderMaterial) by variant so R3F never clobbers
        mesh.material via attach/detach ordering when switching between scene shadow variants. */}
    <mesh key={variant} renderOrder={-1000} frustumCulled={false} raycast={() => null}>
      <planeGeometry args={[2, 2]} />
      <shaderMaterial ref={material} uniforms={uniforms} vertexShader={vertexShader} glslVersion={GLSL3}
        fragmentShader={(hasVessel ? '#define VESSEL_SHADOW\n' : '') + (sunlit ? '#define SUNLIT\n' : '') + (softModelShadows ? '#define SOFT_MODEL_SHADOWS\n' : '') + fragmentShader}
        transparent={false} blending={CustomBlending} blendSrc={SrcAlphaFactor} blendDst={OneMinusSrcAlphaFactor} blendSrcAlpha={OneFactor} blendDstAlpha={OneMinusSrcAlphaFactor} depthTest={false} depthWrite={false} side={DoubleSide} toneMapped={false} />
    </mesh>
    {/* World-locked ground shadow receiver: keeps shadow UV interpolation static across
        camera pans/rotations, renders before translucent bricks/particles, and avoids z-fighting. */}
    {receiveShadow && <mesh rotation={[-Math.PI / 2, 0, 0]} position={[fade.centerX, -.02, fade.centerZ]}
      scale={[shadowPlaneSpan, shadowPlaneSpan, 1]} renderOrder={-500} frustumCulled={false} receiveShadow raycast={() => null}>
      <planeGeometry args={[1, 1]} />
      <shadowMaterial transparent color={shadowColor} opacity={shadowOpacity} depthWrite={false}
        polygonOffset polygonOffsetFactor={2} polygonOffsetUnits={2} />
    </mesh>}
    <group ref={group}>
      {/* Invisible hit plane keeps background deselection and cursor grass parting working identically. */}
      <mesh rotation={[-Math.PI/2,0,0]} position={[0,-.01,0]} onPointerUp={release}
        onPointerMove={handlePointerMove} onPointerOut={handlePointerOut}>
        <planeGeometry args={[1,1]} />
        <meshBasicMaterial transparent opacity={0} depthTest={false} depthWrite={false} colorWrite={false} side={DoubleSide} />
      </mesh>
    </group>
  </>
})

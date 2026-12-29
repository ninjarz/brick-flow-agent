import { memo, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  NormalBlending,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
} from 'three'
import type { SceneTimeOfDay } from '../../lib/sceneLighting'
import type { AmbientLifeAnchors, SceneWeatherMode } from '../../lib/sceneAmbientLife'
import type { LanternLightRigUniforms } from './useBrickLighting'

const PUFFS_PER_CHIMNEY = 9
const WEATHER_PARTICLE_COUNT = 320
const SUN_SHAFT_COUNT = 7
const FIREFLY_COUNT = 96
const MEADOW_POLLEN_COUNT = 108
const DROPS_PER_EAVE = 3

const meadowPollenVertex = `
  attribute vec3 aSeed;
  uniform vec3 uAnchor;
  uniform float uTime;
  varying vec2 vUv;
  varying float vShimmer;
  varying float vFade;
  void main() {
    vUv = uv;
    vec3 span = vec3(72.0, 5.6, 72.0);
    // Drift along the exact meadow wind direction (0.84, 0.54) with buoyant vertical swirl.
    float speed = 1.45 + aSeed.z * 1.35;
    float gust = sin(uTime * (0.65 + aSeed.x * 0.45) + aSeed.y * 17.0);
    vec3 raw = vec3(
      aSeed.x * span.x + uTime * speed * 0.84 + gust * 1.4,
      0.55 + aSeed.y * span.y + sin(uTime * (1.1 + aSeed.z * 0.7) + aSeed.x * 23.0) * 0.55,
      aSeed.z * span.z + uTime * speed * 0.54 - gust * 0.9
    );
    vec2 relXZ = mod(raw.xz - uAnchor.xz, span.xz) - span.xz * 0.5;
    vec3 center = vec3(uAnchor.x + relXZ.x, raw.y, uAnchor.z + relXZ.y);
    float radial = 1.0 - smoothstep(20.0, 36.0, length(relXZ));
    vShimmer = 0.55 + 0.45 * sin(uTime * (2.2 + aSeed.x * 2.6) + aSeed.z * 37.0);
    vFade = radial;
    vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    float size = mix(0.11, 0.21, aSeed.y);
    vec3 worldPos = center + (camRight * position.x + camUp * position.y) * size;
    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  }
`

const meadowPollenFragment = `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec2 vUv;
  varying float vShimmer;
  varying float vFade;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r2 = dot(p, p);
    if (r2 > 1.0) discard;
    float core = exp(-r2 * 5.8);
    float wisp = exp(-r2 * 1.9) * 0.42;
    float alpha = (core + wisp) * vShimmer * vFade * uOpacity;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(uColor * alpha, alpha);
  }
`

const fireflyVertex = `
  attribute vec3 aSeed;
  uniform vec3 uAnchor;
  uniform float uTime;
  varying vec2 vUv;
  varying float vBlink;
  varying float vFade;
  void main() {
    vUv = uv;
    vec3 span = vec3(64.0, 5.2, 64.0);
    vec3 raw = vec3(
      aSeed.x * span.x + sin(uTime * (0.42 + aSeed.z * 0.3) + aSeed.y * 19.0) * 3.2,
      0.8 + aSeed.y * span.y + sin(uTime * (0.9 + aSeed.x * 0.6) + aSeed.z * 11.0) * 0.65,
      aSeed.z * span.z + cos(uTime * (0.38 + aSeed.x * 0.25) + aSeed.y * 13.0) * 3.2
    );
    vec2 relXZ = mod(raw.xz - uAnchor.xz, span.xz) - span.xz * 0.5;
    vec3 center = vec3(uAnchor.x + relXZ.x, raw.y, uAnchor.z + relXZ.y);
    float radial = 1.0 - smoothstep(18.0, 32.0, length(relXZ));
    float pulse = 0.5 + 0.5 * sin(uTime * (1.8 + aSeed.z * 2.2) + aSeed.x * 41.0);
    vBlink = pow(pulse, 2.2);
    vFade = radial;
    vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    float size = mix(0.22, 0.44, vBlink);
    vec3 worldPos = center + (camRight * position.x + camUp * position.y) * size;
    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  }
`

const fireflyFragment = `
  uniform float uOpacity;
  varying vec2 vUv;
  varying float vBlink;
  varying float vFade;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r2 = dot(p, p);
    if (r2 > 1.0) discard;
    float core = exp(-r2 * 7.5);
    float halo = exp(-r2 * 2.2) * 0.45;
    vec3 col = mix(vec3(0.68, 0.96, 0.36), vec3(1.0, 0.94, 0.56), core);
    float alpha = (core + halo) * (0.25 + 0.75 * vBlink) * vFade * uOpacity;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(col * alpha, alpha);
  }
`

const riverLanternVertex = `
  attribute vec4 aPool;
  attribute vec3 aDrift;
  uniform float uTime;
  varying vec2 vUv;
  varying float vTint;
  void main() {
    vUv = uv;
    vTint = aDrift.z;
    float angle = aDrift.y + uTime * aDrift.x * 0.35;
    float r = aPool.w * 0.65;
    vec3 center = vec3(
      aPool.x + cos(angle) * r,
      aPool.y + 0.14 + sin(uTime * 1.4 + aDrift.y * 3.0) * 0.03,
      aPool.z + sin(angle) * r
    );
    vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    float size = 0.72;
    vec3 worldPos = center + (camRight * position.x + camUp * position.y) * size;
    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  }
`

const riverLanternFragment = `
  uniform float uOpacity;
  uniform float uTime;
  varying vec2 vUv;
  varying float vTint;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r2 = dot(p, p);
    if (r2 > 1.0) discard;
    float flicker = 0.88 + 0.12 * sin(uTime * 3.6 + vTint * 19.0);
    float core = exp(-r2 * 6.5);
    float petal = exp(-r2 * 2.0) * 0.55;
    vec3 outerCol = vTint < 0.5 ? vec3(1.0, 0.54, 0.36) : vec3(1.0, 0.62, 0.74);
    vec3 col = mix(outerCol, vec3(1.0, 0.94, 0.68), core);
    float alpha = (core + petal) * flicker * uOpacity;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(col * alpha, alpha);
  }
`

const eaveDropVertex = `
  attribute vec4 aEave;
  uniform float uTime;
  varying vec2 vUv;
  varying float vLife;
  void main() {
    vUv = uv;
    float cycle = 0.85 + fract(aEave.w * 3.7) * 0.45;
    float life = fract((uTime + aEave.w) / cycle);
    vLife = life;
    float dropDist = life * life * (aEave.y - 0.15);
    vec3 center = vec3(aEave.x, max(0.12, aEave.y - dropDist), aEave.z);
    vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 worldPos = center + camRight * (position.x * 0.06) + camUp * (position.y * (0.28 + life * 0.52));
    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  }
`

const eaveDropFragment = `
  uniform float uOpacity;
  varying vec2 vUv;
  varying float vLife;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float streak = (1.0 - smoothstep(0.2, 1.0, abs(p.x))) * (1.0 - smoothstep(0.3, 1.0, abs(p.y)));
    float env = smoothstep(0.0, 0.12, vLife) * (1.0 - smoothstep(0.84, 1.0, vLife));
    float alpha = streak * env * uOpacity;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(vec3(0.84, 0.92, 0.98), alpha);
  }
`

const bellWaveVertex = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const bellWaveFragment = `
  uniform float uProgress;
  varying vec2 vUv;
  void main() {
    if (uProgress <= 0.0 || uProgress >= 1.0) discard;
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    float front = mix(0.08, 0.96, uProgress);
    float ring1 = exp(-pow((r - front) * 16.0, 2.0));
    float ring2 = exp(-pow((r - max(0.04, front - 0.18)) * 14.0, 2.0)) * 0.55;
    float fade = smoothstep(0.0, 0.08, uProgress) * pow(1.0 - uProgress, 1.35);
    float alpha = (ring1 + ring2) * fade * 0.85;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(vec3(1.0, 0.86, 0.44) * alpha, alpha);
  }
`

const shaftVertex = `
  attribute vec4 aBeam;
  uniform vec3 uAnchor;
  uniform float uTime;
  varying vec2 vUv;
  varying float vPhase;
  void main() {
    vUv = uv;
    vPhase = aBeam.w;
    // Soft angled light shaft drifting gently across rooftops in dawn/dusk.
    float drift = sin(uTime * 0.18 + aBeam.w * 6.2831) * 4.5;
    vec3 center = vec3(
      uAnchor.x + aBeam.x + drift,
      18.0 + aBeam.y * 6.0,
      uAnchor.z + aBeam.z
    );
    vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 upSlant = normalize(vec3(0.42, 0.90, -0.18));
    vec2 size = vec2(6.5 + aBeam.y * 4.2, 34.0 + aBeam.y * 12.0);
    vec3 worldPos = center + camRight * (position.x * size.x) + upSlant * (position.y * size.y);
    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  }
`

const shaftFragment = `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uTime;
  varying vec2 vUv;
  varying float vPhase;
  void main() {
    float xDist = abs(vUv.x * 2.0 - 1.0);
    float across = exp(-xDist * xDist * 4.2) * (1.0 - smoothstep(0.75, 1.0, xDist));
    float along = smoothstep(0.0, 0.28, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
    float breathe = 0.78 + 0.22 * sin(uTime * 0.45 + vPhase * 9.0);
    float alpha = across * along * breathe * uOpacity;
    if (alpha < 0.002) discard;
    gl_FragColor = vec4(uColor * alpha, alpha);
  }
`

const smokeTintByTime: Record<SceneTimeOfDay, [number, number, number]> = {
  dawn:  [0.86, 0.90, 0.95],
  noon:  [0.95, 0.94, 0.90],
  dusk:  [0.97, 0.80, 0.68],
  night: [0.44, 0.50, 0.62],
}

const birdTintByTime: Record<SceneTimeOfDay, [number, number, number]> = {
  dawn:  [0.34, 0.40, 0.48],
  noon:  [0.24, 0.28, 0.34],
  dusk:  [0.36, 0.24, 0.24],
  night: [0.16, 0.20, 0.28],
}

const smokeVertex = `
  attribute vec4 aOrigin;
  attribute vec3 aSeed;
  uniform float uTime;
  varying vec2 vUv;
  varying float vLife;
  varying float vSeed;
  void main() {
    vUv = uv;
    vSeed = aSeed.x;
    float cycle = 9.0 + aSeed.y * 4.5;
    float life = fract((uTime + aSeed.z * cycle) / cycle);
    vLife = life;
    // Gentle rising plume leaning along the meadow breeze direction (0.84, 0.54).
    float drift = life * life * (4.8 + aSeed.y * 2.4);
    float sway = sin(uTime * 0.75 + aSeed.x * 11.0 + life * 4.2) * (0.45 + life * 1.15);
    vec3 center = aOrigin.xyz + vec3(
      drift * 0.84 + sway * 0.54,
      life * (7.2 + aSeed.y * 3.4),
      drift * 0.54 - sway * 0.84
    );
    float size = aOrigin.w * mix(0.65, 2.95, pow(life, 0.72));
    vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 worldPos = center + (camRight * position.x + camUp * position.y) * size;
    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  }
`

const smokeFragment = `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec2 vUv;
  varying float vLife;
  varying float vSeed;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r2 = dot(p, p);
    if (r2 > 1.0) discard;
    float wisp = 0.82 + 0.18 * sin(p.x * 3.2 + vSeed * 19.0) * cos(p.y * 3.2 - vSeed * 13.0);
    float radial = exp(-r2 * 3.2) * (1.0 - smoothstep(0.65, 1.0, sqrt(r2)));
    float env = smoothstep(0.0, 0.16, vLife) * (1.0 - smoothstep(0.45, 1.0, vLife));
    float alpha = radial * wisp * env * uOpacity;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(uColor, alpha);
  }
`

const birdVertex = `
  attribute vec4 aOrbit;
  attribute vec4 aMeta;
  uniform float uTime;
  uniform float uStartle;
  varying float vWing;
  void main() {
    // aOrbit: (centerX, altitude, centerZ, orbitRadius)
    // aMeta:  (speed * direction, phase, scale, flapPhase)
    float angle = aMeta.y + uTime * aMeta.x * (1.0 + uStartle * 0.85);
    float r = aOrbit.w + sin(angle * 2.0 + aMeta.w) * 1.8 + uStartle * 4.5;
    vec3 center = vec3(
      aOrbit.x + cos(angle) * r,
      aOrbit.y + sin(angle * 1.5 + aMeta.w) * 1.6 + uStartle * 6.5,
      aOrbit.z + sin(angle) * r
    );
    // Tangent along flight direction
    float dirSign = aMeta.x >= 0.0 ? 1.0 : -1.0;
    vec3 forward = normalize(vec3(-sin(angle) * dirSign, 0.0, cos(angle) * dirSign));
    vec3 right = normalize(vec3(forward.z, 0.0, -forward.x));
    vec3 up = vec3(0.0, 1.0, 0.0);

    // Occasional graceful glides mixed with rapid startled wingbeats when a temple bell rings
    float glideWindow = smoothstep(0.15, 0.65, sin(uTime * 0.45 + aMeta.w * 2.3)) * (1.0 - uStartle);
    float flap = sin(uTime * (6.8 + uStartle * 9.0) + aMeta.w * 11.0) * mix(0.28 + uStartle * 0.24, 0.04, glideWindow);
    float wingSpan = abs(position.x);
    vWing = wingSpan;
    vec3 local = vec3(position.x, position.y + wingSpan * flap, position.z) * aMeta.z;
    vec3 worldPos = center + right * local.x + up * local.y + forward * local.z;
    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  }
`

const birdFragment = `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vWing;
  void main() {
    vec3 col = mix(uColor * 0.85, uColor * 1.18, vWing);
    gl_FragColor = vec4(col, uOpacity);
  }
`

const fishVertex = `
  attribute vec4 aPool;
  attribute vec3 aSwim;
  uniform float uTime;
  varying vec2 vBody;
  varying float vTint;
  void main() {
    // aPool: (centerX, waterY, centerZ, orbitRadius)
    // aSwim: (speed, phase, tintIndex)
    vTint = aSwim.z;
    vBody = position.xz;
    float angle = aSwim.y + uTime * aSwim.x;
    float wobble = sin(angle * 2.0 + aSwim.y) * 0.22;
    float r = aPool.w * (0.78 + wobble);
    vec3 center = vec3(aPool.x + cos(angle) * r, aPool.y, aPool.z + sin(angle) * r);
    float dirSign = aSwim.x >= 0.0 ? 1.0 : -1.0;
    vec3 forward = normalize(vec3(-sin(angle) * dirSign, 0.0, cos(angle) * dirSign));
    vec3 right = vec3(forward.z, 0.0, -forward.x);
    // Tail wag along local -z
    float tailFactor = smoothstep(0.1, -0.55, position.z);
    float wag = sin(uTime * 7.2 + aSwim.y * 5.0 - position.z * 5.5) * 0.14 * tailFactor;
    vec3 worldPos = center + right * (position.x + wag) + forward * position.z;
    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  }
`

const fishFragment = `
  uniform float uOpacity;
  varying vec2 vBody;
  varying float vTint;
  void main() {
    vec3 koiA = vec3(0.95, 0.38, 0.18);
    vec3 koiB = vec3(0.98, 0.89, 0.72);
    vec3 koiC = vec3(0.96, 0.58, 0.24);
    vec3 base = vTint < 0.5 ? koiA : (vTint < 1.5 ? koiB : koiC);
    // Subtle dorsal calico spot near mid-body
    float spot = smoothstep(0.18, 0.05, length(vBody - vec2(0.0, 0.08)));
    vec3 col = mix(base, vec3(0.98, 0.94, 0.86), spot * (vTint < 0.5 ? 0.55 : 0.25));
    float edge = 1.0 - smoothstep(0.32, 0.55, abs(vBody.y));
    gl_FragColor = vec4(col, uOpacity * (0.62 + 0.38 * edge));
  }
`

const weatherVertex = `
  attribute vec3 aSeed;
  uniform vec3 uAnchor;
  uniform float uTime;
  uniform int uMode;
  varying vec2 vUv;
  varying float vAlpha;
  varying float vSeed;
  void main() {
    vUv = uv;
    vSeed = aSeed.x;
    vec3 span = vec3(78.0, 40.0, 78.0);
    float speedY = uMode == 1 ? 34.0 : (uMode == 2 ? 3.2 : 4.6);
    float windX = uMode == 1 ? 5.2 : (uMode == 2 ? 4.4 : 2.1);
    float windZ = uMode == 1 ? 3.4 : (uMode == 2 ? 2.8 : 1.3);
    vec3 raw = vec3(
      aSeed.x * span.x + uTime * windX * (0.75 + aSeed.z * 0.5),
      aSeed.y * span.y - uTime * speedY * (0.82 + aSeed.z * 0.36),
      aSeed.z * span.z + uTime * windZ * (0.75 + aSeed.x * 0.5)
    );
    // Toroidal wrap around the camera-front volume so particles seamlessly surround the view.
    vec3 rel = mod(raw - uAnchor, span) - span * 0.5;
    if (uMode != 1) {
      float flutter = uTime * (1.8 + aSeed.y * 1.4) + aSeed.x * 19.0;
      rel.x += sin(flutter) * (uMode == 2 ? 1.55 : 0.95);
      rel.z += cos(flutter * 0.85) * (uMode == 2 ? 1.35 : 0.85);
    }
    vec3 center = vec3(uAnchor.x + rel.x, max(0.35, uAnchor.y + rel.y), uAnchor.z + rel.z);
    float radialFade = 1.0 - smoothstep(26.0, 39.0, length(rel.xz));
    float groundFade = smoothstep(0.35, 2.2, center.y);
    vAlpha = radialFade * groundFade;

    vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec2 size = uMode == 1
      ? vec2(0.055, 1.35 + aSeed.z * 0.65)
      : (uMode == 2 ? vec2(0.28, 0.20) : vec2(0.22, 0.22));
    vec2 localPos = position.xy * size;
    if (uMode == 1) {
      // Lean rain streaks slightly with the breeze
      localPos.x += position.y * 0.16;
    } else {
      float rot = uTime * (1.6 + aSeed.z * 2.2) + aSeed.x * 12.0;
      float c = cos(rot);
      float s = sin(rot);
      localPos = vec2(localPos.x * c - localPos.y * s, localPos.x * s + localPos.y * c);
    }
    vec3 worldPos = center + camRight * localPos.x + camUp * localPos.y;
    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  }
`

const weatherFragment = `
  uniform int uMode;
  uniform float uBrightness;
  varying vec2 vUv;
  varying float vAlpha;
  varying float vSeed;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float shape = 0.0;
    vec3 col = vec3(1.0);
    float baseAlpha = 0.0;
    if (uMode == 1) {
      // Soft tapered raindrop streak
      float xFade = 1.0 - smoothstep(0.2, 1.0, abs(p.x));
      float yFade = smoothstep(-1.0, 0.2, p.y) * (1.0 - smoothstep(0.6, 1.0, p.y));
      shape = xFade * yFade;
      col = mix(vec3(0.62, 0.72, 0.84), vec3(0.86, 0.92, 0.98), uBrightness);
      baseAlpha = 0.42;
    } else if (uMode == 2) {
      // Delicate blossom petal ellipse
      float d = length(p * vec2(1.0, 1.35));
      if (d > 1.0) discard;
      shape = 1.0 - smoothstep(0.65, 1.0, d);
      vec3 pinkA = vec3(0.99, 0.76, 0.83);
      vec3 pinkB = vec3(0.99, 0.90, 0.93);
      col = mix(pinkA, pinkB, fract(vSeed * 7.3)) * mix(0.55, 1.0, uBrightness);
      baseAlpha = 0.88;
    } else if (uMode == 3) {
      // Soft powdery snowflake
      float r2 = dot(p, p);
      if (r2 > 1.0) discard;
      shape = exp(-r2 * 3.8);
      col = mix(vec3(0.76, 0.84, 0.95), vec3(0.98, 0.99, 1.0), uBrightness);
      baseAlpha = 0.82;
    }
    float alpha = shape * vAlpha * baseAlpha;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(col, alpha);
  }
`

const tempForward = new Vector3()
const tempAnchor = new Vector3()

function buildBirdSilhouetteGeometry() {
  // Minimalist 2-wing V-bird silhouette (4 triangles, 6 vertices)
  const geo = new BufferGeometry()
  const positions = new Float32Array([
    // Left wing
    0.0, 0.0, 0.35,
    -0.95, 0.06, -0.08,
    0.0, 0.0, -0.22,
    // Right wing
    0.0, 0.0, 0.35,
    0.0, 0.0, -0.22,
    0.95, 0.06, -0.08,
  ])
  geo.setAttribute('position', new BufferAttribute(positions, 3))
  return geo
}

function buildFishSilhouetteGeometry() {
  // Stylized koi diamond-body + flared tail (4 triangles on XZ plane)
  const geo = new BufferGeometry()
  const positions = new Float32Array([
    // Head to mid-left to mid-right
    0.0, 0.0, 0.42,
    -0.16, 0.0, 0.08,
    0.16, 0.0, 0.08,
    // Mid-left to tail-base to mid-right
    -0.16, 0.0, 0.08,
    0.0, 0.0, -0.34,
    0.16, 0.0, 0.08,
    // Tail fin left-right flare
    0.0, 0.0, -0.26,
    -0.17, 0.0, -0.56,
    0.17, 0.0, -0.56,
  ])
  geo.setAttribute('position', new BufferAttribute(positions, 3))
  return geo
}

export const SceneAmbientLife = memo(function SceneAmbientLife({
  anchors,
  timeOfDay = 'noon',
  weather = 'clear',
  sunlit = true,
  rig,
}: {
  anchors: AmbientLifeAnchors
  timeOfDay?: SceneTimeOfDay
  weather?: SceneWeatherMode
  sunlit?: boolean
  rig: LanternLightRigUniforms
}) {
  const { camera, invalidate } = useThree()
  const clockRef = useRef(0)

  // 1. Chimney / incense smoke instanced billboards
  const smokeGeo = useMemo(() => {
    if (anchors.smoke.length === 0) return null
    const base = new PlaneGeometry(1, 1)
    const geo = new InstancedBufferGeometry()
    geo.index = base.index
    geo.attributes.position = base.attributes.position
    geo.attributes.uv = base.attributes.uv
    const count = anchors.smoke.length * PUFFS_PER_CHIMNEY
    const origins = new Float32Array(count * 4)
    const seeds = new Float32Array(count * 3)
    let idx = 0
    for (let i = 0; i < anchors.smoke.length; i += 1) {
      const a = anchors.smoke[i]
      for (let p = 0; p < PUFFS_PER_CHIMNEY; p += 1) {
        origins[idx * 4] = a.x
        origins[idx * 4 + 1] = a.y
        origins[idx * 4 + 2] = a.z
        origins[idx * 4 + 3] = a.scale
        seeds[idx * 3] = ((idx * 0.6180339) % 1)
        seeds[idx * 3 + 1] = ((idx * 0.381966 + 0.13) % 1)
        seeds[idx * 3 + 2] = (p / PUFFS_PER_CHIMNEY) + a.phase * 0.05
        idx += 1
      }
    }
    geo.setAttribute('aOrigin', new InstancedBufferAttribute(origins, 4))
    geo.setAttribute('aSeed', new InstancedBufferAttribute(seeds, 3))
    geo.instanceCount = count
    base.dispose()
    return geo
  }, [anchors.smoke])

  const smokeMat = useMemo(() => new ShaderMaterial({
    vertexShader: smokeVertex,
    fragmentShader: smokeFragment,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new Vector3(...smokeTintByTime.noon) },
      uOpacity: { value: 0.24 },
    },
    transparent: true,
    depthWrite: false,
    blending: NormalBlending,
  }), [])

  // 2. High-altitude gliding bird flocks
  const birdGeo = useMemo(() => {
    if (anchors.birds.length === 0) return null
    const base = buildBirdSilhouetteGeometry()
    const geo = new InstancedBufferGeometry()
    geo.attributes.position = base.attributes.position
    const count = anchors.birds.length
    const orbits = new Float32Array(count * 4)
    const metas = new Float32Array(count * 4)
    for (let i = 0; i < count; i += 1) {
      const b = anchors.birds[i]
      orbits[i * 4] = b.centerX
      orbits[i * 4 + 1] = b.altitude
      orbits[i * 4 + 2] = b.centerZ
      orbits[i * 4 + 3] = b.orbitRadius
      metas[i * 4] = b.speed * b.direction
      metas[i * 4 + 1] = b.phase
      metas[i * 4 + 2] = b.scale
      metas[i * 4 + 3] = ((i * 0.754877) % 1) * 6.28318
    }
    geo.setAttribute('aOrbit', new InstancedBufferAttribute(orbits, 4))
    geo.setAttribute('aMeta', new InstancedBufferAttribute(metas, 4))
    geo.instanceCount = count
    base.dispose()
    return geo
  }, [anchors.birds])

  const birdMat = useMemo(() => new ShaderMaterial({
    vertexShader: birdVertex,
    fragmentShader: birdFragment,
    uniforms: {
      uTime: { value: 0 },
      uStartle: { value: 0 },
      uColor: { value: new Vector3(...birdTintByTime.noon) },
      uOpacity: { value: 0.78 },
    },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  }), [])

  // 3. Koi pond fish swimming beneath water tiles
  const fishGeo = useMemo(() => {
    if (anchors.fish.length === 0) return null
    const base = buildFishSilhouetteGeometry()
    const geo = new InstancedBufferGeometry()
    geo.attributes.position = base.attributes.position
    const count = anchors.fish.length
    const pools = new Float32Array(count * 4)
    const swims = new Float32Array(count * 3)
    for (let i = 0; i < count; i += 1) {
      const f = anchors.fish[i]
      pools[i * 4] = f.x
      pools[i * 4 + 1] = f.y
      pools[i * 4 + 2] = f.z
      pools[i * 4 + 3] = f.radius
      swims[i * 3] = f.speed
      swims[i * 3 + 1] = f.phase
      swims[i * 3 + 2] = f.tintIndex
    }
    geo.setAttribute('aPool', new InstancedBufferAttribute(pools, 4))
    geo.setAttribute('aSwim', new InstancedBufferAttribute(swims, 3))
    geo.instanceCount = count
    base.dispose()
    return geo
  }, [anchors.fish])

  const fishMat = useMemo(() => new ShaderMaterial({
    vertexShader: fishVertex,
    fragmentShader: fishFragment,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0.74 },
    },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  }), [])

  // 4. Lightweight weather volume (rain / blossom petals / snow)
  const weatherGeo = useMemo(() => {
    const base = new PlaneGeometry(1, 1)
    const geo = new InstancedBufferGeometry()
    geo.index = base.index
    geo.attributes.position = base.attributes.position
    geo.attributes.uv = base.attributes.uv
    const seeds = new Float32Array(WEATHER_PARTICLE_COUNT * 3)
    for (let i = 0; i < WEATHER_PARTICLE_COUNT; i += 1) {
      seeds[i * 3] = ((i * 0.6180339) % 1)
      seeds[i * 3 + 1] = ((i * 0.381966 + 0.17) % 1)
      seeds[i * 3 + 2] = ((i * 0.7548776 + 0.31) % 1)
    }
    geo.setAttribute('aSeed', new InstancedBufferAttribute(seeds, 3))
    geo.instanceCount = WEATHER_PARTICLE_COUNT
    base.dispose()
    return geo
  }, [])

  const weatherMat = useMemo(() => new ShaderMaterial({
    vertexShader: weatherVertex,
    fragmentShader: weatherFragment,
    uniforms: {
      uAnchor: { value: new Vector3() },
      uTime: { value: 0 },
      uMode: { value: 0 },
      uBrightness: { value: 1 },
    },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  }), [])

  // 5. Dawn & Dusk volumetric sun shafts (1 Draw Call, additive soft angled beams)
  const shaftGeo = useMemo(() => {
    const base = new PlaneGeometry(1, 1)
    const geo = new InstancedBufferGeometry()
    geo.index = base.index
    geo.attributes.position = base.attributes.position
    geo.attributes.uv = base.attributes.uv
    const beams = new Float32Array(SUN_SHAFT_COUNT * 4)
    for (let i = 0; i < SUN_SHAFT_COUNT; i += 1) {
      const f = i / Math.max(1, SUN_SHAFT_COUNT - 1) - 0.5
      beams[i * 4] = f * 64 + ((i * 13.7) % 7 - 3.5)
      beams[i * 4 + 1] = ((i * 0.6180339) % 1)
      beams[i * 4 + 2] = (((i * 0.381966 + 0.23) % 1) - 0.5) * 44
      beams[i * 4 + 3] = ((i * 0.754877) % 1)
    }
    geo.setAttribute('aBeam', new InstancedBufferAttribute(beams, 4))
    geo.instanceCount = SUN_SHAFT_COUNT
    base.dispose()
    return geo
  }, [])

  const shaftMat = useMemo(() => new ShaderMaterial({
    vertexShader: shaftVertex,
    fragmentShader: shaftFragment,
    uniforms: {
      uAnchor: { value: new Vector3() },
      uTime: { value: 0 },
      uColor: { value: new Vector3(1.0, 0.84, 0.58) },
      uOpacity: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    toneMapped: false,
    side: DoubleSide,
  }), [])

  // 6. Night & dusk warm-green fireflies drifting over meadow & water (1 Draw Call)
  const fireflyGeo = useMemo(() => {
    const base = new PlaneGeometry(1, 1)
    const geo = new InstancedBufferGeometry()
    geo.index = base.index
    geo.attributes.position = base.attributes.position
    geo.attributes.uv = base.attributes.uv
    const seeds = new Float32Array(FIREFLY_COUNT * 3)
    for (let i = 0; i < FIREFLY_COUNT; i += 1) {
      seeds[i * 3] = ((i * 0.6180339 + 0.13) % 1)
      seeds[i * 3 + 1] = ((i * 0.381966 + 0.29) % 1)
      seeds[i * 3 + 2] = ((i * 0.7548776 + 0.47) % 1)
    }
    geo.setAttribute('aSeed', new InstancedBufferAttribute(seeds, 3))
    geo.instanceCount = FIREFLY_COUNT
    base.dispose()
    return geo
  }, [])

  const fireflyMat = useMemo(() => new ShaderMaterial({
    vertexShader: fireflyVertex,
    fragmentShader: fireflyFragment,
    uniforms: {
      uAnchor: { value: new Vector3() },
      uTime: { value: 0 },
      uOpacity: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    toneMapped: false,
    side: DoubleSide,
  }), [])

  // 6b. Sunlit wind-drifting meadow pollen & dandelion motes (1 Draw Call, dawn/noon/dusk)
  const pollenGeo = useMemo(() => {
    const base = new PlaneGeometry(1, 1)
    const geo = new InstancedBufferGeometry()
    geo.index = base.index
    geo.attributes.position = base.attributes.position
    geo.attributes.uv = base.attributes.uv
    const seeds = new Float32Array(MEADOW_POLLEN_COUNT * 3)
    for (let i = 0; i < MEADOW_POLLEN_COUNT; i += 1) {
      seeds[i * 3] = ((i * 0.7548776 + 0.07) % 1)
      seeds[i * 3 + 1] = ((i * 0.5698402 + 0.19) % 1)
      seeds[i * 3 + 2] = ((i * 0.6180339 + 0.37) % 1)
    }
    geo.setAttribute('aSeed', new InstancedBufferAttribute(seeds, 3))
    geo.instanceCount = MEADOW_POLLEN_COUNT
    base.dispose()
    return geo
  }, [])

  const pollenMat = useMemo(() => new ShaderMaterial({
    vertexShader: meadowPollenVertex,
    fragmentShader: meadowPollenFragment,
    uniforms: {
      uAnchor: { value: new Vector3() },
      uTime: { value: 0 },
      uColor: { value: new Vector3(1.0, 0.96, 0.78) },
      uOpacity: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    toneMapped: false,
    side: DoubleSide,
  }), [])

  // 7. Nocturnal lotus river lanterns drifting along pond water pools (1 Draw Call)
  const riverLanternGeo = useMemo(() => {
    if (anchors.fish.length === 0) return null
    const base = new PlaneGeometry(1, 1)
    const geo = new InstancedBufferGeometry()
    geo.index = base.index
    geo.attributes.position = base.attributes.position
    geo.attributes.uv = base.attributes.uv
    const count = Math.min(anchors.fish.length, 14)
    const pools = new Float32Array(count * 4)
    const drifts = new Float32Array(count * 3)
    for (let i = 0; i < count; i += 1) {
      const f = anchors.fish[i]
      pools[i * 4] = f.x
      pools[i * 4 + 1] = f.y
      pools[i * 4 + 2] = f.z
      pools[i * 4 + 3] = f.radius
      drifts[i * 3] = f.speed
      drifts[i * 3 + 1] = f.phase + 1.5
      drifts[i * 3 + 2] = i % 2
    }
    geo.setAttribute('aPool', new InstancedBufferAttribute(pools, 4))
    geo.setAttribute('aDrift', new InstancedBufferAttribute(drifts, 3))
    geo.instanceCount = count
    base.dispose()
    return geo
  }, [anchors.fish])

  const riverLanternMat = useMemo(() => new ShaderMaterial({
    vertexShader: riverLanternVertex,
    fragmentShader: riverLanternFragment,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    toneMapped: false,
    side: DoubleSide,
  }), [])

  // 8. Eaves raindrops dripping from rooflines during rain (1 Draw Call)
  const eaveDropGeo = useMemo(() => {
    if (anchors.eaves.length === 0) return null
    const base = new PlaneGeometry(1, 1)
    const geo = new InstancedBufferGeometry()
    geo.index = base.index
    geo.attributes.position = base.attributes.position
    geo.attributes.uv = base.attributes.uv
    const count = anchors.eaves.length * DROPS_PER_EAVE
    const data = new Float32Array(count * 4)
    let cursor = 0
    for (let i = 0; i < anchors.eaves.length; i += 1) {
      const e = anchors.eaves[i]
      for (let d = 0; d < DROPS_PER_EAVE; d += 1) {
        data[cursor * 4] = e.x + (d - 1) * 0.65
        data[cursor * 4 + 1] = e.y
        data[cursor * 4 + 2] = e.z + ((d % 2) - 0.5) * 0.4
        data[cursor * 4 + 3] = e.phase + d * 0.33
        cursor += 1
      }
    }
    geo.setAttribute('aEave', new InstancedBufferAttribute(data, 4))
    geo.instanceCount = count
    base.dispose()
    return geo
  }, [anchors.eaves])

  const eaveDropMat = useMemo(() => new ShaderMaterial({
    vertexShader: eaveDropVertex,
    fragmentShader: eaveDropFragment,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  }), [])

  // 10. Expanding golden temple-bell soundwave ring + bird startle trigger
  const bellWaveMeshRef = useRef<Mesh>(null)
  const bellRingStartRef = useRef(-99)
  const bellWaveMat = useMemo(() => new ShaderMaterial({
    vertexShader: bellWaveVertex,
    fragmentShader: bellWaveFragment,
    uniforms: {
      uProgress: { value: 2 },
    },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    toneMapped: false,
    side: DoubleSide,
  }), [])

  useEffect(() => {
    const onBellRing = (event: Event) => {
      const detail = (event as CustomEvent<{ x: number; y: number; z: number }>).detail
      if (!detail) return
      bellRingStartRef.current = clockRef.current
      if (bellWaveMeshRef.current) {
        bellWaveMeshRef.current.position.set(detail.x, Math.max(0.4, detail.y), detail.z)
        bellWaveMeshRef.current.visible = true
      }
      invalidate()
    }
    window.addEventListener('brick-flow-bell-ring', onBellRing)
    return () => window.removeEventListener('brick-flow-bell-ring', onBellRing)
  }, [invalidate])

  useEffect(() => () => { smokeGeo?.dispose() }, [smokeGeo])
  useEffect(() => () => { birdGeo?.dispose() }, [birdGeo])
  useEffect(() => () => { fishGeo?.dispose() }, [fishGeo])
  useEffect(() => () => { riverLanternGeo?.dispose() }, [riverLanternGeo])
  useEffect(() => () => { eaveDropGeo?.dispose() }, [eaveDropGeo])
  useEffect(() => () => {
    weatherGeo.dispose()
    shaftGeo.dispose()
    fireflyGeo.dispose()
    pollenGeo.dispose()
    smokeMat.dispose()
    birdMat.dispose()
    fishMat.dispose()
    weatherMat.dispose()
    shaftMat.dispose()
    fireflyMat.dispose()
    pollenMat.dispose()
    riverLanternMat.dispose()
    eaveDropMat.dispose()
    bellWaveMat.dispose()
  }, [weatherGeo, shaftGeo, fireflyGeo, pollenGeo, smokeMat, birdMat, fishMat, weatherMat, shaftMat, fireflyMat, pollenMat, riverLanternMat, eaveDropMat, bellWaveMat])

  useLayoutEffect(() => {
    const sTint = smokeTintByTime[timeOfDay]
    ;(smokeMat.uniforms.uColor.value as Vector3).set(sTint[0], sTint[1], sTint[2])
    smokeMat.uniforms.uOpacity.value = sunlit ? (timeOfDay === 'night' ? 0.16 : 0.24) : 0

    const bTint = birdTintByTime[timeOfDay]
    ;(birdMat.uniforms.uColor.value as Vector3).set(bTint[0], bTint[1], bTint[2])
    const birdVis = !sunlit || timeOfDay === 'night' ? 0 : weather === 'rain' ? 0.28 : 0.76
    birdMat.uniforms.uOpacity.value = birdVis

    fishMat.uniforms.uOpacity.value = sunlit ? (timeOfDay === 'night' ? 0.42 : 0.74) : 0

    const weatherIndex = weather === 'rain' ? 1 : weather === 'petals' ? 2 : weather === 'snow' ? 3 : 0
    weatherMat.uniforms.uMode.value = weatherIndex
    weatherMat.uniforms.uBrightness.value = timeOfDay === 'night' ? 0.32 : timeOfDay === 'dusk' ? 0.74 : 1.0

    // Drive zero-draw-call weather material coupling directly on brick & ground shaders!
    rig.uRainIntensity.value = sunlit && weather === 'rain' ? 1.0 : 0.0
    rig.uWetness.value = sunlit && weather === 'rain' ? 1.0 : 0.0
    rig.uSnowIntensity.value = sunlit && weather === 'snow' ? 1.0 : 0.0

    // Golden/misty volumetric sun shafts during Dawn & Dusk (softened during rain).
    const showShafts = sunlit && (timeOfDay === 'dawn' || timeOfDay === 'dusk') && weather !== 'rain'
    shaftMat.uniforms.uOpacity.value = showShafts ? (timeOfDay === 'dusk' ? 0.11 : 0.085) : 0
    if (timeOfDay === 'dawn') {
      ;(shaftMat.uniforms.uColor.value as Vector3).set(0.95, 0.90, 0.80)
    } else {
      ;(shaftMat.uniforms.uColor.value as Vector3).set(1.0, 0.72, 0.42)
    }

    // Nocturnal poetic micro-life: fireflies & lotus river lanterns; daytime sunlit meadow pollen motes.
    const isNight = sunlit && timeOfDay === 'night'
    const isDusk = sunlit && timeOfDay === 'dusk'
    const dryAir = weather !== 'rain'
    const calmPollenAir = sunlit && timeOfDay !== 'night' && weather !== 'rain' && weather !== 'snow'
    fireflyMat.uniforms.uOpacity.value = dryAir ? (isNight ? 0.92 : isDusk ? 0.42 : 0) : 0
    pollenMat.uniforms.uOpacity.value = calmPollenAir ? (isDusk ? 0.46 : timeOfDay === 'dawn' ? 0.40 : 0.34) : 0
    if (isDusk) {
      ;(pollenMat.uniforms.uColor.value as Vector3).set(1.0, 0.80, 0.46)
    } else if (timeOfDay === 'dawn') {
      ;(pollenMat.uniforms.uColor.value as Vector3).set(1.0, 0.93, 0.76)
    } else {
      ;(pollenMat.uniforms.uColor.value as Vector3).set(1.0, 0.98, 0.84)
    }
    riverLanternMat.uniforms.uOpacity.value = isNight ? 0.92 : isDusk ? 0.48 : 0
    eaveDropMat.uniforms.uOpacity.value = sunlit && weather === 'rain' ? 0.52 : 0
    invalidate()
  }, [timeOfDay, weather, sunlit, smokeMat, birdMat, fishMat, weatherMat, shaftMat, fireflyMat, pollenMat, riverLanternMat, eaveDropMat, rig, invalidate])

  const weatherActive = sunlit && weather !== 'clear'
  const shaftsActive = sunlit && (timeOfDay === 'dawn' || timeOfDay === 'dusk') && weather !== 'rain'
  const firefliesActive = sunlit && (timeOfDay === 'night' || timeOfDay === 'dusk') && weather !== 'rain'
  const pollenActive = sunlit && timeOfDay !== 'night' && weather !== 'rain' && weather !== 'snow'
  const riverLanternsActive = sunlit && (timeOfDay === 'night' || timeOfDay === 'dusk') && Boolean(riverLanternGeo)
  const eaveDropsActive = sunlit && weather === 'rain' && Boolean(eaveDropGeo)
  const wildlifeActive = sunlit && (Boolean(smokeGeo) || Boolean(birdGeo) || Boolean(fishGeo) || firefliesActive || pollenActive || riverLanternsActive || eaveDropsActive)

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05)
    clockRef.current += dt
    const t = clockRef.current
    const bellElapsed = t - bellRingStartRef.current
    const bellActive = bellElapsed >= 0 && bellElapsed <= 4.5
    if (!wildlifeActive && !weatherActive && !shaftsActive && !bellActive) return
    smokeMat.uniforms.uTime.value = t
    birdMat.uniforms.uTime.value = t
    fishMat.uniforms.uTime.value = t
    if (bellActive) {
      const waveProgress = bellElapsed / 2.4
      bellWaveMat.uniforms.uProgress.value = waveProgress
      if (bellWaveMeshRef.current) {
        bellWaveMeshRef.current.visible = waveProgress < 1
      }
      // Startle flock peaks rapidly then glides smoothly back to normal altitude over 4.5s.
      const startle = bellElapsed < 0.45 ? bellElapsed / 0.45 : Math.max(0, 1 - (bellElapsed - 0.45) / 4.05)
      birdMat.uniforms.uStartle.value = startle
    } else {
      birdMat.uniforms.uStartle.value = 0
      if (bellWaveMeshRef.current?.visible) bellWaveMeshRef.current.visible = false
    }
    if (riverLanternsActive) riverLanternMat.uniforms.uTime.value = t
    if (eaveDropsActive) eaveDropMat.uniforms.uTime.value = t
    if (weatherActive || shaftsActive || firefliesActive || pollenActive) {
      camera.getWorldDirection(tempForward)
      tempAnchor.copy(camera.position).addScaledVector(tempForward, 26)
      tempAnchor.y = Math.max(12, Math.min(36, camera.position.y * 0.75 + 10))
      if (weatherActive) {
        ;(weatherMat.uniforms.uAnchor.value as Vector3).copy(tempAnchor)
        weatherMat.uniforms.uTime.value = t
      }
      if (shaftsActive) {
        ;(shaftMat.uniforms.uAnchor.value as Vector3).copy(tempAnchor)
        shaftMat.uniforms.uTime.value = t
      }
      if (firefliesActive) {
        ;(fireflyMat.uniforms.uAnchor.value as Vector3).copy(tempAnchor)
        fireflyMat.uniforms.uTime.value = t
      }
      if (pollenActive) {
        ;(pollenMat.uniforms.uAnchor.value as Vector3).copy(tempAnchor)
        pollenMat.uniforms.uTime.value = t
      }
    }
    if (typeof document === 'undefined' || !document.hidden) {
      invalidate()
    }
  })

  if (!sunlit) return null

  return (
    <group name="scene-ambient-life">
      {smokeGeo && <mesh geometry={smokeGeo} material={smokeMat} frustumCulled={false} renderOrder={4} raycast={() => null} />}
      {birdGeo && timeOfDay !== 'night' && <mesh geometry={birdGeo} material={birdMat} frustumCulled={false} renderOrder={4} raycast={() => null} />}
      {fishGeo && <mesh geometry={fishGeo} material={fishMat} frustumCulled={false} renderOrder={2} raycast={() => null} />}
      {riverLanternsActive && riverLanternGeo && <mesh geometry={riverLanternGeo} material={riverLanternMat} frustumCulled={false} renderOrder={3} raycast={() => null} />}
      {firefliesActive && <mesh geometry={fireflyGeo} material={fireflyMat} frustumCulled={false} renderOrder={5} raycast={() => null} />}
      {pollenActive && <mesh geometry={pollenGeo} material={pollenMat} frustumCulled={false} renderOrder={5} raycast={() => null} />}
      {eaveDropsActive && eaveDropGeo && <mesh geometry={eaveDropGeo} material={eaveDropMat} frustumCulled={false} renderOrder={5} raycast={() => null} />}
      {shaftsActive && <mesh geometry={shaftGeo} material={shaftMat} frustumCulled={false} renderOrder={5} raycast={() => null} />}
      {weatherActive && <mesh geometry={weatherGeo} material={weatherMat} frustumCulled={false} renderOrder={6} raycast={() => null} />}
      <mesh ref={bellWaveMeshRef} visible={false} rotation={[-Math.PI / 2, 0, 0]} scale={[34, 34, 1]} frustumCulled={false} renderOrder={7} raycast={() => null}>
        <planeGeometry args={[1, 1]} />
        <primitive object={bellWaveMat} attach="material" />
      </mesh>
    </group>
  )
})

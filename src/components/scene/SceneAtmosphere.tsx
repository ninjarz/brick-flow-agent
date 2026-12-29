import { useFrame } from '@react-three/fiber'
import { useLayoutEffect, useMemo, useRef } from 'react'
import { Color, Vector3, type Fog } from 'three'
import { getHazeRange, sceneAtmospherePresets, type SceneTimeOfDay } from '../../lib/sceneLighting'

const nightFactorFor: Record<SceneTimeOfDay, number> = {
  dawn: 0.08,
  noon: 0,
  dusk: 0.28,
  night: 1,
}

const horizonPaletteFor: Record<SceneTimeOfDay, {
  farMountain: [number, number, number]
  midHill: [number, number, number]
  nearForest: [number, number, number]
  cloudLit: [number, number, number]
  cloudShade: [number, number, number]
  mist: [number, number, number]
}> = {
  dawn: {
    farMountain: [0.64, 0.67, 0.78],
    midHill: [0.50, 0.58, 0.65],
    nearForest: [0.36, 0.47, 0.49],
    cloudLit: [1.00, 0.89, 0.78],
    cloudShade: [0.74, 0.76, 0.84],
    mist: [0.92, 0.86, 0.82],
  },
  noon: {
    farMountain: [0.58, 0.72, 0.79],
    midHill: [0.43, 0.60, 0.58],
    nearForest: [0.31, 0.50, 0.41],
    cloudLit: [1.00, 0.99, 0.96],
    cloudShade: [0.74, 0.83, 0.90],
    mist: [0.74, 0.86, 0.90],
  },
  dusk: {
    farMountain: [0.52, 0.42, 0.56],
    midHill: [0.38, 0.34, 0.46],
    nearForest: [0.25, 0.27, 0.34],
    cloudLit: [1.00, 0.72, 0.48],
    cloudShade: [0.50, 0.42, 0.58],
    mist: [0.88, 0.66, 0.54],
  },
  night: {
    farMountain: [0.10, 0.16, 0.28],
    midHill: [0.08, 0.14, 0.24],
    nearForest: [0.06, 0.12, 0.19],
    cloudLit: [0.24, 0.34, 0.50],
    cloudShade: [0.08, 0.13, 0.22],
    mist: [0.13, 0.20, 0.32],
  },
}

// A full-screen triangle pair reconstructs sky rays from the current camera.
// It never participates in picking, depth, shadow casting or camera fitting.
const vertex = `
  varying vec3 vRay;
  void main() {
    vRay = vec3(position.x / projectionMatrix[0][0], position.y / projectionMatrix[1][1], -1.) * mat3(viewMatrix);
    gl_Position = vec4(position.xy, 1., 1.);
  }
`
const fragment = `
  varying vec3 vRay;
  uniform vec3 uSun;
  uniform vec3 uHorizon;
  uniform vec3 uZenith;
  uniform vec3 uGround;
  uniform vec3 uSunGlow;
  uniform vec3 uFarMountain;
  uniform vec3 uMidHill;
  uniform vec3 uNearForest;
  uniform vec3 uCloudLit;
  uniform vec3 uCloudShade;
  uniform vec3 uMistColor;
  uniform float uNightFactor;
  uniform float uShowLandscape;
  uniform float uTime;

  float hash31(vec3 p) {
    p = fract(p * vec3(443.8975, 397.2973, 491.1871));
    p += dot(p.zxy, p.yxz + 19.19);
    return fract(p.x * p.y * p.z);
  }

  float hash21(vec2 p) {
    vec3 k = fract(vec3(p.xyx) * 0.1031);
    k += dot(k, k.yzx + 33.33);
    return fract((k.x + k.y) * k.z);
  }

  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = smoothstep(vec2(0.0), vec2(1.0), fract(p));
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  float cloudFbm(vec2 p) {
    float v = 0.0;
    v += 0.54 * noise2(p);
    v += 0.30 * noise2(p * 2.08 + vec2(4.2, 1.7));
    v += 0.16 * noise2(p * 4.35 + vec2(9.1, 6.3));
    return v;
  }

  // Seamless 360-degree periodic mountain & forest ridge profiles (zero seam at +-PI).
  float ridgeProfile(float a, float seed) {
    float r = 0.44 * sin(a * 2.0 + seed)
            + 0.28 * sin(a * 5.0 - seed * 1.7)
            + 0.18 * sin(a * 9.0 + seed * 2.3)
            + 0.10 * sin(a * 17.0 - seed * 0.9);
    return 0.5 + 0.5 * r;
  }

  float starLayer(vec3 ray, float scale, float threshold) {
    vec3 cell = floor(ray * scale);
    vec3 local = fract(ray * scale) - 0.5;
    float h = hash31(cell);
    if (h < threshold) return 0.0;
    vec3 jitter = vec3(hash31(cell + 1.7), hash31(cell + 3.1), hash31(cell + 5.9)) - 0.5;
    float d = length(local - jitter * 0.48);
    float twinkle = 0.72 + 0.28 * sin(uTime * (1.2 + fract(h * 17.3) * 2.4) + h * 62.8);
    return smoothstep(0.18, 0.02, d) * twinkle * smoothstep(threshold, 1.0, h);
  }

  void main() {
    vec3 ray = normalize(vRay);
    vec3 sky = mix(uHorizon, uZenith, smoothstep(-.16,.52,ray.y));
    sky = mix(sky, uGround, smoothstep(.04,.75,-ray.y));
    float glow = max(0.,dot(ray, uSun));
    // Soft moon disc & moonlight corona at night; warm sun disc by day.
    vec3 discColor = mix(vec3(.55,.55,.48), vec3(.86,.92,1.0), uNightFactor);
    sky += uSunGlow * pow(glow, mix(12., 7., uNightFactor)) + discColor * smoothstep(.9985, .9994, glow);

    // Painterly drifting high-altitude clouds across the upper sky dome.
    float cloudMask = 0.0;
    if (ray.y > 0.02) {
      vec2 cloudUv = ray.xz / (ray.y + 0.24) * 0.46 + vec2(uTime * 0.0042, uTime * 0.0018);
      float c = cloudFbm(cloudUv);
      float cSun = cloudFbm(cloudUv + uSun.xz * 0.08);
      float density = smoothstep(0.50, 0.78, c) * smoothstep(0.025, 0.20, ray.y) * (1.0 - smoothstep(0.68, 0.96, ray.y));
      float puffShade = clamp(0.58 + (c - cSun) * 2.2 + pow(glow, 4.0) * 0.45, 0.0, 1.0);
      vec3 cloudCol = mix(uCloudShade, uCloudLit, puffShade);
      cloudCol += uSunGlow * (pow(glow, 5.0) * 0.55 * (1.0 - uNightFactor * 0.65));
      float cloudAlpha = density * mix(0.62, 0.28, uNightFactor) * mix(0.45, 1.0, uShowLandscape);
      sky = mix(sky, cloudCol, cloudAlpha);
      cloudMask = cloudAlpha;
    }

    if (uNightFactor > 0.01 && ray.y > 0.02) {
      float elevFade = smoothstep(0.03, 0.24, ray.y) * (1.0 - smoothstep(0.92, 0.99, glow));
      float s1 = starLayer(ray, 92.0, 0.968);
      float s2 = starLayer(ray, 165.0, 0.978) * 0.65;
      vec3 starTint = mix(vec3(0.76, 0.86, 1.0), vec3(1.0, 0.90, 0.72), hash31(floor(ray * 92.0) + 9.2));
      sky += starTint * (s1 + s2) * elevFade * uNightFactor * 1.15 * (1.0 - cloudMask * 0.75);
    }

    // Layered storybook distant mountain peaks, rolling wooded hills & valley mist (meadow/clay).
    // Strictly anchored above the true horizon (ray.y >= 0) with smooth lower fade so high-altitude
    // overviews never show a clipped dark shelf below the ground plane.
    if (uShowLandscape > 0.5 && ray.y > -0.02 && ray.y < 0.24) {
      float az = atan(ray.z, ray.x);
      float sunHaze = pow(glow, 3.0) * (1.0 - uNightFactor * 0.75);
      float horizonSoft = smoothstep(-0.018, 0.002, ray.y);

      // Layer 1: Ultra-far atmospheric alpine peaks with luminous aerial blue-mist depth.
      float hFar = 0.032 + 0.096 * pow(ridgeProfile(az, 1.15), 1.32);
      float mFar = (1.0 - smoothstep(hFar - 0.0025, hFar + 0.0025, ray.y)) * horizonSoft;
      float farMist = smoothstep(hFar, -0.004, ray.y);
      vec3 farCol = mix(uFarMountain, uMistColor, 0.30 + 0.40 * farMist);
      farCol += uSunGlow * (sunHaze * 0.34);
      sky = mix(sky, farCol, mFar * 0.90);

      // Layer 2: Mid-distance rolling wooded hills with gentle sunlit ridge rim.
      float hMid = 0.015 + 0.052 * ridgeProfile(az + 0.7, 3.45);
      float mMid = (1.0 - smoothstep(hMid - 0.002, hMid + 0.002, ray.y)) * horizonSoft;
      float midRim = smoothstep(hMid - 0.009, hMid, ray.y) * mMid;
      float midMist = smoothstep(hMid, -0.004, ray.y);
      vec3 midCol = mix(uMidHill, uMistColor, 0.22 + 0.44 * midMist);
      midCol += uSunGlow * (sunHaze * 0.28 + midRim * 0.22 * (1.0 - uNightFactor));
      sky = mix(sky, midCol, mMid * 0.95);

      // Layer 3: Near-horizon scalloped forest treeline melting cleanly into horizon mist.
      float treeBump = 0.0038 * (0.5 + 0.5 * sin(az * 54.0 + sin(az * 13.0) * 2.0));
      float hNear = 0.004 + 0.024 * ridgeProfile(az - 1.3, 6.2) + treeBump;
      float mNear = (1.0 - smoothstep(hNear - 0.0018, hNear + 0.0018, ray.y)) * horizonSoft;
      float nearMist = smoothstep(hNear, -0.003, ray.y);
      vec3 nearCol = mix(uNearForest, uMistColor, 0.18 + 0.56 * nearMist);
      sky = mix(sky, nearCol, mNear * 0.96);

      // Luminous horizon mist band unifying the infinite meadow plane with the distant mountains.
      float valleyMist = exp(-abs(ray.y - 0.002) * 38.0) * (0.42 + 0.22 * sunHaze);
      sky = mix(sky, uMistColor + uSunGlow * (sunHaze * 0.22), clamp(valleyMist, 0.0, 0.62));
    }

    gl_FragColor = vec4(sky, 1.);
  }
`

export function SceneAtmosphere({
  x,
  y,
  z,
  span,
  timeOfDay = 'noon',
  showLandscape = false,
  sandLandscape = false,
}: {
  x: number
  y: number
  z: number
  span: number
  timeOfDay?: SceneTimeOfDay
  showLandscape?: boolean
  sandLandscape?: boolean
}) {
  const fog = useRef<Fog>(null)
  const preset = sceneAtmospherePresets[timeOfDay]
  const horizonPalette = horizonPaletteFor[timeOfDay]
  const uniforms = useMemo(() => ({
    uSun: { value: new Vector3(preset.sunDirection.x, preset.sunDirection.y, preset.sunDirection.z).normalize() },
    uHorizon: { value: new Vector3(...preset.skyHorizon) },
    uZenith: { value: new Vector3(...preset.skyZenith) },
    uGround: { value: new Vector3(...preset.skyGround) },
    uSunGlow: { value: new Vector3(...preset.sunGlowColor) },
    uFarMountain: { value: new Vector3(...horizonPalette.farMountain) },
    uMidHill: { value: new Vector3(...horizonPalette.midHill) },
    uNearForest: { value: new Vector3(...horizonPalette.nearForest) },
    uCloudLit: { value: new Vector3(...horizonPalette.cloudLit) },
    uCloudShade: { value: new Vector3(...horizonPalette.cloudShade) },
    uMistColor: { value: new Vector3(...horizonPalette.mist) },
    uNightFactor: { value: nightFactorFor[timeOfDay] },
    uShowLandscape: { value: showLandscape ? 1 : 0 },
    uTime: { value: 0 },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [])

  useLayoutEffect(() => {
    uniforms.uSun.value.set(preset.sunDirection.x, preset.sunDirection.y, preset.sunDirection.z).normalize()
    uniforms.uHorizon.value.set(...preset.skyHorizon)
    uniforms.uZenith.value.set(...preset.skyZenith)
    uniforms.uGround.value.set(...preset.skyGround)
    uniforms.uSunGlow.value.set(...preset.sunGlowColor)
    const sandTintFar = sandLandscape && timeOfDay !== 'night'
      ? [horizonPalette.farMountain[0] * 1.18, horizonPalette.farMountain[1] * 1.02, horizonPalette.farMountain[2] * 0.82] as const
      : horizonPalette.farMountain
    const sandTintMid = sandLandscape && timeOfDay !== 'night'
      ? [horizonPalette.midHill[0] * 1.48, horizonPalette.midHill[1] * 1.08, horizonPalette.midHill[2] * 0.78] as const
      : horizonPalette.midHill
    const sandTintNear = sandLandscape && timeOfDay !== 'night'
      ? [horizonPalette.nearForest[0] * 1.95, horizonPalette.nearForest[1] * 1.18, horizonPalette.nearForest[2] * 0.88] as const
      : horizonPalette.nearForest
    uniforms.uFarMountain.value.set(...sandTintFar)
    uniforms.uMidHill.value.set(...sandTintMid)
    uniforms.uNearForest.value.set(...sandTintNear)
    uniforms.uCloudLit.value.set(...horizonPalette.cloudLit)
    uniforms.uCloudShade.value.set(...horizonPalette.cloudShade)
    uniforms.uMistColor.value.set(...horizonPalette.mist)
    uniforms.uNightFactor.value = nightFactorFor[timeOfDay]
    uniforms.uShowLandscape.value = showLandscape ? 1 : 0
    if (fog.current) fog.current.color.copy(new Color(preset.fogColor))
  }, [horizonPalette, preset, sandLandscape, showLandscape, timeOfDay, uniforms])

  useFrame(({ camera, clock }) => {
    uniforms.uTime.value = clock.getElapsedTime()
    if (!fog.current) return
    const p = camera.position
    const range = getHazeRange(Math.hypot(p.x - x, p.y - y, p.z - z), span)
    fog.current.near = range.near
    fog.current.far = range.far
  })

  return <>
    <fog ref={fog} attach="fog" args={[preset.fogColor, 10, 200]} />
    <mesh renderOrder={-2000} frustumCulled={false} raycast={() => null}>
      <planeGeometry args={[2, 2]} />
      <shaderMaterial uniforms={uniforms} vertexShader={vertex} fragmentShader={fragment} depthTest={false} depthWrite={false} toneMapped={false} />
    </mesh>
  </>
}

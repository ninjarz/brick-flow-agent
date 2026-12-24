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
  uniform float uNightFactor;
  uniform float uTime;

  float hash31(vec3 p) {
    p = fract(p * vec3(443.8975, 397.2973, 491.1871));
    p += dot(p.zxy, p.yxz + 19.19);
    return fract(p.x * p.y * p.z);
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
    if (uNightFactor > 0.01 && ray.y > 0.02) {
      float elevFade = smoothstep(0.03, 0.24, ray.y) * (1.0 - smoothstep(0.92, 0.99, glow));
      float s1 = starLayer(ray, 92.0, 0.968);
      float s2 = starLayer(ray, 165.0, 0.978) * 0.65;
      vec3 starTint = mix(vec3(0.76, 0.86, 1.0), vec3(1.0, 0.90, 0.72), hash31(floor(ray * 92.0) + 9.2));
      sky += starTint * (s1 + s2) * elevFade * uNightFactor * 1.15;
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
}: {
  x: number
  y: number
  z: number
  span: number
  timeOfDay?: SceneTimeOfDay
}) {
  const fog = useRef<Fog>(null)
  const preset = sceneAtmospherePresets[timeOfDay]
  const uniforms = useMemo(() => ({
    uSun: { value: new Vector3(preset.sunDirection.x, preset.sunDirection.y, preset.sunDirection.z).normalize() },
    uHorizon: { value: new Vector3(...preset.skyHorizon) },
    uZenith: { value: new Vector3(...preset.skyZenith) },
    uGround: { value: new Vector3(...preset.skyGround) },
    uSunGlow: { value: new Vector3(...preset.sunGlowColor) },
    uNightFactor: { value: nightFactorFor[timeOfDay] },
    uTime: { value: 0 },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [])

  useLayoutEffect(() => {
    uniforms.uSun.value.set(preset.sunDirection.x, preset.sunDirection.y, preset.sunDirection.z).normalize()
    uniforms.uHorizon.value.set(...preset.skyHorizon)
    uniforms.uZenith.value.set(...preset.skyZenith)
    uniforms.uGround.value.set(...preset.skyGround)
    uniforms.uSunGlow.value.set(...preset.sunGlowColor)
    uniforms.uNightFactor.value = nightFactorFor[timeOfDay]
    if (fog.current) fog.current.color.copy(new Color(preset.fogColor))
  }, [preset, timeOfDay, uniforms])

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

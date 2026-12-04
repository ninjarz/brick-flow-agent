import { useEffect, useMemo } from 'react'
import { ShaderMaterial } from 'three'

const vertexShader = /* glsl */ `
  varying vec2 vPoint;
  uniform vec2 uSize;
  void main() {
    vPoint = position.xy * 2.0;
    vec4 center = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    center.xy += position.xy * uSize;
    gl_Position = projectionMatrix * center;
  }
`

const fragmentShader = /* glsl */ `
  varying vec2 vPoint;
  uniform float uAge;
  uniform float uSeed;
  uniform float uHeat;
  uniform float uMasonry;

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 cell = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(cell), hash(cell + vec2(1.0, 0.0)), f.x),
      mix(hash(cell + vec2(0.0, 1.0)), hash(cell + 1.0), f.x), f.y);
  }

  void main() {
    vec2 drift = vPoint - vec2(uAge * .22, uAge * .32);
    float turbulence = noise(drift * 5.0 + uSeed) * .62 + noise(drift * 12.0 - uSeed) * .38;
    float edge = length(vec2(vPoint.x, vPoint.y * .89));
    float cloud = 1.0 - smoothstep(.24, .96, edge + (turbulence - .5) * .56);
    float fade = smoothstep(0.0, .12, uAge) * (1.0 - smoothstep(.32, 1.0, uAge));
    vec3 dust = mix(vec3(.23, .18, .14), vec3(.69, .56, .42), turbulence);
    dust = mix(dust, mix(vec3(.35, .35, .33), vec3(.80, .77, .68), turbulence), uMasonry);
    dust = mix(dust, vec3(1.0, .42, .12), uHeat * (1.0 - smoothstep(0.0, .27, uAge)) * cloud);
    gl_FragColor = vec4(dust, cloud * fade * (.31 + turbulence * .33));
    #include <colorspace_fragment>
  }
`

export function ImpactDust({ x, y, z, progress, radius, seed, heated, masonry = false }: {
  x: number; y: number; z: number; progress: number; radius: number; seed: number; heated: boolean; masonry?: boolean
}) {
  const material = useMemo(() => new ShaderMaterial({
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    uniforms: { uSize: { value: { x: 1, y: 1 } }, uAge: { value: 0 }, uSeed: { value: 0 }, uHeat: { value: 0 }, uMasonry: { value: 0 } },
  }), [])
  useEffect(() => () => material.dispose(), [material])
  const spread = .55 + Math.sqrt(progress) * 1.7
  material.uniforms.uSize.value.x = radius * spread * 2.2
  material.uniforms.uSize.value.y = radius * spread * 1.4
  material.uniforms.uAge.value = progress
  material.uniforms.uSeed.value = seed % 67
  material.uniforms.uMasonry.value = masonry ? 1 : 0
  material.uniforms.uHeat.value = heated ? 1 : 0
  return (
    <mesh name={heated ? 'siege-impact-dust' : masonry ? 'siege-masonry-dust' : 'siege-collapse-dust'} position={[x, y + .3 + progress * radius * .72, z]}
      material={material} frustumCulled={false} raycast={() => null}>
      <planeGeometry />
    </mesh>
  )
}

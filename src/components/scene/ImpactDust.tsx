import { useLayoutEffect, useRef } from 'react'
import { useThree } from '@react-three/fiber'
import { DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, PlaneGeometry, ShaderMaterial, type Group } from 'three'
import { worldMasonryDustSeconds } from '../../lib/worldDestruction'
import type { SkillVfxEvent } from './ThirdPersonSkillVfx'

const dustLayers = {
  blast: { name: 'siege-impact-dust', duration: .95, heat: 1, masonry: 0 },
  'masonry-dust': { name: 'siege-masonry-dust', duration: worldMasonryDustSeconds, heat: 0, masonry: 1 },
  'collapse-dust': { name: 'siege-collapse-dust', duration: 1.45, heat: 0, masonry: 0 },
}
type DustKind = keyof typeof dustLayers
const isDustKind = (kind: SkillVfxEvent['kind']): kind is DustKind => Object.hasOwn(dustLayers, kind)

const vertexShader = /* glsl */ `
  attribute vec4 puffPositionRadius;
  attribute vec2 puffAgeSeed;
  varying vec2 vPoint;
  varying vec2 vAgeSeed;
  void main() {
    vPoint = position.xy * 2.0;
    vAgeSeed = puffAgeSeed;
    float age = puffAgeSeed.x;
    float radius = puffPositionRadius.w;
    float spread = radius * (.55 + sqrt(age) * 1.7);
    vec3 origin = puffPositionRadius.xyz + vec3(0.0, .3 + age * radius * .72, 0.0);
    vec4 center = modelViewMatrix * vec4(origin, 1.0);
    center.xy += position.xy * vec2(2.2, 1.4) * spread;
    gl_Position = projectionMatrix * center;
  }
`

const fragmentShader = /* glsl */ `
  varying vec2 vPoint;
  varying vec2 vAgeSeed;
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
    float age = vAgeSeed.x;
    float seed = vAgeSeed.y;
    vec2 drift = vPoint - vec2(age * .22, age * .32);
    float turbulence = noise(drift * 5.0 + seed) * .62 + noise(drift * 12.0 - seed) * .38;
    float edge = length(vec2(vPoint.x, vPoint.y * .89));
    float cloud = 1.0 - smoothstep(.24, .96, edge + (turbulence - .5) * .56);
    float fade = smoothstep(0.0, .12, age) * (1.0 - smoothstep(.32, 1.0, age));
    vec3 dust = mix(vec3(.23, .18, .14), vec3(.69, .56, .42), turbulence);
    dust = mix(dust, mix(vec3(.35, .35, .33), vec3(.80, .77, .68), turbulence), uMasonry);
    dust = mix(dust, vec3(1.0, .42, .12), uHeat * (1.0 - smoothstep(0.0, .27, age)) * cloud);
    gl_FragColor = vec4(dust, cloud * fade * (.31 + turbulence * .33));
    #include <colorspace_fragment>
  }
`

const createDustLayers = () => Object.entries(dustLayers).map(([kind, profile]) => ({
  kind: kind as DustKind,
  ...profile,
  mesh: undefined as InstancedMesh | undefined,
  material: new ShaderMaterial({
    vertexShader, fragmentShader, transparent: true, depthWrite: false,
    uniforms: { uHeat: { value: profile.heat }, uMasonry: { value: profile.masonry } },
  }),
}))

export function ImpactDustBatch({ effects }: { effects: readonly SkillVfxEvent[] }) {
  const root = useRef<Group>(null)
  const camera = useThree(state => state.camera)
  const resources = useRef<ReturnType<typeof createDustLayers>>()

  useLayoutEffect(() => {
    const layers = createDustLayers()
    resources.current = layers
    return () => {
      for (const { mesh, material } of layers) {
        mesh?.removeFromParent()
        mesh?.geometry.dispose()
        mesh?.dispose()
        material.dispose()
      }
      resources.current = undefined
    }
  }, [])

  useLayoutEffect(() => {
    if (!root.current || !resources.current) return
    const clouds: Record<DustKind, SkillVfxEvent[]> = { blast: [], 'masonry-dust': [], 'collapse-dust': [] }
    for (const fx of effects) {
      if (isDustKind(fx.kind) && fx.age >= 0 && fx.age < dustLayers[fx.kind].duration) clouds[fx.kind].push(fx)
    }
    const view = camera.matrixWorldInverse.elements
    const depth = (fx: SkillVfxEvent) => fx.x * view[2] + fx.y * view[6] + fx.z * view[10]

    for (const layer of resources.current) {
      const items = clouds[layer.kind]
      const count = items.length
      if (count && (!layer.mesh || layer.mesh.instanceMatrix.count < count)) {
        layer.mesh?.removeFromParent()
        layer.mesh?.geometry.dispose()
        layer.mesh?.dispose()
        const capacity = 2 ** Math.ceil(Math.log2(Math.max(4, count)))
        const geometry = new PlaneGeometry()
        geometry.setAttribute('puffPositionRadius', new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage))
        geometry.setAttribute('puffAgeSeed', new InstancedBufferAttribute(new Float32Array(capacity * 2), 2).setUsage(DynamicDrawUsage))
        const mesh = new InstancedMesh(geometry, layer.material, capacity)
        mesh.name = layer.name
        mesh.frustumCulled = false
        mesh.raycast = () => {}
        root.current.add(mesh)
        layer.mesh = mesh
      }
      const mesh = layer.mesh
      if (!mesh) continue
      mesh.count = count
      mesh.visible = count > 0
      if (!count) continue
      // Transparent puffs of the same type still blend from back to front.
      items.sort((left, right) => depth(left) - depth(right))
      const center = mesh.position.set(0, 0, 0)
      for (const fx of items) {
        center.x += fx.x
        center.y += fx.y
        center.z += fx.z
      }
      center.divideScalar(count)
      const positions = mesh.geometry.getAttribute('puffPositionRadius')
      const animation = mesh.geometry.getAttribute('puffAgeSeed')
      items.forEach((fx, index) => {
        positions.setXYZW(index, fx.x - center.x, fx.y - center.y, fx.z - center.z, fx.radius)
        animation.setXY(index, fx.age / layer.duration, fx.id % 67)
      })
      positions.needsUpdate = true
      animation.needsUpdate = true
    }
  }, [camera, effects])

  return <group ref={root} userData={{ ignoreFirstPersonRaycast: true }} />
}

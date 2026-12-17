import { useCallback, useLayoutEffect, useRef, type MutableRefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, PlaneGeometry, ShaderMaterial, type Group } from 'three'
import { uploadVfxPrefix } from './vfxUpload'
import { meleeStyles } from '../../lib/worldMeleePresentation'
import { worldMasonryDustSeconds } from '../../lib/worldDestruction'
import type { SkillVfxEvent } from './ThirdPersonSkillVfx'

const dustLayers = {
  blast: { name: 'siege-impact-dust', duration: .95, heat: 1, masonry: 0 },
  'fire-blast': { name: 'dragon-fire-dust', duration: .9, heat: 1, masonry: 0 },
  'quake-slam': { name: 'golem-quake-dust', duration: .85, heat: .35, masonry: 0 },
  'masonry-dust': { name: 'siege-masonry-dust', duration: worldMasonryDustSeconds, heat: 0, masonry: 1 },
  'collapse-dust': { name: 'siege-collapse-dust', duration: 1.45, heat: 0, masonry: 0 },
}
type DustKind = keyof typeof dustLayers
const dustKinds = Object.keys(dustLayers) as DustKind[]
const isDustKind = (kind: SkillVfxEvent['kind']): kind is DustKind => Object.hasOwn(dustLayers, kind)

const vertexShader = /* glsl */ `
  attribute vec4 puffPositionRadius;
  attribute vec2 puffAgeSeed;
  attribute vec4 puffMasonryProfile;
  varying vec2 vPoint;
  varying vec2 vAgeSeed;
  varying float vLift;
  void main() {
    vPoint = position.xy * 2.0;
    vAgeSeed = puffAgeSeed;
    vLift = puffMasonryProfile.w;
    float age = puffAgeSeed.x;
    float radius = puffPositionRadius.w;
    float spread = radius * (.55 + sqrt(age) * 1.7);
    vec3 origin = puffPositionRadius.xyz + vec3(0.0, .3 + age * radius * .72, 0.0);
    vec2 extent = vec2(2.2, 1.4) * spread;
    if (puffMasonryProfile.z > 0.0) {
      // The footprint follows the broken section of masonry, even when the camera rotates.
      float across = length(vec2(modelViewMatrix[0].x, modelViewMatrix[2].x) * puffMasonryProfile.xy);
      float growth = sqrt(age);
      origin = puffPositionRadius.xyz + vec3(0.0, mix(.12 + age * .45, (.13 + age * .95) * puffMasonryProfile.z, vLift), 0.0);
      extent = mix(
        vec2(max(radius, across * 2.0) * (.75 + growth * 1.08), radius * (.42 + growth * .54)),
        vec2(max(radius, across) * (.66 + growth * 1.0), puffMasonryProfile.z * (.62 + growth * .68)),
        vLift);
    }
    vec4 center = modelViewMatrix * vec4(origin, 1.0);
    center.xy += position.xy * extent;
    gl_Position = projectionMatrix * center;
  }
`

const fragmentShader = /* glsl */ `
  varying vec2 vPoint;
  varying vec2 vAgeSeed;
  varying float vLift;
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
    vec3 masonrySand = mix(vec3(.28, .23, .17), vec3(.78, .68, .54), turbulence);
    dust = mix(dust, mix(masonrySand, masonrySand + vec3(.06, .06, .05), vLift), uMasonry);
    dust = mix(dust, vec3(1.0, .42, .12), uHeat * (1.0 - smoothstep(0.0, .27, age)) * cloud);
    float opacity = mix(.31 + turbulence * .33, mix(.38, .24, vLift) + turbulence * .16, uMasonry);
    gl_FragColor = vec4(dust, cloud * fade * opacity);
    #include <colorspace_fragment>
  }
`

const createDustLayers = () => Object.entries(dustLayers).map(([kind, profile]) => ({
  kind: kind as DustKind,
  ...profile,
  puffs: [] as { index: number; depth: number }[],
  sortedPuffs: [] as { index: number; depth: number }[],
  count: 0,
  mesh: undefined as InstancedMesh | undefined,
  material: new ShaderMaterial({
    vertexShader, fragmentShader, transparent: true, depthWrite: false,
    uniforms: { uHeat: { value: profile.heat }, uMasonry: { value: profile.masonry } },
  }),
}))

const emptyDustEffects: readonly SkillVfxEvent[] = []

export function ImpactDustBatch({ effects = emptyDustEffects, effectsRef }: {
  effects?: readonly SkillVfxEvent[]
  effectsRef?: MutableRefObject<SkillVfxEvent[]>
}) {
  const root = useRef<Group>(null)
  const camera = useThree(state => state.camera)
  const resources = useRef<Record<DustKind, ReturnType<typeof createDustLayers>[number]>>()
  const wasEmptyRef = useRef(true)

  useLayoutEffect(() => {
    const layers = createDustLayers()
    resources.current = Object.fromEntries(layers.map(layer => [layer.kind, layer])) as Record<DustKind, typeof layers[number]>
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

  const sync = useCallback((list: readonly SkillVfxEvent[]) => {
    if (!root.current || !resources.current) return
    if (list.length === 0 && wasEmptyRef.current) return
    wasEmptyRef.current = list.length === 0
    const layers = resources.current
    const view = camera.matrixWorldInverse.elements
    for (const kind of dustKinds) {
      layers[kind].sortedPuffs.length = 0
      layers[kind].count = 0
    }
    for (const [index, fx] of list.entries()) {
      const rake = fx.melee?.style === 'rake' && fx.melee.groundY !== undefined &&
        fx.age >= 0 && fx.age < meleeStyles.rake.durationSeconds
      const kind = rake ? 'collapse-dust'
        : isDustKind(fx.kind) && fx.age >= 0 && fx.age < dustLayers[fx.kind].duration ? fx.kind : undefined
      if (!kind) continue
      const layer = layers[kind]
      const slot = layer.sortedPuffs.length
      // Sample exactly the same depth once, not on every comparison.
      const depth = fx.x * view[2] + fx.y * view[6] + fx.z * view[10]
      const puff = layer.puffs[slot] ??= { index, depth }
      puff.index = index
      puff.depth = depth
      layer.sortedPuffs.push(puff)
      layer.count += fx.masonryShape ? 2 : 1
    }

    for (const kind of dustKinds) {
      const layer = layers[kind]
      const { sortedPuffs: items, count } = layer
      if (count && (!layer.mesh || layer.mesh.instanceMatrix.count < count)) {
        layer.mesh?.removeFromParent()
        layer.mesh?.geometry.dispose()
        layer.mesh?.dispose()
        const capacity = 2 ** Math.ceil(Math.log2(Math.max(4, count)))
        const geometry = new PlaneGeometry()
        geometry.setAttribute('puffPositionRadius', new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage))
        geometry.setAttribute('puffAgeSeed', new InstancedBufferAttribute(new Float32Array(capacity * 2), 2).setUsage(DynamicDrawUsage))
        geometry.setAttribute('puffMasonryProfile', new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage))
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
      items.sort((left, right) => left.depth - right.depth)
      const center = mesh.position.set(0, 0, 0)
      for (const { index: itemIndex } of items) {
        const fx = list[itemIndex]
        center.x += fx.x
        center.y += fx.y
        center.z += fx.z
      }
      center.divideScalar(items.length)
      const positions = mesh.geometry.getAttribute('puffPositionRadius')
      const animation = mesh.geometry.getAttribute('puffAgeSeed')
      const profile = mesh.geometry.getAttribute('puffMasonryProfile')
      let index = 0
      for (const { index: itemIndex } of items) {
        const fx = list[itemIndex]
        const shape = fx.masonryShape
        const baseY = fx.melee?.groundY ?? shape?.baseY ?? fx.y
        const dx = fx.melee ? Math.sin(fx.yaw) * .82 : 0
        const dz = fx.melee ? Math.cos(fx.yaw) * .82 : 0
        positions.setXYZW(index, fx.x - center.x - dx, baseY - center.y, fx.z - center.z - dz, fx.melee ? 1.67 : fx.radius)
        animation.setXY(index, fx.age / (fx.melee ? meleeStyles.rake.durationSeconds : layer.duration), fx.id % 67)
        profile.setXYZW(index++, shape?.spreadX ?? 0, shape?.spreadZ ?? 0, shape?.rise ?? 0, 0)
        if (!shape) continue
        positions.setXYZW(index, fx.x - center.x, fx.y - center.y, fx.z - center.z, fx.radius)
        animation.setXY(index, fx.age / layer.duration, (fx.id + 37) % 67)
        profile.setXYZW(index++, shape.spreadX, shape.spreadZ, shape.rise, 1)
      }
      uploadVfxPrefix(positions, count)
      uploadVfxPrefix(animation, count)
      uploadVfxPrefix(profile, count)
    }
  }, [camera])

  useLayoutEffect(() => {
    if (!effectsRef) sync(effects)
  }, [effects, effectsRef, sync])

  useFrame(() => {
    if (effectsRef) sync(effectsRef.current)
  })

  return <group ref={root} userData={{ ignoreFirstPersonRaycast: true }} />
}

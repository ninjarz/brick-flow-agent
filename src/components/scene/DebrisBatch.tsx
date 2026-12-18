import { useCallback, useLayoutEffect, useRef, type MutableRefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import {
  BoxGeometry, Color, DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh,
  MeshStandardMaterial, Object3D, OctahedronGeometry, ShaderMaterial, type BufferGeometry, type Material,
} from 'three'
import { uploadVfxInstances, uploadVfxPrefix } from './vfxUpload'
import { brickById } from '../../data/basicBricks'
import type { DebrisFragment } from '../../lib/catapultBallistics'
import { createLoadedLDrawBodyGeometry } from '../../lib/ldrawVisualGeometry'

const SUBLIMATION_VERTEX_SHADER = /* glsl */ `
  attribute vec2 instanceDissolve;
  uniform float uHalfHeight;
  varying vec3 vColor;
  varying vec2 vDissolve;
  varying vec3 vNormalDir;
  varying float vNormY;

  void main() {
    vColor = instanceColor;
    vDissolve = instanceDissolve;
    // Rotation lives in the instance matrix rather than the mesh transform.
    vNormalDir = normalize(normalMatrix * mat3(instanceMatrix) * normal);
    float halfH = max(uHalfHeight, 0.15);
    vNormY = clamp(position.y / (halfH * 2.0) + 0.5, 0.0, 1.0);
    vec3 displaced = position;
    // Gently stretch and puff upward as the brick sublimates into grainy mist
    displaced.y += instanceDissolve.x * 0.28 * halfH * 2.0 * vNormY;
    displaced.xz *= 1.0 + instanceDissolve.x * 0.12;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(displaced, 1.0);
  }
`

const SUBLIMATION_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying vec2 vDissolve;
  varying vec3 vNormalDir;
  varying float vNormY;

  float hash21(vec2 p) {
    p = fract(p * vec2(234.34, 435.345));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }

  void main() {
    // Crisp screen-space + object-space grainy stipple noise ("颗粒感雾化")
    vec2 grainCoord = floor(gl_FragCoord.xy * 0.5) + vec2(vDissolve.y * 17.3, floor(vDissolve.x * 24.0) * 11.7);
    float screenGrain = hash21(grainCoord);
    float fineGrain = hash21(gl_FragCoord.xy + vec2(vDissolve.y * 31.1, vDissolve.x * 13.0));
    float grain = mix(screenGrain, fineGrain, 0.45);

    // Dissolve progressively from bottom to top with grainy mist edges
    float threshold = clamp(vDissolve.x * 1.28 - vNormY * 0.24, 0.0, 1.05);
    if (grain < threshold) discard;

    // Soft directional + hemisphere brick shading
    vec3 lightDir = normalize(vec3(0.45, 0.85, 0.55));
    float ndl = max(dot(normalize(vNormalDir), lightDir), 0.0);
    vec3 lit = vColor * (0.48 + ndl * 0.58);

    // Bright misty sublimation fringe near the grainy erosion edge
    float edgeBand = 1.0 - smoothstep(0.0, 0.24, grain - threshold);
    vec3 mistColor = mix(lit, vec3(0.92, 0.96, 1.0), clamp(vDissolve.x * 0.45 + edgeBand * 0.62, 0.0, 0.92));
    float alpha = clamp((1.0 - vDissolve.x * 0.72) * (1.0 - edgeBand * 0.25), 0.12, 1.0);
    gl_FragColor = vec4(mistColor, alpha);
  }
`

const SUBLIMATION_MOTE_OFFSETS: [number, number, number][] = [
  [0.34, 0.2, 0.26],
  [-0.32, 0.35, 0.22],
  [0.18, 0.48, -0.34],
  [-0.26, 0.15, -0.28],
  [0.04, 0.62, 0.06],
]

const MOTE_VERTEX_SHADER = /* glsl */ `
  attribute float instanceOpacity;
  varying vec4 vTint;
  void main() {
    vTint = vec4(instanceColor, instanceOpacity);
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }
`

const MOTE_FRAGMENT_SHADER = /* glsl */ `
  varying vec4 vTint;
  void main() {
    gl_FragColor = vTint;
    #include <colorspace_fragment>
  }
`

type MotionBatch = { mesh: InstancedMesh; sharedGeometry: BufferGeometry; attribute?: InstancedBufferAttribute }
const isSublimating = (fragment: DebrisFragment) => (fragment.sublimationProgress ?? 0) > 0.001
const skipRaycast = () => {}

function createBatch(root: Group, source: BufferGeometry, material: Material, count: number, customAttribute?: { name: string; size: number }): MotionBatch {
  const capacity = 2 ** Math.ceil(Math.log2(Math.max(count, 8)))
  const geometry = customAttribute ? source.clone() : source
  const attribute = customAttribute
    ? new InstancedBufferAttribute(new Float32Array(capacity * customAttribute.size), customAttribute.size).setUsage(DynamicDrawUsage)
    : undefined
  if (attribute && customAttribute) geometry.setAttribute(customAttribute.name, attribute)
  const mesh = new InstancedMesh(geometry, material, capacity)
  const colors = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(DynamicDrawUsage)
  mesh.instanceColor = colors
  mesh.instanceMatrix.setUsage(DynamicDrawUsage)
  mesh.frustumCulled = false
  mesh.raycast = skipRaycast
  root.add(mesh)
  return { mesh, sharedGeometry: source, attribute }
}

function disposeBatch(batch: MotionBatch, disposeMaterial: boolean) {
  const { mesh } = batch
  mesh.removeFromParent()
  mesh.dispose()
  if (mesh.geometry !== batch.sharedGeometry) mesh.geometry.dispose()
  if (disposeMaterial) (mesh.material as Material).dispose()
}

function markBatch(batch: MotionBatch, count: number) {
  batch.mesh.count = count
  batch.mesh.visible = count > 0
  if (!count) return
  uploadVfxInstances(batch.mesh)
  if (batch.attribute) uploadVfxPrefix(batch.attribute, count)
}

const emptyFragments: readonly DebrisFragment[] = []

export function DebrisBatch({ fragments = emptyFragments, fragmentsRef }: {
  fragments?: readonly DebrisFragment[]
  fragmentsRef?: MutableRefObject<DebrisFragment[]>
}) {
  const root = useRef<Group>(null)
  const invalidate = useThree(state => state.invalidate)
  const wasEmptyRef = useRef(true)
  const resources = useRef<{
    box: BoxGeometry
    moteShape: OctahedronGeometry
    solidMaterial: MeshStandardMaterial
    moteMaterial: ShaderMaterial
    solid: Map<BufferGeometry, MotionBatch>
    dissolving: Map<BufferGeometry, MotionBatch>
    motes?: MotionBatch
    transform: Object3D
    color: Color
    moteNeutral: Color
  }>()

  useLayoutEffect(() => {
    const cache: NonNullable<typeof resources.current> = {
      box: new BoxGeometry(), moteShape: new OctahedronGeometry(1, 0),
      solidMaterial: new MeshStandardMaterial({ roughness: 0.48, metalness: 0.02 }),
      moteMaterial: new ShaderMaterial({ vertexShader: MOTE_VERTEX_SHADER, fragmentShader: MOTE_FRAGMENT_SHADER, transparent: true, depthWrite: false }),
      solid: new Map(), dissolving: new Map(), transform: new Object3D(), color: new Color(), moteNeutral: new Color(),
    }
    resources.current = cache
    return () => {
      for (const batch of cache.solid.values()) disposeBatch(batch, false)
      for (const batch of cache.dissolving.values()) disposeBatch(batch, true)
      if (cache.motes) disposeBatch(cache.motes, false)
      cache.box.dispose()
      cache.moteShape.dispose()
      cache.solidMaterial.dispose()
      cache.moteMaterial.dispose()
      resources.current = undefined
    }
  }, [])

  const sync = useCallback((list: readonly DebrisFragment[]) => {
    const group = root.current
    const cache = resources.current
    if (!group || !cache) return
    if (list.length === 0 && wasEmptyRef.current) return
    wasEmptyRef.current = list.length === 0
    const solid = new Map<BufferGeometry, DebrisFragment[]>()
    const dissolving = new Map<BufferGeometry, DebrisFragment[]>()
    const mist: DebrisFragment[] = []
    for (const fragment of list) {
      const definition = fragment.brickId ? brickById.get(fragment.brickId) : undefined
      const geometry = definition?.pack === 'lego'
        ? createLoadedLDrawBodyGeometry(definition.partNumber, definition.footprint) ?? cache.box
        : cache.box
      const melted = isSublimating(fragment)
      const byMould = melted ? dissolving : solid
      const instances = byMould.get(geometry)
      if (instances) instances.push(fragment)
      else byMould.set(geometry, [fragment])
      if (melted && Math.sin((fragment.sublimationProgress ?? 0) * Math.PI) * 0.78 > 0.03) mist.push(fragment)
    }

    const { transform, color } = cache
    const updatePieces = (sources: Map<BufferGeometry, DebrisFragment[]>, batches: Map<BufferGeometry, MotionBatch>, melted: boolean) => {
      for (const [geometry, batch] of batches) {
        if (sources.has(geometry)) continue
        disposeBatch(batch, melted)
        batches.delete(geometry)
      }
      for (const [geometry, pieces] of sources) {
        let batch = batches.get(geometry)
        if (!batch || batch.mesh.instanceMatrix.count < pieces.length) {
          if (batch) disposeBatch(batch, melted)
          if (!geometry.boundingBox) geometry.computeBoundingBox()
          const box = geometry.boundingBox
          const material = melted
            ? new ShaderMaterial({
              uniforms: { uHalfHeight: { value: box ? Math.max(0.15, (box.max.y - box.min.y) * 0.5) : 0.5 } },
              vertexShader: SUBLIMATION_VERTEX_SHADER, fragmentShader: SUBLIMATION_FRAGMENT_SHADER,
              transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true,
            })
            : cache.solidMaterial
          batch = createBatch(group, geometry, material, pieces.length, melted ? { name: 'instanceDissolve', size: 2 } : undefined)
          batches.set(geometry, batch)
        }
        for (let index = 0; index < pieces.length; index += 1) {
          const fragment = pieces[index]
          transform.position.set(fragment.x, fragment.y, fragment.z)
          transform.rotation.set(fragment.rx, fragment.ry, fragment.rz)
          if (geometry === cache.box) transform.scale.set(fragment.sx, fragment.sy, fragment.sz)
          else transform.scale.setScalar(1)
          transform.updateMatrix()
          batch.mesh.setMatrixAt(index, transform.matrix)
          batch.mesh.setColorAt(index, color.set(fragment.color))
          batch.attribute?.setXY(index, fragment.sublimationProgress ?? 0, (fragment.id * 0.6180339) % 10)
        }
        markBatch(batch, pieces.length)
      }
    }
    updatePieces(solid, cache.solid, false)
    updatePieces(dissolving, cache.dissolving, true)

    const moteCount = mist.length * SUBLIMATION_MOTE_OFFSETS.length
    if (moteCount && (!cache.motes || cache.motes.mesh.instanceMatrix.count < moteCount)) {
      if (cache.motes) disposeBatch(cache.motes, false)
      cache.motes = createBatch(group, cache.moteShape, cache.moteMaterial, moteCount, { name: 'instanceOpacity', size: 1 })
    }
    if (cache.motes) {
      let index = 0
      const { mesh, attribute } = cache.motes
      // CSS parse and color-space conversion are shared by this fragment's
      // three colored motes. Re-read working color settings on each sync.
      if (mist.length) cache.moteNeutral.set('#e2e8f0')
      for (const fragment of mist) {
        color.set(fragment.color)
        const progress = fragment.sublimationProgress ?? 0
        const opacity = Math.sin(progress * Math.PI) * 0.78
        const radius = Math.max(fragment.sx, fragment.sz) * 0.65
        for (let mote = 0; mote < SUBLIMATION_MOTE_OFFSETS.length; mote += 1) {
          const [x, y, z] = SUBLIMATION_MOTE_OFFSETS[mote]
          const swirl = progress * 2.2 + mote * 1.3
          transform.position.set(
            fragment.x + x * radius + Math.cos(swirl) * 0.14 * progress,
            fragment.y + y * 0.6 + progress * (1.15 + mote * 0.22),
            fragment.z + z * radius + Math.sin(swirl) * 0.14 * progress,
          )
          transform.rotation.set(swirl, swirl * 0.7, 0)
          transform.scale.setScalar((0.11 + (mote % 2) * 0.05) * (1 - progress * 0.55))
          transform.updateMatrix()
          mesh.setMatrixAt(index, transform.matrix)
          mesh.setColorAt(index, mote % 2 === 0 ? color : cache.moteNeutral)
          attribute!.setX(index, opacity)
          index += 1
        }
      }
      markBatch(cache.motes, moteCount)
    }
    if (!fragmentsRef) invalidate()
  }, [fragmentsRef, invalidate])

  useLayoutEffect(() => {
    if (!fragmentsRef) sync(fragments)
  }, [fragments, fragmentsRef, sync])

  useFrame(() => {
    if (fragmentsRef) sync(fragmentsRef.current)
  })

  return <group ref={root} name="combat-debris-batches" userData={{ ignoreFirstPersonRaycast: true }} />
}

import { useCallback, useLayoutEffect, useRef, type MutableRefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Color, CylinderGeometry, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Object3D, OctahedronGeometry, PerspectiveCamera, ShaderMaterial, Vector3, type Group } from 'three'
import { worldLightningEffectSeconds } from '../../lib/worldProjectiles'
import type { SkillVfxEvent } from './ThirdPersonSkillVfx'

const up = new Vector3(0, 1, 0)
const right = new Vector3(1, 0, 0)
const segmentCount = (length: number) => Math.min(12, Math.max(4, Math.ceil(length * 1.5)))
const sparksPerArc = 5

const vertexShader = `
  varying float vOpacity;
  void main() {
    vOpacity = instanceColor.r;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }
`
const fragmentShader = `
  uniform vec3 tint;
  varying float vOpacity;
  void main() {
    gl_FragColor = vec4(tint, vOpacity);
    #include <colorspace_fragment>
  }
`

const createLightningResources = () => {
  const cylinder = new CylinderGeometry(1, 1, 1, 5)
  const spark = new OctahedronGeometry(1, 0)
  const layers = [
    { geometry: cylinder, color: '#2563eb', order: 10 },
    { geometry: cylinder, color: '#eefcff', order: 11 },
    { geometry: spark, color: '#bcecff', order: 12 },
  ].map(({ geometry, color, order }) => ({
    geometry, order, mesh: undefined as InstancedMesh | undefined,
    material: new ShaderMaterial({
      vertexShader, fragmentShader, transparent: true, depthWrite: false,
      uniforms: { tint: { value: new Color(color) } },
    }),
  }))
  return {
    cylinder, spark, layers, transform: new Object3D(), opacityColor: new Color(),
    source: new Vector3(), target: new Vector3(), axis: new Vector3(), across: new Vector3(), upward: new Vector3(),
    from: new Vector3(), to: new Vector3(), direction: new Vector3(), midpoint: new Vector3(),
  }
}

const emptyEffects: SkillVfxEvent[] = []

export const LightningBatch = ({ effects = emptyEffects, effectsRef }: {
  effects?: SkillVfxEvent[]
  effectsRef?: MutableRefObject<SkillVfxEvent[]>
}) => {
  const root = useRef<Group>(null)
  const resources = useRef<ReturnType<typeof createLightningResources>>()
  const wasEmptyRef = useRef(true)
  const camera = useThree(state => state.camera)
  const viewportHeight = useThree(state => state.size.height)

  useLayoutEffect(() => {
    const cache = createLightningResources()
    resources.current = cache
    return () => {
      for (const { mesh, material } of cache.layers) {
        mesh?.removeFromParent()
        mesh?.dispose()
        material.dispose()
      }
      cache.cylinder.dispose()
      cache.spark.dispose()
      resources.current = undefined
    }
  }, [])

  const sync = useCallback((list: SkillVfxEvent[]) => {
    if (!root.current || !resources.current) return
    if (list.length === 0 && wasEmptyRef.current) return
    wasEmptyRef.current = list.length === 0
    const group = root.current
    const cache = resources.current
    const active = list.flatMap(fx => {
      if (fx.kind !== 'lightning' || !fx.end || fx.age < 0 || fx.age >= worldLightningEffectSeconds) return []
      const length = Math.hypot(fx.end.x - fx.x, fx.end.y - fx.y, fx.end.z - fx.z)
      return length < 0.001 ? [] : [{ fx, end: fx.end, length, count: segmentCount(length) }]
    })
    const totalSegments = active.reduce((sum, arc) => sum + arc.count, 0)
    group.userData.arcCount = active.length
    const [glow, core, sparks] = cache.layers.map((layer, index) => {
      const count = index === 2 ? active.length * sparksPerArc : totalSegments
      if (count && (!layer.mesh || layer.mesh.instanceMatrix.count < count)) {
        layer.mesh?.removeFromParent()
        layer.mesh?.dispose()
        const capacity = 2 ** Math.ceil(Math.log2(Math.max(8, count)))
        const mesh = new InstancedMesh(layer.geometry, layer.material, capacity)
        mesh.name = index === 2 ? 'lightning-impact-sparks' : index === 1 ? 'lightning-core' : 'lightning-glow'
        mesh.instanceMatrix.setUsage(DynamicDrawUsage)
        mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(DynamicDrawUsage)
        mesh.renderOrder = layer.order
        mesh.frustumCulled = false
        mesh.raycast = () => {}
        group.add(mesh)
        layer.mesh = mesh
      }
      if (layer.mesh) {
        layer.mesh.count = count
        layer.mesh.visible = count > 0
      }
      return layer.mesh
    })
    if (!glow || !core || !sparks || !active.length) return

    const { transform, opacityColor, source, target, axis, across, upward, from, to, direction, midpoint } = cache
    const pixelScale = Math.max(1, viewportHeight * camera.projectionMatrix.elements[5] / 2)
    let instance = 0
    const writeInstance = (mesh: InstancedMesh, index: number, opacity: number) => {
      transform.updateMatrix()
      mesh.setMatrixAt(index, transform.matrix)
      mesh.setColorAt(index, opacityColor.setRGB(opacity, 0, 0))
    }
    for (const [arcIndex, { fx, end, length, count }] of active.entries()) {
      source.set(fx.x, fx.y, fx.z)
      target.set(end.x, end.y, end.z)
      axis.subVectors(target, source).divideScalar(length)
      across.crossVectors(axis, Math.abs(axis.y) > 0.9 ? right : up).normalize()
      upward.crossVectors(axis, across)
      midpoint.lerpVectors(source, target, 0.5).applyMatrix4(camera.matrixWorldInverse)
      const studPerPixel = (camera instanceof PerspectiveCamera ? Math.max(0.01, -midpoint.z) : 1) / pixelScale
      const thickness = Math.max(0.043, Math.min(0.17, studPerPixel * 0.8))
      const progress = fx.age / worldLightningEffectSeconds
      const opacity = (1 - progress) ** 1.25
      from.copy(source)
      for (let index = 1; index <= count; index += 1) {
        const t = index / count
        const amplitude = Math.sin(Math.PI * t) * Math.min(0.42, length * 0.12)
        to.lerpVectors(source, target, t)
          .addScaledVector(across, Math.sin(fx.id + index * 9.7 + fx.age * 23) * amplitude)
          .addScaledVector(upward, Math.cos(fx.id + index * 6.3 + fx.age * 17) * amplitude)
        direction.subVectors(to, from)
        const height = direction.length()
        transform.position.lerpVectors(from, to, 0.5)
        transform.quaternion.setFromUnitVectors(up, direction.divideScalar(height))
        const strike = opacity * Math.max(0, Math.min(1, (fx.age - t * 0.045) * 50))
        transform.scale.set(thickness * 2.2, height + 0.045, thickness * 2.2)
        writeInstance(glow, instance, strike * 0.67)
        transform.scale.set(thickness, height + 0.03, thickness)
        writeInstance(core, instance, strike)
        instance += 1
        from.copy(to)
      }
      transform.quaternion.identity()
      const spread = Math.max(0, (progress - 0.13) / 0.87)
      for (let spark = 0; spark < sparksPerArc; spark += 1) {
        const angle = fx.id * 0.13 + spark * 2.4
        const scatter = spark === 0 ? 0 : (0.65 + spark * 0.14) * spread
        transform.position.copy(target)
          .addScaledVector(across, Math.cos(angle) * scatter)
          .addScaledVector(upward, Math.sin(angle) * scatter)
          .addScaledVector(axis, 0.45 * scatter)
        const size = thickness * (spark === 0 ? 3.6 : 1.65) * (1 - spread * 0.6)
        transform.scale.setScalar(size)
        writeInstance(sparks, arcIndex * sparksPerArc + spark, opacity * Math.min(1, spread * 10))
      }
    }

    for (const mesh of [glow, core, sparks]) {
      mesh.instanceMatrix.needsUpdate = true
      mesh.instanceColor!.needsUpdate = true
    }
  }, [camera, viewportHeight])

  useLayoutEffect(() => {
    if (!effectsRef) sync(effects)
  }, [effects, effectsRef, sync])

  useFrame(() => {
    if (effectsRef) sync(effectsRef.current)
  })

  return <group ref={root} name="lightning-batch" userData={{ ignoreFirstPersonRaycast: true }} />
}

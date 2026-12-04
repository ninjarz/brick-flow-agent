import { useLayoutEffect, useRef } from 'react'
import { Color, CylinderGeometry, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Object3D, OctahedronGeometry, ShaderMaterial, Vector3, type Group } from 'three'
import { worldLightningEffectSeconds } from '../../lib/worldProjectiles'
import type { SkillVfxEvent } from './ThirdPersonSkillVfx'

const up = new Vector3(0, 1, 0)
const right = new Vector3(1, 0, 0)
const segmentCount = (length: number) => Math.min(12, Math.max(4, Math.ceil(length * 1.5)))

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
    { geometry: cylinder, color: '#67b5ff', order: 10 },
    { geometry: cylinder, color: '#eefcff', order: 11 },
    { geometry: spark, color: '#bcecff', order: 12 },
  ].map(({ geometry, color, order }) => ({
    geometry, order, mesh: undefined as InstancedMesh | undefined,
    material: new ShaderMaterial({
      vertexShader, fragmentShader, transparent: true, depthWrite: false,
      uniforms: { tint: { value: new Color(color) } },
    }),
  }))
  return { cylinder, spark, layers }
}

export const LightningBatch = ({ effects }: { effects: SkillVfxEvent[] }) => {
  const root = useRef<Group>(null)
  const resources = useRef<ReturnType<typeof createLightningResources>>()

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

  useLayoutEffect(() => {
    if (!root.current || !resources.current) return
    const group = root.current
    const active = effects.flatMap(fx => {
      if (fx.kind !== 'lightning' || !fx.end || fx.age < 0 || fx.age >= worldLightningEffectSeconds) return []
      const length = Math.hypot(fx.end.x - fx.x, fx.end.y - fx.y, fx.end.z - fx.z)
      return length < 0.001 ? [] : [{ fx, end: fx.end, length, count: segmentCount(length) }]
    })
    const totalSegments = active.reduce((sum, arc) => sum + arc.count, 0)
    group.userData.arcCount = active.length
    const [glow, core, sparks] = resources.current.layers.map((layer, index) => {
      const count = index === 2 ? active.length : totalSegments
      if (count && (!layer.mesh || layer.mesh.instanceMatrix.count < count)) {
        layer.mesh?.removeFromParent()
        layer.mesh?.dispose()
        const capacity = 2 ** Math.ceil(Math.log2(Math.max(8, count)))
        const mesh = new InstancedMesh(layer.geometry, layer.material, capacity)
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

    const transform = new Object3D()
    const opacityColor = new Color()
    const source = new Vector3(), target = new Vector3(), axis = new Vector3()
    const across = new Vector3(), upward = new Vector3(), from = new Vector3(), to = new Vector3(), direction = new Vector3()
    let instance = 0
    const writeInstance = (mesh: InstancedMesh, index: number, opacity: number) => {
      transform.updateMatrix()
      mesh.setMatrixAt(index, transform.matrix)
      mesh.setColorAt(index, opacityColor.setRGB(opacity, 0, 0))
    }
    for (const [sparkIndex, { fx, end, length, count }] of active.entries()) {
      source.set(fx.x, fx.y, fx.z)
      target.set(end.x, end.y, end.z)
      axis.subVectors(target, source).divideScalar(length)
      across.crossVectors(axis, Math.abs(axis.y) > 0.9 ? right : up).normalize()
      upward.crossVectors(axis, across)
      const flicker = Math.floor(fx.age * 24)
      const opacity = 1 - fx.age / worldLightningEffectSeconds
      from.copy(source)
      for (let index = 1; index <= count; index += 1) {
        const t = index / count
        const amplitude = Math.sin(Math.PI * t) * Math.min(0.28, length * 0.09)
        to.lerpVectors(source, target, t)
          .addScaledVector(across, Math.sin(fx.id + index * 9.7 + flicker * 3.4) * amplitude)
          .addScaledVector(upward, Math.cos(fx.id + index * 6.3 + flicker * 2.2) * amplitude)
        direction.subVectors(to, from)
        const height = direction.length()
        transform.position.lerpVectors(from, to, 0.5)
        transform.quaternion.setFromUnitVectors(up, direction.divideScalar(height))
        transform.scale.set(0.105, height + 0.04, 0.105)
        writeInstance(glow, instance, opacity * 0.4)
        transform.scale.set(0.043, height + 0.025, 0.043)
        writeInstance(core, instance, opacity)
        instance += 1
        from.copy(to)
      }
      transform.position.copy(target)
      transform.quaternion.identity()
      transform.scale.setScalar(0.16 + opacity * 0.1)
      writeInstance(sparks, sparkIndex, opacity * 0.75)
    }

    for (const mesh of [glow, core, sparks]) {
      mesh.instanceMatrix.needsUpdate = true
      mesh.instanceColor!.needsUpdate = true
    }
  }, [effects])

  return <group ref={root} name="lightning-batch" userData={{ ignoreFirstPersonRaycast: true }} />
}

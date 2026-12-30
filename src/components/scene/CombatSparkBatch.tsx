import { useCallback, useLayoutEffect, useRef, type MutableRefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  Color, DynamicDrawUsage, Euler, InstancedBufferAttribute, InstancedMesh,
  Object3D, OctahedronGeometry, ShaderMaterial, Vector3, type Group,
} from 'three'
import { uploadVfxInstances, uploadVfxPrefix } from './vfxUpload'
import { meleeStyles } from '../../lib/worldMeleePresentation'
import type { SkillVfxEvent } from './ThirdPersonSkillVfx'

const sparkOffsets = [
  [.9, .2, .4], [-.85, .5, .6], [.5, .8, -.8], [-.6, .3, -.75],
  [1.1, .65, -.2], [-1.05, .75, .15], [.15, .95, .95], [-.2, .4, -1.05],
] as const

const profiles = {
  cleave: { count: 6, duration: .34, color: new Color('#bae6fd') },
  'necro-slash': { count: 7, duration: .38, color: new Color('#34d399') },
  'pike-thrust': { count: 6, duration: .3, color: new Color('#e2e8f0') },
  'quake-slam': { count: 8, duration: .58, color: new Color('#f59e0b') },
  'fire-blast': { count: 8, duration: .62, color: new Color('#fb923c') },
  heal: { count: 4, duration: .85, color: new Color('#a7f3d0') },
  revive: { count: 8, duration: 1.2, color: new Color('#fef08a') },
  'shield-block': { count: 4, duration: .2, color: new Color('#fef08a') },
  'arrow-hit': { count: 5, duration: .36, color: new Color('#cbd5e1') },
}
const dynamicColorCache = new Map<string, Color>()
const resolveTint = (hex: string | undefined, fallback: Color) => {
  if (!hex) return fallback
  let cached = dynamicColorCache.get(hex)
  if (!cached) {
    cached = new Color(hex)
    dynamicColorCache.set(hex, cached)
  }
  return cached
}
const staffSparks = { ...profiles.cleave, count: 4, duration: meleeStyles.staff.sparkSeconds }
const rakeSparks = { ...profiles.cleave, duration: meleeStyles.rake.sparkSeconds }
const sparkProfile = (fx: SkillVfxEvent) => {
  if (!fx.melee) return profiles[fx.kind as keyof typeof profiles]
  if (fx.melee.groundY === undefined) return
  return fx.melee.style === 'staff' ? staffSparks : rakeSparks
}

const resourcesForSparks = () => ({
  geometry: new OctahedronGeometry(1, 0),
  material: new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute float instanceOpacity;
      varying vec4 vTint;
      void main() {
        vTint = vec4(instanceColor, instanceOpacity);
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec4 vTint;
      void main() {
        gl_FragColor = vTint;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  }),
  mesh: undefined as InstancedMesh | undefined,
  transform: new Object3D(),
  origin: new Vector3(),
  rotation: new Euler(0, 0, 0, 'YXZ'),
})

const emptyEffects: readonly SkillVfxEvent[] = []

export const CombatSparkBatch = ({ effects = emptyEffects, effectsRef }: {
  effects?: readonly SkillVfxEvent[]
  effectsRef?: MutableRefObject<SkillVfxEvent[]>
}) => {
  const root = useRef<Group>(null)
  const resources = useRef<ReturnType<typeof resourcesForSparks>>()
  const wasEmptyRef = useRef(true)

  useLayoutEffect(() => {
    const cache = resourcesForSparks()
    resources.current = cache
    return () => {
      cache.mesh?.removeFromParent()
      cache.mesh?.dispose()
      cache.geometry.dispose()
      cache.material.dispose()
      resources.current = undefined
    }
  }, [])

  const sync = useCallback((list: readonly SkillVfxEvent[]) => {
    const cache = resources.current
    if (!cache || !root.current) return
    if (list.length === 0 && wasEmptyRef.current) return
    wasEmptyRef.current = list.length === 0
    const count = list.reduce((total, effect) => {
      const profile = sparkProfile(effect)
      return profile && effect.age >= 0 && effect.age < profile.duration ? total + profile.count : total
    }, 0)
    if (count && (!cache.mesh || cache.mesh.instanceMatrix.count < count)) {
      cache.mesh?.removeFromParent()
      cache.mesh?.dispose()
      cache.geometry.dispose()
      const capacity = 2 ** Math.ceil(Math.log2(Math.max(8, count)))
      const mesh = new InstancedMesh(cache.geometry, cache.material, capacity)
      mesh.name = 'combat-spark-instances'
      mesh.instanceMatrix.setUsage(DynamicDrawUsage)
      mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(DynamicDrawUsage)
      cache.geometry.setAttribute('instanceOpacity', new InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(DynamicDrawUsage))
      mesh.frustumCulled = false
      mesh.raycast = () => {}
      root.current.add(mesh)
      cache.mesh = mesh
    }
    const { mesh, transform, origin, rotation } = cache
    if (!mesh) return
    mesh.count = count
    mesh.visible = count > 0
    if (!count) return

    const opacity = cache.geometry.getAttribute('instanceOpacity')
    let index = 0
    for (const fx of list) {
      const profile = sparkProfile(fx)
      if (!profile || fx.age < 0 || fx.age >= profile.duration) continue
      const t = fx.age / profile.duration
      const fade = 1 - t
      origin.set(fx.x, fx.y, fx.z)
      rotation.set((fx.kind === 'cleave' || fx.kind === 'necro-slash') && !fx.melee ? -(fx.pitch ?? 0) : 0,
        fx.kind === 'cleave' || fx.kind === 'shield-block' || fx.kind === 'necro-slash' || fx.kind === 'pike-thrust' ? fx.yaw : 0, 0)
      transform.quaternion.setFromEuler(rotation)
      const baseTint = resolveTint(fx.accentColor ?? fx.color, profile.color)
      const highlight = fx.kind === 'shield-block' ? resolveTint('#bae6fd', profile.color)
        : fx.kind === 'fire-blast' || fx.kind === 'quake-slam' || fx.kind === 'revive' ? resolveTint('#fff5bb', profile.color)
          : fx.kind === 'heal' || fx.kind === 'necro-slash' ? resolveTint('#ebfff7', profile.color) : baseTint
      for (let spark = 0; spark < profile.count; spark += 1) {
        const [x, y, z] = sparkOffsets[spark]
        let size = 0
        let alpha = fade
        switch (fx.kind) {
          case 'cleave':
            if (fx.melee) {
              const heavy = fx.melee.style === 'rake'
              size = (heavy ? .18 : .15) * fade
              alpha = fade ** 1.25
              transform.position.set(x * (1.13 + t * (heavy ? .99 : 1.44)),
                .45 + y * (.68 + t * 1.3) - t * t * (heavy ? 2.4 : .38), -1.06 + z * (.18 + t * .58))
              break
            }
            size = .14 * fade
            alpha = fade ** 1.3
            transform.position.set(x * (.6 + t * 1.7), y * (.4 + t * 1.1), Math.abs(z) * (.6 + t * 1.7))
            break
          case 'fire-blast':
          case 'quake-slam': {
            const fire = fx.kind === 'fire-blast'
            const reach = (.38 + t * (2 - t) * fx.radius) * (fire ? 1.25 : 1)
            const lift = fire ? t * (4.6 - 2.2 * t) : 6 * t * fade
            transform.position.set(x * reach, .12 + lift * (.45 + y), z * reach)
            size = (.13 + y * .14) * fade
            break
          }
          case 'necro-slash': {
            // Trail the rotating blade, curling back toward the caster.
            const angle = -1.05 + 2.1 * t + .28 + spark * .36
            const radius = 2.56 - .5 * t + .12 * y
            transform.position.set(Math.sin(angle) * radius, y * t * 1.7 - .18, Math.cos(angle) * radius)
            size = (.19 - spark * .014) * fade
            break
          }
          case 'pike-thrust':
            transform.position.set(x * (.12 + .8 * t), z * (.12 + .8 * t), 1.9 + t * (1.4 + y))
            size = .115 * fade
            break
          case 'heal':
          case 'revive': {
            const revive = fx.kind === 'revive'
            const angle = spark * (2 * Math.PI / profile.count) + t * (revive ? -4.8 : 3.6)
            const radius = revive ? 1.65 - .95 * t : .85 + .48 * Math.sin(Math.PI * t)
            transform.position.set(Math.cos(angle) * radius, .25 + y * .95 + t * (revive ? 4.8 : 2.8), Math.sin(angle) * radius)
            size = (.14 + y * .085) * (1 - t * .42)
            alpha = Math.min(1, fade * 2.5)
            break
          }
          case 'shield-block':
            size = .075 * fade ** 2
            alpha = fade ** 2 * .85
            transform.position.set(x * t * .72, y * t * .65, Math.abs(z) * t * .55)
            break
          case 'arrow-hit':
            size = .11 * fade
            transform.position.set(x * t * 1.5, y * t * 1.4, z * t * 1.5)
            break
        }
        transform.position.applyQuaternion(transform.quaternion).add(origin)
        if (fx.kind === 'pike-thrust') transform.scale.set(size, size, size * 3.4)
        else if (fx.kind === 'heal' || fx.kind === 'revive' || fx.kind === 'fire-blast' || fx.kind === 'necro-slash') {
          transform.scale.set(size * .72, size * 1.8, size * .72)
        } else transform.scale.setScalar(size)
        transform.updateMatrix()
        mesh.setMatrixAt(index, transform.matrix)
        mesh.setColorAt(index, spark % 2 ? highlight : baseTint)
        opacity.setX(index, alpha)
        index += 1
      }
    }
    uploadVfxInstances(mesh)
    uploadVfxPrefix(opacity, count)
  }, [])

  useLayoutEffect(() => {
    if (!effectsRef) sync(effects)
  }, [effects, effectsRef, sync])

  useFrame(() => {
    if (effectsRef) sync(effectsRef.current)
  })

  return <group ref={root} userData={{ ignoreFirstPersonRaycast: true }} />
}

import { useCallback, useLayoutEffect, useRef, type MutableRefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import { Color, ConeGeometry, CylinderGeometry, DodecahedronGeometry, DynamicDrawUsage, InstancedMesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, Quaternion, SphereGeometry, Vector3, type Camera, type Group } from 'three'
import { getWorldProjectileProfile, type WorldProjectileMeshStyle } from '../../data/worldProjectileProfiles'
import type { ActiveBoulder } from '../../lib/catapultBallistics'
import { uploadVfxPrefix } from './vfxUpload'
import { RangedStrokes } from './rangedStrokes'
import type { SkillVfxEvent } from './ThirdPersonSkillVfx'

const up = new Vector3(0, 1, 0)
const ignoreRaycast = () => {}

type PhysicalProjectileStyle = Exclude<WorldProjectileMeshStyle, 'instant-beam'>
const physicalStyles: readonly PhysicalProjectileStyle[] = ['arrow', 'boulder', 'orb', 'bolt']

const projectileColorCache = new Map<string, Color>()
const cachedColor = (hex: string) => {
  let color = projectileColorCache.get(hex)
  if (!color) {
    color = new Color(hex)
    projectileColorCache.set(hex, color)
  }
  return color
}

const createProjectileResources = () => {
  return {
    strokes: new RangedStrokes(),
    groups: { arrow: [], boulder: [], orb: [], bolt: [] } as Record<PhysicalProjectileStyle, ActiveBoulder[]>,
    arrow: [
      { geometry: new CylinderGeometry(0.032, 0.032, 1.15, 8), material: new MeshStandardMaterial({ color: '#ffffff', roughness: 0.65 }) },
      { geometry: new ConeGeometry(0.085, 0.24, 6).translate(0, 0.64, 0), material: new MeshStandardMaterial({ color: '#ffffff', metalness: 0.6, roughness: 0.25 }) },
      { geometry: new ConeGeometry(0.12, 0.26, 4).translate(0, -0.46, 0), material: new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9 }) },
    ].map(layer => ({ ...layer, mesh: undefined as InstancedMesh | undefined })),
    boulder: [
      { geometry: new DodecahedronGeometry(0.62, 1), material: new MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, metalness: 0.05 }) },
    ].map(layer => ({ ...layer, mesh: undefined as InstancedMesh | undefined })),
    orb: [
      { geometry: new SphereGeometry(0.36, 10, 8), material: new MeshBasicMaterial({ color: '#ffffff' }) },
      { geometry: new DodecahedronGeometry(0.58, 0), material: new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.78, depthWrite: false }) },
    ].map(layer => ({ ...layer, mesh: undefined as InstancedMesh | undefined })),
    bolt: [
      { geometry: new CylinderGeometry(0.09, 0.09, 1.25, 8), material: new MeshBasicMaterial({ color: '#ffffff' }) },
      { geometry: new ConeGeometry(0.15, 0.34, 6).translate(0, 0.72, 0), material: new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.92 }) },
    ].map(layer => ({ ...layer, mesh: undefined as InstancedMesh | undefined })),
    transform: new Object3D(),
    direction: new Vector3(),
    arrowRotation: new Quaternion(),
  }
}

const emptyProjectiles: ActiveBoulder[] = []
const emptyEffects: SkillVfxEvent[] = []

export const ProjectileBatch = ({ projectiles = emptyProjectiles, projectilesRef, effects = emptyEffects, effectsRef }: {
  effects?: SkillVfxEvent[]
  effectsRef?: MutableRefObject<SkillVfxEvent[]>
  projectiles?: ActiveBoulder[]
  projectilesRef?: MutableRefObject<ActiveBoulder[]>
}) => {
  const root = useRef<Group>(null)
  const resources = useRef<ReturnType<typeof createProjectileResources>>()
  const wasEmptyRef = useRef(true)

  useLayoutEffect(() => {
    const cache = createProjectileResources()
    resources.current = cache
    root.current?.add(cache.strokes.mesh)
    return () => {
      cache.strokes.dispose()
      for (const style of physicalStyles) {
        for (const layer of cache[style]) {
          layer.mesh?.removeFromParent()
          layer.mesh?.dispose()
          layer.geometry.dispose()
          layer.material.dispose()
        }
      }
      resources.current = undefined
    }
  }, [])

  const sync = useCallback((list: ActiveBoulder[], cues: SkillVfxEvent[], camera: Camera) => {
    const group = root.current
    const cache = resources.current
    if (!group || !cache) return
    const empty = !list.length && !cues.some(fx => fx.sigil)
    if (empty && wasEmptyRef.current) return
    wasEmptyRef.current = empty

    cache.strokes.begin(camera)
    for (const style of physicalStyles) cache.groups[style].length = 0
    for (const projectile of list) {
      const style = getWorldProjectileProfile(projectile.kind).meshStyle
      if (style !== 'instant-beam') cache.groups[style].push(projectile)
    }
    for (const style of physicalStyles) {
      const items = cache.groups[style]
      const layers = cache[style]
      for (const [index, layer] of layers.entries()) {
        if (items.length && (!layer.mesh || layer.mesh.instanceMatrix.count < items.length)) {
          layer.mesh?.removeFromParent()
          layer.mesh?.dispose()
          const mesh = new InstancedMesh(layer.geometry, layer.material, 2 ** Math.ceil(Math.log2(Math.max(8, items.length))))
          // A style's layers always grow and dispose together, use the same
          // instance order and differ only by geometry, material and tint.
          if (index === 0) mesh.instanceMatrix.setUsage(DynamicDrawUsage)
          else mesh.instanceMatrix = layers[0].mesh!.instanceMatrix
          mesh.frustumCulled = false
          mesh.raycast = ignoreRaycast
          mesh.castShadow = style === 'boulder' && index === 0
          group.add(mesh)
          layer.mesh = mesh
        }
        if (layer.mesh) {
          layer.mesh.count = items.length
          layer.mesh.visible = items.length > 0
        }
      }
      if (!items.length) continue

      const { transform, direction, arrowRotation } = cache
      for (const [index, projectile] of items.entries()) {
        const profile = getWorldProjectileProfile(projectile.kind)
        const scale = profile.scale ?? 1
        const { x, y, z, vx, vy, vz, age } = projectile
        transform.position.set(x, y, z)
        transform.scale.setScalar(scale * cache.strokes.visibility(x, y, z))
        if (style === 'arrow' || style === 'bolt') {
          direction.set(vx, vy, vz)
          if (direction.lengthSq() > 1e-6) arrowRotation.setFromUnitVectors(up, direction.normalize())
          else arrowRotation.identity()
          transform.quaternion.copy(arrowRotation)
        } else {
          transform.rotation.set(age * 7, age * 5, age * 3)
        }
        transform.updateMatrix()
        layers[0].mesh!.setMatrixAt(index, transform.matrix)
        for (let layer = 0; layer < layers.length; layer += 1) {
          const mesh = layers[layer].mesh!
          const layerHex = style === 'arrow'
            ? (layer === 0 ? profile.color : layer === 1 ? (profile.coreColor ?? '#e2e8f0') : profile.trailColor)
            : style === 'orb'
              ? (layer === 0 ? (profile.coreColor ?? profile.color) : profile.color)
              : style === 'bolt'
                ? (layer === 0 ? profile.color : (profile.coreColor ?? profile.trailColor))
                : profile.color
          mesh.setColorAt(index, cachedColor(layerHex))
        }

        cache.strokes.wake(projectile, profile, cachedColor(profile.trailColor))
      }
      uploadVfxPrefix(layers[0].mesh!.instanceMatrix, items.length)
      for (const layer of layers) {
        uploadVfxPrefix(layer.mesh!.instanceColor!, items.length)
      }
    }
    for (const fx of cues) {
      if (fx.sigil) cache.strokes.sigil(fx, cachedColor(fx.color ?? '#ffffff'), cachedColor(fx.accentColor ?? '#ffffff'))
    }
    cache.strokes.finish()
  }, [])

  useFrame(({ camera }) => {
    sync(projectilesRef?.current ?? projectiles, effectsRef?.current ?? effects, camera)
  })

  return <group ref={root} name="combat-projectile-batch" userData={{ ignoreFirstPersonRaycast: true }} />
}

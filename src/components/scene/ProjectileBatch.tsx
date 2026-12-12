import { useCallback, useLayoutEffect, useRef, type MutableRefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import { Color, ConeGeometry, CylinderGeometry, DodecahedronGeometry, DynamicDrawUsage, InstancedMesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, Quaternion, SphereGeometry, Vector3, type Group } from 'three'
import { getWorldProjectileProfile, type WorldProjectileMeshStyle } from '../../data/worldProjectileProfiles'
import type { ActiveBoulder } from '../../lib/catapultBallistics'

const up = new Vector3(0, 1, 0)
const trailSteps = [0.025, 0.055, 0.09, 0.13]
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
  const makeTrail = (radius: number, opacity: number) => ({
    geometry: new SphereGeometry(radius, 8, 6),
    material: new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity, depthWrite: false }),
  })
  return {
    arrow: [
      { geometry: new CylinderGeometry(0.032, 0.032, 1.15, 8), material: new MeshStandardMaterial({ color: '#ffffff', roughness: 0.65 }) },
      { geometry: new ConeGeometry(0.085, 0.24, 6).translate(0, 0.64, 0), material: new MeshStandardMaterial({ color: '#ffffff', metalness: 0.6, roughness: 0.25 }) },
      { geometry: new ConeGeometry(0.12, 0.26, 4).translate(0, -0.46, 0), material: new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9 }) },
      ...trailSteps.map((_, index) => makeTrail(0.09 - index * 0.016, 0.55 - index * 0.12)),
    ].map(layer => ({ ...layer, mesh: undefined as InstancedMesh | undefined })),
    boulder: [
      { geometry: new DodecahedronGeometry(0.62, 1), material: new MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, metalness: 0.05 }) },
      ...trailSteps.map((_, index) => makeTrail(0.42 - index * 0.07, 0.42 - index * 0.09)),
    ].map(layer => ({ ...layer, mesh: undefined as InstancedMesh | undefined })),
    orb: [
      { geometry: new SphereGeometry(0.36, 10, 8), material: new MeshBasicMaterial({ color: '#ffffff' }) },
      { geometry: new DodecahedronGeometry(0.58, 0), material: new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.78, depthWrite: false }) },
      ...trailSteps.map((_, index) => makeTrail(0.44 - index * 0.075, 0.72 - index * 0.14)),
    ].map(layer => ({ ...layer, mesh: undefined as InstancedMesh | undefined })),
    bolt: [
      { geometry: new CylinderGeometry(0.09, 0.09, 1.25, 8), material: new MeshBasicMaterial({ color: '#ffffff' }) },
      { geometry: new ConeGeometry(0.15, 0.34, 6).translate(0, 0.72, 0), material: new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.92 }) },
      ...trailSteps.map((_, index) => makeTrail(0.14 - index * 0.025, 0.65 - index * 0.13)),
    ].map(layer => ({ ...layer, mesh: undefined as InstancedMesh | undefined })),
    transform: new Object3D(),
    direction: new Vector3(),
    arrowRotation: new Quaternion(),
  }
}

const emptyProjectiles: ActiveBoulder[] = []

export const ProjectileBatch = ({ projectiles = emptyProjectiles, projectilesRef }: {
  projectiles?: ActiveBoulder[]
  projectilesRef?: MutableRefObject<ActiveBoulder[]>
}) => {
  const root = useRef<Group>(null)
  const resources = useRef<ReturnType<typeof createProjectileResources>>()
  const wasEmptyRef = useRef(true)

  useLayoutEffect(() => {
    const cache = createProjectileResources()
    resources.current = cache
    return () => {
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

  const sync = useCallback((list: ActiveBoulder[]) => {
    const group = root.current
    const cache = resources.current
    if (!group || !cache) return
    if (list.length === 0 && wasEmptyRef.current) return
    wasEmptyRef.current = list.length === 0

    for (const style of physicalStyles) {
      const items = list.filter(projectile => getWorldProjectileProfile(projectile.kind).meshStyle === style)
      const layers = cache[style]
      const solidLayers = style === 'arrow' ? 3 : style === 'orb' || style === 'bolt' ? 2 : 1
      for (const [index, layer] of layers.entries()) {
        if (items.length && (!layer.mesh || layer.mesh.instanceMatrix.count < items.length)) {
          layer.mesh?.removeFromParent()
          layer.mesh?.dispose()
          const mesh = new InstancedMesh(layer.geometry, layer.material, 2 ** Math.ceil(Math.log2(Math.max(8, items.length))))
          mesh.instanceMatrix.setUsage(DynamicDrawUsage)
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
        transform.scale.setScalar(scale)
        if (style === 'arrow' || style === 'bolt') {
          direction.set(vx, vy, vz)
          if (direction.lengthSq() > 1e-6) arrowRotation.setFromUnitVectors(up, direction.normalize())
          else arrowRotation.identity()
          transform.quaternion.copy(arrowRotation)
        } else {
          transform.rotation.set(age * 7, age * 5, age * 3)
        }
        transform.updateMatrix()
        for (let layer = 0; layer < solidLayers; layer += 1) {
          const mesh = layers[layer].mesh!
          mesh.setMatrixAt(index, transform.matrix)
          const layerHex = style === 'arrow'
            ? (layer === 0 ? profile.color : layer === 1 ? (profile.coreColor ?? '#e2e8f0') : profile.trailColor)
            : style === 'orb'
              ? (layer === 0 ? (profile.coreColor ?? profile.color) : profile.color)
              : style === 'bolt'
                ? (layer === 0 ? profile.color : (profile.coreColor ?? profile.trailColor))
                : profile.color
          mesh.setColorAt(index, cachedColor(layerHex))
        }

        transform.quaternion.identity()
        transform.scale.setScalar(scale)
        const trailTint = cachedColor(profile.trailColor)
        for (const [trail, dt] of trailSteps.entries()) {
          transform.position.set(x - vx * dt, y - vy * dt + (style === 'boulder' ? dt * dt * 12 : 0), z - vz * dt)
          transform.updateMatrix()
          const trailMesh = layers[solidLayers + trail].mesh!
          trailMesh.setMatrixAt(index, transform.matrix)
          trailMesh.setColorAt(index, trailTint)
        }
      }
      for (const layer of layers) {
        layer.mesh!.instanceMatrix.needsUpdate = true
        if (layer.mesh!.instanceColor) layer.mesh!.instanceColor.needsUpdate = true
      }
    }
  }, [])

  useLayoutEffect(() => {
    if (!projectilesRef) sync(projectiles)
  }, [projectiles, projectilesRef, sync])

  useFrame(() => {
    if (projectilesRef) sync(projectilesRef.current)
  })

  return <group ref={root} name="combat-projectile-batch" userData={{ ignoreFirstPersonRaycast: true }} />
}

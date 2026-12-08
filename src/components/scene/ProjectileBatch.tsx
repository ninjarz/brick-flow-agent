import { useCallback, useLayoutEffect, useRef, type MutableRefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import { ConeGeometry, CylinderGeometry, DodecahedronGeometry, DynamicDrawUsage, InstancedMesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, Quaternion, SphereGeometry, Vector3, type Group } from 'three'
import type { ActiveBoulder } from '../../lib/catapultBallistics'

const up = new Vector3(0, 1, 0)
const trailSteps = [0.025, 0.055, 0.09, 0.13]
const ignoreRaycast = () => {}

const createProjectileResources = () => {
  const makeTrail = (radius: number, color: string, opacity: number) => ({
    geometry: new SphereGeometry(radius, 8, 6),
    material: new MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }),
  })
  return {
    arrow: [
      { geometry: new CylinderGeometry(0.032, 0.032, 1.15, 8), material: new MeshStandardMaterial({ color: '#92400e', roughness: 0.65 }) },
      { geometry: new ConeGeometry(0.085, 0.24, 6).translate(0, 0.64, 0), material: new MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.6, roughness: 0.25 }) },
      { geometry: new ConeGeometry(0.12, 0.26, 4).translate(0, -0.46, 0), material: new MeshBasicMaterial({ color: '#34d399', transparent: true, opacity: 0.9 }) },
      ...trailSteps.map((_, index) => makeTrail(0.09 - index * 0.016, '#6ee7b7', 0.55 - index * 0.12)),
    ].map(layer => ({ ...layer, mesh: undefined as InstancedMesh | undefined })),
    stone: [
      { geometry: new DodecahedronGeometry(0.62, 1), material: new MeshStandardMaterial({ color: '#57534e', roughness: 0.9, metalness: 0.05 }) },
      ...trailSteps.map((_, index) => makeTrail(0.42 - index * 0.07, index === 0 ? '#fb923c' : '#94a3b8', 0.42 - index * 0.09)),
    ].map(layer => ({ ...layer, mesh: undefined as InstancedMesh | undefined })),
    fireball: [
      { geometry: new SphereGeometry(0.36, 10, 8), material: new MeshBasicMaterial({ color: '#fef08a' }) },
      { geometry: new DodecahedronGeometry(0.58, 0), material: new MeshBasicMaterial({ color: '#f97316', transparent: true, opacity: 0.78, depthWrite: false }) },
      ...trailSteps.map((_, index) => makeTrail(
        0.44 - index * 0.075,
        index === 0 ? '#fde047' : index === 1 ? '#fb923c' : index === 2 ? '#ef4444' : '#78350f',
        0.72 - index * 0.14,
      )),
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
      for (const layer of [...cache.arrow, ...cache.stone, ...cache.fireball]) {
        layer.mesh?.removeFromParent()
        layer.mesh?.dispose()
        layer.geometry.dispose()
        layer.material.dispose()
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

    for (const kind of ['arrow', 'stone', 'fireball'] as const) {
      const items = list.filter(projectile => projectile.kind === kind)
      const layers = cache[kind]
      const solidLayers = kind === 'arrow' ? 3 : kind === 'fireball' ? 2 : 1
      for (const [index, layer] of layers.entries()) {
        if (items.length && (!layer.mesh || layer.mesh.instanceMatrix.count < items.length)) {
          layer.mesh?.removeFromParent()
          layer.mesh?.dispose()
          const mesh = new InstancedMesh(layer.geometry, layer.material, 2 ** Math.ceil(Math.log2(Math.max(8, items.length))))
          mesh.instanceMatrix.setUsage(DynamicDrawUsage)
          mesh.frustumCulled = false
          mesh.raycast = ignoreRaycast
          mesh.castShadow = kind === 'stone' && index === 0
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
        const { x, y, z, vx, vy, vz, age } = projectile
        transform.position.set(x, y, z)
        if (kind === 'arrow') {
          direction.set(vx, vy, vz)
          if (direction.lengthSq() > 1e-6) arrowRotation.setFromUnitVectors(up, direction.normalize())
          else arrowRotation.identity()
          transform.quaternion.copy(arrowRotation)
        } else {
          transform.rotation.set(age * 7, age * 5, age * 3)
        }
        transform.updateMatrix()
        for (let layer = 0; layer < solidLayers; layer += 1) layers[layer].mesh!.setMatrixAt(index, transform.matrix)

        transform.quaternion.identity()
        for (const [trail, dt] of trailSteps.entries()) {
          transform.position.set(x - vx * dt, y - vy * dt + (kind === 'stone' ? dt * dt * 12 : 0), z - vz * dt)
          transform.updateMatrix()
          layers[solidLayers + trail].mesh!.setMatrixAt(index, transform.matrix)
        }
      }
      for (const layer of layers) layer.mesh!.instanceMatrix.needsUpdate = true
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

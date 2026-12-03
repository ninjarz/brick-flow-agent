import { useFrame } from '@react-three/fiber'
import { useLayoutEffect, useRef } from 'react'
import { DynamicDrawUsage, InstancedMesh, Matrix4, type Mesh, type Group } from 'three'

import type { WorldEntityModelRegistry, WorldEntityRig } from '../../lib/worldEntityRig'

type Batch = { mesh: InstancedMesh; capacity: number; ids: string[] }

export function WorldEntityModelBatch({ registry, onSelect }: {
  registry: WorldEntityModelRegistry
  onSelect?: (id: string) => void
}) {
  const groupRef = useRef<Group>(null)
  const batches = useRef(new Map<string, Batch>())
  const groups = useRef(new Map<string, Array<{ mesh: Mesh; id: string }>>())
  const lastRigs = useRef<WorldEntityRig[]>([])
  const inverse = useRef(new Matrix4())
  const matrix = useRef(new Matrix4())

  useLayoutEffect(() => {
    const activeBatches = batches.current
    const activeGroups = groups.current
    return () => {
      for (const { mesh } of activeBatches.values()) {
        mesh.removeFromParent()
        mesh.dispose()
      }
      activeBatches.clear()
      activeGroups.clear()
      lastRigs.current = []
    }
  }, [])

  useFrame(() => {
    const group = groupRef.current
    if (!group) return
    const allBatches = batches.current
    const currentGroups = groups.current
    const rigs = Array.from(registry.values())
    if (rigs.length !== lastRigs.current.length || rigs.some((rig, index) => rig !== lastRigs.current[index])) {
      lastRigs.current = rigs
      currentGroups.clear()
      for (const rig of rigs) {
        for (const [key, meshes] of Object.entries(rig.meshes)) {
          const entries = currentGroups.get(key) ?? []
          for (const mesh of meshes) entries.push({ mesh, id: rig.id })
          currentGroups.set(key, entries)
        }
      }
      for (const [key, batch] of allBatches) {
        if (currentGroups.has(key)) continue
        batch.mesh.removeFromParent()
        batch.mesh.dispose()
        allBatches.delete(key)
      }
    }
    group.updateWorldMatrix(true, false)
    inverse.current.copy(group.matrixWorld).invert()
    for (const { model, anchor } of rigs) {
      // The source rig is detached, so the renderer never walks the same bones twice.
      anchor.updateWorldMatrix(true, false)
      model.updateMatrix()
      model.matrixWorld.multiplyMatrices(anchor.matrixWorld, model.matrix)
      for (const child of model.children) child.updateMatrixWorld(true)
    }
    for (const [key, entries] of currentGroups) {
      let batch = allBatches.get(key)
      if (!batch || batch.capacity < entries.length) {
        batch?.mesh.removeFromParent()
        batch?.mesh.dispose()
        const source = entries[0].mesh
        const capacity = 2 ** Math.ceil(Math.log2(entries.length))
        const mesh = new InstancedMesh(source.geometry, source.material, capacity)
        mesh.instanceMatrix.setUsage(DynamicDrawUsage)
        mesh.castShadow = source.castShadow
        mesh.receiveShadow = source.receiveShadow
        mesh.frustumCulled = false
        batch = { mesh, capacity, ids: [] }
        mesh.userData.entityIds = batch.ids
        allBatches.set(key, batch)
        group.add(mesh)
      }
      let count = 0
      for (const entry of entries) {
        if (!entry.mesh.visible) continue
        batch.mesh.setMatrixAt(count, matrix.current.multiplyMatrices(inverse.current, entry.mesh.matrixWorld))
        batch.ids[count] = entry.id
        count += 1
      }
      batch.ids.length = count
      batch.mesh.count = count
      batch.mesh.boundingSphere = null
      if (count > 0) batch.mesh.instanceMatrix.needsUpdate = true
    }
  }, -1)

  return <group ref={groupRef} onClick={onSelect ? event => {
    if (event.instanceId === undefined) return
    const id = (event.object.userData.entityIds as string[] | undefined)?.[event.instanceId]
    if (!id) return
    event.stopPropagation()
    onSelect(id)
  } : undefined} />
}

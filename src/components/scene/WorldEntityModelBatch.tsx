import { useFrame } from '@react-three/fiber'
import { useContext, useLayoutEffect, useRef } from 'react'
import { DynamicDrawUsage, Frustum, InstancedMesh, Matrix4, MeshStandardMaterial, PerspectiveCamera, Sphere, Vector3, type Group, type Material } from 'three'

import { updateWorldEntityRigJoints, updateWorldEntityRigRoot, type WorldEntityModelRegistry, type WorldEntityRig } from '../../lib/worldEntityRig'
import { getDistantWorldEntityVisual } from '../../lib/worldEntityVisual'
import { markInstanceRows, writeInstanceMatrixIfChanged } from '../../lib/worldInstanceUpload'
import { cloneMaterialWithLanternGlow, LanternGlow } from './useBrickLighting'

type BatchEntry = WorldEntityRig['parts'][string][number] & { rig: WorldEntityRig; distant: boolean }

type Batch = { mesh: InstancedMesh; capacity: number; ids: string[] }
// Keep an extra margin for camera smoothing and figures near the edges.
const paddedProjection = new Matrix4().makeScale(.92, .92, 1)

export function WorldEntityModelBatch({ registry, renderScale, cullOffscreen, selectedId, onSelect, onHover }: {
  registry: WorldEntityModelRegistry
  renderScale: number
  cullOffscreen: boolean
  selectedId?: string
  onSelect?: (id: string) => void
  onHover?: (id: string | undefined, leavingId?: string) => void
}) {
  const lanternRig = useContext(LanternGlow)
  const adaptiveDetail = renderScale < 1
  const groupRef = useRef<Group>(null)
  const batches = useRef(new Map<string, Batch>())
  const litMaterials = useRef(new Map<Material, Material>())
  const groups = useRef(new Map<string, BatchEntry[]>())
  const lastRigs = useRef<WorldEntityRig[]>([])
  const lastAdaptive = useRef(false)
  const inverse = useRef(new Matrix4())
  const matrix = useRef(new Matrix4())
  const batchToCamera = useRef(new Matrix4())
  const anchorPosition = useRef(new Vector3())
  const batchToClip = useRef(new Matrix4())
  const frustum = useRef(new Frustum())
  const actorBounds = useRef(new Sphere())

  useLayoutEffect(() => {
    const activeBatches = batches.current
    const activeGroups = groups.current
    const activeMaterials = litMaterials.current
    return () => {
      for (const { mesh } of activeBatches.values()) {
        mesh.removeFromParent()
        mesh.dispose()
      }
      for (const mat of activeMaterials.values()) mat.dispose()
      activeBatches.clear()
      activeGroups.clear()
      activeMaterials.clear()
      lastRigs.current = []
    }
  }, [lanternRig])

  // Pick the current frame's detail level after root motion and before limb animation.
  useFrame(({ camera, size }) => {
    const group = groupRef.current
    if (!group) return
    group.updateWorldMatrix(true, false)
    inverse.current.copy(group.matrixWorld).invert()
    if (adaptiveDetail || cullOffscreen) {
      camera.updateWorldMatrix(true, false)
      batchToCamera.current.multiplyMatrices(camera.matrixWorldInverse, group.matrixWorld)
    }
    if (cullOffscreen) {
      batchToClip.current.multiplyMatrices(camera.projectionMatrix, batchToCamera.current).premultiply(paddedProjection)
      frustum.current.setFromProjectionMatrix(batchToClip.current)
    }
    const halfPixelHeight = camera.projectionMatrix.elements[5] * size.height / 2
    const minimumDetailPixels = 38 / renderScale
    let distantUnits = 0
    let culledUnits = 0
    for (const rig of registry.values()) {
      updateWorldEntityRigRoot(rig, inverse.current, group)
      rig.offscreen = false
      if (cullOffscreen && rig.visual && rig.id !== selectedId) {
        actorBounds.current.center.set(0, rig.visual.height / 2, 0).applyMatrix4(rig.rootMatrix)
        actorBounds.current.radius = rig.visual.visibilityRadius
        rig.offscreen = !frustum.current.intersectsSphere(actorBounds.current)
      }
      if (rig.offscreen) {
        culledUnits += 1
        continue
      }
      let distant = false
      if (adaptiveDetail && rig.visual && rig.id !== selectedId) {
        const pos = anchorPosition.current.setFromMatrixPosition(rig.rootMatrix).applyMatrix4(batchToCamera.current)
        const height = halfPixelHeight * rig.visual.height
        const pixels = camera instanceof PerspectiveCamera ? height / Math.max(.01, -pos.z) : height
        distant = pixels < minimumDetailPixels + (rig.distant ? 7 : 0)
      }
      rig.distant = distant
      if (distant) distantUnits += 1
    }
    group.userData.distantUnits = distantUnits
    group.userData.culledUnits = culledUnits
  }, -2.5)

  useFrame(() => {
    const group = groupRef.current
    if (!group) return
    const allBatches = batches.current
    const currentGroups = groups.current
    const rigs = Array.from(registry.values())
    if (lastAdaptive.current !== adaptiveDetail || rigs.length !== lastRigs.current.length
      || rigs.some((rig, index) => rig !== lastRigs.current[index])) {
      lastRigs.current = rigs
      lastAdaptive.current = adaptiveDetail
      currentGroups.clear()
      for (const rig of rigs) {
        for (const [key, meshes] of Object.entries(rig.parts)) {
          const entries = currentGroups.get(key) ?? []
          for (const part of meshes) entries.push({ ...part, rig, distant: false })
          currentGroups.set(key, entries)
        }
        if (adaptiveDetail && rig.visual) {
          const mesh = getDistantWorldEntityVisual(rig.visual.role, rig.visual.faction, rig.visual.factionColor)
          const key = `distant:${mesh.geometry.id}`
          const entries = currentGroups.get(key) ?? []
          entries.push({ mesh, rig, parent: rig.rootMatrix, distant: true })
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
    for (const rig of rigs) updateWorldEntityRigJoints(rig)
    for (const [key, entries] of currentGroups) {
      let batch = allBatches.get(key)
      if (!batch || batch.capacity < entries.length) {
        batch?.mesh.removeFromParent()
        batch?.mesh.dispose()
        const source = entries[0].mesh
        const capacity = 2 ** Math.ceil(Math.log2(entries.length))
        const resolveBatchMaterial = (material: Material): Material => {
          if (!(material instanceof MeshStandardMaterial)) return material
          let lit = litMaterials.current.get(material)
          if (!lit) {
            lit = cloneMaterialWithLanternGlow(material, lanternRig, { emissiveLamps: false, isCharacter: true })
            litMaterials.current.set(material, lit)
          }
          return lit
        }
        const batchMaterial = Array.isArray(source.material)
          ? source.material.map(resolveBatchMaterial)
          : resolveBatchMaterial(source.material)
        const mesh = new InstancedMesh(source.geometry, batchMaterial, capacity)
        mesh.instanceMatrix.setUsage(DynamicDrawUsage)
        if (entries[0].distant) mesh.name = 'world-distant-unit-batch'
        mesh.castShadow = source.castShadow
        mesh.receiveShadow = source.receiveShadow
        mesh.frustumCulled = false
        batch = { mesh, capacity, ids: [] }
        mesh.userData.entityIds = batch.ids
        allBatches.set(key, batch)
        group.add(mesh)
      }
      let count = 0
      let firstChanged = Infinity
      let lastChanged = -1
      const { mesh } = batch
      for (const entry of entries) {
        if (entry.rig.offscreen || !entry.mesh.visible || entry.rig.distant !== entry.distant) continue
        const transform = entry.local ? matrix.current.multiplyMatrices(entry.parent, entry.local) : entry.parent
        if (writeInstanceMatrixIfChanged(mesh.instanceMatrix, count, transform.elements)) {
          firstChanged = Math.min(firstChanged, count)
          lastChanged = count
        }
        batch.ids[count] = entry.rig.id
        count += 1
      }
      batch.ids.length = count
      if (mesh.count !== count || firstChanged <= lastChanged) mesh.boundingSphere = null
      mesh.count = count
      mesh.visible = count > 0
      markInstanceRows(mesh.instanceMatrix, firstChanged, lastChanged)
    }
  }, -1)

  return (
    <group
      ref={groupRef}
      name="world-unit-model-batch"
      onClick={onSelect ? event => {
        if (event.instanceId === undefined) return
        const id = (event.object.userData.entityIds as string[] | undefined)?.[event.instanceId]
        if (!id) return
        event.stopPropagation()
        onSelect(id)
      } : undefined}
      onPointerMove={onHover ? event => {
        if (event.instanceId === undefined) return
        const id = (event.object.userData.entityIds as string[] | undefined)?.[event.instanceId]
        if (!id) return
        event.stopPropagation()
        onHover(id)
      } : undefined}
      onPointerOut={onHover ? event => {
        const leavingId = event.instanceId !== undefined
          ? (event.object.userData.entityIds as string[] | undefined)?.[event.instanceId]
          : undefined
        onHover(undefined, leavingId)
      } : undefined}
    />
  )
}

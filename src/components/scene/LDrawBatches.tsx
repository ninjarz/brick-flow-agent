import { LDrawInkBudget, type LDrawResidentInk, type LDrawLineCell } from '../../lib/ldrawLineCells'
import { useContext, useMemo, useEffect, useLayoutEffect } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Color } from 'three'
import { LineMaterial, LineSegments2, LineSegmentsGeometry } from 'three-stdlib'
import { createLDrawBatchMesh, type LDrawMeshBatch, type LDrawLineBatch } from '../../lib/ldrawSceneBatches'
import { createLDrawPrintBatchMesh, type LDrawPrintBatch } from '../../lib/ldrawPrintBatches'
import { attachCameraPeekToLineMaterial } from '../../lib/cameraPeekShader'
import { limitLDrawLineDrawRange } from '../../lib/ldrawLineDrawRange'
import { firstPersonHudStore } from '../../stores/firstPersonHudStore'
import { useBrickInteractionHandlers } from './useBrickInteractionHandlers'
import { BrickLighting, useLitBrickBatch } from './useBrickLighting'

const SCORCH_COLOR = new Color('#26211d')
const tempWearColor = new Color()

type BrickInteractionCallbacks = Parameters<typeof useBrickInteractionHandlers>[0]

export const LDrawBatch = ({ batch, mesh, selectedId, highlightedIdSet, placementActive, onSelect, onSelectConnected, onBeginDragSelected, onConfirmPlacement, onCancelPlacement }: {
  batch: LDrawMeshBatch
  mesh: ReturnType<typeof createLDrawBatchMesh>
  selectedId?: string
  highlightedIdSet: Set<string>
  placementActive: boolean
  onSelect: BrickInteractionCallbacks['onSelect']
  onSelectConnected?: BrickInteractionCallbacks['onSelectConnected']
  onBeginDragSelected?: BrickInteractionCallbacks['onBeginDragSelected']
  onConfirmPlacement?: () => void
  onCancelPlacement?: () => void
}) => {
  const invalidate = useThree(state => state.invalidate)
  useLitBrickBatch(mesh, batch.print)
  useLayoutEffect(() => {
    if (batch.print || batch.instances.length === 0) return
    const indexByBrickId = new Map<string, number>()
    for (let i = 0; i < batch.instances.length; i += 1) {
      indexByBrickId.set(batch.instances[i].brick.id, i)
    }
    const applyWear = (changedIds: Set<string> | null) => {
      let dirty = false
      if (changedIds === null) {
        for (let i = 0; i < batch.instances.length; i += 1) {
          const instance = batch.instances[i]
          const wear = firstPersonHudStore.getBrickWear(instance.brick.id)
          tempWearColor.set(instance.color)
          if (wear > 0.01) tempWearColor.lerp(SCORCH_COLOR, wear * 0.56)
          mesh.setColorAt(i, tempWearColor)
          dirty = true
        }
      } else {
        for (const id of changedIds) {
          const idx = indexByBrickId.get(id)
          if (idx === undefined) continue
          const instance = batch.instances[idx]
          const wear = firstPersonHudStore.getBrickWear(id)
          tempWearColor.set(instance.color)
          if (wear > 0.01) tempWearColor.lerp(SCORCH_COLOR, wear * 0.56)
          mesh.setColorAt(idx, tempWearColor)
          dirty = true
        }
      }
      if (dirty && mesh.instanceColor) {
        mesh.instanceColor.needsUpdate = true
        invalidate()
      }
    }
    // Apply any existing wear when a rebuilt batch mounts
    let hasInitialWear = false
    for (let i = 0; i < batch.instances.length; i += 1) {
      if (firstPersonHudStore.getBrickWear(batch.instances[i].brick.id) > 0.01) {
        hasInitialWear = true
        break
      }
    }
    if (hasInitialWear) applyWear(null)
    return firstPersonHudStore.subscribeBrickWear(applyWear)
  }, [batch, invalidate, mesh])
  const handlers = useBrickInteractionHandlers({
    resolveBrickId: event => batch.instances[event.instanceId ?? -1]?.brick.id,
    canBeginDrag: id => id === selectedId || highlightedIdSet.has(id),
    placementActive, onSelect, onSelectConnected, onBeginDragSelected, onConfirmPlacement, onCancelPlacement,
  })
  return <primitive object={mesh} {...handlers} />
}

export const LDrawPrints = ({ batch, mesh, selectedId, highlightedIdSet, placementActive, onSelect, onSelectConnected, onBeginDragSelected, onConfirmPlacement, onCancelPlacement }: {
  batch: LDrawPrintBatch
  mesh: ReturnType<typeof createLDrawPrintBatchMesh>
  selectedId?: string
  highlightedIdSet: Set<string>
  placementActive: boolean
  onSelect: BrickInteractionCallbacks['onSelect']
  onSelectConnected?: BrickInteractionCallbacks['onSelectConnected']
  onBeginDragSelected?: BrickInteractionCallbacks['onBeginDragSelected']
  onConfirmPlacement?: () => void
  onCancelPlacement?: () => void
}) => {
  const handlers = useBrickInteractionHandlers({
    resolveBrickId: event => batch.brickIds[batch.triangleBrickIndices[event.faceIndex ?? -1]],
    canBeginDrag: id => id === selectedId || highlightedIdSet.has(id),
    placementActive, onSelect, onSelectConnected, onBeginDragSelected, onConfirmPlacement, onCancelPlacement,
  })
  return <primitive object={mesh} {...handlers} />
}

export const LDrawBatchLines = ({ batch, geometry, compactDistantInk = false }: {
  batch: LDrawLineBatch; geometry: LineSegmentsGeometry; compactDistantInk?: boolean
}) => {
  const size = useThree(state => state.size)
  const modelInk = useContext(BrickLighting)?.softModelShadows && batch.key.startsWith('body:')
  const line = useMemo(() => {
    // Keep mould edges legible without an inky black seam.
    // Keep selection and support overlays in their original warning colors.
    const rawMaterial = new LineMaterial({
      color: modelInk ? 0x404b58 : new Color(batch.color).getHex(),
      linewidth: 1,
      toneMapped: !modelInk,
    })
    const isSelectionOutline = batch.key.startsWith('highlight:') || batch.key.startsWith('floating:')
    const material = isSelectionOutline ? rawMaterial : attachCameraPeekToLineMaterial(rawMaterial)
    const object = new LineSegments2(geometry, material)
    if (batch.transform) {
      object.matrix.copy(batch.transform)
      object.matrixAutoUpdate = false
      object.matrixWorldNeedsUpdate = true
    }
    if (batch.key.startsWith('body:') && !batch.rigid && !batch.transform) {
      limitLDrawLineDrawRange(object, compactDistantInk)
    }
    object.raycast = () => undefined
    return object
  }, [batch, compactDistantInk, geometry, modelInk])
  useLayoutEffect(() => { line.material.resolution.set(size.width, size.height) }, [line, size.width, size.height])
  useEffect(() => () => { line.material.dispose() }, [line])
  return <primitive object={line} />
}

export const LDrawCellLines = ({ cells, resources, simplifyDistantInk = false }: {
  simplifyDistantInk?: boolean
  cells: LDrawLineCell[]
  resources: Map<LDrawLineCell, LDrawResidentInk>
}) => {
  const size = useThree(state => state.size)
  const invalidate = useThree(state => state.invalidate)
  const modelInk = useContext(BrickLighting)?.softModelShadows
  const capabilities = useThree(state => state.gl.capabilities)
  const budget = useMemo(() => new LDrawInkBudget(invalidate), [invalidate])
  useFrame(() => budget.beginFrame())
  useLayoutEffect(() => {
    const cullUltraFar = simplifyDistantInk && cells.length >= 24
    for (const cell of cells) {
      const ink = resources.get(cell)!
      ink.enableIndexedInk(capabilities)
      ink.budget = budget
      ink.simplifyDistantInk = simplifyDistantInk
      ink.cullUltraFarInk = cullUltraFar
      ink.setResidencyViewport(size.width, size.height)
      const { material } = ink
      material.resolution.set(size.width, size.height)
      material.color.set(modelInk ? 0x404b58 : cell.group.color)
      if (material.toneMapped !== !modelInk) {
        material.toneMapped = !modelInk
        material.needsUpdate = true
      }
    }
  }, [cells, resources, capabilities, budget, size.width, size.height, modelInk, simplifyDistantInk])
  return <>{cells.map(cell => <primitive key={cell.key} object={resources.get(cell)!} />)}</>
}

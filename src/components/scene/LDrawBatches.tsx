import { useMemo, useEffect, useLayoutEffect } from 'react'
import { useThree } from '@react-three/fiber'
import { Color } from 'three'
import { LineMaterial, LineSegments2, LineSegmentsGeometry } from 'three-stdlib'
import { createLDrawBatchMesh, type LDrawMeshBatch, type LDrawLineBatch } from '../../lib/ldrawSceneBatches'
import { createLDrawPrintBatchMesh, type LDrawPrintBatch } from '../../lib/ldrawPrintBatches'
import { attachCameraPeekToLineMaterial } from '../../lib/cameraPeekShader'
import { useBrickInteractionHandlers } from './useBrickInteractionHandlers'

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

export const LDrawBatchLines = ({ batch, geometry }: { batch: LDrawLineBatch; geometry: LineSegmentsGeometry }) => {
  const size = useThree(state => state.size)
  const line = useMemo(() => {
    const rawMaterial = new LineMaterial({ color: new Color(batch.color).getHex(), linewidth: 1 })
    const isSelectionOutline = batch.key.startsWith('highlight:') || batch.key.startsWith('floating:')
    const material = isSelectionOutline ? rawMaterial : attachCameraPeekToLineMaterial(rawMaterial)
    const object = new LineSegments2(geometry, material)
    if (batch.transform) {
      object.matrix.copy(batch.transform)
      object.matrixAutoUpdate = false
      object.matrixWorldNeedsUpdate = true
    }
    object.raycast = () => undefined
    return object
  }, [batch, geometry])
  useLayoutEffect(() => { line.material.resolution.set(size.width, size.height) }, [line, size.width, size.height])
  useEffect(() => () => { line.material.dispose() }, [line])
  return <primitive object={line} />
}

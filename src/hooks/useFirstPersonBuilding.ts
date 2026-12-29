import { useCallback, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import { brickById } from '../data/basicBricks'
import { getBrickWorldFrame, normalizeYStud } from '../lib/brickUnits'
import {
  createSingleBrickSteps,
  hasBrickCollision,
  isBrickAboveGround,
  makeBrick,
  snapBrickToPlan,
} from '../lib/planUtils'
import type { PlanSpatialState } from '../lib/planSpatialState'
import { playBrickPlaceSound, playBrickRotateSound } from '../lib/soundEffects'
import { applyVoxelPlacementSurface, synchronizeVoxelBlockStates, type VoxelPlacementSurface } from '../lib/voxelBlockState'
import type { FirstPersonHotbarSlot } from '../components/FirstPersonHudOverlay'
import type { BuildPlan, PlacedBrick } from '../types/bricks'

type StationarySpatialData = {
  stationaryBricks: PlacedBrick[]
  spatialState: PlanSpatialState
}

type DropBrickGroupAtPoint = (
  sourceBricks: PlacedBrick[],
  anchorId: string,
  point: { x: number; z: number; surfaceY?: number },
  stationaryData: StationarySpatialData,
) => PlacedBrick[] | undefined

export function useFirstPersonBuilding({
  activeControlledWorldEntityId,
  firstPersonWatching,
  firstPersonMode,
  thirdPersonHotbar,
  thirdPersonHotbarIndex,
  planBricks,
  planRef,
  setPlan,
  getStationarySpatialState,
  dropBrickGroupAtPoint,
}: {
  activeControlledWorldEntityId: string
  firstPersonWatching: boolean
  firstPersonMode: 'combat' | 'build'
  thirdPersonHotbar: FirstPersonHotbarSlot[]
  thirdPersonHotbarIndex: number
  planBricks: PlacedBrick[]
  planRef: MutableRefObject<BuildPlan>
  setPlan: Dispatch<SetStateAction<BuildPlan>>
  getStationarySpatialState: (bricks: PlacedBrick[], excludedIds: Set<string>) => StationarySpatialData
  dropBrickGroupAtPoint: DropBrickGroupAtPoint
}) {
  const [firstPersonPreviewSurface, setFirstPersonPreviewSurface] = useState<VoxelPlacementSurface | undefined>()
  const [firstPersonBrickRotation, setFirstPersonBrickRotation] = useState<0 | 1 | 2 | 3>(0)

  const activeHotbarSlot = !firstPersonWatching && firstPersonMode === 'build' && thirdPersonHotbar.length > 0
    ? thirdPersonHotbar[Math.min(thirdPersonHotbarIndex, thirdPersonHotbar.length - 1)]
    : undefined

  const firstPersonHeldBrick = useMemo<PlacedBrick | undefined>(() => {
    if (!activeControlledWorldEntityId || !activeHotbarSlot) return undefined
    const base = makeBrick(activeHotbarSlot.brickId, activeHotbarSlot.color, 0, 0, 0, firstPersonBrickRotation)
    return synchronizeVoxelBlockStates([base])[0]
  }, [activeControlledWorldEntityId, activeHotbarSlot, firstPersonBrickRotation])

  const firstPersonPreviewBricks = useMemo<PlacedBrick[]>(() => {
    if (!activeControlledWorldEntityId || !firstPersonHeldBrick || !firstPersonPreviewSurface) return []
    const stationaryData = getStationarySpatialState(planBricks, new Set())
    const surfaceY = normalizeYStud(firstPersonPreviewSurface.normalY < -0.5 ? 0 : firstPersonPreviewSurface.y)
    const def = brickById.get(firstPersonHeldBrick.brickId)

    // For LEGO bricks aimed at an existing structure, try exact connector/stud snapping
    // directly at the unrounded raycast hit point first so angled & off-grid studs align flush.
    if (def?.pack === 'lego' && firstPersonPreviewSurface.y > 0.02) {
      const heldFrame = getBrickWorldFrame(def, firstPersonHeldBrick.pose)
      for (const yOffset of [0, -0.12]) {
        const rawCandidate: PlacedBrick = {
          ...firstPersonHeldBrick,
          pose: {
            ...firstPersonHeldBrick.pose,
            xStud: firstPersonPreviewSurface.x - heldFrame.x,
            yStud: Math.max(0, firstPersonPreviewSurface.y + yOffset),
            zStud: firstPersonPreviewSurface.z - heldFrame.z,
          },
        }
        const snapped = snapBrickToPlan(rawCandidate, stationaryData.stationaryBricks, {
          spatialState: stationaryData.spatialState,
        })
        if (
          snapped !== rawCandidate
          && isBrickAboveGround(snapped)
          && !hasBrickCollision(snapped, stationaryData.stationaryBricks, stationaryData.spatialState.collisionIndex)
        ) {
          return [snapped]
        }
      }
    }

    const dropPoint = def?.pack === 'lego'
      ? { x: firstPersonPreviewSurface.x, z: firstPersonPreviewSurface.z, surfaceY }
      : { x: firstPersonPreviewSurface.x, z: firstPersonPreviewSurface.z }
    const dropped = dropBrickGroupAtPoint([firstPersonHeldBrick], firstPersonHeldBrick.id, dropPoint, stationaryData)
    if (!dropped || dropped.length === 0) return []
    if (def?.pack === 'lego' && dropped.length === 1) {
      const snappedDropped = snapBrickToPlan(dropped[0], stationaryData.stationaryBricks, {
        spatialState: stationaryData.spatialState,
      })
      if (
        snappedDropped !== dropped[0]
        && isBrickAboveGround(snappedDropped)
        && !hasBrickCollision(snappedDropped, stationaryData.stationaryBricks, stationaryData.spatialState.collisionIndex)
      ) {
        return [snappedDropped]
      }
    }
    const adjusted = applyVoxelPlacementSurface(dropped, firstPersonPreviewSurface)
    const previewIdSet = new Set(adjusted.map((brick) => brick.id))
    const contextual = synchronizeVoxelBlockStates([
      ...stationaryData.stationaryBricks,
      ...adjusted,
    ]).filter((brick) => previewIdSet.has(brick.id))
    return contextual.length === adjusted.length ? contextual : adjusted
  }, [activeControlledWorldEntityId, dropBrickGroupAtPoint, firstPersonHeldBrick, firstPersonPreviewSurface, getStationarySpatialState, planBricks])

  const firstPersonPreviewBricksRef = useRef<PlacedBrick[]>([])
  firstPersonPreviewBricksRef.current = firstPersonPreviewBricks

  const handleFirstPersonPlacePreviewBrick = useCallback(() => {
    const preview = firstPersonPreviewBricksRef.current[0]
    if (!preview) return
    const placed: PlacedBrick = {
      ...preview,
      id: makeBrick(preview.brickId, preview.color, 0, 0, 0).id,
    }
    setPlan((current) => ({
      ...current,
      bricks: [...current.bricks, placed],
      steps: [
        ...current.steps,
        ...createSingleBrickSteps([placed]),
      ],
    }))
    const placedDef = brickById.get(placed.brickId)
    playBrickPlaceSound(placedDef ? placedDef.footprint.widthStuds * placedDef.footprint.depthStuds : 4)
  }, [setPlan])

  const handleFirstPersonRotateHeldBrick = useCallback(() => {
    setFirstPersonBrickRotation((current) => ((current + 1) % 4) as 0 | 1 | 2 | 3)
    playBrickRotateSound()
  }, [])

  const handleThirdPersonPlaceBrickAt = useCallback((point: { x: number; y: number; z: number }) => {
    const slot = activeHotbarSlot
    if (!slot) return
    const nextBrick = synchronizeVoxelBlockStates([
      makeBrick(slot.brickId, slot.color, 0, 0, 0, firstPersonBrickRotation),
    ])[0]
    const stationaryData = getStationarySpatialState(planRef.current.bricks, new Set())
    const dropped = dropBrickGroupAtPoint(
      [nextBrick],
      nextBrick.id,
      { x: point.x, z: point.z, surfaceY: normalizeYStud(point.y) },
      stationaryData,
    )
    if (!dropped || dropped.length === 0) return
    const placed = dropped[0]
    setPlan((current) => ({
      ...current,
      bricks: [...current.bricks, placed],
      steps: [
        ...current.steps,
        ...createSingleBrickSteps([placed]),
      ],
    }))
    const placedDef = brickById.get(placed.brickId)
    playBrickPlaceSound(placedDef ? placedDef.footprint.widthStuds * placedDef.footprint.depthStuds : 4)
  }, [activeHotbarSlot, dropBrickGroupAtPoint, firstPersonBrickRotation, getStationarySpatialState, planRef, setPlan])

  return {
    firstPersonPreviewSurface,
    setFirstPersonPreviewSurface,
    firstPersonBrickRotation,
    firstPersonHeldBrick,
    firstPersonPreviewBricks,
    handleFirstPersonPlacePreviewBrick,
    handleFirstPersonRotateHeldBrick,
    handleThirdPersonPlaceBrickAt,
  }
}

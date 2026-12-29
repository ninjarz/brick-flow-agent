import { useRef } from 'react'
import { Plane, Vector2, Vector3, type Camera, type Mesh, type Object3D, type Raycaster, type Scene } from 'three'
import { brickById } from '../../data/basicBricks'
import { computeBreakHighlightBox } from '../../lib/firstPersonAimPreview'
import { playBrickBreakSound, playTacticalPingSound } from '../../lib/soundEffects'
import type { VoxelPlacementSurface } from '../../lib/voxelBlockState'
import { findNearestWorldImpactBrick } from '../../lib/worldDestruction'
import { firstPersonHudStore } from '../../stores/firstPersonHudStore'
import type { BrickColor, PlacedBrick } from '../../types/bricks'

const BUILD_REACH_STUDS = 14
const CENTER_NDC = new Vector2(0, 0)
const GROUND_PLANE = new Plane(new Vector3(0, 1, 0), 0)

export type BuildModeFrameInput = {
  isWeaponMode: boolean
  perfNow: number
  camera: Camera
  scene: Scene
  raycaster: Raycaster
  forwardVec: Vector3
  tempHitNormal: Vector3
  tempGroundPoint: Vector3
  syncedNext: { x: number; y: number; z: number }
  bricks: PlacedBrick[]
  shouldIgnoreRaycastObject: (object: Object3D) => boolean
  invalidate: () => void
  triggerHandSwing: () => void
  onPreviewSurfaceChange?: (surface: VoxelPlacementSurface | undefined) => void
  onPlacePreviewBrick?: () => void
  onPlaceBrickAt?: (point: { x: number; y: number; z: number }) => void
  onDestroyBricks?: (brickIds: Set<string>) => void
  onPickBrick?: (brickId: string, color: BrickColor) => void
}

export function useFirstPersonBuildMode() {
  const lastPreviewKeyRef = useRef('')
  const placeRequestedRef = useRef(false)
  const buildLeftDownRef = useRef(false)
  const buildLeftDownAtRef = useRef(0)
  const pickBrickRequestedRef = useRef(false)
  const breakHighlightRef = useRef<Mesh>(null)
  const buildBreakStateRef = useRef<{ brickId?: string; startedAt: number; triggered: boolean; lastSwingAt: number }>({
    startedAt: 0,
    triggered: false,
    lastSwingAt: 0,
  })

  const beginLeftPress = () => {
    buildLeftDownRef.current = true
    buildLeftDownAtRef.current = performance.now()
    buildBreakStateRef.current = { brickId: undefined, startedAt: 0, triggered: false, lastSwingAt: 0 }
  }

  const endLeftPress = (isWeaponMode: boolean, triggerHandSwing: () => void, invalidate: () => void) => {
    if (!buildLeftDownRef.current) return
    buildLeftDownRef.current = false
    firstPersonHudStore.setBrickBreakProgress(0)
    if (!isWeaponMode && !buildBreakStateRef.current.triggered) {
      placeRequestedRef.current = true
      triggerHandSwing()
      invalidate()
    }
    buildBreakStateRef.current = { brickId: undefined, startedAt: 0, triggered: false, lastSwingAt: 0 }
  }

  const cancelBuildState = () => {
    buildLeftDownRef.current = false
    placeRequestedRef.current = false
    pickBrickRequestedRef.current = false
    buildBreakStateRef.current = { brickId: undefined, startedAt: 0, triggered: false, lastSwingAt: 0 }
    firstPersonHudStore.setBrickBreakProgress(0)
  }

  const requestPickBrick = (invalidate: () => void) => {
    pickBrickRequestedRef.current = true
    invalidate()
  }

  const stepBuildModeFrame = (input: BuildModeFrameInput) => {
    const {
      isWeaponMode,
      perfNow,
      camera,
      scene,
      raycaster,
      forwardVec,
      tempHitNormal,
      tempGroundPoint,
      syncedNext,
      bricks,
      shouldIgnoreRaycastObject,
      invalidate,
      triggerHandSwing,
      onPreviewSurfaceChange,
      onPlacePreviewBrick,
      onPlaceBrickAt,
      onDestroyBricks,
      onPickBrick,
    } = input

    let previewSurface: VoxelPlacementSurface | undefined
    let buildTargetHitPoint: { x: number; y: number; z: number } | undefined
    if (!isWeaponMode) {
      raycaster.setFromCamera(CENTER_NDC, camera)
      const hits = raycaster.intersectObjects(scene.children, true).filter(
        (hit) => hit.distance <= BUILD_REACH_STUDS && !shouldIgnoreRaycastObject(hit.object),
      )
      const hit = hits[0]
      if (hit) {
        buildTargetHitPoint = { x: hit.point.x, y: hit.point.y, z: hit.point.z }
        if (hit.face) {
          tempHitNormal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld).normalize()
        } else {
          tempHitNormal.set(0, 1, 0)
        }
        const isSideHit = Math.abs(tempHitNormal.y) < 0.5
        previewSurface = {
          x: hit.point.x + (isSideHit ? tempHitNormal.x * 0.42 : 0),
          y: Math.max(0, hit.point.y + (tempHitNormal.y < -0.5 ? -0.4 : 0)),
          z: hit.point.z + (isSideHit ? tempHitNormal.z * 0.42 : 0),
          normalX: tempHitNormal.x,
          normalY: tempHitNormal.y,
          normalZ: tempHitNormal.z,
          viewDirectionX: forwardVec.x,
          viewDirectionZ: forwardVec.z,
        }
      } else if (raycaster.ray.intersectPlane(GROUND_PLANE, tempGroundPoint)) {
        const groundDist = Math.hypot(tempGroundPoint.x - syncedNext.x, tempGroundPoint.z - syncedNext.z)
        if (groundDist <= BUILD_REACH_STUDS && groundDist >= 0.8) {
          previewSurface = {
            x: tempGroundPoint.x,
            y: 0,
            z: tempGroundPoint.z,
            normalX: 0,
            normalY: 1,
            normalZ: 0,
            viewDirectionX: forwardVec.x,
            viewDirectionZ: forwardVec.z,
          }
        }
      }
    }

    if (pickBrickRequestedRef.current) {
      pickBrickRequestedRef.current = false
      if (!isWeaponMode && buildTargetHitPoint) {
        const picked = findNearestWorldImpactBrick(bricks, buildTargetHitPoint, 0.75)
        if (picked) {
          onPickBrick?.(picked.brickId, picked.color)
          playTacticalPingSound(false)
        }
      }
    }

    let breakingBrick: PlacedBrick | undefined
    let breakingProgress = 0
    if (!isWeaponMode && buildLeftDownRef.current) {
      invalidate()
      const heldMs = perfNow - buildLeftDownAtRef.current
      const targetBrick = buildTargetHitPoint
        ? findNearestWorldImpactBrick(bricks, buildTargetHitPoint, 0.75)
        : undefined
      if (targetBrick && heldMs >= 160) {
        const breakState = buildBreakStateRef.current
        if (breakState.brickId !== targetBrick.id) {
          breakState.brickId = targetBrick.id
          breakState.startedAt = perfNow
          breakState.triggered = true
          breakState.lastSwingAt = perfNow
          triggerHandSwing()
        }
        const progress = Math.min(1, (perfNow - breakState.startedAt) / 480)
        if (perfNow - breakState.lastSwingAt >= 190) {
          breakState.lastSwingAt = perfNow
          triggerHandSwing()
        }
        if (progress >= 1) {
          const destroyedIds = new Set([targetBrick.id])
          onDestroyBricks?.(destroyedIds)
          firstPersonHudStore.emitDebrisBurst({
            bricks,
            destroyedIds,
            impact: buildTargetHitPoint!,
            maxDebris: 18,
          })
          playBrickBreakSound()
          firstPersonHudStore.triggerHitmarker(false)
          firstPersonHudStore.setBrickBreakProgress(0)
          breakState.brickId = undefined
          breakState.startedAt = perfNow
          breakState.triggered = true
        } else {
          breakingBrick = targetBrick
          breakingProgress = progress
          firstPersonHudStore.setBrickBreakProgress(progress)
        }
      } else {
        buildBreakStateRef.current.brickId = undefined
        firstPersonHudStore.setBrickBreakProgress(0)
      }
    } else if (isWeaponMode && buildLeftDownRef.current) {
      buildLeftDownRef.current = false
      buildBreakStateRef.current = { brickId: undefined, startedAt: 0, triggered: false, lastSwingAt: 0 }
      firstPersonHudStore.setBrickBreakProgress(0)
    }

    if (breakHighlightRef.current) {
      if (breakingBrick && breakingProgress > 0) {
        const box = computeBreakHighlightBox(breakingBrick, brickById.get(breakingBrick.brickId)?.footprint, breakingProgress, perfNow)
        breakHighlightRef.current.visible = true
        breakHighlightRef.current.position.set(box.x, box.y, box.z)
        breakHighlightRef.current.scale.set(box.sx, box.sy, box.sz)
      } else {
        breakHighlightRef.current.visible = false
      }
    }

    const previewKey = previewSurface
      ? `${Math.round(previewSurface.x * 4)}:${Math.round(previewSurface.y * 5)}:${Math.round(previewSurface.z * 4)}:${Math.round(previewSurface.normalX)}:${Math.round(previewSurface.normalY)}:${Math.round(previewSurface.normalZ)}`
      : ''
    if (previewKey !== lastPreviewKeyRef.current) {
      lastPreviewKeyRef.current = previewKey
      onPreviewSurfaceChange?.(previewSurface)
    }

    if (placeRequestedRef.current) {
      placeRequestedRef.current = false
      if (onPlacePreviewBrick) {
        onPlacePreviewBrick()
      } else if (previewSurface) {
        onPlaceBrickAt?.({ x: previewSurface.x, y: previewSurface.y, z: previewSurface.z })
      }
    }
  }

  return {
    lastPreviewKeyRef,
    placeRequestedRef,
    breakHighlightRef,
    beginLeftPress,
    endLeftPress,
    cancelBuildState,
    requestPickBrick,
    stepBuildModeFrame,
  }
}

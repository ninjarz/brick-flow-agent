import { useCallback, useEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import { pruneBrickStructures } from '../lib/brickStructures'
import { applyWeakStructuralDamage, resolveStructuralHitDestruction } from '../lib/worldDestruction'
import { firstPersonHudStore } from '../stores/firstPersonHudStore'
import type { BuildPlan, PlacedBrick } from '../types/bricks'
import type { WorldProjectileKind, WorldState } from '../types/world'

type UseWorldDestructionParams = {
  planRef: MutableRefObject<BuildPlan>
  setPlan: Dispatch<SetStateAction<BuildPlan>>
  world: WorldState
  gravityCollapseEnabled: boolean
  isPlacing: boolean
}

export const useWorldDestruction = ({
  planRef,
  setPlan,
  world,
  gravityCollapseEnabled,
  isPlacing,
}: UseWorldDestructionParams) => {
  const destroyedBricksHistoryRef = useRef<PlacedBrick[][]>([])
  const processedDestructionEventIdsRef = useRef(new Set<string>())
  const weakDamageRef = useRef(new WeakMap<PlacedBrick, number>())

  const destroyBricks = useCallback((destroyedIds: Set<string>) => {
    if (destroyedIds.size === 0) return
    const removed = planRef.current.bricks.filter((brick) => destroyedIds.has(brick.id))
    if (removed.length > 0) {
      destroyedBricksHistoryRef.current = [...destroyedBricksHistoryRef.current.slice(-11), removed]
    }
    setPlan((current) => {
      const remaining = current.bricks.filter((brick) => !destroyedIds.has(brick.id))
      if (remaining.length === current.bricks.length) return current
      const remainingIds = new Set(remaining.map((brick) => brick.id))
      return pruneBrickStructures({
        ...current,
        bricks: remaining,
        steps: current.steps
          .map((step) => ({ ...step, brickIds: step.brickIds.filter((id) => remainingIds.has(id)) }))
          .filter((step) => step.brickIds.length > 0),
      })
    })
  }, [planRef, setPlan])

  const repairLastDestroyedBatch = useCallback(() => {
    const lastBatch = destroyedBricksHistoryRef.current.pop()
    if (!lastBatch || lastBatch.length === 0) return false
    setPlan((current) => {
      const existingIds = new Set(current.bricks.map((b) => b.id))
      const toRestore = lastBatch.filter((b) => !existingIds.has(b.id))
      if (toRestore.length === 0) return current
      return {
        ...current,
        bricks: [...current.bricks, ...toRestore],
      }
    })
    return true
  }, [setPlan])

  const clearDestructionHistory = useCallback(() => {
    destroyedBricksHistoryRef.current = []
    processedDestructionEventIdsRef.current.clear()
    weakDamageRef.current = new WeakMap()
  }, [])

  const hitWeakBrick = useCallback((brickId: string, impact: { x: number; y: number; z: number }, amount: number, projectile?: WorldProjectileKind) => {
    const brick = planRef.current.bricks.find(item => item.id === brickId)
    if (!brick || !applyWeakStructuralDamage(weakDamageRef.current, brick, amount, projectile)) return
    const destroyedIds = new Set([brickId])
    firstPersonHudStore.emitDebrisBurst({ bricks: [brick], destroyedIds, impact, maxDebris: 6 })
    destroyBricks(destroyedIds)
    firstPersonHudStore.triggerHitmarker(false)
  }, [destroyBricks, planRef])

  // Authoritative structural destruction from simulation events (decoupled from 3D VFX rendering)
  useEffect(() => {
    if (world.paused || world.events.length === 0) return
    const { destroyedIds, bursts } = resolveStructuralHitDestruction(
      planRef.current.bricks,
      planRef.current.structures ?? [],
      world.events,
      processedDestructionEventIdsRef.current,
      world.elapsedSeconds,
      weakDamageRef.current,
    )
    if (processedDestructionEventIdsRef.current.size > 600) {
      const recentEventIds = new Set(world.events.map((ev) => ev.id))
      for (const id of processedDestructionEventIdsRef.current) {
        if (!recentEventIds.has(id)) processedDestructionEventIdsRef.current.delete(id)
      }
    }
    if (destroyedIds.size === 0) return
    for (const burst of bursts) firstPersonHudStore.emitDebrisBurst(burst)
    destroyBricks(destroyedIds)
  }, [destroyBricks, planRef, world.elapsedSeconds, world.events, world.paused])

  // Single-source-of-truth gravity collapse: directly consumes BrickScene's computed red-wireframe unsupported bricks
  const handleUnsupportedBricksDetected = useCallback((unsupportedIds: string[]) => {
    if (!gravityCollapseEnabled || world.paused || isPlacing || world.entities.length === 0) return
    if (unsupportedIds.length === 0) return
    const idSet = new Set(unsupportedIds)
    const unsupported = planRef.current.bricks.filter((brick) => idSet.has(brick.id))
    if (unsupported.length === 0) return
    const first = unsupported[0]
    firstPersonHudStore.emitDebrisBurst({
      bricks: unsupported,
      destroyedIds: idSet,
      impact: { x: first.pose.xStud, y: Math.max(0.5, first.pose.yStud - 0.5), z: first.pose.zStud },
      maxDebris: 24,
      collapse: true,
    })
    destroyBricks(idSet)
  }, [destroyBricks, gravityCollapseEnabled, isPlacing, planRef, world.entities.length, world.paused])

  return {
    destroyBricks,
    repairLastDestroyedBatch,
    clearDestructionHistory,
    hitWeakBrick,
    handleUnsupportedBricksDetected,
  }
}

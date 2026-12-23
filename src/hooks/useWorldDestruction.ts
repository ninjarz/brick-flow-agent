import { useCallback, useEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import { MAX_STORY_COLLAPSE_PIECES } from '../lib/catapultBallistics'
import { createStoryCollapsePlayback } from '../lib/storyCollapsePlayback'
import { pruneBrickStructures } from '../lib/brickStructures'
import { applyWeakStructuralDamage, resolveStructuralHitDestruction, WEAK_BRICK_BREAK_DAMAGE } from '../lib/worldDestruction'
import { firstPersonHudStore } from '../stores/firstPersonHudStore'
import type { BuildPlan, PlacedBrick } from '../types/bricks'
import type { WorldProjectileKind, WorldState } from '../types/world'

type UseWorldDestructionParams = {
  planRef: MutableRefObject<BuildPlan>
  setPlan: Dispatch<SetStateAction<BuildPlan>>
  applyBattleDamage: (update: (current: BuildPlan) => BuildPlan) => void
  world: WorldState
  gravityCollapseEnabled: boolean
  isPlacing: boolean
}

export const useWorldDestruction = ({
  planRef,
  setPlan,
  applyBattleDamage,
  world,
  gravityCollapseEnabled,
  isPlacing,
}: UseWorldDestructionParams) => {
  const destroyedBricksHistoryRef = useRef<PlacedBrick[][]>([])
  const processedDestructionEventIdsRef = useRef(new Set<string>())
  const collapsePlayback = useRef(createStoryCollapsePlayback())
  const weakDamageRef = useRef(new WeakMap<PlacedBrick, number>())

  const destroyBricks = useCallback((destroyedIds: Set<string>, automated = false) => {
    if (destroyedIds.size === 0) return
    const removed = planRef.current.bricks.filter((brick) => destroyedIds.has(brick.id))
    if (removed.length > 0) {
      destroyedBricksHistoryRef.current = [...destroyedBricksHistoryRef.current.slice(-11), removed]
    }
    const update = automated ? applyBattleDamage : setPlan
    update((current) => {
      const remaining = current.bricks.filter((brick) => !destroyedIds.has(brick.id))
      if (remaining.length === current.bricks.length) return current
      const remainingIds = new Set(remaining.map((brick) => brick.id))
      const steps: BuildPlan['steps'] = []
      for (const step of current.steps) {
        if (step.brickIds.length === 0) continue
        if (step.brickIds.every(id => remainingIds.has(id))) {
          steps.push(step)
          continue
        }
        const brickIds = step.brickIds.filter(id => remainingIds.has(id))
        if (brickIds.length) steps.push({ ...step, brickIds })
      }
      return pruneBrickStructures({
        ...current,
        bricks: remaining,
        steps,
      })
    })
  }, [applyBattleDamage, planRef, setPlan])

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
    collapsePlayback.current.reset()
    destroyedBricksHistoryRef.current = []
    processedDestructionEventIdsRef.current.clear()
    weakDamageRef.current = new WeakMap()
    firstPersonHudStore.clearBrickWear()
  }, [])

  const hitWeakBrick = useCallback((brickId: string, impact: { x: number; y: number; z: number }, amount: number, projectile?: WorldProjectileKind) => {
    const brick = planRef.current.bricks.find(item => item.id === brickId)
    if (!brick) return
    if (!applyWeakStructuralDamage(weakDamageRef.current, brick, amount, projectile)) {
      const currentDamage = weakDamageRef.current.get(brick) ?? 0
      if (currentDamage > 0) {
        firstPersonHudStore.setBrickWearBatch([{ id: brickId, wear: Math.min(0.95, currentDamage / WEAK_BRICK_BREAK_DAMAGE) }])
      }
      return
    }
    const destroyedIds = new Set([brickId])
    firstPersonHudStore.emitDebrisBurst({ bricks: [brick], destroyedIds, impact, maxDebris: 6 })
    destroyBricks(destroyedIds)
    firstPersonHudStore.triggerHitmarker(false)
  }, [destroyBricks, planRef])

  // The graph emits these only on visible -> hidden. The same debris renderer
  // as gravity collapse animates the originals without removing authored bricks.
  useEffect(() => {
    collapsePlayback.current.consume(world.structureCollapseCues, id => {
      const group = planRef.current.structures?.find(group => group.id === id)
      if (!group) return
      const destroyedIds = new Set(group.brickIds)
      const bricks = planRef.current.bricks.filter(brick => destroyedIds.has(brick.id))
      if (!bricks.length) return
      const impact = bricks.reduce((p, b) => ({
        x: p.x + b.pose.xStud / bricks.length,
        y: Math.min(p.y, b.pose.yStud),
        z: p.z + b.pose.zStud / bricks.length,
      }), { x: 0, y: Infinity, z: 0 })
      firstPersonHudStore.emitDebrisBurst({ bricks, destroyedIds, impact, collapse: true, maxDebris: MAX_STORY_COLLAPSE_PIECES })
    })
  }, [planRef, world.structureCollapseCues])

  // Authoritative structural destruction from simulation events (decoupled from 3D VFX rendering)
  useEffect(() => {
    if (world.paused || world.events.length === 0) return
    const { destroyedIds, bursts, damagedWear } = resolveStructuralHitDestruction(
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
    if (damagedWear.length > 0) {
      firstPersonHudStore.setBrickWearBatch(damagedWear)
    }
    if (destroyedIds.size === 0) return
    for (const burst of bursts) firstPersonHudStore.emitDebrisBurst(burst)
    destroyBricks(destroyedIds, true)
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
    destroyBricks(idSet, true)
  }, [destroyBricks, gravityCollapseEnabled, isPlacing, planRef, world.entities.length, world.paused])

  return {
    destroyBricks,
    repairLastDestroyedBatch,
    clearDestructionHistory,
    hitWeakBrick,
    handleUnsupportedBricksDetected,
  }
}

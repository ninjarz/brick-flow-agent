import { addWorldCombatTotals } from '../lib/worldCombatTotals'
import { recordWorldCombatNumber } from '../lib/worldCombatPresentation'
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import { brickById, brickDefinitions, getDefaultBrickColor } from '../data/basicBricks'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import type { FirstPersonCombatHit } from '../components/scene/ThirdPersonCharacterController'
import type { Locale } from '../lib/i18n'
import { isSoundMuted, playShieldBlockSound } from '../lib/soundEffects'
import { firstPersonHudStore } from '../stores/firstPersonHudStore'
import type { BrickColor, BuildPlan } from '../types/bricks'
import type { WorldEntity, WorldEntityCommand, WorldEntityControllerKind, WorldState } from '../types/world'

type UseFirstPersonSessionParams = {
  world: WorldState
  worldRef: MutableRefObject<WorldState>
  setWorld: Dispatch<SetStateAction<WorldState>>
  planId: string
  planRef: MutableRefObject<BuildPlan>
  locale: Locale
  onClearSelections: () => void
}

export const useFirstPersonSession = ({
  world,
  worldRef,
  setWorld,
  planId,
  planRef,
  locale,
  onClearSelections,
}: UseFirstPersonSessionParams) => {
  const [controlledWorldEntityId, setControlledWorldEntityId] = useState('')
  const previousControlledControllerRef = useRef<Map<string, WorldEntityControllerKind>>(new Map())
  const [thirdPersonHotbarIndex, setThirdPersonHotbarIndex] = useState(0)
  const [thirdPersonHotbarSlots, setThirdPersonHotbarSlots] = useState<Array<{ brickId: string; color: BrickColor }>>([])
  const hotbarInitializedPlanIdRef = useRef('')
  const [isThirdPersonPointerLocked, setIsThirdPersonPointerLocked] = useState(false)
  const [sfxMuted, setSfxMuted] = useState(isSoundMuted)
  const lastBlockedDamageAtRef = useRef(-1)

  const controlledWorldEntity = useMemo(
    () => (controlledWorldEntityId
      ? world.entities.find((entity) => entity.id === controlledWorldEntityId && entity.health > 0)
      : undefined),
    [controlledWorldEntityId, world.entities],
  )
  const activeControlledWorldEntityId = controlledWorldEntity?.id ?? ''

  useEffect(() => {
    if (controlledWorldEntityId && !controlledWorldEntity) {
      setControlledWorldEntityId('')
    }
  }, [controlledWorldEntity, controlledWorldEntityId])

  // Tab ally-switch & Q/E tactical squad commands
  useEffect(() => {
    const onSwitchAlly = () => {
      const currentId = controlledWorldEntityId
      if (!currentId) return
      const currentWorld = worldRef.current
      const active = currentWorld.entities.find((e) => e.id === currentId)
      if (!active) return
      const allies = currentWorld.entities.filter(
        (e) => e.health > 0 && e.factionId === active.factionId,
      )
      if (allies.length <= 1) return
      const currentIdx = allies.findIndex((e) => e.id === currentId)
      const nextAlly = allies[(currentIdx + 1) % allies.length]
      const restoredController = previousControlledControllerRef.current.get(currentId) ?? 'rule'
      previousControlledControllerRef.current.delete(currentId)
      if (!previousControlledControllerRef.current.has(nextAlly.id)) {
        previousControlledControllerRef.current.set(nextAlly.id, nextAlly.controller)
      }
      setWorld((prev) => ({
        ...prev,
        entities: prev.entities.map((entity) => {
          if (entity.id === currentId) {
            return { ...entity, controller: restoredController, behaviorState: 'idle', combat: { ...entity.combat, isBlocking: false } }
          }
          if (entity.id === nextAlly.id) {
            return { ...entity, controller: 'player', activeCommand: undefined, commandQueue: [], behaviorState: 'idle' }
          }
          return entity
        }),
      }))
      setControlledWorldEntityId(nextAlly.id)
      firstPersonHudStore.setShieldBlocking(false)
      firstPersonHudStore.showSquadToast(locale === 'zh-CN' ? `已切换操控：${nextAlly.name}` : `Switched to: ${nextAlly.name}`)
    }

    const onSquadCommand = (event: Event) => {
      const detail = (event as CustomEvent<{
        kind?: 'rally' | 'attack' | 'move'
        targetEntityId?: string
        targetName?: string
        x?: number
        y?: number
        z?: number
      }>).detail
      const currentId = controlledWorldEntityId
      if (!currentId || !detail?.kind) return
      setWorld((prev) => {
        const leader = prev.entities.find((e) => e.id === currentId && e.health > 0)
        if (!leader) return prev
        let command: WorldEntityCommand
        if (detail.kind === 'rally') {
          command = { type: 'follow', target: { kind: 'entity', id: leader.id } }
        } else if (detail.kind === 'attack' && detail.targetEntityId) {
          command = { type: 'attack', target: { kind: 'entity', id: detail.targetEntityId } }
        } else if (detail.kind === 'move' && typeof detail.x === 'number' && typeof detail.z === 'number') {
          const wpId = `point:${detail.x.toFixed(2)},${(detail.y ?? 0).toFixed(2)},${detail.z.toFixed(2)}`
          command = { type: 'move', target: { kind: 'waypoint', id: wpId } }
        } else {
          return prev
        }
        let orderedCount = 0
        const nextEntities = prev.entities.map((entity) => {
          if (entity.id === leader.id || entity.health <= 0) return entity
          if (leader.factionId !== 'neutral' && entity.factionId !== leader.factionId) return entity
          const dist = Math.hypot(entity.transform.x - leader.transform.x, entity.transform.z - leader.transform.z)
          if (dist > 34) return entity
          orderedCount += 1
          return {
            ...entity,
            activeCommand: command,
            commandQueue: [],
            navigation: { status: 'idle' as const, path: [], pathIndex: 0 },
          }
        })
        if (orderedCount > 0) {
          if (detail.kind === 'rally') {
            firstPersonHudStore.showSquadToast(locale === 'zh-CN' ? `${orderedCount} 名友军正在集结跟随` : `${orderedCount} allies rallying to you`)
          } else if (detail.kind === 'attack') {
            firstPersonHudStore.showSquadToast(locale === 'zh-CN' ? `全队集火：${detail.targetName ?? ''}` : `Squad focusing: ${detail.targetName ?? ''}`)
          } else {
            firstPersonHudStore.showSquadToast(locale === 'zh-CN' ? `${orderedCount} 名友军向标记点推进` : `${orderedCount} allies advancing to ping`)
          }
        }
        return { ...prev, entities: nextEntities }
      })
    }

    window.addEventListener('brick-flow-fp-switch-ally', onSwitchAlly)
    window.addEventListener('brick-flow-fp-squad-command', onSquadCommand)
    return () => {
      window.removeEventListener('brick-flow-fp-switch-ally', onSwitchAlly)
      window.removeEventListener('brick-flow-fp-squad-command', onSquadCommand)
    }
  }, [controlledWorldEntityId, locale, setWorld, worldRef])

  // Play metallic shield block SFX when the controlled Knight blocks an incoming hit
  useEffect(() => {
    if (!controlledWorldEntity || !firstPersonHudStore.getState().isShieldBlocking) return
    const lastHitAt = controlledWorldEntity.combat.lastDamagedAtSeconds
    if (lastHitAt !== undefined && lastHitAt !== lastBlockedDamageAtRef.current && world.elapsedSeconds - lastHitAt < 0.3) {
      lastBlockedDamageAtRef.current = lastHitAt
      playShieldBlockSound()
    }
  }, [controlledWorldEntity, world.elapsedSeconds])

  const enterThirdPersonControl = useCallback((entityId: string) => {
    setWorld((current) => {
      const targetEntity = current.entities.find((entity) => entity.id === entityId)
      if (targetEntity && !previousControlledControllerRef.current.has(entityId)) {
        previousControlledControllerRef.current.set(entityId, targetEntity.controller)
      }
      return {
        ...current,
        entities: current.entities.map((entity) => (
          entity.id === entityId
            ? { ...entity, controller: 'player', activeCommand: undefined, commandQueue: [], behaviorState: 'idle' }
            : entity
        )),
      }
    })
    setControlledWorldEntityId(entityId)
    onClearSelections()
  }, [onClearSelections, setWorld])

  const exitThirdPersonControl = useCallback((entityId?: string, finalTransform?: { x: number; y: number; z: number; rotationRadians: number }) => {
    const targetId = entityId || controlledWorldEntityId
    if (targetId) {
      const restoredController = previousControlledControllerRef.current.get(targetId)
      previousControlledControllerRef.current.delete(targetId)
      setWorld((current) => ({
        ...current,
        entities: current.entities.map((entity) => (
          entity.id === targetId
            ? {
                ...entity,
                ...(restoredController ? { controller: restoredController } : {}),
                behaviorState: 'idle',
                combat: { ...entity.combat, isBlocking: false },
                ...(finalTransform ? {
                  transform: {
                    ...entity.transform,
                    x: finalTransform.x,
                    y: finalTransform.y,
                    z: finalTransform.z,
                    rotationRadians: finalTransform.rotationRadians,
                  },
                } : {}),
              }
            : entity
        )),
      }))
    }
    setControlledWorldEntityId('')
    firstPersonHudStore.setShieldBlocking(false)
  }, [controlledWorldEntityId, setWorld])

  // Populate default 1-9 hotbar slots once per plan so building/breaking never reshuffles slots
  useEffect(() => {
    if (!activeControlledWorldEntityId) return
    if (thirdPersonHotbarSlots.length === 9 && hotbarInitializedPlanIdRef.current === planId) return
    const currentBricks = planRef.current.bricks
    const colorById = new Map<string, BrickColor>()
    const countsById: Record<string, number> = {}
    for (const brick of currentBricks) {
      if (!colorById.has(brick.brickId)) colorById.set(brick.brickId, brick.color)
      countsById[brick.brickId] = (countsById[brick.brickId] ?? 0) + 1
    }
    const used = brickDefinitions
      .filter((def) => (countsById[def.id] ?? 0) > 0)
      .sort((a, b) => (countsById[b.id] ?? 0) - (countsById[a.id] ?? 0))
      .slice(0, 9)
    const fallbackList = brickDefinitions.filter((def) => def.pack === 'lego')
    const baseDefs = used.length >= 9
      ? used
      : [...used, ...fallbackList.filter((def) => !used.some((d) => d.id === def.id))].slice(0, 9)
    hotbarInitializedPlanIdRef.current = planId
    setThirdPersonHotbarSlots(
      baseDefs.map((def) => ({
        brickId: def.id,
        color: colorById.get(def.id) ?? getDefaultBrickColor(def),
      })),
    )
  }, [activeControlledWorldEntityId, planId, planRef, thirdPersonHotbarSlots.length])

  const thirdPersonHotbar = useMemo(() => (
    thirdPersonHotbarSlots.flatMap((slot) => {
      const def = brickById.get(slot.brickId)
      if (!def) return []
      return [{
        brickId: def.id,
        name: def.name,
        kind: def.kind,
        footprint: def.footprint,
        color: slot.color,
      }]
    })
  ), [thirdPersonHotbarSlots])

  const handleAssignHotbarSlot = useCallback((slotIndex: number, brickId: string, color?: BrickColor) => {
    if (slotIndex < 0 || slotIndex > 8) return
    const def = brickById.get(brickId)
    if (!def) return
    setThirdPersonHotbarSlots((current) => {
      const next = [...current]
      if (slotIndex >= next.length) return current
      next[slotIndex] = {
        brickId,
        color: color ?? getDefaultBrickColor(def),
      }
      return next
    })
    setThirdPersonHotbarIndex(slotIndex + 1)
  }, [])

  const handleThirdPersonCombatHit = useCallback((hit: FirstPersonCombatHit) => {
    setWorld((current) => {
      const actor = current.entities.find((e) => e.id === hit.actorId)
      if (!actor) return current
      const timeSeconds = current.elapsedSeconds
      let closestId = ''
      let closestDist = Infinity
      const candidates: Array<{ entity: WorldEntity; dist: number; isAlly: boolean }> = []
      for (const candidate of current.entities) {
        if (candidate.health <= 0) continue
        if (hit.roleId === 'mage') {
          const height = worldEntityDefinitionById.get(candidate.definitionId)?.body.heightStuds ?? 4.8
          if (hit.impact.y < candidate.transform.y - .3 || hit.impact.y > candidate.transform.y + height + .4) continue
        }
        const isSelf = candidate.id === actor.id
        if (isSelf && !hit.canHealSelf) continue
        const dx = candidate.transform.x - hit.impact.x
        const dz = candidate.transform.z - hit.impact.z
        const dist = Math.hypot(dx, dz)
        if (dist > hit.radius + 0.9) continue
        const isAlly = isSelf || (actor.factionId !== 'neutral' && candidate.factionId === actor.factionId)
        candidates.push({ entity: candidate, dist, isAlly })
        if (!isAlly && dist < closestDist) {
          closestDist = dist
          closestId = candidate.id
        }
      }
      if (candidates.length === 0) return current
      let changed = false
      let hitEnemy = false
      const healAmount = hit.healAmount ?? 10
      const totals = { damage: 0, healing: 0, defeats: 0 }
      const updatedEntities = current.entities.map((entity) => {
        const entry = candidates.find((c) => c.entity.id === entity.id)
        if (!entry) return entity
        if (entry.isAlly) {
          if (!hit.healAllies || entity.health >= entity.maxHealth) return entity
          changed = true
          const nextHealth = Math.min(entity.maxHealth, entity.health + healAmount)
          totals.healing += nextHealth - entity.health
          const healed = Math.max(1, Math.round(nextHealth - entity.health))
          return {
            ...entity,
            health: nextHealth,
            combat: recordWorldCombatNumber(entity.combat, 'heal', healed, timeSeconds),
          }
        }
        const amount = entity.id === closestId
          ? hit.damage
          : hit.splashRatio > 0
            ? Math.round(hit.damage * hit.splashRatio)
            : 0
        if (amount <= 0) return entity
        changed = true
        hitEnemy = true
        const nextHealth = Math.max(0, entity.health - amount)
        const defeated = nextHealth <= 0
        totals.damage += entity.health - nextHealth
        if (defeated) totals.defeats += 1
        return {
          ...entity,
          health: nextHealth,
          behaviorState: defeated ? ('dead' as const) : entity.behaviorState,
          activeCommand: defeated ? undefined : entity.activeCommand,
          commandQueue: defeated ? [] : entity.commandQueue,
          combat: recordWorldCombatNumber({ ...entity.combat, lastAttackerId: actor.id }, 'damage', amount, timeSeconds),
        }
      })
      if (hitEnemy) {
        queueMicrotask(() => {
          firstPersonHudStore.triggerHitmarker(true)
        })
      }
      if (!changed) return current
      const actorIndex = updatedEntities.findIndex((entity) => entity.id === actor.id)
      const updatedActor = updatedEntities[actorIndex]
      updatedEntities[actorIndex] = {
        ...updatedActor,
        combat: { ...updatedActor.combat, totals: addWorldCombatTotals(updatedActor.combat.totals, totals) },
      }
      return { ...current, entities: updatedEntities }
    })
  }, [setWorld])

  return {
    controlledWorldEntityId,
    setControlledWorldEntityId,
    controlledWorldEntity,
    activeControlledWorldEntityId,
    thirdPersonHotbarIndex,
    setThirdPersonHotbarIndex,
    thirdPersonHotbar,
    isThirdPersonPointerLocked,
    setIsThirdPersonPointerLocked,
    sfxMuted,
    setSfxMuted,
    enterThirdPersonControl,
    exitThirdPersonControl,
    handleAssignHotbarSlot,
    handleThirdPersonCombatHit,
  }
}

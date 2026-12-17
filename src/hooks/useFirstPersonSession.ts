import { getFirstPersonActor } from '../lib/firstPersonWatch'
import { addWorldCombatTotals } from '../lib/worldCombatTotals'
import { recordWorldCombatNumber } from '../lib/worldCombatPresentation'
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import { brickById, brickDefinitions, getDefaultBrickColor } from '../data/basicBricks'
import type { FirstPersonCombatHit } from '../components/scene/ThirdPersonCharacterController'
import type { Locale } from '../lib/i18n'
import { isSoundMuted, playShieldBlockSound } from '../lib/soundEffects'
import { isWorldEntityDowned } from '../lib/worldScenarioExtensions'
import { canPlayerControlWorldEntity, canPlayerSquadCommandEntity, resolveWorldSettings } from '../lib/worldSettings'
import { firstPersonHudStore } from '../stores/firstPersonHudStore'
import type { BrickColor, BuildPlan } from '../types/bricks'
import type { WorldEntity, WorldEntityCommand, WorldState } from '../types/world'

type UseFirstPersonSessionParams = {
  world: WorldState
  worldRef: MutableRefObject<WorldState>
  setWorld: Dispatch<SetStateAction<WorldState>>
  planId: string
  planRef: MutableRefObject<BuildPlan>
  locale: Locale
  onClearSelections: () => void
}

type ControlledUnitOrders = Pick<WorldEntity, 'id' | 'controller' | 'activeCommand' | 'commandQueue'> & { planId: string }
type UnitPose = Pick<WorldEntity['transform'], 'x' | 'y' | 'z' | 'rotationRadians'>

const suspendUnitOrders = (entity: WorldEntity): WorldEntity => ({
  ...entity,
  // The controller mutates its frame-local pose. Never share it with the
  // editor checkpoint or the saved opening frame used by Reset.
  transform: { ...entity.transform },
  controller: 'player',
  activeCommand: undefined,
  commandQueue: [],
  behaviorState: 'idle',
  navigation: { status: 'idle', path: [], pathIndex: 0 },
  combat: { ...entity.combat, attackTargetId: undefined, isBlocking: false },
})

const resumeUnitOrders = (entity: WorldEntity, orders: ControlledUnitOrders, pose?: UnitPose): WorldEntity => {
  const resumeSavedOrders = entity.health > 0 && !entity.activeCommand && entity.commandQueue.length === 0
  return {
    ...entity,
    controller: orders.controller,
    ...(resumeSavedOrders ? { activeCommand: orders.activeCommand, commandQueue: orders.commandQueue } : {}),
    ...(pose && entity.health > 0 ? { transform: { ...entity.transform, ...pose } } : {}),
    behaviorState: entity.health > 0 ? 'idle' : 'dead',
    navigation: { status: 'idle', path: [], pathIndex: 0 },
    combat: { ...entity.combat, attackTargetId: undefined, isBlocking: false },
  }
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
  const [watching, setWatching] = useState(false)
  const firstPersonWatching = Boolean(controlledWorldEntityId) && watching
  const suspendedOrders = useRef<ControlledUnitOrders>()
  const [thirdPersonHotbarIndex, setThirdPersonHotbarIndex] = useState(0)
  const [thirdPersonHotbarSlots, setThirdPersonHotbarSlots] = useState<Array<{ brickId: string; color: BrickColor }>>([])
  const hotbarInitializedPlanIdRef = useRef('')
  const [isThirdPersonPointerLocked, setIsThirdPersonPointerLocked] = useState(false)
  const [sfxMuted, setSfxMuted] = useState(isSoundMuted)
  const lastBlockedDamageAtRef = useRef(-1)

  const controlledWorldEntity = getFirstPersonActor(world, controlledWorldEntityId)
  const activeControlledWorldEntityId = controlledWorldEntity?.id ?? ''

  const releaseControl = useCallback((entityId: string, pose?: UnitPose) => {
    const saved = suspendedOrders.current
    if (saved?.id !== entityId) return
    suspendedOrders.current = undefined
    setWorld(current => current.planId !== saved.planId ? current : ({
      ...current,
      entities: current.entities.map(entity => entity.id === entityId ? resumeUnitOrders(entity, saved, pose) : entity),
    }))
  }, [setWorld])

  useEffect(() => {
    if (!controlledWorldEntityId) {
      suspendedOrders.current = undefined
    } else if (!controlledWorldEntity) {
      releaseControl(controlledWorldEntityId)
      setControlledWorldEntityId('')
      firstPersonHudStore.setShieldBlocking(false)
    } else if (!firstPersonWatching) {
      if (!canPlayerControlWorldEntity(controlledWorldEntity, resolveWorldSettings(world))) {
        releaseControl(controlledWorldEntity.id, controlledWorldEntity.transform)
        setControlledWorldEntityId('')
        firstPersonHudStore.setShieldBlocking(false)
      }
    }
  }, [controlledWorldEntity, controlledWorldEntityId, firstPersonWatching, releaseControl, world])

  // Tab ally-switch & Q/E tactical squad commands
  useEffect(() => {
    if (!controlledWorldEntityId || firstPersonWatching) return
    const onSwitchAlly = () => {
      const currentId = controlledWorldEntityId
      if (!currentId) return
      const currentWorld = worldRef.current
      const active = currentWorld.entities.find((e) => e.id === currentId)
      if (!active) return
      const settings = resolveWorldSettings(currentWorld)
      const allies = currentWorld.entities.filter(
        (e) => e.health > 0
          && e.factionId === active.factionId
          && (e.id === currentId || canPlayerControlWorldEntity(e, settings)),
      )
      if (allies.length <= 1) {
        firstPersonHudStore.showSquadToast(locale === 'zh-CN' ? '当前设置下没有其他可切换角色' : 'No other controllable characters under current settings')
        return
      }
      const currentIdx = allies.findIndex((e) => e.id === currentId)
      const nextAlly = allies[(currentIdx + 1) % allies.length]
      const previous = suspendedOrders.current
      const { id, controller, activeCommand, commandQueue } = nextAlly
      suspendedOrders.current = { id, controller, activeCommand, commandQueue, planId: currentWorld.planId }
      setWorld(prev => prev.planId !== currentWorld.planId ? prev : ({
        ...prev,
        entities: prev.entities.map(entity => {
          if (entity.id === currentId && previous?.id === currentId && previous.planId === prev.planId) {
            return resumeUnitOrders(entity, previous)
          }
          return entity.id === nextAlly.id && entity.health > 0 ? suspendUnitOrders(entity) : entity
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
        const settings = resolveWorldSettings(prev)
        let orderedCount = 0
        const nextEntities = prev.entities.map((entity) => {
          if (!canPlayerSquadCommandEntity(leader, entity, prev, settings)) return entity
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
  }, [controlledWorldEntityId, firstPersonWatching, locale, setWorld, worldRef])

  // Play metallic shield block SFX when the controlled Knight blocks an incoming hit
  useEffect(() => {
    if (!controlledWorldEntity || !firstPersonHudStore.getState().isShieldBlocking) return
    const lastHitAt = controlledWorldEntity.combat.lastDamagedAtSeconds
    if (lastHitAt !== undefined && lastHitAt !== lastBlockedDamageAtRef.current && world.elapsedSeconds - lastHitAt < 0.3) {
      lastBlockedDamageAtRef.current = lastHitAt
      playShieldBlockSound()
    }
  }, [controlledWorldEntity, world.elapsedSeconds])

  const enterFirstPersonWatch = useCallback((entityId: string) => {
    const current = worldRef.current
    if (!getFirstPersonActor(current, entityId)) return
    // A direct watch is entirely read-only. A hand-off first returns any
    // suspended route to the simulation at the actor's current position.
    if (controlledWorldEntityId) releaseControl(controlledWorldEntityId)
    setWatching(true)
    setControlledWorldEntityId(entityId)
    firstPersonHudStore.setShieldBlocking(false)
    onClearSelections()
  }, [controlledWorldEntityId, onClearSelections, releaseControl, worldRef])

  const enterThirdPersonControl = useCallback((entityId: string) => {
    const current = worldRef.current
    const target = getFirstPersonActor(current, entityId)
    if (!target || suspendedOrders.current?.id === entityId && suspendedOrders.current.planId === current.planId) return
    if (!canPlayerControlWorldEntity(target, resolveWorldSettings(current))) return
    const previous = suspendedOrders.current
    const { id, controller, activeCommand, commandQueue } = target
    suspendedOrders.current = { id, controller, activeCommand, commandQueue, planId: current.planId }
    setWorld(next => next.planId !== current.planId ? next : ({
      ...next,
      entities: next.entities.map(entity => {
        if (entity.id === target.id && entity.health > 0) return suspendUnitOrders(entity)
        if (previous?.id === entity.id && previous.planId === next.planId) return resumeUnitOrders(entity, previous)
        return entity
      }),
    }))
    setWatching(false)
    setControlledWorldEntityId(entityId)
    onClearSelections()
  }, [onClearSelections, setWorld, worldRef])

  const switchThirdPersonControlTarget = useCallback((entityId: string) => {
    const current = worldRef.current
    const target = getFirstPersonActor(current, entityId)
    if (firstPersonWatching || !target || target.id === controlledWorldEntityId) return
    if (!canPlayerControlWorldEntity(target, resolveWorldSettings(current))) {
      firstPersonHudStore.showSquadToast(locale === 'zh-CN' ? '当前世界设置不允许操控该角色' : 'World settings restrict controlling this character')
      return
    }
    enterThirdPersonControl(target.id)
    firstPersonHudStore.setShieldBlocking(false)
    firstPersonHudStore.showSquadToast(locale === 'zh-CN' ? `已切换操控：${target.name}` : `Switched to: ${target.name}`)
  }, [controlledWorldEntityId, enterThirdPersonControl, firstPersonWatching, locale, worldRef])

  const exitThirdPersonControl = useCallback((entityId?: string, finalTransform?: UnitPose) => {
    const targetId = entityId || controlledWorldEntityId
    if (targetId !== controlledWorldEntityId) return
    if (targetId) releaseControl(targetId, finalTransform)
    setControlledWorldEntityId('')
    firstPersonHudStore.setShieldBlocking(false)
  }, [controlledWorldEntityId, releaseControl])

  // Populate default 1-9 hotbar slots once per plan so building/breaking never reshuffles slots
  useEffect(() => {
    if (!activeControlledWorldEntityId || firstPersonWatching) return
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
  }, [activeControlledWorldEntityId, firstPersonWatching, planId, planRef, thirdPersonHotbarSlots.length])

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
      const lightningDamage = hit.lightningDamage
      let closestId = ''
      let closestDist = Infinity
      const candidates = new Map<string, { isAlly: boolean }>()
      for (const candidate of current.entities) {
        if (candidate.health <= 0 || (lightningDamage && !lightningDamage.has(candidate.id))) continue
        const isSelf = candidate.id === actor.id
        if (isSelf && !hit.canHealSelf) continue
        const dx = candidate.transform.x - hit.impact.x
        const dz = candidate.transform.z - hit.impact.z
        const dist = Math.hypot(dx, dz)
        if (!lightningDamage && dist > hit.radius + 0.9) continue
        const isAlly = isSelf || (actor.factionId !== 'neutral' && candidate.factionId === actor.factionId)
        if (!isAlly && isWorldEntityDowned(candidate, timeSeconds)) continue
        candidates.set(candidate.id, { isAlly })
        if (!lightningDamage && !isAlly && dist < closestDist) {
          closestDist = dist
          closestId = candidate.id
        }
      }
      if (candidates.size === 0) return current
      let changed = false
      let hitEnemy = false
      const healAmount = hit.healAmount ?? 10
      const totals = { damage: 0, healing: 0, defeats: 0 }
      const updatedEntities = current.entities.map((entity) => {
        const entry = candidates.get(entity.id)
        if (!entry) return entity
        if (entry.isAlly) {
          if (!hit.healAllies || entity.health >= entity.maxHealth) return entity
          changed = true
          const nextHealth = Math.min(entity.maxHealth, entity.health + healAmount)
          totals.healing += nextHealth - entity.health
          const healed = Math.max(1, Math.round(nextHealth - entity.health))
          const nextCombat = recordWorldCombatNumber(entity.combat, 'heal', healed, timeSeconds)
          return {
            ...entity,
            health: nextHealth,
            combat: nextHealth > 1 && nextCombat.downedUntilSeconds !== undefined
              ? { ...nextCombat, downedUntilSeconds: undefined }
              : nextCombat,
          }
        }
        const baseDamage = lightningDamage ? (lightningDamage.get(entity.id) ?? 0)
          : entity.id === closestId ? hit.damage : Math.round(hit.damage * hit.splashRatio)
        if (baseDamage <= 0) return entity
        const amount = lightningDamage && entity.combat.isBlocking ? Math.max(1, Math.round(baseDamage * 0.5)) : baseDamage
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
    firstPersonWatching,
    enterFirstPersonWatch,
    enterThirdPersonControl,
    switchThirdPersonControlTarget,
    exitThirdPersonControl,
    handleAssignHotbarSlot,
    handleThirdPersonCombatHit,
  }
}

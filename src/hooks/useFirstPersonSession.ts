import { transferSkills } from '../lib/skillHandoff'
import { issueSquadOrder, nextSquadAlly, type SquadOrder } from '../lib/firstPersonSquad'
import { applyFirstPersonCombatHit, type FirstPersonCombatHit } from '../lib/firstPersonCombatHit'
import { getFirstPersonActor } from '../lib/firstPersonWatch'
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import { brickById, brickDefinitions, getDefaultBrickColor } from '../data/basicBricks'
import type { Locale } from '../lib/i18n'
import { isSoundMuted, playShieldBlockSound } from '../lib/soundEffects'
import { canPlayerControlWorldEntity, resolveWorldSettings } from '../lib/worldSettings'
import { defaultSkill } from '../lib/firstPersonSkills'
import { firstPersonHudStore } from '../stores/firstPersonHudStore'
import type { BrickColor, BuildPlan } from '../types/bricks'
import type { WorldEntity, WorldState } from '../types/world'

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
  // Local physics owns the meter until control is released.
  stamina: undefined,
  controller: 'player',
  activeCommand: undefined,
  commandQueue: [],
  behaviorState: 'idle',
  navigation: { status: 'idle', path: [], pathIndex: 0 },
  combat: { ...entity.combat, attackTargetId: undefined, isBlocking: false },
})

function handoff(next: WorldEntity | undefined, elapsed: number) {
  const clock = performance.now() / 1000
  const { skillReadyAt: previous, stamina } = firstPersonHudStore.getState()
  firstPersonHudStore.setStamina(next?.stamina && { ...next.stamina, running: false })
  firstPersonHudStore.replaceCooldowns(next ? transferSkills(next, next.combat.autoSkillReadyAt ?? {}, elapsed, clock, true) : {})
  return (entity: WorldEntity, orders: ControlledUnitOrders, pose?: UnitPose): WorldEntity => {
    const autoSkillReadyAt = transferSkills(entity, previous, clock, elapsed, false)
    return resumeUnitOrders({ ...entity, stamina: entity.health > 0 && stamina ? { ...stamina, running: false } : undefined, combat: { ...entity.combat, autoSkillReadyAt } }, orders, pose)
  }
}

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
  const [firstPersonMode, setFirstPersonMode] = useState<'combat' | 'build'>('combat')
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
    const resume = handoff(undefined, worldRef.current.elapsedSeconds)
    setWorld(current => current.planId !== saved.planId ? current : ({
      ...current,
      entities: current.entities.map(entity => entity.id === entityId ? resume(entity, saved, pose) : entity),
    }))
  }, [setWorld, worldRef])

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

  // Tab ally-switch & Q/G tactical squad commands
  useEffect(() => {
    if (!controlledWorldEntityId || firstPersonWatching) return
    const onSwitchAlly = () => {
      const currentId = controlledWorldEntityId
      if (!currentId) return
      const currentWorld = worldRef.current
      const nextAlly = nextSquadAlly(currentWorld, currentId)
      if (!nextAlly) {
        firstPersonHudStore.showSquadToast(locale === 'zh-CN' ? '当前设置下没有其他可切换角色' : 'No other controllable characters under current settings')
        return
      }
      const previous = suspendedOrders.current
      const resume = handoff(nextAlly, currentWorld.elapsedSeconds)
      const { id, controller, activeCommand, commandQueue } = nextAlly
      suspendedOrders.current = { id, controller, activeCommand, commandQueue, planId: currentWorld.planId }
      setWorld(prev => prev.planId !== currentWorld.planId ? prev : ({
        ...prev,
        entities: prev.entities.map(entity => {
          if (entity.id === currentId && previous?.id === currentId && previous.planId === prev.planId) {
            return resume(entity, previous)
          }
          return entity.id === nextAlly.id && entity.health > 0 ? suspendUnitOrders(entity) : entity
        }),
      }))
      setControlledWorldEntityId(nextAlly.id)
      firstPersonHudStore.setShieldBlocking(false)
      firstPersonHudStore.showSquadToast(locale === 'zh-CN' ? `已切换操控：${nextAlly.name}` : `Switched to: ${nextAlly.name}`)
    }

    const onSquadCommand = (event: Event) => {
      const detail = (event as CustomEvent<SquadOrder>).detail
      if (!detail) return
      const base = worldRef.current
      const result = issueSquadOrder(base, controlledWorldEntityId, detail)
      if (!result) return
      setWorld(current => current === base ? result.world : current.planId !== base.planId ? current
        : issueSquadOrder(current, controlledWorldEntityId, detail)?.world ?? current)
      const zh = locale === 'zh-CN'
      const { count } = result
      if (detail.kind === 'rally') {
        firstPersonHudStore.showSquadToast(zh ? `${count} 名友军正在集结跟随` : `${count} allies rallying to you`)
      } else if (detail.kind === 'attack') {
        firstPersonHudStore.showSquadToast(zh ? `全队集火：${detail.targetName}` : `Squad focusing: ${detail.targetName}`)
      } else {
        firstPersonHudStore.showSquadToast(zh ? `${count} 名友军向标记点推进` : `${count} allies advancing to ping`)
      }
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
    firstPersonHudStore.setBrickBreakProgress(0)
    onClearSelections()
  }, [controlledWorldEntityId, onClearSelections, releaseControl, worldRef])

  const enterThirdPersonControl = useCallback((entityId: string) => {
    const current = worldRef.current
    const target = getFirstPersonActor(current, entityId)
    if (!target || suspendedOrders.current?.id === entityId && suspendedOrders.current.planId === current.planId) return
    if (!canPlayerControlWorldEntity(target, resolveWorldSettings(current))) return
    const previous = suspendedOrders.current
    const resume = handoff(target, current.elapsedSeconds)
    const { id, controller, activeCommand, commandQueue } = target
    suspendedOrders.current = { id, controller, activeCommand, commandQueue, planId: current.planId }
    setWorld(next => next.planId !== current.planId ? next : ({
      ...next,
      entities: next.entities.map(entity => {
        if (entity.id === target.id && entity.health > 0) return suspendUnitOrders(entity)
        if (previous?.id === entity.id && previous.planId === next.planId) return resume(entity, previous)
        return entity
      }),
    }))
    setWatching(false)
    if (!controlledWorldEntityId) setFirstPersonMode('combat')
    firstPersonHudStore.setEquippedSkill(defaultSkill(target.definitionId))
    firstPersonHudStore.setBrickBreakProgress(0)
    setControlledWorldEntityId(entityId)
    onClearSelections()
  }, [controlledWorldEntityId, onClearSelections, setWorld, worldRef])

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
    setFirstPersonMode('combat')
    firstPersonHudStore.setShieldBlocking(false)
    firstPersonHudStore.setBrickBreakProgress(0)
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
    setThirdPersonHotbarIndex(slotIndex)
    setFirstPersonMode('build')
  }, [])

  const handleThirdPersonCombatHit = useCallback((hit: FirstPersonCombatHit) => {
    setWorld((current) => {
      return applyFirstPersonCombatHit(current, hit, (damage, defeats) => queueMicrotask(() => firstPersonHudStore.triggerHitmarker(true, damage, defeats)))
    })
  }, [setWorld])

  return {
    controlledWorldEntityId,
    setControlledWorldEntityId,
    controlledWorldEntity,
    activeControlledWorldEntityId,
    firstPersonMode,
    setFirstPersonMode,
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

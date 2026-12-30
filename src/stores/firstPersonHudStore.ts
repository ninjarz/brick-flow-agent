import type { WorldEntity } from '../types/world'
import { useSyncExternalStore } from 'react'
import type { SkillChoice } from '../lib/firstPersonSkills'
import type { PlacedBrick } from '../types/bricks'

export type FirstPersonCompassPose = { yaw: number; x: number; z: number }
export type FirstPersonHitmarkerTone = 'none' | 'brick' | 'enemy'
export type FirstPersonWeaponCooldown = { key: number; durationSeconds: number }

export type DebrisBurstCue = {
  bricks: PlacedBrick[]
  destroyedIds: Set<string>
  impact: { x: number; y: number; z: number }
  maxDebris: number
  collapse?: boolean
  masonry?: boolean
}

export type FirstPersonHudState = {
  stamina?: WorldEntity['stamina']
  compassPose: FirstPersonCompassPose
  hitDamage?: number
  hitDefeats?: number
  hitmarkerTone: FirstPersonHitmarkerTone
  skillReadyAt: Readonly<Record<string, number>>
  equippedSkill: SkillChoice
  brickBreakProgress: number
  weaponCooldown: FirstPersonWeaponCooldown
  isShieldBlocking: boolean
  squadCommandToast: string
}

const initialState: FirstPersonHudState = {
  compassPose: { yaw: 0, x: 0, z: 0 },
  hitmarkerTone: 'none',
  skillReadyAt: {},
  equippedSkill: 'weapon',
  brickBreakProgress: 0,
  weaponCooldown: { key: 0, durationSeconds: 0 },
  isShieldBlocking: false,
  squadCommandToast: '',
}

let state: FirstPersonHudState = initialState
const listeners = new Set<() => void>()
const debrisListeners = new Set<(cue: DebrisBurstCue) => void>()
const brickWearById = new Map<string, number>()
const brickWearListeners = new Set<(changedIds: Set<string> | null) => void>()
const scorchResetListeners = new Set<() => void>()

let hitmarkerTimer: number | undefined
let toastTimer: number | undefined

const emit = () => {
  for (const listener of listeners) listener()
}

export const firstPersonHudStore = {
  getState: () => state,
  subscribe: (listener: () => void) => {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  },
  setStamina: (stamina: WorldEntity['stamina']) => {
    const old = state.stamina
    if (old === stamina) return
    state = { ...state, stamina }
    // Keep sub-frame precision for physics without redrawing the HUD every frame.
    if (Math.ceil(old?.value ?? 100) !== Math.ceil(stamina?.value ?? 100)
      || old?.running !== stamina?.running || old?.exhausted !== stamina?.exhausted) emit()
  },
  replaceCooldowns: (skillReadyAt: Record<string, number>) => {
    state = { ...state, skillReadyAt }
    emit()
  },
  setEquippedSkill: (equippedSkill: SkillChoice) => {
    if (state.equippedSkill === equippedSkill) return
    state = { ...state, equippedSkill }
    emit()
  },
  setBrickBreakProgress: (progress: number) => {
    const clamped = progress <= 0.005 ? 0 : Math.min(1, progress)
    if (Math.abs(state.brickBreakProgress - clamped) < 0.01 && (clamped === 0) === (state.brickBreakProgress === 0)) return
    state = { ...state, brickBreakProgress: clamped }
    emit()
  },
  startCooldown: (key: string, now: number, durationSeconds: number) => {
    const active = Object.entries(state.skillReadyAt).filter(([, deadline]) => deadline > now)
    state = {
      ...state,
      skillReadyAt: { ...Object.fromEntries(active), [key]: now + durationSeconds },
      weaponCooldown: { key: state.weaponCooldown.key + 1, durationSeconds },
    }
    emit()
  },
  setCompassPose: (pose: FirstPersonCompassPose) => {
    if (
      Math.abs(state.compassPose.yaw - pose.yaw) < 0.004
      && Math.abs(state.compassPose.x - pose.x) < 0.05
      && Math.abs(state.compassPose.z - pose.z) < 0.05
    ) return
    state = { ...state, compassPose: pose }
    emit()
  },
  triggerHitmarker: (enemy: boolean, hitDamage = 0, hitDefeats = 0) => {
    state = { ...state, hitDamage, hitDefeats, hitmarkerTone: enemy ? 'enemy' : 'brick' }
    emit()
    if (typeof window !== 'undefined') {
      window.clearTimeout(hitmarkerTimer)
      hitmarkerTimer = window.setTimeout(() => {
        state = { ...state, hitmarkerTone: 'none' }
        emit()
      }, 180)
    }
  },
  triggerWeaponCooldown: (durationSeconds: number) => {
    if (durationSeconds === 0 && state.weaponCooldown.durationSeconds === 0) return
    state = {
      ...state,
      weaponCooldown: { key: state.weaponCooldown.key + 1, durationSeconds },
    }
    emit()
  },
  setShieldBlocking: (blocking: boolean) => {
    if (state.isShieldBlocking === blocking) return
    state = { ...state, isShieldBlocking: blocking }
    emit()
  },
  showSquadToast: (message: string) => {
    state = { ...state, squadCommandToast: message }
    emit()
    if (typeof window !== 'undefined') {
      window.clearTimeout(toastTimer)
      toastTimer = window.setTimeout(() => {
        state = { ...state, squadCommandToast: '' }
        emit()
      }, 2400)
    }
  },
  reset: () => {
    state = initialState
    emit()
  },
  emitDebrisBurst: (cue: DebrisBurstCue) => {
    for (const listener of debrisListeners) listener(cue)
  },
  subscribeDebrisBurst: (listener: (cue: DebrisBurstCue) => void) => {
    debrisListeners.add(listener)
    return () => { debrisListeners.delete(listener) }
  },
  getBrickWear: (brickId: string) => brickWearById.get(brickId) ?? 0,
  setBrickWearBatch: (updates: Iterable<{ id: string; wear: number }>) => {
    const changed = new Set<string>()
    for (const { id, wear } of updates) {
      const clamped = Math.min(1, Math.max(0, wear))
      const prev = brickWearById.get(id) ?? 0
      if (clamped <= 0.01) {
        if (brickWearById.delete(id)) changed.add(id)
      } else if (clamped > prev + 0.01) {
        brickWearById.set(id, clamped)
        changed.add(id)
      }
    }
    if (changed.size > 0) {
      for (const listener of brickWearListeners) listener(changed)
    }
  },
  clearBrickWear: () => {
    for (const listener of scorchResetListeners) listener()
    if (brickWearById.size === 0) return
    brickWearById.clear()
    for (const listener of brickWearListeners) listener(null)
  },
  subscribeBrickWear: (listener: (changedIds: Set<string> | null) => void) => {
    brickWearListeners.add(listener)
    return () => { brickWearListeners.delete(listener) }
  },
  subscribeScorchReset: (listener: () => void) => {
    scorchResetListeners.add(listener)
    return () => { scorchResetListeners.delete(listener) }
  },
}

export const useFirstPersonHudSelector = <T,>(selector: (hud: FirstPersonHudState) => T): T => (
  useSyncExternalStore(
    firstPersonHudStore.subscribe,
    () => selector(firstPersonHudStore.getState()),
    () => selector(initialState),
  )
)

import type { WorldCombatNumber, WorldEntity, WorldEntityDefinition } from '../types/world'

export const worldCombatNumberSeconds = 1.2
const knockdownFallSeconds = .26
const knockdownHoldSeconds = .24
const knockdownRiseSeconds = .38
const maximumCombatNumbers = 8

export const getWorldKnockdownRecoveryAt = (started: number, landed: number) =>
  Math.max(started + knockdownFallSeconds, landed) + knockdownHoldSeconds + knockdownRiseSeconds

const easeFall = (value: number) => {
  const t = Math.max(0, Math.min(1, value))
  return t * t * (3 - 2 * t)
}

export const getWorldKnockdownPose = (entity: WorldEntity, timeSeconds: number) => {
  const reaction = entity.combat.knockdown
  const defeated = entity.health <= 0
  // Story essentials are downed at 1 HP. Hold their pose until recovery
  // rather than presenting an idle, standing actor for the entire timeout.
  const until = entity.combat.downedUntilSeconds ?? 0
  const downed = !defeated && until > timeSeconds
  const held = defeated || downed
  const heldAmount = downed ? easeFall((until - timeSeconds) / knockdownRiseSeconds) : 1
  if (reaction) {
    const { startedAtSeconds, landedAtSeconds, directionX, directionZ } = reaction
    const recoveredAt = landedAtSeconds === undefined ? Infinity
      : getWorldKnockdownRecoveryAt(startedAtSeconds, landedAtSeconds)
    if ((held ? entity.combat.lastDamagedAtSeconds ?? 0 : timeSeconds) < recoveredAt) {
      const fall = easeFall((timeSeconds - startedAtSeconds) / knockdownFallSeconds)
      const rise = held ? 0 : easeFall((timeSeconds - (recoveredAt - knockdownRiseSeconds)) / knockdownRiseSeconds)
      return { amount: fall * (1 - rise) * heldAmount, directionX, directionZ }
    }
  }
  if (!held) return undefined
  const hitAt = entity.combat.lastDamagedAtSeconds
  return {
    amount: heldAmount * (hitAt === undefined ? 1 : easeFall((timeSeconds - hitAt) / knockdownFallSeconds)),
    directionX: -Math.sin(entity.transform.rotationRadians),
    directionZ: -Math.cos(entity.transform.rotationRadians),
  }
}

export const recordWorldCombatNumber = (
  combat: WorldEntity['combat'],
  kind: WorldCombatNumber['kind'],
  amount: number,
  timeSeconds: number,
  label?: string,
): WorldEntity['combat'] => {
  if (kind !== 'status' && (!Number.isFinite(amount) || amount <= 0)) return combat
  const previous = combat.numbers ?? []
  const sequence = (previous[previous.length - 1]?.sequence ?? -1) + 1
  return {
    ...combat,
    ...(kind === 'damage'
      ? { lastDamagedAtSeconds: timeSeconds, lastDamageAmount: amount, damageIndicatorExpiresAtSeconds: timeSeconds + 1.1 }
      : kind === 'heal'
        ? { lastHealAmount: amount, healIndicatorExpiresAtSeconds: timeSeconds + 1.1 }
        : {}),
    numbers: [
      ...previous.filter(entry => timeSeconds - entry.timeSeconds < worldCombatNumberSeconds).slice(1 - maximumCombatNumbers),
      { sequence, kind, amount, ...(label ? { label } : {}), timeSeconds },
    ],
  }
}

export const recordWorldCombatCallout = (
  combat: WorldEntity['combat'],
  label: string,
  timeSeconds: number,
): WorldEntity['combat'] => recordWorldCombatNumber(combat, 'status', 0, timeSeconds, label)

export const getVisibleWorldCombatNumbers = (combat: WorldEntity['combat'], timeSeconds: number) =>
  combat.numbers?.filter(entry => timeSeconds >= entry.timeSeconds && timeSeconds - entry.timeSeconds < worldCombatNumberSeconds) ?? []

export type WorldCombatPresentationPhase = 'idle' | 'windup' | 'recover' | 'hurt' | 'defeated'

export const getWorldCombatPresentationPhase = (
  entity: WorldEntity,
  definition: WorldEntityDefinition | undefined,
  elapsedSeconds: number,
): WorldCombatPresentationPhase => {
  if (entity.health <= 0) return 'defeated'
  if ((entity.combat.damageIndicatorExpiresAtSeconds ?? 0) > elapsedSeconds) return 'hurt'
  if (entity.behaviorState !== 'attacking' && entity.behaviorState !== 'reviving') return 'idle'
  const windup = entity.behaviorState === 'reviving'
    ? definition?.support?.reviveWindupSeconds ?? 0
    : definition?.combat.windupSeconds ?? 0
  return entity.combat.cooldownRemainingSeconds <= windup + 0.001 ? 'windup' : 'recover'
}

export type WorldImpactPlayback = Map<string, { worldTime: number; age: number }>

/** Presentation starts at the first frame that actually contains the result,
 * even if the visual clock coasted ahead between simulation snapshots. */
export function getWorldImpactAge(
  playback: WorldImpactPlayback, id: string, hitTime: number, elapsed: number, delta: number,
) {
  if (elapsed < hitTime) return -1
  const shown = playback.get(id)
  if (shown) {
    shown.age += delta
    return shown.age
  }
  // A worker may return up to three 100ms steps. Ignore older history on load.
  if (elapsed - hitTime > .25) return -1
  playback.set(id, { worldTime: hitTime, age: 0 })
  return 0
}

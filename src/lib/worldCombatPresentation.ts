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
  if (reaction) {
    const { startedAtSeconds, landedAtSeconds, directionX, directionZ } = reaction
    const recoveredAt = landedAtSeconds === undefined ? Infinity
      : getWorldKnockdownRecoveryAt(startedAtSeconds, landedAtSeconds)
    if ((defeated ? entity.combat.lastDamagedAtSeconds ?? 0 : timeSeconds) < recoveredAt) {
      const fall = easeFall((timeSeconds - startedAtSeconds) / knockdownFallSeconds)
      const rise = defeated ? 0 : easeFall((timeSeconds - (recoveredAt - knockdownRiseSeconds)) / knockdownRiseSeconds)
      return { amount: fall * (1 - rise), directionX, directionZ }
    }
  }
  if (!defeated) return undefined
  const hitAt = entity.combat.lastDamagedAtSeconds
  return {
    amount: hitAt === undefined ? 1 : easeFall((timeSeconds - hitAt) / knockdownFallSeconds),
    directionX: -Math.sin(entity.transform.rotationRadians),
    directionZ: -Math.cos(entity.transform.rotationRadians),
  }
}

export const recordWorldCombatNumber = (
  combat: WorldEntity['combat'],
  kind: WorldCombatNumber['kind'],
  amount: number,
  timeSeconds: number,
): WorldEntity['combat'] => {
  if (!Number.isFinite(amount) || amount <= 0) return combat
  const previous = combat.numbers ?? []
  const sequence = (previous[previous.length - 1]?.sequence ?? -1) + 1
  return {
    ...combat,
    ...(kind === 'damage'
      ? { lastDamagedAtSeconds: timeSeconds, lastDamageAmount: amount, damageIndicatorExpiresAtSeconds: timeSeconds + 1.1 }
      : { lastHealAmount: amount, healIndicatorExpiresAtSeconds: timeSeconds + 1.1 }),
    numbers: [
      ...previous.filter(entry => timeSeconds - entry.timeSeconds < worldCombatNumberSeconds).slice(1 - maximumCombatNumbers),
      { sequence, kind, amount, timeSeconds },
    ],
  }
}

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

import { allied, hostile, type Diplomacy } from './worldCombatDiplomacy'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import type { WorldEntity, WorldEntitySupportSpec, WorldParty } from '../types/world'
import { isDownedAt, sharesAutonomousStoryline, type CommandLocks } from './worldCommandPolicy'

const priestEscortRangeStuds = 4.2
const supportEscortSwitchMarginStuds = 1.5
type HealingSpec = NonNullable<WorldEntitySupportSpec['heal']>
export type HealingAssignment = 'approaching' | 'treated'

const groundDistance = (a: WorldEntity, b: WorldEntity) =>
  Math.hypot(a.transform.x - b.transform.x, a.transform.z - b.transform.z)

export const isSupportDeferred = (target: WorldEntity, timeSeconds: number) =>
  (target.combat.deferSupportUntilSeconds ?? 0) > timeSeconds

// Neutral is not an alliance. A neutral companion must actually belong to
// the healer's party. Never apply this restriction to an explicit order.
export const canAutoRevive = (healer: WorldEntity, target: WorldEntity, timeSeconds: number, world: Diplomacy = {}) =>
  sharesAutonomousStoryline(healer, target) && !isSupportDeferred(target, timeSeconds)
  && (allied(world, healer, target) || ((healer.factionId === 'neutral' || target.factionId === 'neutral')
    && !hostile(world, healer, target) && Boolean(healer.partyId && healer.partyId === target.partyId)))

// This short-range alarm only interrupts attacks. Actual treatment has its
// own range, storyline, and per-tick assignment rules below.
export const hasUrgentHealingNeed = (
  entity: WorldEntity,
  entities: readonly WorldEntity[],
  hiddenEntityIds: ReadonlySet<string>,
  heal: HealingSpec,
  timeSeconds: number,
  world: Diplomacy = {},
  locks?: CommandLocks,
  assignments?: ReadonlyMap<string, HealingAssignment>,
) => entities.some(ally => (
  ally.id !== entity.id
  && ally.health > 0
  && sharesAutonomousStoryline(entity, ally)
  && !isDownedAt(ally, timeSeconds)
  && !locks?.narrativeLockedEntityIds.has(ally.id)
  && !locks?.reservePartyMemberIds.has(ally.id)
  && assignments?.get(ally.id) !== 'treated'
  && allied(world, ally, entity)
  && !hiddenEntityIds.has(ally.id)
  && !isSupportDeferred(ally, timeSeconds)
  && ally.health < ally.maxHealth * (heal.interruptAttackRatio ?? 0.75)
  && groundDistance(entity, ally) <= 16
))

type SupportContext = {
  world?: Diplomacy
  entity: WorldEntity
  index: number
  entities: readonly WorldEntity[]
  parties: readonly WorldParty[]
  locks: CommandLocks
  hiddenEntityIds: ReadonlySet<string>
  healingAssignments: ReadonlyMap<string, HealingAssignment>
  previousEscortId?: string
  enemy?: WorldEntity
  detectionRangeStuds: number
  attackRangeStuds: number
  timeSeconds: number
  downedAtSeconds: number
}

type SupportIntent =
  | { kind: 'treat'; allyIndex: number }
  | { kind: 'follow'; allyId: string; range: number; forHealing: boolean }
  | { kind: 'formation'; centerX: number; centerZ: number; enemy: WorldEntity }
  | { kind: 'defend'; enemy: WorldEntity }

/**
 * Called only after revival and explicit orders have yielded. Scan live allies
 * once in simulation order: an earlier healer can already have claimed a target.
 * Never mutate the shared assignment ledger or run movement/turning here.
 */
export const chooseSupportIntent = (supportHeal: HealingSpec, {
  world = {}, entity, index, entities, parties, locks, hiddenEntityIds, healingAssignments, previousEscortId,
  enemy, detectionRangeStuds, attackRangeStuds, timeSeconds, downedAtSeconds,
}: SupportContext): SupportIntent | undefined => {
  const healRange = supportHeal.rangeStuds
  const triggerRatio = supportHeal.triggerHealthRatio ?? 0.92
  const escortFrontline = supportHeal.escortFrontline !== false
  let injuredAllyIndex = -1
  let lowestRatio = triggerRatio
  let injuredAllyInRange = false
  let nearestFrontlineAlly: WorldEntity | undefined
  let nearestFrontlineDist = Infinity
  let previousFrontlineAlly: WorldEntity | undefined
  let previousFrontlineDist = Infinity
  let partyEscortLeader: WorldEntity | undefined
  let partyEscortLeaderDist = Infinity
  const escortParty = escortFrontline && entity.partyId
    ? parties.find(party => party.id === entity.partyId)
    : undefined
  const escortLeaderId = escortParty?.members.some(member => member.entityId === entity.id && member.status === 'active')
    ? escortParty.leaderId
    : undefined
  let knightSumX = 0
  let knightSumZ = 0
  let knightCount = 0
  const detectRange = Math.max(22, detectionRangeStuds)
  for (let allyIdx = 0; allyIdx < entities.length; allyIdx += 1) {
    if (allyIdx === index) continue
    const ally = entities[allyIdx]
    if (ally.health <= 0 || !allied(world, ally, entity) || hiddenEntityIds.has(ally.id)) continue
    if (!sharesAutonomousStoryline(entity, ally)) continue
    const allyDef = worldEntityDefinitionById.get(ally.definitionId)
    const d = groundDistance(entity, ally)
    if (escortFrontline && allyDef?.role === 'melee' && ally.transform.y < 1.5 && d <= 28) {
      knightSumX += ally.transform.x
      knightSumZ += ally.transform.z
      knightCount += 1
    }
    if (escortFrontline && ally.kind === 'actor' && !locks.narrativeLockedEntityIds.has(ally.id)
      && !locks.reservePartyMemberIds.has(ally.id) && !isDownedAt(ally, downedAtSeconds)) {
      if (ally.id === escortLeaderId) {
        partyEscortLeader = ally
        partyEscortLeaderDist = d
      }
      if (allyDef?.role !== 'utility') {
        if (d < nearestFrontlineDist) {
          nearestFrontlineDist = d
          nearestFrontlineAlly = ally
        }
        if (ally.id === previousEscortId) {
          previousFrontlineAlly = ally
          previousFrontlineDist = d
        }
      }
    }
    if (d > detectRange || Math.abs(ally.transform.y - entity.transform.y) >= 3.2) continue
    if (isSupportDeferred(ally, timeSeconds) || isDownedAt(ally, downedAtSeconds)
      || locks.narrativeLockedEntityIds.has(ally.id) || locks.reservePartyMemberIds.has(ally.id)) continue
    const ratio = ally.health / Math.max(1, ally.maxHealth)
    const inRange = d <= healRange
    const assignment = healingAssignments.get(ally.id)
    if (assignment === 'treated' || (assignment === 'approaching' && !inRange)) continue
    if (ratio < triggerRatio && ((inRange && !injuredAllyInRange) || (inRange === injuredAllyInRange && ratio < lowestRatio))) {
      lowestRatio = ratio
      injuredAllyIndex = allyIdx
      injuredAllyInRange = inRange
    }
  }

  if (injuredAllyIndex >= 0) {
    return injuredAllyInRange
      ? { kind: 'treat', allyIndex: injuredAllyIndex }
      : { kind: 'follow', allyId: entities[injuredAllyIndex].id, range: healRange, forHealing: true }
  }
  if (knightCount > 0 && enemy && (entity.autonomy.supportRepositionRetryAtSeconds ?? 0) <= timeSeconds) {
    return { kind: 'formation', centerX: knightSumX / knightCount, centerZ: knightSumZ / knightCount, enemy }
  }

  // The active party's leader wins. Otherwise only switch an eligible escort
  // if the challenger closes the gap by more than the hysteresis margin.
  if (partyEscortLeader) {
    nearestFrontlineAlly = partyEscortLeader
    nearestFrontlineDist = partyEscortLeaderDist
  } else if (previousFrontlineAlly && previousFrontlineDist <= nearestFrontlineDist + supportEscortSwitchMarginStuds) {
    nearestFrontlineAlly = previousFrontlineAlly
    nearestFrontlineDist = previousFrontlineDist
  }
  if (nearestFrontlineAlly && nearestFrontlineDist > priestEscortRangeStuds) {
    return { kind: 'follow', allyId: nearestFrontlineAlly.id, range: priestEscortRangeStuds, forHealing: false }
  }
  if (enemy && (!nearestFrontlineAlly || groundDistance(entity, enemy) <= attackRangeStuds)) {
    return { kind: 'defend', enemy }
  }
}

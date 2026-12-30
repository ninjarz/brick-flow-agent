import type { WorldEntity } from '../types/world'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { allied, hostile, protectedAlly, type Diplomacy } from './worldCombatDiplomacy'
import { isDownedAt, sharesAutonomousStoryline } from './worldCommandPolicy'
const catapultClusterLimit = 4
const catapultBonusPerUnit = 4.5

const distance2d = (a: WorldEntity['transform'], b: WorldEntity['transform']) => Math.hypot(a.x-b.x,a.z-b.z)
const compareByDecisionKey = (a: WorldEntity,b: WorldEntity) =>
  (a.autonomy.decisionKey ?? a.id).localeCompare(b.autonomy.decisionKey ?? b.id) || a.id.localeCompare(b.id)
export const findBestEnemy = (
  world: Diplomacy,
  entity: WorldEntity,
  entities: WorldEntity[],
  entityById: ReadonlyMap<string, WorldEntity>,
  timeSeconds: number,
  meleeAttackersByTargetId?: ReadonlyMap<string, number>,
  allEntities?: WorldEntity[],
  canTarget?: (candidate: WorldEntity) => boolean,
  getLightningClusterBonus?: (candidate: WorldEntity) => number,
  downedAtSeconds = Number.POSITIVE_INFINITY,
  maxLightningClusterBonus = Infinity,
) => {
  const entityDef = worldEntityDefinitionById.get(entity.definitionId)
  if (entityDef?.combat.behavior?.nonCombatant) return undefined
  const detectionRange = entityDef?.perception.detectionRangeStuds ?? 0
  const isCatapult = entity.definitionId === 'catapult'
  const isWallArcher = entity.definitionId === 'archer' && entity.transform.y >= 1.5
  const recentAttacker = !isCatapult && entity.combat.lastAttackerId
    && (entity.combat.lastDamagedAtSeconds ?? -Infinity) + 8 >= timeSeconds
    ? entities.find((candidate) => (
        candidate.id === entity.combat.lastAttackerId
        && sharesAutonomousStoryline(entity, candidate)
        && (entity.factionId === 'neutral' || hostile(world, entity, candidate))
        && !protectedAlly(world, entity, candidate)
        && candidate.health > 0
        && !isDownedAt(candidate, downedAtSeconds)
        && !worldEntityDefinitionById.get(candidate.definitionId)?.combat.behavior?.untargetable
        && (!canTarget || canTarget(candidate))
        && distance2d(entity.transform, candidate.transform) <= detectionRange * 1.5
      ))
    : undefined
  if (recentAttacker) return recentAttacker

  let best: WorldEntity | undefined
  let bestScore = Infinity
  const clusterSource = isCatapult ? (allEntities ?? entities) : undefined
  for (const candidate of entities) {
    const candidateDef = worldEntityDefinitionById.get(candidate.definitionId)
    if (
      candidate.id === entity.id
      || candidate.health <= 0
      || isDownedAt(candidate, downedAtSeconds)
      || candidateDef?.combat.behavior?.untargetable
      || !sharesAutonomousStoryline(entity, candidate)
      || !hostile(world, entity, candidate)
      || (canTarget && !canTarget(candidate))
    ) continue
    const distance = distance2d(entity.transform, candidate.transform)
    if (distance > detectionRange) continue
    const candidateTarget = candidate.activeCommand && 'target' in candidate.activeCommand
      ? candidate.activeCommand.target
      : undefined
    const threateningSelf = candidate.activeCommand?.type === 'attack'
      && candidateTarget?.kind === 'entity'
      && candidateTarget.id === entity.id
    const threateningTarget = candidateTarget?.kind === 'entity'
      ? entityById.get(candidateTarget.id)
      : undefined
    const threateningAlly = candidate.activeCommand?.type === 'attack'
      && threateningTarget && allied(world, threateningTarget, entity)
    const healthRatio = candidate.health / Math.max(1, candidate.maxHealth)
    const isMelee = !entityDef?.combat.projectileKind
    // TABS anti-clumping: outer melee units peel off to flank/engage less-crowded enemies
    const crowdingCount = isMelee && meleeAttackersByTargetId
      ? (meleeAttackersByTargetId.get(candidate.id) ?? 0)
      : 0
    const crowdingPenalty = crowdingCount >= 3 ? (crowdingCount - 2) * 3.5 : 0
    // Wall archers prioritize high-value siege/support/ranged targets
    const highValueBonus = isWallArcher
      ? (candidateDef?.role === 'siege' ? 4.0 : candidateDef?.role === 'utility' ? 2.5 : candidateDef?.role === 'ranged' ? 1.5 : 0)
      : 0
    const lowThreatPenalty = candidateDef?.combat.behavior?.lowThreatPriority ? detectionRange * 1.5 : 0
    const baseScore = distance
      + healthRatio * 1.5
      + (isMelee ? Math.abs(candidate.transform.y - entity.transform.y) * 1.5 : 0)
      + crowdingPenalty
      + lowThreatPenalty
    const supportBonus = entityDef?.combat.defense && threateningAlly && threateningTarget
      && worldEntityDefinitionById.get(threateningTarget.definitionId)?.support ? 4 : 0
    // Free-battle frontliners intercept threats to a wounded ally before
    // spending another slot on an already surrounded opponent.
    const coverBonus = isMelee && entity.controller === 'rule' && !entity.storylineId
      && threateningAlly && threateningTarget && !threateningSelf
      && threateningTarget.health > 0 && threateningTarget.health <= threateningTarget.maxHealth * .3
      && !isDownedAt(threateningTarget, downedAtSeconds) && crowdingCount < 2 ? 4 : 0
    const selfBonus = threateningSelf ? detectionRange * 2 : 0
    const allyBonus = threateningAlly ? detectionRange + coverBonus : 0
    // Keep the same subtraction order as the final score, including for ties.
    // A full chain or four nearby allies is the most a candidate can gain.
    const elevationBonus = isCatapult && candidate.transform.y >= 1.5 ? 3.5 : 0
    if (clusterSource || getLightningClusterBonus) {
      const maxBonus = clusterSource
        ? catapultClusterLimit * catapultBonusPerUnit + elevationBonus
        : maxLightningClusterBonus
      if (baseScore - maxBonus - highValueBonus - supportBonus - selfBonus - allyBonus > bestScore) continue
    }
    // TABS catapult targeting: prioritize dense enemy clusters and wall-perched defenders
    let clusterBonus = getLightningClusterBonus?.(candidate) ?? 0
    if (isCatapult && clusterSource) {
      let nearbyEnemies = 0
      for (let i = 0; i < clusterSource.length; i += 1) {
        const other = clusterSource[i]
        if (other.id === candidate.id || other.health <= 0 || isDownedAt(other, downedAtSeconds) || !allied(world, other, candidate)) continue
        if (distance2d(candidate.transform, other.transform) <= 3.6) {
          nearbyEnemies += 1
          if (nearbyEnemies >= catapultClusterLimit) break
        }
      }
      clusterBonus = nearbyEnemies * catapultBonusPerUnit + elevationBonus
    }
    const score = baseScore - clusterBonus - highValueBonus - supportBonus - selfBonus - allyBonus
    if (score > bestScore || (score === bestScore && best && compareByDecisionKey(candidate, best) >= 0)) continue
    best = candidate
    bestScore = score
  }
  return best
}

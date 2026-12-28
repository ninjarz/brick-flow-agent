import { readBuffs } from './battleEffects'
import { normalizeWorldFactions, normalizeFactionRelations } from './worldFactions'
import { ceasefire } from './worldCeasefire'
import { isJourneyWestAsset, migrateJourneyWestExile } from './journeyWestExile'
import { migrateJourneyWestSupport } from './journeyWestSupport'
import { resumeJourneyWestShrineEscort } from './journeyWestShrineResume'
import { parseStoredVoyage } from './worldVoyageStorage'
import { isWorldCoordinate } from './worldCoordinates'
import type { WorldEntity, WorldEntityCommand, WorldEntityControllerKind, WorldEntityGoal, WorldDirectorEntry, WorldDirectorEvent, WorldDirectorCheckpoint, WorldPlayerControlScope, WorldScenarioAction, WorldScenarioAiConfig, WorldScenarioConditionGroup, WorldScenarioDialogueLine, WorldScenarioTrigger, WorldSettings, WorldState, WorldTargetRef } from '../types/world'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { isWorldProjectileKind } from '../data/worldProjectileProfiles'
import { createWorldEntityGoal, normalizeWorldCharacterSpark, normalizeWorldEntityGoals } from './worldCharacter'
import { normalizeWorldClue } from './worldClues'
import { resolveOverlappingWorldEntities } from './worldEntityCollision'

import { createWorldEntity } from './worldEntityCore'
import { parseStoredScenarioGraph, parseStoredScenarioGraphState, type ScenarioGraphParsers } from './worldScenarioGraphStorage'
import { graphReferencedEntityIds } from './worldScenarioGraph'
import {
  parseStoredScenarioAreas,
  parseStoredScenarioExtensionAction,
  parseStoredScenarioExtensionCondition,
  scenarioActionEntityIds,
} from './worldScenarioExtensions'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const isController = (value: unknown): value is WorldEntityControllerKind =>
  value === 'rule' || value === 'player' || value === 'ai'

const parseTargetRef = (value: unknown): WorldTargetRef | undefined => {
  if (!isRecord(value) || typeof value.id !== 'string' || !value.id.trim()) return undefined
  if (!['entity', 'brick', 'structure', 'waypoint'].includes(String(value.kind))) return undefined
  return { kind: value.kind as WorldTargetRef['kind'], id: value.id.trim() } as WorldTargetRef
}

const parseStoredScenarioConditions = (
  value: unknown,
): WorldScenarioConditionGroup | undefined => {
  if (!isRecord(value) || (value.mode !== 'all' && value.mode !== 'any') || !Array.isArray(value.conditions)) return undefined
  const conditions = value.conditions.flatMap((condition): WorldScenarioConditionGroup['conditions'] => {
    if (!isRecord(condition) || typeof condition.type !== 'string') return []
    if (condition.type === 'affinity' && typeof condition.actorId === 'string' && typeof condition.targetId === 'string' &&
      (condition.comparison === 'gte' || condition.comparison === 'lte') && isFiniteNumber(condition.value)) {
      return [{ type: 'affinity', actorId: condition.actorId, targetId: condition.targetId, comparison: condition.comparison, value: Math.max(-100, Math.min(100, condition.value)) }]
    }
    if (condition.type === 'health-ratio' && typeof condition.entityId === 'string' &&
      (condition.comparison === 'gte' || condition.comparison === 'lte') && isFiniteNumber(condition.value)) {
      return [{ type: 'health-ratio', entityId: condition.entityId, comparison: condition.comparison, value: Math.max(0, Math.min(1, condition.value)) }]
    }
    if (condition.type === 'faction' && typeof condition.entityId === 'string' && typeof condition.factionId === 'string') {
      return [{ type: 'faction', entityId: condition.entityId, factionId: condition.factionId.slice(0, 80) }]
    }
    if (condition.type === 'party-member' && typeof condition.entityId === 'string') {
      return [{
        type: 'party-member',
        entityId: condition.entityId,
        ...(typeof condition.leaderId === 'string' ? { leaderId: condition.leaderId } : {}),
        ...(condition.status === 'active' || condition.status === 'reserve' ? { status: condition.status } : {}),
      }]
    }
    if (condition.type === 'clue' && typeof condition.entityId === 'string' && typeof condition.clueId === 'string') {
      return [{
        type: 'clue',
        entityId: condition.entityId,
        clueId: condition.clueId.trim().slice(0, 160),
        ...(isFiniteNumber(condition.minimumConfidence)
          ? { minimumConfidence: Math.max(0, Math.min(1, condition.minimumConfidence)) }
          : {}),
      }]
    }
    if (condition.type === 'scenario-outcome' && typeof condition.scenarioId === 'string') {
      return [{
        type: 'scenario-outcome',
        scenarioId: condition.scenarioId,
        ...(typeof condition.outcomeId === 'string' ? { outcomeId: condition.outcomeId.slice(0, 180) } : {}),
      }]
    }
    if (condition.type === 'visibility' && typeof condition.visible === 'boolean') {
      const target = parseTargetRef(condition.target)
      return target && target.kind !== 'waypoint' ? [{ type: 'visibility', target, visible: condition.visible }] : []
    }
    if (condition.type === 'entity-alive' && typeof condition.entityId === 'string' && typeof condition.alive === 'boolean') {
      return [{ type: 'entity-alive', entityId: condition.entityId, alive: condition.alive }]
    }
    const extension = parseStoredScenarioExtensionCondition(condition)
    return extension ? [extension] : []
  }).slice(0, 20)
  if (conditions.length === 0) return undefined
  return {
    mode: value.mode,
    ...(value.negate === true ? { negate: true } : {}),
    conditions,
  }
}

const parseStoredScenarioActionTiming = (value: Record<string, unknown>) => (
  isFiniteNumber(value.delaySeconds) && value.delaySeconds > 0
    ? { delaySeconds: Math.min(120, value.delaySeconds) }
    : {}
)

const parseStoredCommand = (value: unknown): WorldEntityCommand | undefined => {
  if (!isRecord(value) || typeof value.type !== 'string') return undefined
  if (value.type === 'stop') return { type: 'stop' }
  if (value.type === 'wander') {
    return isFiniteNumber(value.seed) ? { type: 'wander', seed: value.seed } : { type: 'wander' }
  }
  if (value.type === 'patrol' && Array.isArray(value.waypointIds)) {
    const waypointIds = value.waypointIds.filter((id): id is string => typeof id === 'string' && Boolean(id.trim())).map((id) => id.trim()).slice(0, 32)
    return waypointIds.length > 0 ? { type: 'patrol', waypointIds } : undefined
  }
  const target = parseTargetRef(value.target)
  if (!target || !['move', 'attack', 'revive', 'guard', 'follow', 'interact'].includes(value.type)) return undefined
  if (value.type === 'attack' && !['entity', 'brick', 'structure'].includes(target.kind)) return undefined
  if (value.type === 'revive') {
    return target.kind === 'entity'
      ? { type: 'revive', target, ...(value.autonomous === true ? { autonomous: true } : {}) }
      : undefined
  }
  if (value.type === 'attack' && target.kind !== 'waypoint') {
    return { type: 'attack', target, ...(value.autonomous === true ? { autonomous: true } : {}) }
  }
  if (value.type === 'follow') {
    return target.kind === 'entity'
      ? { type: 'follow', target, ...(value.autonomous === true ? { autonomous: true } : {}) }
      : undefined
  }
  if (value.type === 'move') return {
    type: 'move', target, ...(value.procession === true ? { procession: true } : {}), ...(value.engage === true ? { engage: true } : {}),
    ...(value.autonomous === true ? { autonomous: true } : {}),
  }
  if (value.type === 'interact') {
    const speechText = typeof value.speechText === 'string' ? value.speechText.trim().slice(0, 180) : ''
    return { type: value.type, target, ...(speechText ? { speechText } : {}) }
  }
  return { type: value.type, target } as WorldEntityCommand
}

const parseStoredEntity = (value: unknown, elapsedSeconds: number): WorldEntity | undefined => {
  if (!isRecord(value) || typeof value.id !== 'string' || !value.id.trim()) return undefined
  if (typeof value.definitionId !== 'string' || typeof value.name !== 'string' || !value.name.trim()) return undefined
  const definition = worldEntityDefinitionById.get(value.definitionId)
  if (!definition || !isRecord(value.transform)) return undefined
  if (!isWorldCoordinate(value.transform.x) || !isWorldCoordinate(value.transform.y) || !isWorldCoordinate(value.transform.z)) return undefined
  if (!isFiniteNumber(value.transform.rotationRadians)) return undefined
  const decisionKey = isRecord(value.autonomy) && typeof value.autonomy.decisionKey === 'string'
    ? value.autonomy.decisionKey.slice(0, 160).trim() || undefined
    : undefined
  const entity = createWorldEntity(definition, {
    decisionKey,
    id: value.id.trim(),
    name: value.name,
    description: typeof value.description === 'string' ? value.description : definition.description,
    factionId: typeof value.factionId === 'string' ? value.factionId.slice(0, 80) : 'neutral',
    controller: isController(value.controller) && value.controller !== 'ai' ? value.controller : 'rule',
    transform: value.transform,
  })
  // Story bosses can override their unit template. Preserve that denominator
  // for health-threshold triggers, using the same ceiling as set-health.
  const maxHealth = isFiniteNumber(value.maxHealth) && value.maxHealth >= 1 && value.maxHealth <= 100_000
    ? value.maxHealth
    : definition.combat.maxHealth
  const health = isFiniteNumber(value.health) ? Math.max(0, Math.min(maxHealth, value.health)) : maxHealth
  const behaviorStates: WorldEntity['behaviorState'][] = ['idle', 'moving', 'following', 'guarding', 'attacking', 'reviving', 'blocked', 'dead']
  const behaviorState = health <= 0
    ? 'dead'
    : behaviorStates.includes(value.behaviorState as WorldEntity['behaviorState']) ? value.behaviorState as WorldEntity['behaviorState'] : 'idle'
  const commandQueue = Array.isArray(value.commandQueue)
    ? value.commandQueue.map(parseStoredCommand).filter((command): command is WorldEntityCommand => Boolean(command)).slice(0, 20)
    : []
  const activeCommand = parseStoredCommand(value.activeCommand)
  const totals = isRecord(value.combat) && isRecord(value.combat.totals) ? value.combat.totals : undefined
  const storedMind = isRecord(value.mind) ? value.mind : undefined
  const storedSpark = storedMind && isRecord(storedMind.spark) ? storedMind.spark : undefined
  const parseStoredGoal = (goal: unknown): WorldEntityGoal | undefined => {
    if (!isRecord(goal)
      || typeof goal.summary !== 'string'
      || !['seed', 'player', 'scenario', 'ai'].includes(String(goal.source))
      || !isFiniteNumber(goal.updatedAtSeconds)) return undefined
    const commandTypes: WorldEntityCommand['type'][] = [
      'stop', 'wander', 'move', 'attack', 'revive', 'guard', 'follow', 'interact', 'patrol',
    ]
    return createWorldEntityGoal(
      goal.summary,
      goal.source as WorldEntityGoal['source'],
      goal.updatedAtSeconds,
      parseTargetRef(goal.target),
      commandTypes.includes(goal.commandType as WorldEntityCommand['type'])
        ? goal.commandType as WorldEntityCommand['type']
        : undefined,
    )
  }
  const storedGoals = normalizeWorldEntityGoals([
    ...(storedMind && Array.isArray(storedMind.goals) ? storedMind.goals.map(parseStoredGoal) : []),
    // Backward compatibility: focus was the single-goal format used before agendas.
    ...(storedMind && isRecord(storedMind.focus) ? [parseStoredGoal(storedMind.focus)] : []),
  ])
  return {
    ...entity,
    ...(typeof value.storylineId === 'string' && value.storylineId.trim() ? { storylineId: value.storylineId.slice(0, 160) } : {}),
    ...(isFiniteNumber(value.visualScale) && value.visualScale >= 0.5 && value.visualScale <= 2.5 ? { visualScale: value.visualScale } : {}),
    maxHealth,
    health,
    commandQueue,
    ...(activeCommand ? { activeCommand } : {}),
    navigation: { status: 'idle', path: [], pathIndex: 0 },
    behaviorState,
    combat: {
      ...(totals ? {
        totals: {
          damage: isFiniteNumber(totals.damage) ? Math.max(0, totals.damage) : 0,
          healing: isFiniteNumber(totals.healing) ? Math.max(0, totals.healing) : 0,
          defeats: isFiniteNumber(totals.defeats) ? Math.max(0, Math.floor(totals.defeats)) : 0,
        },
      } : {}),
      ...(isRecord(value.combat) && isRecord(value.combat.autoSkillReadyAt) ? {
        autoSkillReadyAt: Object.fromEntries(Object.entries(value.combat.autoSkillReadyAt)
          .filter((pair): pair is [string, number] => isFiniteNumber(pair[1]) && pair[1] >= 0)),
      } : {}),
      buffs: isRecord(value.combat) ? readBuffs(value.combat.buffs, elapsedSeconds) : undefined,
      cooldownRemainingSeconds: isRecord(value.combat) && isFiniteNumber(value.combat.cooldownRemainingSeconds)
        ? Math.max(0, value.combat.cooldownRemainingSeconds)
        : 0,
      ...(isRecord(value.combat) && typeof value.combat.attackTargetId === 'string'
        ? { attackTargetId: value.combat.attackTargetId }
        : {}),
      ...(isRecord(value.combat) && typeof value.combat.lastAttackerId === 'string'
        ? { lastAttackerId: value.combat.lastAttackerId }
        : {}),
      ...(isRecord(value.combat) && isFiniteNumber(value.combat.lastDamagedAtSeconds)
        ? { lastDamagedAtSeconds: Math.max(0, value.combat.lastDamagedAtSeconds) }
        : {}),
      ...(isRecord(value.combat) && isFiniteNumber(value.combat.lastDamageAmount)
        ? { lastDamageAmount: Math.max(0, value.combat.lastDamageAmount) }
        : {}),
      ...(isRecord(value.combat) && isFiniteNumber(value.combat.damageIndicatorExpiresAtSeconds)
        ? { damageIndicatorExpiresAtSeconds: Math.max(0, value.combat.damageIndicatorExpiresAtSeconds) }
        : {}),
      ...(isRecord(value.combat) && isFiniteNumber(value.combat.deferSupportUntilSeconds)
        ? { deferSupportUntilSeconds: Math.min(elapsedSeconds + 30, Math.max(0, value.combat.deferSupportUntilSeconds)) }
        : {}),
      ...(isRecord(value.combat) && isRecord(value.combat.interruptedDuel)
        && typeof value.combat.interruptedDuel.actionId === 'string' && typeof value.combat.interruptedDuel.targetId === 'string'
        && isFiniteNumber(value.combat.downedUntilSeconds) && health > 0
        ? { interruptedDuel: { actionId: value.combat.interruptedDuel.actionId, targetId: value.combat.interruptedDuel.targetId } } : {}),
      ...(isRecord(value.combat) && isFiniteNumber(value.combat.downedUntilSeconds) && health > 0
        ? { downedUntilSeconds: Math.max(0, value.combat.downedUntilSeconds) }
        : {}),
    },
    ...(value.essential === true ? { essential: true } : {}),
    ...(Array.isArray(value.areaIds)
      ? { areaIds: value.areaIds.filter((id): id is string => typeof id === 'string').slice(0, 32) }
      : {}),
    autonomy: {
      ...entity.autonomy,
      ...(isRecord(value.autonomy) && value.autonomy.holdPositionWhenIdle === true ? { holdPositionWhenIdle: true } : {}),
      ...(isRecord(value.autonomy) && value.autonomy.raisedRoadRoutes === true ? { raisedRoadRoutes: true } : {}),
      ...(isRecord(value.autonomy) && value.autonomy.longPlayerRoutes === true ? { longPlayerRoutes: true } : {}),
      nextDecisionAtSeconds: isRecord(value.autonomy) && isFiniteNumber(value.autonomy.nextDecisionAtSeconds)
        ? Math.max(0, value.autonomy.nextDecisionAtSeconds)
        : entity.autonomy.nextDecisionAtSeconds,
      home: isRecord(value.autonomy) && isRecord(value.autonomy.home)
        && isWorldCoordinate(value.autonomy.home.x) && isWorldCoordinate(value.autonomy.home.z)
        ? { x: value.autonomy.home.x, z: value.autonomy.home.z }
        : { x: entity.transform.x, z: entity.transform.z },
    },
    mind: {
      spark: normalizeWorldCharacterSpark({
        motive: typeof storedSpark?.motive === 'string' ? storedSpark.motive : undefined,
        temperament: typeof storedSpark?.temperament === 'string' ? storedSpark.temperament : undefined,
        voice: typeof storedSpark?.voice === 'string' ? storedSpark.voice : undefined,
        initiative: isFiniteNumber(storedSpark?.initiative) ? storedSpark.initiative : undefined,
      }, definition),
      goals: storedGoals,
    },
  }
}

const eventTypes = new Set<WorldState['events'][number]['type']>([
  'attack', 'projectile-impact', 'damage', 'miss', 'defeated', 'heal', 'revive', 'brick-hit', 'structure-hit', 'interaction', 'object-interaction', 'command-issued', 'command-complete',
  'area-enter', 'area-exit', 'health-threshold', 'stage-timer', 'downed',
])

const parseStoredTrigger = (value: Record<string, unknown>, allowAlternatives = true): WorldScenarioTrigger => ({
  eventType: value.eventType as WorldState['events'][number]['type'],
  ...(typeof value.actorId === 'string' ? { actorId: value.actorId } : {}),
  ...(typeof value.targetId === 'string' ? { targetId: value.targetId } : {}),
  ...(typeof value.commandType === 'string' ? { commandType: value.commandType as WorldEntityCommand['type'] } : {}),
  ...(isFiniteNumber(value.minimumAffinity)
    ? { minimumAffinity: Math.max(-100, Math.min(100, value.minimumAffinity)) }
    : {}),
  ...(allowAlternatives && parseStoredScenarioConditions(value.readyWhen)
    ? { readyWhen: parseStoredScenarioConditions(value.readyWhen) }
    : {}),
  ...(allowAlternatives && parseStoredScenarioConditions(value.cancelWhen)
    ? { cancelWhen: parseStoredScenarioConditions(value.cancelWhen) }
    : {}),
  ...(parseStoredScenarioConditions(value.conditions)
    ? { conditions: parseStoredScenarioConditions(value.conditions) }
    : {}),
  ...(isFiniteNumber(value.threshold) && value.threshold > 0 && value.threshold <= 1 ? { threshold: value.threshold } : {}),
  ...(isFiniteNumber(value.delaySeconds) && value.delaySeconds >= 0 ? { delaySeconds: Math.min(3_600, value.delaySeconds) } : {}),
  ...(allowAlternatives && Array.isArray(value.alternatives)
    ? {
        alternatives: value.alternatives.flatMap((alternative) => (
          isRecord(alternative) && eventTypes.has(alternative.eventType as WorldState['events'][number]['type'])
            ? [parseStoredTrigger(alternative, false)]
            : []
        )).slice(0, 8),
      }
    : {}),
})

const parseStoredEvents = (value: unknown): WorldState['events'] => !Array.isArray(value) ? [] : value.slice(-500).flatMap((event): WorldState['events'] => {
  if (!isRecord(event) || typeof event.id !== 'string' || !event.id.trim() || !isFiniteNumber(event.timeSeconds) ||
    !eventTypes.has(event.type as WorldState['events'][number]['type']) || typeof event.actorId !== 'string') return []
  const parsed: WorldState['events'][number] = {
    id: event.id.slice(0, 180), timeSeconds: Math.max(0, event.timeSeconds),
    type: event.type as WorldState['events'][number]['type'], actorId: event.actorId.slice(0, 180),
  }
  for (const key of ['actorName', 'targetId', 'targetName', 'dialogueText', 'dialogueSpeakerId', 'dialogueListenerId'] as const) {
    if (typeof event[key] === 'string') parsed[key] = event[key].slice(0, key === 'dialogueText' ? 2000 : 180)
  }
  if (isFiniteNumber(event.amount)) parsed.amount = event.amount
  if (isFiniteNumber(event.threshold)) parsed.threshold = event.threshold
  if (typeof event.commandType === 'string' && ['stop', 'wander', 'move', 'attack', 'revive', 'guard', 'follow', 'interact', 'patrol'].includes(event.commandType)) parsed.commandType = event.commandType as WorldEntityCommand['type']
  if (isController(event.commandSource)) parsed.commandSource = event.commandSource
  if (typeof event.objectAction === 'string' && ['open', 'close', 'toggle', 'power-on', 'power-off', 'inspect'].includes(event.objectAction)) parsed.objectAction = event.objectAction as NonNullable<typeof parsed.objectAction>
  if (isWorldProjectileKind(event.projectileKind)) parsed.projectileKind = event.projectileKind
  for (const key of ['origin', 'impactPoint'] as const) {
    const point = event[key]
    if (isRecord(point) && isWorldCoordinate(point.x) && isWorldCoordinate(point.y) && isWorldCoordinate(point.z)) parsed[key] = { x: point.x, y: point.y, z: point.z }
  }
  return [parsed]
})

const normalizeArrayRecord = <T>(value: unknown, predicate: (item: unknown) => item is T) => {
  if (!isRecord(value)) return {} as Record<string, T[]>
  return Object.fromEntries(Object.entries(value).map(([key, items]) => [
    key,
    Array.isArray(items) ? items.filter(predicate).slice(-80) : [],
  ]))
}

const isStoredMemory = (value: unknown): value is WorldState['narrative']['memoriesByEntityId'][string][number] =>
  isRecord(value) && typeof value.id === 'string' && typeof value.eventId === 'string' &&
  typeof value.entityId === 'string' && isFiniteNumber(value.timeSeconds) && eventTypes.has(value.type as never) &&
  [1, 2, 3].includes(Number(value.importance)) &&
  (value.content === undefined || typeof value.content === 'string') &&
  (value.tags === undefined || (Array.isArray(value.tags) && value.tags.every((tag) => typeof tag === 'string')))

const isStoredClue = (value: unknown): value is WorldState['narrative']['cluesByEntityId'][string][number] =>
  isRecord(value)
  && typeof value.id === 'string'
  && typeof value.holderId === 'string'
  && typeof value.text === 'string'
  && ['fact', 'rumor', 'secret'].includes(String(value.kind))
  && isFiniteNumber(value.confidence)
  && Array.isArray(value.tags)
  && value.tags.every((tag) => typeof tag === 'string')
  && isFiniteNumber(value.learnedAtSeconds)

const normalizeStoredClues = (value: unknown): WorldState['narrative']['cluesByEntityId'] => {
  if (!isRecord(value)) return {}
  return Object.fromEntries(Object.entries(value).map(([holderId, clues]) => [
    holderId,
    Array.isArray(clues)
      ? clues
          .filter(isStoredClue)
          .map((clue) => normalizeWorldClue({ ...clue, holderId }))
          .slice(-32)
      : [],
  ]))
}

const isStoredStory = (value: unknown): value is WorldState['narrative']['stories'][number] =>
  isRecord(value) && typeof value.id === 'string' && typeof value.title === 'string' && typeof value.body === 'string' &&
  isFiniteNumber(value.createdAtSeconds) && Array.isArray(value.eventIds) && value.eventIds.every((id) => typeof id === 'string') &&
  (value.characterIds === undefined || (Array.isArray(value.characterIds) && value.characterIds.every((id) => typeof id === 'string'))) &&
  (value.blocks === undefined || (Array.isArray(value.blocks) && value.blocks.every((block) => (
    isRecord(block) && (
      (block.type === 'narration' && typeof block.text === 'string') ||
      (block.type === 'dialogue' && typeof block.speakerId === 'string' && typeof block.text === 'string')
    )
  )))) &&
  (value.chapterNumber === undefined || (isFiniteNumber(value.chapterNumber) && value.chapterNumber >= 1)) &&
  (value.source === 'local' || value.source === 'ai')

const normalizeRelationships = (value: unknown): WorldState['narrative']['relationshipsByEntityId'] => {
  if (!isRecord(value)) return {}
  return Object.fromEntries(Object.entries(value).map(([observerId, targets]) => {
    if (!isRecord(targets)) return [observerId, {}]
    const normalizedTargets = Object.fromEntries(Object.entries(targets).flatMap(([targetId, relationship]) => {
      if (!isRecord(relationship) || !isFiniteNumber(relationship.affinity) || !isFiniteNumber(relationship.encounters)) return []
      if (!eventTypes.has(relationship.lastEventType as WorldState['events'][number]['type'])) return []
      return [[targetId, {
        targetEntityId: typeof relationship.targetEntityId === 'string' ? relationship.targetEntityId : targetId,
        affinity: Math.max(-100, Math.min(100, relationship.affinity)),
        trust: isFiniteNumber(relationship.trust)
          ? Math.max(0, Math.min(100, relationship.trust))
          : Math.max(0, Math.min(100, relationship.affinity)),
        hostility: isFiniteNumber(relationship.hostility)
          ? Math.max(0, Math.min(100, relationship.hostility))
          : Math.max(0, Math.min(100, -relationship.affinity)),
        fear: isFiniteNumber(relationship.fear)
          ? Math.max(0, Math.min(100, relationship.fear))
          : 0,
        repeatedInteractionCount: isFiniteNumber(relationship.repeatedInteractionCount)
          ? Math.max(0, Math.min(20, Math.floor(relationship.repeatedInteractionCount)))
          : 0,
        encounters: Math.max(0, Math.floor(relationship.encounters)),
        lastEventType: relationship.lastEventType as WorldState['events'][number]['type'],
        updatedAtSeconds: isFiniteNumber(relationship.updatedAtSeconds) ? Math.max(0, relationship.updatedAtSeconds) : 0,
      }]]
    }))
    return [observerId, normalizedTargets]
  }))
}

const cleanStoredText = (value: unknown, maxLength: number) => (
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, maxLength) : ''
)

const parseStoredDirectorEvent = (value: Record<string, unknown>): WorldDirectorEvent | undefined => {
  if (value.type === 'narration') {
    const text = cleanStoredText(value.text, 500)
    return text ? { type: value.type, text } : undefined
  }
  if (value.type === 'dialogue') {
    const speakerId = cleanStoredText(value.speakerId, 160)
    const listenerId = cleanStoredText(value.listenerId, 160)
    const text = cleanStoredText(value.text, 180)
    return speakerId && text
      ? { type: value.type, speakerId, ...(listenerId && listenerId !== speakerId ? { listenerId } : {}), text }
      : undefined
  }
  if (value.type === 'command') {
    const entityId = cleanStoredText(value.entityId, 160)
    const command = parseStoredCommand(value.command)
    const directorCommand = command && command.type !== 'patrol'
      && (!('target' in command) || command.target.kind !== 'waypoint')
      ? command
      : undefined
    return entityId && directorCommand ? { type: value.type, entityId, command: directorCommand } : undefined
  }
  if (value.type === 'relationship') {
    const fromId = cleanStoredText(value.fromId, 160)
    const toId = cleanStoredText(value.toId, 160)
    const delta = isFiniteNumber(value.delta) ? Math.max(-10, Math.min(10, Math.round(value.delta))) : 0
    const reason = cleanStoredText(value.reason, 120)
    return fromId && toId && fromId !== toId && delta !== 0
      ? { type: value.type, fromId, toId, delta, reason }
      : undefined
  }
  if (value.type === 'choice') {
    const label = cleanStoredText(value.label, 48)
    const suggestedInput = cleanStoredText(value.suggestedInput, 240)
    return label && suggestedInput ? { type: value.type, label, suggestedInput } : undefined
  }
  if (value.type === 'end') {
    const summary = cleanStoredText(value.summary, 300)
    return summary ? { type: value.type, summary } : undefined
  }
  return undefined
}

const parseStoredDirectorEntry = (value: unknown): WorldDirectorEntry | undefined => {
  if (!isRecord(value) || typeof value.id !== 'string') return undefined
  const event = parseStoredDirectorEvent(value)
  if (!event) return undefined
  return {
    ...event,
    id: value.id.slice(0, 180),
    ...(['accepted', 'rejected'].includes(String(value.status)) ? { status: value.status as 'accepted' | 'rejected' } : {}),
    ...(typeof value.detail === 'string' ? { detail: value.detail.slice(0, 160) } : {}),
    ...(isFiniteNumber(value.before) ? { before: Math.max(-100, Math.min(100, value.before)) } : {}),
    ...(isFiniteNumber(value.after) ? { after: Math.max(-100, Math.min(100, value.after)) } : {}),
    ...(isRecord(value.execution)
      && ['queued', 'approaching', 'acting', 'speaking', 'confirmed', 'failed', 'skipped'].includes(String(value.execution.phase))
      ? { execution: {
          phase: value.execution.phase as NonNullable<WorldDirectorEntry['execution']>['phase'],
          attempt: isFiniteNumber(value.execution.attempt) ? Math.max(1, Math.floor(value.execution.attempt)) : 1,
          ...(isFiniteNumber(value.execution.startedAtSeconds) ? { startedAtSeconds: Math.max(0, value.execution.startedAtSeconds) } : {}),
          ...(isFiniteNumber(value.execution.finishedAtSeconds) ? { finishedAtSeconds: Math.max(0, value.execution.finishedAtSeconds) } : {}),
          ...(typeof value.execution.retryable === 'boolean' ? { retryable: value.execution.retryable } : {}),
        } }
      : {}),
  } as WorldDirectorEntry
}

const parseStoredDirectorTurns = (value: unknown, planId: string): WorldState['narrative']['directorTurns'] => (
  Array.isArray(value) ? value.flatMap((turn) => {
    if (!isRecord(turn) || typeof turn.id !== 'string' || !isFiniteNumber(turn.createdAtSeconds)) return []
    const playerText = cleanStoredText(turn.playerText, 800)
    if (!playerText || !['completed', 'stopped', 'failed'].includes(String(turn.status))) return []
    const storedContextStats = isRecord(turn.contextStats) ? turn.contextStats : undefined
    const contextStats = storedContextStats
      && isFiniteNumber(storedContextStats.messageCount)
      && isFiniteNumber(storedContextStats.estimatedInputTokens)
      && isFiniteNumber(storedContextStats.rawTurnCount)
      && isFiniteNumber(storedContextStats.memoryTurnCount)
      ? {
          messageCount: Math.max(0, Math.floor(storedContextStats.messageCount)),
          estimatedInputTokens: Math.max(0, Math.floor(storedContextStats.estimatedInputTokens)),
          rawTurnCount: Math.max(0, Math.floor(storedContextStats.rawTurnCount)),
          memoryTurnCount: Math.max(0, Math.floor(storedContextStats.memoryTurnCount)),
          ...(typeof storedContextStats.compactionTriggered === 'boolean'
            ? { compactionTriggered: storedContextStats.compactionTriggered }
            : {}),
          ...(isFiniteNumber(storedContextStats.inputTokens) ? { inputTokens: Math.max(0, Math.floor(storedContextStats.inputTokens)) } : {}),
          ...(isFiniteNumber(storedContextStats.outputTokens) ? { outputTokens: Math.max(0, Math.floor(storedContextStats.outputTokens)) } : {}),
          ...(isFiniteNumber(storedContextStats.cachedTokens) ? { cachedTokens: Math.max(0, Math.floor(storedContextStats.cachedTokens)) } : {}),
          ...(isFiniteNumber(storedContextStats.totalTokens) ? { totalTokens: Math.max(0, Math.floor(storedContextStats.totalTokens)) } : {}),
        }
      : undefined
    const checkpoint = parseStoredDirectorCheckpoint(turn.checkpoint, planId)
    return [{
      id: turn.id.slice(0, 180),
      playerText,
      ...(turn.origin === 'autonomous' ? { origin: 'autonomous' as const } : {}),
      entries: Array.isArray(turn.entries)
        ? turn.entries.flatMap((entry) => {
            const parsed = parseStoredDirectorEntry(entry)
            return parsed ? [parsed] : []
          }).slice(-20)
        : [],
      createdAtSeconds: Math.max(0, turn.createdAtSeconds),
      status: turn.status as 'completed' | 'stopped' | 'failed',
      ...(typeof turn.reasoning === 'string' ? { reasoning: turn.reasoning.slice(0, 20_000) } : {}),
      ...(typeof turn.requestMessage === 'string' ? { requestMessage: turn.requestMessage.slice(0, 60_000) } : {}),
      ...(typeof turn.responseMessage === 'string' ? { responseMessage: turn.responseMessage.slice(0, 30_000) } : {}),
      ...(Array.isArray(turn.validationIssues) ? {
        validationIssues: turn.validationIssues.flatMap((issue) => (
          isRecord(issue)
          && isFiniteNumber(issue.lineNumber)
          && typeof issue.code === 'string'
          && typeof issue.raw === 'string'
            ? [{
                lineNumber: Math.max(0, Math.floor(issue.lineNumber)),
                code: issue.code.slice(0, 80),
                raw: issue.raw.slice(0, 500),
              }]
            : []
        )).slice(-20),
      } : {}),
      ...(contextStats ? { contextStats } : {}),
      ...(typeof turn.error === 'string' ? { error: turn.error.slice(0, 300) } : {}),
      ...(checkpoint ? { checkpoint } : {}),
    }]
  }).slice(-100) : []
)

const parseStoredScenarioAction = (action: unknown): WorldScenarioAction[] => {
  if (!isRecord(action) || typeof action.type !== 'string') return []
  if (action.type === 'set-faction-relation') {
    const [pair] = normalizeFactionRelations([action])
    return pair ? [{ type: 'set-faction-relation', ...pair, ...parseStoredScenarioActionTiming(action) }] : []
  }
  if (action.type === 'set-faction' && typeof action.entityId === 'string' && typeof action.factionId === 'string') {
    return [{
      type: 'set-faction' as const, entityId: action.entityId, factionId: action.factionId,
      ...(action.ceasefire === true ? { ceasefire: true } : {}),
      ...parseStoredScenarioActionTiming(action),
    }]
  }
  if (action.type === 'join-party' && typeof action.entityId === 'string' && typeof action.leaderId === 'string') {
    return [{
      type: 'join-party' as const,
      entityId: action.entityId,
      leaderId: action.leaderId,
      ...(typeof action.partyName === 'string' && action.partyName.trim()
        ? { partyName: action.partyName.trim().slice(0, 120) }
        : {}),
      ...(action.status === 'reserve' ? { status: 'reserve' as const } : {}),
      ...parseStoredScenarioActionTiming(action),
    }]
  }
  if (action.type === 'leave-party' && typeof action.entityId === 'string') {
    return [{ type: 'leave-party' as const, entityId: action.entityId, ...parseStoredScenarioActionTiming(action) }]
  }
  if (action.type === 'grant-clue' && typeof action.entityId === 'string' && isRecord(action.clue)
    && typeof action.clue.id === 'string' && typeof action.clue.text === 'string'
    && ['fact', 'rumor', 'secret'].includes(String(action.clue.kind))
    && isFiniteNumber(action.clue.confidence) && Array.isArray(action.clue.tags)) {
    return [{
      type: 'grant-clue' as const,
      entityId: action.entityId,
      clue: {
        id: action.clue.id.trim().slice(0, 160),
        text: action.clue.text.trim().slice(0, 500),
        kind: action.clue.kind as 'fact' | 'rumor' | 'secret',
        confidence: Math.max(0.05, Math.min(1, action.clue.confidence)),
        tags: action.clue.tags.filter((tag): tag is string => typeof tag === 'string').slice(0, 12),
      },
      ...parseStoredScenarioActionTiming(action),
    }]
  }
  if (action.type === 'issue-command' && typeof action.entityId === 'string') {
    const command = parseStoredCommand(action.command)
    return command ? [{ type: 'issue-command' as const, entityId: action.entityId, command, ...parseStoredScenarioActionTiming(action) }] : []
  }
  if (action.type === 'set-visibility' && typeof action.visible === 'boolean') {
    const target = parseTargetRef(action.target)
    return target && target.kind !== 'waypoint' ? [{ type: 'set-visibility' as const, target, visible: action.visible, ...(!action.visible && target.kind === 'structure' && action.hideEffect === 'collapse' ? { hideEffect: 'collapse' as const } : {}), ...parseStoredScenarioActionTiming(action) }] : []
  }
  if (action.type === 'world-object' && typeof action.brickId === 'string' && ['open', 'close', 'toggle', 'power-on', 'power-off', 'inspect'].includes(String(action.action))) {
    return [{ type: 'world-object' as const, brickId: action.brickId, action: action.action as 'open' | 'close' | 'toggle' | 'power-on' | 'power-off' | 'inspect', ...(typeof action.actorId === 'string' ? { actorId: action.actorId } : {}), ...parseStoredScenarioActionTiming(action) }]
  }
  if (action.type === 'add-story' && typeof action.title === 'string' && typeof action.body === 'string') {
    return [{
      type: 'add-story' as const,
      title: action.title,
      body: action.body,
      characterIds: Array.isArray(action.characterIds)
        ? action.characterIds.filter((id): id is string => typeof id === 'string')
        : undefined,
      ...parseStoredScenarioActionTiming(action),
    }]
  }
  const extension = parseStoredScenarioExtensionAction(action)
  return extension ? [{ ...extension, ...parseStoredScenarioActionTiming(action) }] : []
}

const parseStoredDialogueLines = (value: unknown, entityIds: Set<string>): WorldScenarioDialogueLine[] | undefined => Array.isArray(value)
  ? value.flatMap((line) => {
      if (!isRecord(line) || typeof line.id !== 'string' || typeof line.speakerId !== 'string' ||
        typeof line.text !== 'string' || !line.text.trim() || !isFiniteNumber(line.durationSeconds)) return []
      const speakerId = line.speakerId.slice(0, 180)
      const listenerId = typeof line.listenerId === 'string' ? line.listenerId.slice(0, 180) : undefined
      return [{
        id: line.id.slice(0, 180),
        speakerId,
        ...(listenerId && listenerId !== speakerId && entityIds.has(listenerId) ? { listenerId } : {}),
        text: line.text.slice(0, 500),
        durationSeconds: Math.max(0.5, Math.min(30, line.durationSeconds)),
      }]
    })
  : undefined

const parseStoredAiConfig = (value: unknown, entityIds: Set<string>): WorldScenarioAiConfig | undefined => (
  isRecord(value) && (value.mode === 'dialogue' || value.mode === 'choice') && typeof value.instruction === 'string'
    ? {
        mode: value.mode,
        instruction: value.instruction.trim().slice(0, 2_000),
        ...(Array.isArray(value.speakerIds)
          ? { speakerIds: value.speakerIds.filter((id): id is string => typeof id === 'string' && entityIds.has(id)).slice(0, 20) }
          : {}),
        ...(isFiniteNumber(value.maxDialogueLines) ? { maxDialogueLines: Math.max(1, Math.min(6, Math.floor(value.maxDialogueLines))) } : {}),
        ...(typeof value.fallbackBranchId === 'string' ? { fallbackBranchId: value.fallbackBranchId.slice(0, 180) } : {}),
      }
    : undefined
)

export const parseStoredWorldState = (value: unknown, planId: string) => {
  if (!isRecord(value) || value.planId !== planId || !Array.isArray(value.entities)) return undefined
  const elapsedSeconds = isFiniteNumber(value.elapsedSeconds) ? Math.max(0, value.elapsedSeconds) : 0
  const entities = value.entities.map(entry => parseStoredEntity(entry, elapsedSeconds))
  if (entities.some((entity) => !entity)) return undefined
  const parsedEntities = entities as WorldEntity[]
  const entityIds = new Set(parsedEntities.map((entity) => entity.id))
  const voyage = parseStoredVoyage(value.voyage, entityIds)
  // Never separate a tight formation off a gangway or into water on reload.
  const pinned = voyage && (voyage.walking || voyage.phase === 'boarding' || voyage.phase === 'sailing')
    ? new Set(voyage.passengerIds) : undefined
  const claimedPartyMemberIds = new Set<string>()
  const parties: WorldState['parties'] = Array.isArray(value.parties)
    ? value.parties.flatMap((party) => {
        if (!isRecord(party) || typeof party.id !== 'string' || typeof party.name !== 'string' ||
          typeof party.leaderId !== 'string' || !entityIds.has(party.leaderId) || !Array.isArray(party.members)) return []
        const members = party.members.flatMap((member) => {
          if (!isRecord(member) || typeof member.entityId !== 'string' || !entityIds.has(member.entityId) ||
            claimedPartyMemberIds.has(member.entityId)) return []
          claimedPartyMemberIds.add(member.entityId)
          return [{
            entityId: member.entityId,
            status: member.entityId === party.leaderId || member.status !== 'reserve'
              ? 'active' as const
              : 'reserve' as const,
            joinedAtSeconds: isFiniteNumber(member.joinedAtSeconds)
              ? Math.max(0, member.joinedAtSeconds)
              : 0,
          }]
        }).slice(0, 24)
        if (!members.some((member) => member.entityId === party.leaderId)) return []
        return [{
          id: party.id.trim().slice(0, 160),
          name: party.name.trim().slice(0, 120) || '未命名队伍',
          leaderId: party.leaderId,
          members,
        }]
      }).slice(0, 20)
    : []
  const events = parseStoredEvents(value.events)
  const pendingImpacts = Array.isArray(value.pendingImpacts) ? value.pendingImpacts.filter((impact): impact is WorldState['pendingImpacts'][number] => (
    isRecord(impact) && typeof impact.id === 'string' && typeof impact.actorId === 'string' && entityIds.has(impact.actorId) &&
    Boolean(parseTargetRef(impact.target)) && isRecord(impact.target) && ['entity', 'brick', 'structure'].includes(String(impact.target.kind)) &&
    isFiniteNumber(impact.damage) && impact.damage > 0 &&
    isWorldProjectileKind(impact.projectileKind) && isFiniteNumber(impact.impactAtSeconds) &&
    isRecord(impact.impactPoint) && isWorldCoordinate(impact.impactPoint.x) &&
    isWorldCoordinate(impact.impactPoint.y) && isWorldCoordinate(impact.impactPoint.z)
  )).slice(-100) : []
  const narrative = isRecord(value.narrative) ? value.narrative : {}

  const graphParsers: ScenarioGraphParsers = {
    isTrigger: (trigger): trigger is Record<string, unknown> => isRecord(trigger) && eventTypes.has(trigger.eventType as WorldState['events'][number]['type']),
    trigger: (trigger) => parseStoredTrigger(trigger),
    conditions: parseStoredScenarioConditions,
    action: (action) => {
      const [parsed] = parseStoredScenarioAction(action)
      return parsed ? [parsed] : []
    },
    lines: (lines) => parseStoredDialogueLines(lines, entityIds),
    ai: (ai) => parseStoredAiConfig(ai, entityIds),
  }
  const scenarios: WorldState['scenarios'] = Array.isArray(value.scenarios)
    ? value.scenarios.flatMap((scenario) => {
        if (!isRecord(scenario) || typeof scenario.id !== 'string' || typeof scenario.assetId !== 'string' ||
          typeof scenario.title !== 'string' || typeof scenario.description !== 'string') return []
        const graph = parseStoredScenarioGraph(scenario.graph, graphParsers)
        if (!graph) return []
        const graphState = parseStoredScenarioGraphState(scenario.graphState, graph, graphParsers)
        const authoringVersion = isFiniteNumber(scenario.authoringVersion) ? Math.max(0, Math.floor(scenario.authoringVersion)) : 0
        const inferredCastEntityIds = Array.from(new Set([
          ...graphReferencedEntityIds(graph),
          ...graph.nodes.flatMap((node) => node.kind === 'action' ? scenarioActionEntityIds(node.action) : []),
        ].filter((id): id is string => typeof id === 'string' && id.length > 0 && entityIds.has(id))))
        const castEntityIds = Array.isArray(scenario.castEntityIds)
          ? scenario.castEntityIds.filter((id): id is string => typeof id === 'string' && entityIds.has(id))
          : inferredCastEntityIds
        return [{
          id: scenario.id,
          assetId: scenario.assetId,
          title: scenario.title,
          description: scenario.description,
          ...(typeof scenario.enabled === 'boolean' ? { enabled: scenario.enabled } : {}),
          ...(isFiniteNumber(scenario.priority) ? { priority: Math.max(-100, Math.min(100, Math.floor(scenario.priority))) } : {}),
          ...(typeof scenario.mutexGroup === 'string' && scenario.mutexGroup.trim()
            ? { mutexGroup: scenario.mutexGroup.trim().slice(0, 120) }
            : {}),
          ...(castEntityIds.length ? { castEntityIds } : {}),
          graph,
          ...(graphState ? { graphState } : {}),
          ...(Array.isArray(scenario.groups)
            ? {
                groups: scenario.groups.flatMap((group) => {
                  if (
                    !isRecord(group) ||
                    typeof group.id !== 'string' ||
                    typeof group.title !== 'string' ||
                    !isFiniteNumber(group.x) ||
                    !isFiniteNumber(group.y) ||
                    !isFiniteNumber(group.width) ||
                    !isFiniteNumber(group.height)
                  ) return []
                  const color: 'amber' | 'blue' | 'green' | 'purple' =
                    group.color === 'blue' || group.color === 'green' || group.color === 'purple' ? group.color : 'amber'
                  return [{
                    id: group.id.slice(0, 120),
                    title: group.title.slice(0, 120),
                    color,
                    x: Math.round(group.x),
                    y: Math.round(group.y),
                    width: Math.max(220, Math.round(group.width)),
                    height: Math.max(150, Math.round(group.height)),
                  }]
                }).slice(0, 24),
              }
            : {}),
          processedEventIds: Array.isArray(scenario.processedEventIds)
            ? scenario.processedEventIds.filter((id): id is string => typeof id === 'string').slice(-500)
            : [],
          ...(Array.isArray(scenario.claimedEventIds) ? {
            claimedEventIds: scenario.claimedEventIds
              .filter((id): id is string => typeof id === 'string')
              .slice(-500),
          } : {}),
          ...(typeof scenario.outcomeId === 'string' ? { outcomeId: scenario.outcomeId } : {}),
          ...(scenario.outcomeLocked === true ? { outcomeLocked: true } : {}),
          ...(typeof scenario.campaignId === 'string' && scenario.campaignId.trim()
            ? { campaignId: scenario.campaignId.trim().slice(0, 160) }
            : {}),
          ...(isFiniteNumber(scenario.haltedAtSeconds) ? { haltedAtSeconds: Math.max(0, scenario.haltedAtSeconds) } : {}),
          ...(typeof scenario.haltReason === 'string' ? { haltReason: scenario.haltReason.slice(0, 180) } : {}),
          ...(Array.isArray(scenario.disarmedThresholds)
            ? { disarmedThresholds: scenario.disarmedThresholds.filter((key): key is string => typeof key === 'string').slice(-200) }
            : {}),
          ...(Array.isArray(scenario.areas) && parseStoredScenarioAreas(scenario.areas).length
            ? { areas: parseStoredScenarioAreas(scenario.areas) }
            : {}),
          ...(isRecord(scenario.lanePosition) && isFiniteNumber(scenario.lanePosition.x) && isFiniteNumber(scenario.lanePosition.y)
            ? {
                lanePosition: {
                  x: Math.max(0, Math.min(100_000, Math.round(scenario.lanePosition.x))),
                  y: Math.max(0, Math.min(100_000, Math.round(scenario.lanePosition.y))),
                },
              }
            : {}),
          ...(authoringVersion ? { authoringVersion } : {}),
        }]
      }).slice(-20)
    : []

  const hiddenTargets = Array.isArray(value.hiddenTargets) ? value.hiddenTargets.flatMap((target) => {
    const parsed = parseTargetRef(target)
    return parsed && parsed.kind !== 'waypoint' ? [parsed] : []
  }).slice(-500) : []
  const hiddenEntityIds = new Set(hiddenTargets.flatMap((target) => target.kind === 'entity' ? [target.id] : []))
  const storylineMemberships = new Map<string, string[]>()
  for (const scenario of scenarios) {
    for (const entityId of scenario.castEntityIds ?? []) {
      storylineMemberships.set(entityId, [...(storylineMemberships.get(entityId) ?? []), scenario.id])
    }
  }
  // Hidden characters are offstage, not solid. Include only visible bodies
  // in overlap recovery, then reinsert them in the original entity order.
  // In particular, a defeated story extra may share a narrow doorway with
  // a live actor without pushing that actor into the wall on reload.
  const visible = hiddenEntityIds.size ? parsedEntities.filter(entity => !hiddenEntityIds.has(entity.id)) : parsedEntities
  const separated = resolveOverlappingWorldEntities(visible, undefined, undefined, pinned)
  let visibleIndex = 0
  const restoredEntities = parsedEntities.map((parsed) => {
    const entity = hiddenEntityIds.has(parsed.id) ? parsed : separated[visibleIndex++]
    const memberships = storylineMemberships.get(entity.id) ?? []
    const restoredWithStoryline = entity.storylineId || memberships.length !== 1
      ? entity
      : { ...entity, storylineId: memberships[0] }
    const partyId = parties.find((party) => party.members.some((member) => member.entityId === entity.id))?.id
    const restored = partyId === restoredWithStoryline.partyId
      ? restoredWithStoryline
      : { ...restoredWithStoryline, partyId }
    if (!hiddenEntityIds.has(entity.id)) return restored
    return {
      ...restored,
      activeCommand: undefined,
      commandQueue: [],
      speech: undefined,
      behaviorState: 'idle' as const,
      navigation: { status: 'idle' as const, path: [], pathIndex: 0 },
    }
  })
  if (value.scenarioSource !== 'file') {
    migrateJourneyWestExile(scenarios, restoredEntities)
    migrateJourneyWestSupport(scenarios, restoredEntities, elapsedSeconds)
  }
  const directorTurns = parseStoredDirectorTurns(narrative.directorTurns, planId)
  const storedDirectorMemory = isRecord(narrative.directorMemory) ? narrative.directorMemory : undefined
  const directorMemory = storedDirectorMemory
    && typeof storedDirectorMemory.summary === 'string'
    && typeof storedDirectorMemory.throughTurnId === 'string'
    && isFiniteNumber(storedDirectorMemory.sourceTurnCount)
    && isFiniteNumber(storedDirectorMemory.updatedAtSeconds)
    ? {
        summary: storedDirectorMemory.summary.slice(0, 4_000),
        ...(Array.isArray(storedDirectorMemory.lockedFacts)
          ? {
              lockedFacts: storedDirectorMemory.lockedFacts
                .filter((fact): fact is string => typeof fact === 'string' && Boolean(fact.trim()))
                .map((fact) => fact.trim().slice(0, 300))
                .slice(0, 30),
            }
          : {}),
        throughTurnId: storedDirectorMemory.throughTurnId.slice(0, 180),
        sourceTurnCount: Math.max(0, Math.floor(storedDirectorMemory.sourceTurnCount)),
        updatedAtSeconds: Math.max(0, storedDirectorMemory.updatedAtSeconds),
      }
    : undefined
  const migratedEvents = [...events]
  const cluesByEntityId = normalizeStoredClues(narrative.cluesByEntityId)

  const scenarioAssetId = typeof value.scenarioAssetId === 'string'
    ? value.scenarioAssetId.slice(0, 160)
    : isRecord(value.siegeBattle) && typeof value.siegeBattle.assetId === 'string'
      ? value.siegeBattle.assetId.slice(0, 160)
      : undefined
  const rawScope = isRecord(value.settings) ? value.settings.playerControlScope : undefined
  const parsedControlScope: WorldPlayerControlScope = (
    rawScope === 'all' || rawScope === 'player-only' || rawScope === 'whitelist'
  )
    ? rawScope
    : (scenarios.length > 0 ? 'player-only' : 'all')
  const parsedSettings: WorldSettings | undefined = isRecord(value.settings)
    ? {
        autoOpenStoryDock: typeof value.settings.autoOpenStoryDock === 'boolean' ? value.settings.autoOpenStoryDock : false,
        gravityCollapseEnabled: typeof value.settings.gravityCollapseEnabled === 'boolean' ? value.settings.gravityCollapseEnabled : true,
        showSpeechBubbles: typeof value.settings.showSpeechBubbles === 'boolean' ? value.settings.showSpeechBubbles : true,
        ...(typeof value.settings.showAllNameplates === 'boolean' ? { showAllNameplates: value.settings.showAllNameplates } : {}),
        showNameplates: typeof value.settings.showNameplates === 'boolean' ? value.settings.showNameplates : true,
        playerControlScope: parsedControlScope,
        controllableEntityIds: Array.isArray(value.settings.controllableEntityIds)
          ? Array.from(new Set(
              value.settings.controllableEntityIds
                .filter((id): id is string => typeof id === 'string' && Boolean(id.trim()))
                .map((id) => id.trim().slice(0, 160)),
            )).slice(0, 64)
          : [],
      }
    : undefined
  const factions = normalizeWorldFactions(value.factions)
  const factionRelations = normalizeFactionRelations(value.factionRelations)
  let restored: WorldState = {
    ...(factions.length ? { factions } : {}),
    ...(factionRelations.length ? { factionRelations } : {}),
    id: typeof value.id === 'string' && value.id.trim() ? value.id.trim() : `world-${planId}`,
    planId,
    randomSeed: isFiniteNumber(value.randomSeed) ? Math.floor(value.randomSeed) : 1,
    elapsedSeconds,
    paused: value.paused === true,
    ...(scenarioAssetId ? { scenarioAssetId } : {}),
    ...(value.scenarioSource === 'file' || value.scenarioSource === 'renovation-example'
      ? { scenarioSource: value.scenarioSource } : {}),
    ...(parsedSettings ? { settings: parsedSettings } : {}),
    entities: restoredEntities,
    ...(voyage ? { voyage } : {}),
    parties,
    events: migratedEvents,
    ...(Array.isArray(value.appliedObjectEventIds) ? { appliedObjectEventIds: value.appliedObjectEventIds.filter((id): id is string => typeof id === 'string').slice(-1_000) } : {}),
    pendingImpacts,
    scenarios,
    hiddenTargets,
    narrative: {
      processedEventIds: Array.isArray(narrative.processedEventIds)
        ? narrative.processedEventIds.filter((id): id is string => typeof id === 'string').slice(-1_000)
        : [],
      memoriesByEntityId: normalizeArrayRecord(narrative.memoriesByEntityId, isStoredMemory),
      cluesByEntityId,
      relationshipsByEntityId: normalizeRelationships(narrative.relationshipsByEntityId),
      stories: Array.isArray(narrative.stories) ? narrative.stories.filter(isStoredStory).slice(-80) : [],
      directorTurns,
      ...(directorMemory ? { directorMemory } : {}),
    },
  }
  // Old saves contain the original graph. Upgrade just the authored
  // neutral/stop pair, keeping imports and unrelated faction edits intact.
  if (!value.scenarioSource) for (const main of scenarios) {
    if (!isJourneyWestAsset(main.assetId) || main.authoringVersion !== 9 ||
        main.campaignId?.split('~')[0] !== 'xy-journey-west') continue
    const peace = main.graph.nodes.find(n => n.id === 'xy-m8-blow-2')
    const stop = main.graph.nodes.find(n => n.id === 'xy-m8-blow-3')
    if (peace?.kind !== 'action' || peace.action.type !== 'set-faction' || peace.action.ceasefire ||
        peace.action.factionId !== 'neutral' || stop?.kind !== 'action' || stop.action.type !== 'issue-command' ||
        stop.action.command.type !== 'stop' || stop.action.entityId !== peace.action.entityId) continue
    const id = peace.action.entityId
    const fan = restored.entities.find(e => e.id === id && e.autonomy.decisionKey === 'xy-iron-fan')
    if (!fan) continue
    peace.action.ceasefire = true
    if (fan.factionId === 'neutral' && main.graphState?.nodeRunCounts[peace.id] &&
        !main.graphState.nodeRunCounts['xy-m9']) restored = ceasefire(restored, id)
  }
  return resumeJourneyWestShrineEscort(restored)
}

const parseStoredDirectorCheckpoint = (
  value: unknown,
  planId: string,
): WorldDirectorCheckpoint | undefined => {
  if (!isRecord(value) || !isRecord(value.narrative) || !Array.isArray(value.directorTurnIds)) return undefined
  const parsedWorld = parseStoredWorldState({
    ...value,
    narrative: {
      ...value.narrative,
      directorTurns: [],
    },
  }, planId)
  if (!parsedWorld) return undefined
  const { directorTurns: _directorTurns, ...narrative } = parsedWorld.narrative
  void _directorTurns
  return {
    ...parsedWorld,
    narrative,
    directorTurnIds: value.directorTurnIds
      .filter((id): id is string => typeof id === 'string' && Boolean(id.trim()))
      .map((id) => id.slice(0, 180))
      .slice(-100),
  }
}

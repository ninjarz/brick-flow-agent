import { normalizeWorldFactions, normalizeFactionRelations } from './worldFactions'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import type { BuildPlan } from '../types/bricks'
import type { WorldEntity, WorldEntityCommand, WorldRelationship, WorldScenarioAction, WorldScenarioAiConfig, WorldScenarioConditionGroup, WorldScenarioDialogueLine, WorldScenarioGraph, WorldScenarioGraphNode, WorldScenarioRuntime, WorldScenarioTrigger, WorldState, WorldStoryBlock, WorldTargetRef } from '../types/world'
import { remapVoyage } from './worldVoyageStorage'
import { graphNodePorts } from './worldScenarioGraph'
import type { WorldScenarioAsset, WorldScenarioLoadResult } from '../types/worldScenario'
import { importAssetPlanIncrementally } from './incrementalAssetImport'
import { createId } from './planUtils'
import { createEmptyWorldState, createWorldEntity } from './worldEntity'
import { findNearestAvailableWorldEntityPoint } from './worldEntityCollision'
import { isWorldEntityGroundPointBlockedByBricks } from './worldSimulation'
import {
  isScenarioExtensionAction,
  isScenarioExtensionCondition,
  remapScenarioAreas,
  remapScenarioExtensionAction,
  remapScenarioExtensionCondition,
  type ScenarioImportRefs,
} from './worldScenarioExtensions'

type IdFactory = (prefix: string) => string

const makeUniqueId = (prefix: string, usedIds: Set<string>, idFactory: IdFactory) => {
  for (let attempt = 0; attempt < 10_000; attempt += 1) {
    const id = idFactory(prefix)
    if (usedIds.has(id)) continue
    usedIds.add(id)
    return id
  }
  throw new Error(`Unable to create unique ${prefix} id`)
}

const remapTarget = (
  target: WorldTargetRef,
  entityIdMap: Record<string, string>,
  brickIdMap: Record<string, string>,
  structureIdMap: Record<string, string>,
): WorldTargetRef | undefined => {
  if (target.kind === 'entity') {
    const id = entityIdMap[target.id]
    return id ? { ...target, id } : undefined
  }
  if (target.kind === 'brick') {
    const id = brickIdMap[target.id]
    return id ? { ...target, id } : undefined
  }
  if (target.kind === 'structure') {
    const id = structureIdMap[target.id]
    return id ? { ...target, id } : undefined
  }
  return undefined
}

const remapCommand = (
  command: WorldEntityCommand,
  entityIdMap: Record<string, string>,
  brickIdMap: Record<string, string>,
  structureIdMap: Record<string, string>,
  offset: { x: number; y: number; z: number },
): WorldEntityCommand | undefined => {
  if (command.type === 'stop' || command.type === 'wander') return { ...command }
  if (command.type === 'patrol') return undefined
  if ((command.type === 'move' || command.type === 'guard') && command.target.kind === 'waypoint' &&
    command.target.id.startsWith('point:')) {
    const coordinates = command.target.id.slice(6).split(',').map(Number)
    if (coordinates.length !== 3 || !coordinates.every(Number.isFinite)) return undefined
    const [x, y, z] = coordinates
    return { ...command, target: { kind: 'waypoint', id: `point:${x + offset.x},${y + offset.y},${z + offset.z}` } }
  }
  const target = remapTarget(command.target, entityIdMap, brickIdMap, structureIdMap)
  if (!target) return undefined
  if (command.type === 'attack' && target.kind !== 'entity' && target.kind !== 'brick' && target.kind !== 'structure') return undefined
  if ((command.type === 'follow' || command.type === 'revive') && target.kind !== 'entity') return undefined
  return { ...command, target } as WorldEntityCommand
}

const remapScenarioConditions = (
  group: WorldScenarioConditionGroup | undefined,
  entityIdMap: Record<string, string>,
  brickIdMap: Record<string, string>,
  structureIdMap: Record<string, string>,
  scenarioIdMap: Record<string, string>,
  offset: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 },
): WorldScenarioConditionGroup | undefined => {
  if (!group) return undefined
  const refs: ScenarioImportRefs = { entity: entityIdMap, brick: brickIdMap, structure: structureIdMap, scenario: scenarioIdMap, offset }
  const conditions = group.conditions.flatMap((condition): WorldScenarioConditionGroup['conditions'] => {
    if (condition.type === 'affinity') {
      const actorId = entityIdMap[condition.actorId]
      const targetId = entityIdMap[condition.targetId]
      return actorId && targetId ? [{ ...condition, actorId, targetId }] : []
    }
    if (condition.type === 'health-ratio' || condition.type === 'faction' || condition.type === 'entity-alive' || condition.type === 'clue') {
      const entityId = entityIdMap[condition.entityId]
      return entityId ? [{ ...condition, entityId }] : []
    }
    if (condition.type === 'party-member') {
      const entityId = entityIdMap[condition.entityId]
      const leaderId = condition.leaderId ? entityIdMap[condition.leaderId] : undefined
      if (!entityId || (condition.leaderId && !leaderId)) return []
      return [{ ...condition, entityId, ...(leaderId ? { leaderId } : {}) }]
    }
    if (condition.type === 'scenario-outcome') {
      const scenarioId = scenarioIdMap[condition.scenarioId]
      return scenarioId ? [{ ...condition, scenarioId }] : []
    }
    if (isScenarioExtensionCondition(condition)) {
      const remapped = remapScenarioExtensionCondition(condition, refs)
      return remapped ? [remapped] : []
    }
    const target = remapTarget(condition.target, entityIdMap, brickIdMap, structureIdMap)
    return target && target.kind !== 'waypoint' ? [{ ...condition, target }] : []
  })
  return conditions.length ? { ...group, conditions } : undefined
}

const remapScenarioWorld = (
  currentWorld: WorldState,
  nextPlan: BuildPlan,
  asset: WorldScenarioAsset,
  maps: {
    brickIdMap: Record<string, string>
    structureIdMap: Record<string, string>
    placementOffset: { x: number; y: number; z: number }
  },
  idFactory: IdFactory,
) => {
  const sourceScenarios = [
    ...(asset.scenario ? [asset.scenario] : []),
    ...(asset.additionalScenarios ?? []),
  ]
  const usedScenarioIds = new Set(currentWorld.scenarios.map((scenario) => scenario.id))
  const importedScenarioIdBySourceId = Object.fromEntries(sourceScenarios.map((scenario) => [
    scenario.id,
    makeUniqueId('scenario', usedScenarioIds, idFactory),
  ]))
  const importedStorylineId = sourceScenarios[0]
    ? importedScenarioIdBySourceId[sourceScenarios[0].id]
    : undefined
  const usedEntityIds = new Set(currentWorld.entities.map((entity) => entity.id))
  const entityIdMap = Object.fromEntries(asset.world.entities.map((entity) => [
    entity.id,
    makeUniqueId('entity', usedEntityIds, idFactory),
  ]))
  const existingNames = new Set(currentWorld.entities.map((entity) => entity.name))
  const importedEntities: WorldEntity[] = []

  for (const template of asset.world.entities) {
    const definition = worldEntityDefinitionById.get(template.definitionId)
    if (!definition) continue
    const preferredPoint = {
      x: template.transform.x + maps.placementOffset.x,
      z: template.transform.z + maps.placementOffset.z,
    }
    const entity = createWorldEntity(definition, {
      id: entityIdMap[template.id],
      decisionKey: template.autonomy.decisionKey ?? template.id,
      name: template.name,
      description: template.description,
      factionId: template.factionId,
      controller: template.controller,
      existingNames,
      transform: {
        x: preferredPoint.x,
        y: template.transform.y + maps.placementOffset.y,
        z: preferredPoint.z,
        rotationRadians: template.transform.rotationRadians,
      },
    })
    existingNames.add(entity.name)
    const availablePoint = findNearestAvailableWorldEntityPoint(
      entity,
      preferredPoint,
      [...currentWorld.entities, ...importedEntities],
      { isBlocked: (point) => isWorldEntityGroundPointBlockedByBricks(entity, point, nextPlan.bricks) },
    )
    if (!availablePoint) continue
    importedEntities.push({
      ...entity,
      maxHealth: Math.max(1, template.maxHealth),
      health: Math.max(0, Math.min(template.maxHealth, template.health)),
      ...(template.essential ? { essential: true } : {}),
      ...(importedStorylineId ? { storylineId: importedStorylineId } : {}),
      transform: { ...entity.transform, ...availablePoint },
      commandQueue: template.commandQueue
        .map((command) => remapCommand(command, entityIdMap, maps.brickIdMap, maps.structureIdMap, maps.placementOffset))
        .filter((command): command is WorldEntityCommand => Boolean(command)),
      autonomy: {
        ...entity.autonomy,
        ...(template.autonomy.holdPositionWhenIdle ? { holdPositionWhenIdle: true } : {}),
        ...(template.autonomy.raisedRoadRoutes ? { raisedRoadRoutes: true } : {}),
        ...(template.autonomy.longPlayerRoutes ? { longPlayerRoutes: true } : {}),
        home: {
          x: template.autonomy.home.x + maps.placementOffset.x,
          z: template.autonomy.home.z + maps.placementOffset.z,
        },
      },
      mind: {
        spark: { ...template.mind.spark },
        goals: template.mind.goals.slice(0, 3).map((goal, index) => ({
          ...goal,
          target: goal.target
            ? remapTarget(goal.target, entityIdMap, maps.brickIdMap, maps.structureIdMap)
            : undefined,
          updatedAtSeconds: currentWorld.elapsedSeconds,
          status: index === 0 ? 'active' as const : 'queued' as const,
        })),
      },
    })
  }
  const importedEntityIdSet = new Set(importedEntities.map((entity) => entity.id))
  const safeImportedEntities = importedEntities.map((entity) => ({
    ...entity,
    commandQueue: entity.commandQueue.filter((command) => (
      !('target' in command) || command.target.kind !== 'entity' || importedEntityIdSet.has(command.target.id)
    )),
  }))

  const usedStoryIds = new Set(currentWorld.narrative.stories.map((story) => story.id))
  const importedStories = asset.world.narrative.stories.map((story) => ({
    ...story,
    id: makeUniqueId('story', usedStoryIds, idFactory),
    createdAtSeconds: currentWorld.elapsedSeconds,
    eventIds: [],
    characterIds: story.characterIds
      ?.map((id) => entityIdMap[id])
      .filter((id): id is string => Boolean(id) && importedEntityIdSet.has(id)),
    blocks: story.blocks?.reduce<WorldStoryBlock[]>((blocks, block) => {
      if (block.type === 'narration') return [...blocks, block]
      const speakerId = entityIdMap[block.speakerId]
      return speakerId ? [...blocks, { ...block, speakerId }] : blocks
    }, []),
    chapterNumber: undefined,
  }))
  const relationshipsByEntityId = { ...currentWorld.narrative.relationshipsByEntityId }
  for (const [sourceId, relationships] of Object.entries(asset.world.narrative.relationshipsByEntityId)) {
    const remappedSourceId = entityIdMap[sourceId]
    if (!remappedSourceId || !importedEntityIdSet.has(remappedSourceId)) continue
    relationshipsByEntityId[remappedSourceId] = Object.fromEntries(
      Object.entries(relationships).flatMap(([targetId, relationship]) => {
        const remappedTargetId = entityIdMap[targetId]
        if (!remappedTargetId || !importedEntityIdSet.has(remappedTargetId)) return []
        const remappedRelationship: WorldRelationship = {
          ...relationship,
          targetEntityId: remappedTargetId,
          updatedAtSeconds: currentWorld.elapsedSeconds,
        }
        return [[remappedTargetId, remappedRelationship]]
      }),
    )
  }
  const cluesByEntityId = { ...currentWorld.narrative.cluesByEntityId }
  for (const [sourceId, clues] of Object.entries(asset.world.narrative.cluesByEntityId)) {
    const holderId = entityIdMap[sourceId]
    if (!holderId || !importedEntityIdSet.has(holderId)) continue
    cluesByEntityId[holderId] = clues.map((clue) => ({
      ...clue,
      holderId,
      learnedAtSeconds: currentWorld.elapsedSeconds,
      sourceEntityId: clue.sourceEntityId ? entityIdMap[clue.sourceEntityId] : undefined,
      sourceEventId: undefined,
    }))
  }

  const remapKnownId = (id: string) => entityIdMap[id] ?? maps.brickIdMap[id] ?? maps.structureIdMap[id]
  const importedHiddenTargets = asset.world.hiddenTargets.flatMap((target) => {
    const remapped = remapTarget(target, entityIdMap, maps.brickIdMap, maps.structureIdMap)
    return remapped && remapped.kind !== 'waypoint' ? [remapped] : []
  })
  const importRefs: ScenarioImportRefs = {
    entity: entityIdMap,
    brick: maps.brickIdMap,
    structure: maps.structureIdMap,
    scenario: importedScenarioIdBySourceId,
    offset: maps.placementOffset,
  }
  const remapAction = (action: WorldScenarioAction): WorldScenarioAction[] => {
      if (action.type === 'set-faction-relation') return [{ ...action }] // Faction IDs are world-global, unlike entity/structure IDs.
      if (action.type === 'set-faction') {
        const entityId = entityIdMap[action.entityId]
        return entityId ? [{ ...action, entityId }] : []
      }
      if (action.type === 'join-party') {
        const entityId = entityIdMap[action.entityId]
        const leaderId = entityIdMap[action.leaderId]
        return entityId && leaderId ? [{ ...action, entityId, leaderId }] : []
      }
      if (action.type === 'leave-party') {
        const entityId = entityIdMap[action.entityId]
        return entityId ? [{ ...action, entityId }] : []
      }
      if (action.type === 'grant-clue') {
        const entityId = entityIdMap[action.entityId]
        return entityId ? [{ ...action, entityId }] : []
      }
      if (action.type === 'issue-command') {
        const entityId = entityIdMap[action.entityId]
        const command = remapCommand(action.command, entityIdMap, maps.brickIdMap, maps.structureIdMap, maps.placementOffset)
        return entityId && command ? [{ ...action, entityId, command }] : []
      }
      if (action.type === 'set-visibility') {
        const target = remapTarget(action.target, entityIdMap, maps.brickIdMap, maps.structureIdMap)
        return target && target.kind !== 'waypoint' ? [{ ...action, target }] : []
      }
      if (action.type === 'world-object') {
        const brickId = maps.brickIdMap[action.brickId]
        const actorId = action.actorId ? entityIdMap[action.actorId] : undefined
        return brickId && (!action.actorId || actorId) ? [{ ...action, brickId, ...(actorId ? { actorId } : {}) }] : []
      }
      if (isScenarioExtensionAction(action)) {
        const remapped = remapScenarioExtensionAction(action, importRefs)
        return remapped ? [remapped] : []
      }
      return [{
        ...action,
        characterIds: action.characterIds
          ?.map((id) => entityIdMap[id])
          .filter((id): id is string => Boolean(id) && importedEntityIdSet.has(id)),
      }]
  }
  const sourceAreaIds = new Set(sourceScenarios.flatMap((scenario) => (scenario.areas ?? []).map((area) => area.id)))
  /** Undefined when the trigger refers to something that was not imported. */
  const remapTrigger = (trigger: WorldScenarioTrigger): WorldScenarioTrigger | undefined => {
    const actorId = trigger.actorId ? entityIdMap[trigger.actorId] : undefined
    // Areas keep their ids on import (only their shapes move).
    const areaTarget = (trigger.eventType === 'area-enter' || trigger.eventType === 'area-exit')
      && trigger.targetId !== undefined && sourceAreaIds.has(trigger.targetId)
    const targetId = trigger.targetId ? (areaTarget ? trigger.targetId : remapKnownId(trigger.targetId)) : undefined
    if ((trigger.actorId && !actorId) || (trigger.targetId && !targetId)) return undefined
    const remapGate = (group?: WorldScenarioConditionGroup) => group && remapScenarioConditions(
      group, entityIdMap, maps.brickIdMap, maps.structureIdMap, importedScenarioIdBySourceId, maps.placementOffset,
    )
    const readyWhen = remapGate(trigger.readyWhen)
    const cancelWhen = remapGate(trigger.cancelWhen)
    // A missing prerequisite must not become an unconditional trigger on import.
    if ((trigger.readyWhen && readyWhen?.conditions.length !== trigger.readyWhen.conditions.length)
      || (trigger.cancelWhen && cancelWhen?.conditions.length !== trigger.cancelWhen.conditions.length)) return undefined
    const alternatives = trigger.alternatives?.flatMap((alternative) => {
      const remapped = remapTrigger(alternative)
      return remapped ? [remapped] : []
    })
    return {
      ...trigger,
      ...(actorId ? { actorId } : {}),
      ...(targetId ? { targetId } : {}),
      conditions: remapScenarioConditions(
        trigger.conditions,
        entityIdMap,
        maps.brickIdMap,
        maps.structureIdMap,
        importedScenarioIdBySourceId,
        maps.placementOffset,
      ),
      ...(readyWhen ? { readyWhen } : {}),
      ...(cancelWhen ? { cancelWhen } : {}),
      ...(trigger.alternatives ? { alternatives } : {}),
    }
  }
  const remapLines = (lines: WorldScenarioDialogueLine[]) => lines.flatMap(({ listenerId, ...line }) => {
    const speakerId = entityIdMap[line.speakerId]
    const importedListener = listenerId ? entityIdMap[listenerId] : undefined
    return speakerId
      ? [{ ...line, speakerId, ...(importedListener && importedListener !== speakerId ? { listenerId: importedListener } : {}) }]
      : []
  })
  const remapAi = (ai: WorldScenarioAiConfig | undefined) => ai ? {
    ...ai,
    speakerIds: ai.speakerIds?.map((id) => entityIdMap[id]).filter((id): id is string => Boolean(id)),
  } : undefined
  /**
   * G3: node graphs. Node and edge ids are scoped to their storyline and stay the same
   * (`stage-status` conditions keep pointing at them); references inside the nodes are remapped.
   * A wait case whose trigger lost its actor / target is removed with its connections; an
   * action that can no longer run becomes a pass-through delay. Converted graphs are rebuilt.
   */
  const remapGraph = (graph: WorldScenarioGraph): WorldScenarioGraph => {
    const nodes = graph.nodes.map((node): WorldScenarioGraphNode => {
      switch (node.kind) {
        case 'wait':
          return { ...node, cases: node.cases.flatMap((item) => {
            const trigger = remapTrigger(item.trigger)
            return trigger ? [{ ...item, trigger }] : []
          }) }
        case 'check':
          return { ...node, cases: node.cases.map((item) => ({
            ...item,
            conditions: remapScenarioConditions(item.conditions, entityIdMap, maps.brickIdMap, maps.structureIdMap, importedScenarioIdBySourceId, maps.placementOffset)
              ?? { mode: 'all', conditions: [] },
          })) }
        case 'dialogue': {
          const ai = remapAi(node.ai)
          return {
            ...node,
            lines: remapLines(node.lines),
            ...(ai ? { ai } : {}),
            ...(node.choices ? { choices: node.choices.map((choice) => ({ ...choice, ...(choice.lines ? { lines: remapLines(choice.lines) } : {}) })) } : {}),
          }
        }
        case 'action': {
          const [action] = remapAction(node.action)
          return action ? { ...node, action } : { id: node.id, title: node.title, position: node.position, kind: 'delay', seconds: node.action.delaySeconds ?? 0 }
        }
        default:
          return { ...node }
      }
    })
    const portsById = new Map(nodes.map((node) => [node.id, new Set(graphNodePorts(node))]))
    return {
      nodes,
      edges: graph.edges.filter((edge) => portsById.get(edge.from.nodeId)?.has(edge.from.port) && portsById.has(edge.to)).map((edge) => ({ ...edge, from: { ...edge.from } })),
    }
  }
  // R8: a second copy of the same asset must not halt the first one's storylines.
  const importedCampaignSuffix = importedStorylineId ?? idFactory('campaign')
  const importedScenarios = sourceScenarios.flatMap((sourceScenario) => {
    const importedScenario: WorldScenarioRuntime = {
      ...sourceScenario,
      id: importedScenarioIdBySourceId[sourceScenario.id],
      areas: sourceScenario.areas ? remapScenarioAreas(sourceScenario.areas, importRefs) : undefined,
      campaignId: sourceScenario.campaignId ? `${sourceScenario.campaignId}~${importedCampaignSuffix}` : undefined,
      outcomeId: undefined,
      outcomeLocked: undefined,
      haltedAtSeconds: undefined,
      haltReason: undefined,
      disarmedThresholds: undefined,
      castEntityIds: (sourceScenario.castEntityIds?.length
        ? sourceScenario.castEntityIds
        : asset.world.entities.map((entity) => entity.id))
        .map((id) => entityIdMap[id])
        .filter((id): id is string => Boolean(id) && importedEntityIdSet.has(id)),
      graph: remapGraph(sourceScenario.graph),
      graphState: undefined,
      processedEventIds: [],
      claimedEventIds: [],
    }
    return importedScenario.graph.nodes.length ? [importedScenario] : []
  })

  const factions = normalizeWorldFactions([...(currentWorld.factions ?? []), ...(asset.world.factions ?? [])])
  const factionRelations = normalizeFactionRelations([...(currentWorld.factionRelations ?? []), ...(asset.world.factionRelations ?? [])])
  const voyage = asset.world.voyage && remapVoyage(asset.world.voyage, importRefs, importedEntityIdSet)
  return {
    ...currentWorld,
    ...(factions.length ? { factions } : {}),
    ...(factionRelations.length ? { factionRelations } : {}),
    ...(voyage ? { voyage } : {}),
    planId: nextPlan.id,
    entities: [...currentWorld.entities, ...safeImportedEntities],
    hiddenTargets: [...currentWorld.hiddenTargets, ...importedHiddenTargets],
    scenarios: importedScenarios.length
      ? [...currentWorld.scenarios, ...importedScenarios]
      : currentWorld.scenarios,
    narrative: {
      ...currentWorld.narrative,
      cluesByEntityId,
      relationshipsByEntityId,
      stories: [...currentWorld.narrative.stories, ...importedStories],
    },
  } satisfies WorldState
}

export const addWorldScenario = (
  currentPlan: BuildPlan,
  currentWorld: WorldState,
  asset: WorldScenarioAsset,
  idFactory: IdFactory = createId,
): WorldScenarioLoadResult | undefined => {
  // A second route must not borrow the first ship or strand its passengers.
  if (currentWorld.voyage && asset.world.voyage) return undefined
  const imported = importAssetPlanIncrementally(currentPlan, asset.plan, idFactory)
  if (!imported) return undefined
  const world = remapScenarioWorld(currentWorld, imported.plan, asset, imported, idFactory)
  if (asset.world.voyage && !world.voyage) return undefined
  return {
    plan: imported.plan,
    world,
    importedBrickIds: imported.importedBrickIds,
    importedEntityIds: world.entities.slice(currentWorld.entities.length).map((entity) => entity.id),
  }
}

export const startWorldScenario = (
  asset: WorldScenarioAsset,
  idFactory: IdFactory = createId,
): WorldScenarioLoadResult | undefined => {
  const planId = idFactory('plan')
  const emptyPlan: BuildPlan = {
    ...asset.plan,
    id: planId,
    bricks: [],
    steps: [],
    structures: [],
  }
  const result = addWorldScenario(emptyPlan, createEmptyWorldState(planId), asset, idFactory)
  if (!result) return undefined
  return {
    ...result,
    plan: {
      ...result.plan,
      title: asset.plan.title,
      prompt: asset.plan.prompt,
      source: asset.plan.source,
    },
    world: {
      ...result.world,
      scenarioAssetId: asset.id,
      randomSeed: asset.world.randomSeed,
      paused: asset.world.paused,
    },
  }
}

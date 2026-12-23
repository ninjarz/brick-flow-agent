import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import type { WorldEntityCommand, WorldScenarioAction, WorldScenarioCondition, WorldScenarioConditionGroup, WorldScenarioDialogueLine, WorldScenarioRuntime, WorldScenarioTrigger } from '../types/world'
import { validateScenarioGraphStructure, type GraphStructureIssueCode } from './worldScenarioGraphValidation'
import { isScenarioExtensionAction, isScenarioExtensionCondition, scenarioActionEntityIds } from './worldScenarioExtensions'

export type WorldScenarioValidationIssueCode =
  | 'duplicate-stage-id'
  | 'duplicate-branch-id'
  | 'missing-stage'
  | 'unreachable-stage'
  | 'cyclic-stage-flow'
  | 'missing-entity'
  | 'missing-structure'
  | 'invalid-dialogue'
  | 'invalid-ai-config'
  | 'missing-ai-fallback'
  | 'empty-flow'
  | 'duplicate-dialogue-id'
  | 'invalid-action-delay'
  | 'missing-brick'
  // Scenario extensions v2.
  | 'missing-branch-target'
  | 'missing-area'
  | 'missing-definition'
  | 'missing-clue-source'
  | 'defeated-essential-target'
  | 'invalid-trigger'
  | 'unbounded-repeatable'
  | 'command-after-hide'
  // Node graph storylines (G3).
  | GraphStructureIssueCode

export type WorldScenarioValidationIssue = {
  code: WorldScenarioValidationIssueCode
  severity: 'error' | 'warning'
  stageIndex?: number
  branchIndex?: number
  /** Node graph storylines: the node the issue is about. */
  nodeId?: string
  referenceId?: string
}

/** Every action a storyline can run: the graph's action nodes. */
export const scenarioAuthoredActions = (scenario: WorldScenarioRuntime): WorldScenarioAction[] => (
  scenario.graph.nodes.flatMap((node) => node.kind === 'action' ? [node.action] : [])
)

type ValidationContext = {
  entityIds: Iterable<string>
  structureIds: Iterable<string>
  brickIds?: Iterable<string>
  /** Entities that start with `essential` (E1). */
  essentialEntityIds?: Iterable<string>
  /** Entities released with `set-essential(false)` by other storylines of the same asset. */
  releasedEssentialIds?: Iterable<string>
  /** Area ids declared by other storylines (areas are global, 2.4). */
  areaIds?: Iterable<string>
  /** Clue ids granted by other storylines; enables `missing-clue-source`. */
  grantedClueIds?: Iterable<string>
}

const commandTarget = (command: WorldEntityCommand) => 'target' in command ? command.target : undefined

export const validateWorldScenario = (
  scenario: WorldScenarioRuntime,
  context: ValidationContext,
): WorldScenarioValidationIssue[] => {
  const issues: WorldScenarioValidationIssue[] = []
  const { graph } = scenario
  if (graph.nodes.length === 0) issues.push({ code: 'empty-flow', severity: 'error' })
  const entityIds = new Set(context.entityIds)
  const structureIds = new Set(context.structureIds)
  const brickIds = new Set(context.brickIds ?? [])
  const areaIds = new Set([...(context.areaIds ?? []), ...(scenario.areas ?? []).map((area) => area.id)])
  const essentialIds = new Set(context.essentialEntityIds ?? [])
  const releasedEssentialIds = new Set(context.releasedEssentialIds ?? [])
  const grantedClueIds = context.grantedClueIds ? new Set(context.grantedClueIds) : undefined
  for (const action of scenarioAuthoredActions(scenario)) {
    if (action.type === 'set-essential' && !action.essential) releasedEssentialIds.add(action.entityId)
    if (action.type === 'grant-clue') grantedClueIds?.add(action.clue.id)
  }

  const addMissingEntity = (referenceId: string | undefined, stageIndex?: number, branchIndex?: number, nodeId?: string) => {
    if (referenceId && !entityIds.has(referenceId)) {
      issues.push({ code: 'missing-entity', severity: 'error', stageIndex, branchIndex, nodeId, referenceId })
    }
  }
  const validateExtensionCondition = (condition: WorldScenarioCondition, stageIndex?: number, branchIndex?: number, nodeId?: string) => {
    if (!isScenarioExtensionCondition(condition)) return
    if (condition.type === 'in-area' || condition.type === 'definition' || condition.type === 'entity-downed' || condition.type === 'voyage-docked') {
      addMissingEntity(condition.entityId, stageIndex, branchIndex, nodeId)
    }
    if ((condition.type === 'in-area' || condition.type === 'party-at-area') && !areaIds.has(condition.areaId)) {
      issues.push({ code: 'missing-area', severity: 'error', stageIndex, branchIndex, nodeId, referenceId: condition.areaId })
    }
    if (condition.type === 'definition' && !worldEntityDefinitionById.has(condition.definitionId)) {
      issues.push({ code: 'missing-definition', severity: 'error', stageIndex, branchIndex, nodeId, referenceId: condition.definitionId })
    }
    if (condition.type === 'near-entity') {
      addMissingEntity(condition.entityId, stageIndex, branchIndex, nodeId)
      addMissingEntity(condition.targetId, stageIndex, branchIndex, nodeId)
    }
    if (condition.type === 'relationship') {
      addMissingEntity(condition.fromId, stageIndex, branchIndex, nodeId)
      addMissingEntity(condition.toId, stageIndex, branchIndex, nodeId)
    }
    if (condition.type === 'party-size' || condition.type === 'party-at-area') addMissingEntity(condition.leaderId, stageIndex, branchIndex, nodeId)
    if (condition.type === 'alive-count') for (const id of condition.entityIds) addMissingEntity(id, stageIndex, branchIndex, nodeId)
    if (condition.type === 'stage-status' && condition.scenarioId === scenario.id
      && !graph.nodes.some((node) => node.id === condition.stageId)) {
      issues.push({ code: 'missing-stage', severity: 'error', stageIndex, branchIndex, nodeId, referenceId: condition.stageId })
    }
  }
  const validateConditionGroup = (group: WorldScenarioConditionGroup | undefined, stageIndex?: number, branchIndex?: number, nodeId?: string) => {
    for (const condition of group?.conditions ?? []) {
      validateExtensionCondition(condition, stageIndex, branchIndex, nodeId)
      if (condition.type === 'clue' && grantedClueIds && !grantedClueIds.has(condition.clueId)) {
        issues.push({ code: 'missing-clue-source', severity: 'error', stageIndex, branchIndex, nodeId, referenceId: condition.clueId })
      }
      if (condition.type === 'affinity') {
        addMissingEntity(condition.actorId, stageIndex, branchIndex, nodeId)
        addMissingEntity(condition.targetId, stageIndex, branchIndex, nodeId)
      } else if (condition.type === 'health-ratio' || condition.type === 'faction' ||
        condition.type === 'party-member' || condition.type === 'entity-alive' || condition.type === 'clue') {
        addMissingEntity(condition.entityId, stageIndex, branchIndex, nodeId)
        if (condition.type === 'party-member') addMissingEntity(condition.leaderId, stageIndex, branchIndex, nodeId)
      } else if (condition.type === 'visibility') {
        if (condition.target.kind === 'entity') addMissingEntity(condition.target.id, stageIndex, branchIndex, nodeId)
        if (condition.target.kind === 'structure' && !structureIds.has(condition.target.id)) {
          issues.push({ code: 'missing-structure', severity: 'error', stageIndex, branchIndex, nodeId, referenceId: condition.target.id })
        }
      }
    }
  }
  const validateTrigger = (trigger: WorldScenarioTrigger, stageIndex?: number, branchIndex?: number, nodeId?: string) => {
    for (const alternative of trigger.alternatives ?? []) validateTrigger(alternative, stageIndex, branchIndex, nodeId)
    addMissingEntity(trigger.actorId, stageIndex, branchIndex, nodeId)
    const targetIsArea = trigger.eventType === 'area-enter' || trigger.eventType === 'area-exit'
    if (targetIsArea) {
      if (!trigger.targetId || !areaIds.has(trigger.targetId)) {
        issues.push({ code: 'missing-area', severity: 'error', stageIndex, branchIndex, nodeId, referenceId: trigger.targetId })
      }
    } else if (trigger.eventType === 'stage-timer') {
      if (trigger.delaySeconds === undefined || !Number.isFinite(trigger.delaySeconds) || trigger.delaySeconds < 0) {
        issues.push({ code: 'invalid-trigger', severity: 'error', stageIndex, branchIndex, nodeId })
      }
    } else if (trigger.targetId && !entityIds.has(trigger.targetId) && !structureIds.has(trigger.targetId)) {
      issues.push({ code: 'missing-entity', severity: 'error', stageIndex, branchIndex, nodeId, referenceId: trigger.targetId })
    }
    if (trigger.eventType === 'health-threshold' && (
      !trigger.targetId || trigger.threshold === undefined || !(trigger.threshold > 0 && trigger.threshold <= 1)
    )) {
      issues.push({ code: 'invalid-trigger', severity: 'error', stageIndex, branchIndex, nodeId })
    }
    if (trigger.eventType === 'defeated' && trigger.targetId && essentialIds.has(trigger.targetId) && !releasedEssentialIds.has(trigger.targetId)) {
      issues.push({ code: 'defeated-essential-target', severity: 'error', stageIndex, branchIndex, nodeId, referenceId: trigger.targetId })
    }
    validateConditionGroup(trigger.conditions, stageIndex, branchIndex, nodeId)
    validateConditionGroup(trigger.readyWhen, stageIndex, branchIndex, nodeId)
    validateConditionGroup(trigger.cancelWhen, stageIndex, branchIndex, nodeId)
  }
  const validateAction = (action: WorldScenarioAction, stageIndex?: number, branchIndex?: number, nodeId?: string) => {
    if (action.delaySeconds !== undefined && (!Number.isFinite(action.delaySeconds) || action.delaySeconds < 0 || action.delaySeconds > 120)) {
      issues.push({ code: 'invalid-action-delay', severity: 'warning', stageIndex, branchIndex, nodeId })
    }
    if (action.type === 'set-faction' || action.type === 'issue-command' ||
      action.type === 'join-party' || action.type === 'leave-party' || action.type === 'grant-clue') {
      addMissingEntity(action.entityId, stageIndex, branchIndex, nodeId)
    }
    if (action.type === 'join-party') addMissingEntity(action.leaderId, stageIndex, branchIndex, nodeId)
    if (action.type === 'issue-command') {
      const target = commandTarget(action.command)
      if (target?.kind === 'entity') addMissingEntity(target.id, stageIndex, branchIndex, nodeId)
      if (target?.kind === 'structure' && !structureIds.has(target.id)) {
        issues.push({ code: 'missing-structure', severity: 'error', stageIndex, branchIndex, nodeId, referenceId: target.id })
      }
    }
    if (action.type === 'set-visibility') {
      if (action.target.kind === 'brick' && !brickIds.has(action.target.id)) {
        issues.push({ code: 'missing-brick', severity: 'error', stageIndex, branchIndex, nodeId, referenceId: action.target.id })
      }
      if (action.target.kind === 'entity') addMissingEntity(action.target.id, stageIndex, branchIndex, nodeId)
      if (action.target.kind === 'structure' && !structureIds.has(action.target.id)) {
        issues.push({ code: 'missing-structure', severity: 'error', stageIndex, branchIndex, nodeId, referenceId: action.target.id })
      }
    }
    if (action.type === 'world-object') {
      if (!brickIds.has(action.brickId)) issues.push({ code: 'missing-brick', severity: 'error', stageIndex, branchIndex, nodeId, referenceId: action.brickId })
      addMissingEntity(action.actorId, stageIndex, branchIndex, nodeId)
    }
    if (action.type === 'add-story') {
      for (const characterId of action.characterIds ?? []) addMissingEntity(characterId, stageIndex, branchIndex, nodeId)
    }
    if (isScenarioExtensionAction(action)) {
      for (const entityId of scenarioActionEntityIds(action)) addMissingEntity(entityId, stageIndex, branchIndex, nodeId)
      if (action.type === 'teleport' && action.target.kind === 'structure' && !structureIds.has(action.target.id)) {
        issues.push({ code: 'missing-structure', severity: 'error', stageIndex, branchIndex, nodeId, referenceId: action.target.id })
      }
      if (action.type === 'set-definition' && !worldEntityDefinitionById.has(action.definitionId)) {
        issues.push({ code: 'missing-definition', severity: 'error', stageIndex, branchIndex, nodeId, referenceId: action.definitionId })
      }
    }
  }
  /** R6: a command to an entity hidden earlier in the same action list is always rejected. */
  const validateDialogue = (
    dialogue: WorldScenarioDialogueLine[] | undefined,
    stageIndex?: number,
    branchIndex?: number,
    nodeId?: string,
  ) => {
    const lineIds = new Set<string>()
    for (const line of dialogue ?? []) {
      if (lineIds.has(line.id)) issues.push({ code: 'duplicate-dialogue-id', severity: 'error', stageIndex, branchIndex, nodeId, referenceId: line.id })
      lineIds.add(line.id)
      addMissingEntity(line.speakerId, stageIndex, branchIndex, nodeId)
      if (line.listenerId) addMissingEntity(line.listenerId, stageIndex, branchIndex, nodeId)
      if (!line.text.trim() || !Number.isFinite(line.durationSeconds) || line.durationSeconds < 0.5) {
        issues.push({ code: 'invalid-dialogue', severity: 'warning', stageIndex, branchIndex, nodeId, referenceId: line.id })
      }
    }
  }

  for (const castEntityId of scenario.castEntityIds ?? []) addMissingEntity(castEntityId)
  for (const node of graph.nodes) {
    if (node.kind === 'wait') for (const item of node.cases) validateTrigger(item.trigger, undefined, undefined, node.id)
    if (node.kind === 'check') for (const item of node.cases) validateConditionGroup(item.conditions, undefined, undefined, node.id)
    if (node.kind === 'action') validateAction(node.action, undefined, undefined, node.id)
    if (node.kind === 'dialogue') {
      validateDialogue([...node.lines, ...(node.choices ?? []).flatMap((choice) => choice.lines ?? [])], undefined, undefined, node.id)
      if (node.ai) {
        if (!node.ai.instruction.trim()) issues.push({ code: 'invalid-ai-config', severity: 'error', nodeId: node.id })
        for (const speakerId of node.ai.speakerIds ?? []) addMissingEntity(speakerId, undefined, undefined, node.id)
        if (node.ai.mode === 'choice' && !node.choices?.some((choice) => choice.id === node.fallbackChoiceId)) {
          issues.push({ code: 'missing-ai-fallback', severity: 'error', nodeId: node.id, referenceId: node.fallbackChoiceId })
        }
      }
    }
  }
  issues.push(...validateScenarioGraphStructure(graph))
  return issues
}

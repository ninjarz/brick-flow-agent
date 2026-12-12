import type { BrickStructure } from '../types/bricks'
import type { WorldEntity, WorldEntityCommand, WorldScenarioArea, WorldScenarioTrigger, WorldState, WorldTargetRef } from '../types/world'
import { evaluateWorldScenarioConditions } from './worldScenarioRuntime'
import { getWorldScenarioPerformanceKind, orderWorldScenariosForEvaluation } from './worldScenarioScheduler'
import { getScenarioObjectives } from './worldScenarioObjectives'

export type WorldStoryAction = {
  id: string
  label: string
  actorId: string
  actorName: string
  targetName: string
  command: WorldEntityCommand
  companionCommands?: Array<{ entityId: string; command: WorldEntityCommand }>
  running: boolean
}

export type WorldStoryPendingTimer = {
  scenarioId: string
  nodeId: string
  label: string
  remainingSeconds: number
}

const isCommandRunningOn = (
  entity: WorldEntity | undefined,
  command: WorldEntityCommand,
) => {
  if (!entity || !('target' in command)) return false
  const current = entity.activeCommand ?? entity.commandQueue[0]
  return Boolean(
    current
    && current.type === command.type
    && 'target' in current
    && current.target.kind === command.target.kind
    && current.target.id === command.target.id,
  )
}

const resolveAreaMoveTarget = (
  area: WorldScenarioArea,
  structures: readonly BrickStructure[],
  hiddenStructureIds: Set<string>,
): { target: WorldTargetRef; targetName: string } | undefined => {
  if (area.shape.kind === 'structure') {
    const { structureId } = area.shape
    if (hiddenStructureIds.has(structureId)) return undefined
    const structure = structures.find((candidate) => candidate.id === structureId)
    if (!structure) return undefined
    return {
      target: { kind: 'structure', id: structure.id },
      targetName: area.name || structure.name,
    }
  }
  if (area.shape.kind === 'box') {
    const cx = Number(((area.shape.minX + area.shape.maxX) / 2).toFixed(2))
    const cz = Number(((area.shape.minZ + area.shape.maxZ) / 2).toFixed(2))
    return {
      target: { kind: 'waypoint', id: `point:${cx},0,${cz}` },
      targetName: area.name,
    }
  }
  return {
    target: { kind: 'waypoint', id: `point:${Number(area.shape.x.toFixed(2))},0,${Number(area.shape.z.toFixed(2))}` },
    targetName: area.name,
  }
}

/** Suggest all currently available authored story actions (including area-enter, health-threshold, alternatives & escorted party members). */
export const getWorldStoryActions = (world: WorldState, structures: readonly BrickStructure[] = []): WorldStoryAction[] => {
  if (world.scenarios.some(scenario => scenario.enabled !== false && Boolean(getWorldScenarioPerformanceKind(scenario)))) return []
  const hiddenEntityIds = new Set(world.hiddenTargets.filter(target => target.kind === 'entity').map(target => target.id))
  const hiddenStructureIds = new Set(world.hiddenTargets.filter(target => target.kind === 'structure').map(target => target.id))
  const playerActor = world.entities.find(entity => entity.controller === 'player' && entity.health > 0 && !hiddenEntityIds.has(entity.id))
  if (!playerActor) return []

  const playerParty = playerActor.partyId
    ? world.parties.find(party => party.id === playerActor.partyId)
    : undefined
  const activePartyMemberIds = new Set(
    (playerParty?.members ?? [])
      .filter(member => member.status === 'active')
      .map(member => member.entityId)
      .filter(entityId => {
        const entity = world.entities.find(candidate => candidate.id === entityId)
        return Boolean(entity && entity.health > 0 && !hiddenEntityIds.has(entity.id))
      }),
  )
  const areaById = new Map<string, WorldScenarioArea>()
  for (const scenario of world.scenarios) {
    for (const area of scenario.areas ?? []) areaById.set(area.id, area)
  }

  const actions: WorldStoryAction[] = []
  const seenSignatures = new Set<string>()

  const resolveCandidate = (
    scenario: WorldState['scenarios'][number],
    cand: WorldScenarioTrigger,
    activatedAtSeconds: number | undefined,
  ): Omit<WorldStoryAction, 'id' | 'label'> | undefined => {
    const type = cand.eventType === 'interaction' ? 'interact'
      : cand.eventType === 'defeated'
        || cand.eventType === 'health-threshold'
        || (cand.eventType === 'command-issued' && cand.commandType === 'attack') ? 'attack'
        : cand.eventType === 'area-enter'
          || (cand.eventType === 'command-complete' && cand.commandType === 'move') ? 'move'
          : undefined
    if (!type) return undefined
    if (cand.conditions && !evaluateWorldScenarioConditions(world, cand.conditions, { activatedAtSeconds })) return undefined

    let companionId: string | undefined
    if (!cand.actorId) {
      if (scenario.castEntityIds?.length && !scenario.castEntityIds.includes(playerActor.id)) return undefined
    } else if (cand.actorId !== playerActor.id) {
      if (!activePartyMemberIds.has(cand.actorId)) return undefined
      companionId = cand.actorId
    }

    let target: WorldTargetRef | undefined
    let targetName = ''

    if (cand.eventType === 'area-enter') {
      const area = cand.targetId ? areaById.get(cand.targetId) : undefined
      if (!area) return undefined
      const resolved = resolveAreaMoveTarget(area, structures, hiddenStructureIds)
      if (!resolved) return undefined
      target = resolved.target
      targetName = resolved.targetName
    } else if (type === 'move') {
      const structure = structures.find(candidate => candidate.id === cand.targetId)
      if (structure) {
        if (hiddenStructureIds.has(structure.id)) return undefined
        target = { kind: 'structure', id: structure.id }
        targetName = structure.name
      } else {
        const entity = world.entities.find(candidate => candidate.id === cand.targetId)
        if (!entity || playerActor.id === entity.id || entity.health <= 0 || hiddenEntityIds.has(entity.id)) return undefined
        target = { kind: 'entity', id: entity.id }
        targetName = entity.name
      }
    } else {
      const entity = world.entities.find(candidate => candidate.id === cand.targetId)
      if (!entity || playerActor.id === entity.id || entity.health <= 0 || hiddenEntityIds.has(entity.id)) return undefined
      if (companionId && companionId === entity.id) return undefined
      // Never suggest attacking an ally (a "defeated" or "health-threshold" case on an ally is a losing/retreat condition).
      if (type === 'attack' && entity.factionId === playerActor.factionId) return undefined
      const affinityActorId = cand.actorId ?? playerActor.id
      const affinity = world.narrative.relationshipsByEntityId[affinityActorId]?.[entity.id]?.affinity ?? 0
      if (cand.minimumAffinity !== undefined && affinity < cand.minimumAffinity) return undefined
      target = { kind: 'entity', id: entity.id }
      targetName = entity.name
    }

    const command: WorldEntityCommand = type === 'interact'
      ? { type: 'interact', target: target as Extract<WorldTargetRef, { kind: 'entity' }> }
      : type === 'attack'
        ? { type: 'attack', target: target as Extract<WorldTargetRef, { kind: 'entity' | 'brick' | 'structure' }> }
        : { type: 'move', target }

    const companionCommands = companionId
      ? [{ entityId: companionId, command }]
      : undefined
    const companionEntity = companionId
      ? world.entities.find(candidate => candidate.id === companionId)
      : undefined
    const running = isCommandRunningOn(playerActor, command)
      || (companionId ? isCommandRunningOn(companionEntity, command) : false)

    return {
      actorId: playerActor.id,
      actorName: playerActor.name,
      targetName,
      command,
      ...(companionCommands ? { companionCommands } : {}),
      running,
    }
  }

  for (const { scenario } of orderWorldScenariosForEvaluation(world.scenarios)) {
    if (
      scenario.enabled === false
      || scenario.haltedAtSeconds !== undefined
      || scenario.graphState?.tokens.some((token) => token.status === 'queued')
    ) continue
    for (const objective of getScenarioObjectives(scenario)) {
      const token = scenario.graphState?.tokens.find(candidate => candidate.nodeId === objective.id && (candidate.status === 'waiting' || candidate.status === 'running'))
      const activatedAtSeconds = token?.activatedAtSeconds
      for (const choice of objective.choices) {
        if (!choice.primary && choice.trigger.eventType !== 'command-complete') continue
        const candidates = [choice.trigger, ...(choice.trigger.alternatives ?? [])]
        for (const cand of candidates) {
          const resolved = resolveCandidate(scenario, cand, activatedAtSeconds)
          if (!resolved) continue
          const cmdTarget = 'target' in resolved.command ? `${resolved.command.target.kind}:${resolved.command.target.id}` : ''
          const signature = `${resolved.actorId}:${resolved.command.type}:${cmdTarget}`
          if (seenSignatures.has(signature)) break
          seenSignatures.add(signature)
          actions.push({ id: `${scenario.id}:${choice.id}`, label: choice.label, ...resolved })
          break
        }
      }
    }
  }
  return actions.slice(0, 6)
}

/** Returns the soonest active stage-timer wait node when a storyline is waiting for time to pass. */
export const getWorldStoryPendingTimer = (world: WorldState): WorldStoryPendingTimer | undefined => {
  let soonest: WorldStoryPendingTimer | undefined
  for (const { scenario } of orderWorldScenariosForEvaluation(world.scenarios)) {
    if (scenario.enabled === false || scenario.haltedAtSeconds !== undefined) continue
    for (const token of scenario.graphState?.tokens ?? []) {
      if (token.status !== 'waiting') continue
      const node = scenario.graph.nodes.find(candidate => candidate.id === token.nodeId)
      if (node?.kind !== 'wait') continue
      for (const item of node.cases) {
        for (const cand of [item.trigger, ...(item.trigger.alternatives ?? [])]) {
          if (cand.eventType !== 'stage-timer') continue
          if (cand.conditions && !evaluateWorldScenarioConditions(world, cand.conditions, { activatedAtSeconds: token.activatedAtSeconds })) continue
          const remainingSeconds = Math.max(0, Math.ceil((token.activatedAtSeconds + (cand.delaySeconds ?? 0)) - world.elapsedSeconds))
          const candidateTimer: WorldStoryPendingTimer = {
            scenarioId: scenario.id,
            nodeId: node.id,
            label: item.label ?? node.title ?? scenario.title,
            remainingSeconds,
          }
          if (!soonest || candidateTimer.remainingSeconds < soonest.remainingSeconds) {
            soonest = candidateTimer
          }
        }
      }
    }
  }
  return soonest
}

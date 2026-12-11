import type { BuildPlan } from '../types/bricks'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import type { WorldEvent, WorldState } from '../types/world'
import { advanceWorldScenarios } from './worldScenarioRuntime'
import { getWorldScenarioPlaybackLane } from './worldScenarioScheduler'

export type WorldScenarioRuntimeIssue = {
  scenarioId: string
  code:
    | 'TOKEN_NODE_MISSING'
    | 'MULTIPLE_PERFORMANCE_OWNERS'
  detail: string
}

export const inspectWorldScenarioRuntime = (world: WorldState): WorldScenarioRuntimeIssue[] => {
  const issues = world.scenarios.flatMap((scenario) => {
    const scenarioIssues: WorldScenarioRuntimeIssue[] = []
    const nodeIds = new Set(scenario.graph.nodes.map((node) => node.id))
    for (const token of scenario.graphState?.tokens ?? []) {
      if (!nodeIds.has(token.nodeId)) {
        scenarioIssues.push({
          scenarioId: scenario.id,
          code: 'TOKEN_NODE_MISSING',
          detail: token.nodeId,
        })
      }
    }
    return scenarioIssues
  })
  const lane = getWorldScenarioPlaybackLane(world)
  if (lane.owners.length > 1) {
    issues.push({
      scenarioId: lane.owner?.scenarioId ?? 'world',
      code: 'MULTIPLE_PERFORMANCE_OWNERS',
      detail: lane.owners.map((owner) => `${owner.scenarioId}:${owner.kind}`).join(','),
    })
  }
  return issues
}

export type WorldScenarioSimulationResult = {
  world: WorldState
  steps: number
  stalled: boolean
  issues: WorldScenarioRuntimeIssue[]
}

/** Node graph tokens that are still playing (dialogue, a timed action / delay, an AI request, a queue). */
const graphPerformanceTokens = (world: WorldState) => world.scenarios.flatMap((scenario) => (
  scenario.enabled === false || scenario.haltedAtSeconds !== undefined ? [] : scenario.graphState?.tokens ?? []
).filter((token) => token.status === 'dialogue' || token.status === 'delay' || token.status === 'ai' || token.status === 'queued' || token.status === 'running'))

const hasActivePerformance = (world: WorldState) => graphPerformanceTokens(world).length > 0

const nextPerformanceTime = (world: WorldState) => Math.min(
  ...graphPerformanceTokens(world).flatMap((token) => [
    token.dialogue?.lineEndsAtSeconds,
    token.readyAtSeconds,
  ].filter((value): value is number => Number.isFinite(value))),
)

export const settleWorldScenarioPerformance = (
  initialWorld: WorldState,
  options: { maxSteps?: number; enableAi?: boolean; plan?: Pick<BuildPlan, 'bricks' | 'structures'> } = {},
): WorldScenarioSimulationResult => {
  const maxSteps = Math.max(1, options.maxSteps ?? 200)
  let world = initialWorld
  let steps = 0
  while (hasActivePerformance(world) && steps < maxSteps) {
    const nextTime = nextPerformanceTime(world)
    const elapsedSeconds = Number.isFinite(nextTime)
      ? Math.max(world.elapsedSeconds, nextTime)
      : world.elapsedSeconds
    const next = advanceWorldScenarios(
      elapsedSeconds === world.elapsedSeconds ? world : { ...world, elapsedSeconds },
      { enableAi: options.enableAi ?? false, plan: options.plan },
    )
    steps += 1
    if (next === world) break
    world = next
  }
  return {
    world,
    steps,
    stalled: hasActivePerformance(world),
    issues: inspectWorldScenarioRuntime(world),
  }
}

export const runWorldScenarioScript = (
  initialWorld: WorldState,
  events: WorldEvent[],
  options: { maxStepsPerEvent?: number; enableAi?: boolean; plan?: Pick<BuildPlan, 'bricks' | 'structures'> } = {},
): WorldScenarioSimulationResult => {
  let world = initialWorld
  let steps = 0
  for (const event of events) {
    world = advanceWorldScenarios({
      ...world,
      elapsedSeconds: Math.max(world.elapsedSeconds, event.timeSeconds),
      events: [...world.events, event].slice(-500),
    }, { enableAi: options.enableAi ?? false, plan: options.plan })
    const settled = settleWorldScenarioPerformance(world, {
      plan: options.plan,
      maxSteps: options.maxStepsPerEvent,
      enableAi: options.enableAi,
    })
    world = settled.world
    steps += settled.steps + 1
    if (settled.stalled) return { ...settled, steps }
  }
  return {
    world,
    steps,
    stalled: hasActivePerformance(world),
    issues: inspectWorldScenarioRuntime(world),
  }
}

export type WorldEncounterBalance = {
  partyEntityIds: string[]
  enemyEntityId: string
  partyDamagePerSecond: number
  enemyDamagePerSecond: number
  secondsToDefeatEnemy: number
  secondsForEnemyToDefeatParty: number
  advantageRatio: number
  rating: 'lethal' | 'hard' | 'fair' | 'favorable'
}

const entityDamagePerSecond = (world: WorldState, entityId: string) => {
  const entity = world.entities.find((candidate) => candidate.id === entityId)
  const definition = entity ? worldEntityDefinitionById.get(entity.definitionId) : undefined
  if (!entity || !definition || entity.health <= 0) return 0
  const rangedAccuracy = definition.combat.projectileKind ? 0.82 : 0.92
  return definition.combat.damage / Math.max(0.1, definition.combat.cooldownSeconds) * rangedAccuracy
}

export const analyzeWorldEncounterBalance = (
  world: WorldState,
  leaderId: string,
  enemyId: string,
): WorldEncounterBalance | undefined => {
  const leader = world.entities.find((entity) => entity.id === leaderId && entity.health > 0)
  const enemy = world.entities.find((entity) => entity.id === enemyId && entity.health > 0)
  if (!leader || !enemy) return undefined
  const party = leader.partyId
    ? world.parties.find((candidate) => candidate.id === leader.partyId)
    : undefined
  const partyEntityIds = party
    ? party.members
        .filter((member) => member.status === 'active')
        .map((member) => member.entityId)
        .filter((entityId) => world.entities.some((entity) => entity.id === entityId && entity.health > 0))
    : [leader.id]
  const partyDamagePerSecond = partyEntityIds.reduce(
    (total, entityId) => total + entityDamagePerSecond(world, entityId),
    0,
  )
  const enemyDamagePerSecond = entityDamagePerSecond(world, enemy.id)
  if (partyDamagePerSecond <= 0 || enemyDamagePerSecond <= 0) return undefined
  const partyHealth = partyEntityIds.reduce(
    (total, entityId) => total + (world.entities.find((entity) => entity.id === entityId)?.health ?? 0),
    0,
  )
  const secondsToDefeatEnemy = enemy.health / partyDamagePerSecond
  const secondsForEnemyToDefeatParty = partyHealth / enemyDamagePerSecond
  const advantageRatio = secondsForEnemyToDefeatParty / secondsToDefeatEnemy
  return {
    partyEntityIds,
    enemyEntityId: enemy.id,
    partyDamagePerSecond,
    enemyDamagePerSecond,
    secondsToDefeatEnemy,
    secondsForEnemyToDefeatParty,
    advantageRatio,
    rating: advantageRatio < 0.65
      ? 'lethal'
      : advantageRatio < 1
        ? 'hard'
        : advantageRatio < 1.75
          ? 'fair'
          : 'favorable',
  }
}

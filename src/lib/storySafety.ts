import type { BuildPlan } from '../types/bricks'
import type { WorldState } from '../types/world'
import { validateWorldScenario } from './worldScenarioValidation'

export function deletionImpact(world: WorldState, plan: BuildPlan, ids: ReadonlySet<string>) {
  const removed = new Set(ids)
  if (!world.scenarios.length) return []
  for (const structure of plan.structures ?? []) {
    if (structure.brickIds.length && structure.brickIds.every(id => removed.has(id))) removed.add(structure.id)
  }
  // Ask the authoring validator about the proposed removal. Ignore existing
  // unrelated issues and never copy the entire plan for a confirmation.
  const context = {
    entityIds: world.entities.map(e => e.id).filter(id => !removed.has(id)),
    structureIds: (plan.structures ?? []).map(s => s.id).filter(id => !removed.has(id)),
    brickIds: [] as string[],
  }
  return world.scenarios.flatMap(scenario => {
    const issues = validateWorldScenario(scenario, context).filter(issue =>
      issue.referenceId && removed.has(issue.referenceId) && issue.code.startsWith('missing-'))
    const lostArea = scenario.areas?.some(area =>
      area.shape.kind === 'structure' && removed.has(area.shape.structureId))
    return issues.length || lostArea ? [scenario.title] : []
  })
}

export function retryStoryPath(world: WorldState, actorId: string, targetId: string): WorldState {
  const actor = world.entities.find(e => e.id === actorId)
  const command = actor?.activeCommand
  if (!actor || actor.health <= 0 || actor.navigation.status !== 'blocked' ||
      !command || !('target' in command) || command.target.id !== targetId) return world
  return { ...world, entities: world.entities.map(e => e !== actor ? e : {
    ...e, navigation: { status: 'idle', path: [], pathIndex: 0 },
  }) }
}

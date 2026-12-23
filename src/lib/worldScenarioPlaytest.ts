import type { WorldScenarioRuntime, WorldState } from '../types/world'
import { startGraphAtNode } from './worldScenarioGraphAuthoring'

export type WorldScenarioPlaytest = {
  scenarioId: string
  stageId: string
  checkpoint: WorldState
  startedAtSeconds: number
}

/** Stage only this graph at the selected node. The world still needs the actual
 * actors, positions and conditions; rehearsal never invents preceding events. */
export function stageWorldScenarioRehearsal(world: WorldState, scenarioId: string, stageId: string): WorldState | undefined {
  const scenario = world.scenarios.find(s => s.id === scenarioId)
  const started = scenario && startGraphAtNode(scenario, stageId, world)
  if (!started) return undefined
  // Keep actual completed predecessors for a jump within a progressed run.
  // The selected node gets a fresh token; stale pending events are not replayed.
  const staged = { ...started, graphState: { ...started.graphState!,
    nodeRunCounts: { ...scenario?.graphState?.nodeRunCounts },
    nodeLastFiredAt: { ...scenario?.graphState?.nodeLastFiredAt },
  } }
  return {
    ...world, paused: true,
    scenarios: world.scenarios.map(s => s.id === scenarioId ? staged : { ...s, enabled: false }),
  }
}

export const beginWorldScenarioPlaytest = (
  world: WorldState,
  scenario: WorldScenarioRuntime,
  stageId: string,
): { world: WorldState; session: WorldScenarioPlaytest } | undefined => {
  const staged = stageWorldScenarioRehearsal(world, scenario.id, stageId)
  if (!staged) return undefined
  return {
    session: { scenarioId: scenario.id, stageId, checkpoint: structuredClone(world), startedAtSeconds: world.elapsedSeconds },
    world: staged,
  }
}

export const finishWorldScenarioPlaytest = (session: WorldScenarioPlaytest) => structuredClone(session.checkpoint)

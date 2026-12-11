import type { WorldScenarioRuntime, WorldState } from '../types/world'
import { startGraphAtNode } from './worldScenarioGraphAuthoring'

export type WorldScenarioPlaytest = {
  scenarioId: string
  stageId: string
  checkpoint: WorldState
  startedAtSeconds: number
}

export const beginWorldScenarioPlaytest = (
  world: WorldState,
  scenario: WorldScenarioRuntime,
  stageId: string,
): { world: WorldState; session: WorldScenarioPlaytest } | undefined => {
  const started = startGraphAtNode(scenario, stageId, world)
  if (!started) return undefined
  return {
    session: { scenarioId: scenario.id, stageId, checkpoint: structuredClone(world), startedAtSeconds: world.elapsedSeconds },
    world: {
      ...world,
      paused: true,
      scenarios: world.scenarios.map((candidate) => candidate.id === scenario.id ? started : { ...candidate, enabled: false }),
    },
  }
}

export const finishWorldScenarioPlaytest = (session: WorldScenarioPlaytest) => structuredClone(session.checkpoint)

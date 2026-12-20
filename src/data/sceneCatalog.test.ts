import { expect, it } from 'vitest'
import catalog from './sceneCatalog.generated.json'
import { sceneSummary } from './sceneSummary'
import { createDefaultWorldScenarios } from './worldScenarios'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { inspectWorldScenarioRuntime } from '../lib/worldScenarioDiagnostics'
import { parseStoredWorldState } from '../lib/worldStateStorage'
import { getWorldStoryActions } from '../lib/worldStoryActions'
import { validateScenarioGraphStructure } from '../lib/worldScenarioGraphValidation'

it.each(['zh-CN', 'en-US'] as const)('catalog and saved openings match every built-in scene in %s', locale => {
  const scenes = createDefaultWorldScenarios(locale)
  expect(scenes.map(sceneSummary)).toEqual(catalog[locale])
  for (const scene of scenes) {
    const { plan, world } = startWorldScenario(scene)!
    for (const line of world.scenarios) {
      expect(validateScenarioGraphStructure(line.graph).filter(i => i.severity === 'error'), line.title).toEqual([])
    }
    const step = (current: typeof world) => advanceWorldSimulationSteps({ ...current, paused: false }, plan, 1, {
      enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false,
    })
    let live = world
    for (let i = 0; i < 10; i++) live = step(live)
    const saved = parseStoredWorldState(JSON.parse(JSON.stringify(live)), plan.id)!
    expect(saved.scenarios.map(s => s.id), scene.id).toEqual(live.scenarios.map(s => s.id))
    const resumed = step(saved)
    const uninterrupted = step(live)
    for (const state of [uninterrupted, resumed]) expect(inspectWorldScenarioRuntime(state), scene.id).toEqual([])
    const actions = (state: typeof world) => getWorldStoryActions(state, plan.structures).map(a => a.id)
    expect(actions(resumed), scene.id).toEqual(actions(uninterrupted))
  }
}, 60000)

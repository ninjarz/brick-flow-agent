import { describe, expect, it } from 'vitest'
import { createDefaultWorldScenarios } from '../data/worldScenarios'
import { isWorldScenarioFile, parseImportedProject } from './planFileIO'
import { isSceneProject, sceneProjectFormat } from './sceneProject'
import { parseStoredWorldState } from './worldEntity'

const assets = createDefaultWorldScenarios('zh-CN')
const tavern = assets.find(asset => asset.id === 'scenario-border-tavern')!

describe('authored scene JSON', () => {
  it('recognizes only the versioned compact envelope, not metadata on normal project files', () => {
    const spec = { scene: 'odyssey', edition: 'expanded' }
    expect(isSceneProject({ format: sceneProjectFormat, spec })).toBe(true)
    expect(isSceneProject({ format: 'brick-flow-scene-spec/v2', spec })).toBe(false)
    expect(isSceneProject({ spec, plan: tavern.plan })).toBe(false)
  })

  it.each(assets.map(asset => [asset.id, asset] as const))('keeps authored IDs, anchors and all storylines for %s', (_, asset) => {
    const raw = JSON.parse(JSON.stringify(asset))
    const restored = parseImportedProject(raw)!
    const world = restored.world!
    const stories = [asset.scenario, ...(asset.additionalScenarios ?? [])].filter(story => story !== undefined)
    expect(restored.plan.id).toBe(asset.plan.id)
    expect(restored.plan.structures).toEqual(asset.plan.structures)
    expect(world.scenarioAssetId).toBe(asset.id)
    expect(world.entities.map(e => [e.id, e.transform])).toEqual(asset.world.entities.map(e => [e.id, e.transform]))
    expect(world.hiddenTargets).toEqual(asset.world.hiddenTargets)
    expect(world.scenarios.map(s => [s.id, s.graph.nodes.map(node => node.id), s.graph.edges]))
      .toEqual(stories.map(s => [s.id, s.graph.nodes.map(node => node.id), s.graph.edges]))
    expect(parseStoredWorldState(world, restored.plan.id)?.scenarioSource).toBe('file')
    // A later workspace or project export is a saved runtime, not another asset.
    expect(isWorldScenarioFile(restored)).toBe(false)
    expect(parseImportedProject(restored)?.world?.scenarios).toEqual(world.scenarios)
  })

  it('does not downgrade a damaged scene to a plan-only import', () => {
    for (const invalid of [
      { ...tavern, world: { ...tavern.world, planId: 'other' } },
      { ...tavern, world: undefined },
      { ...tavern, scenario: null },
      { ...tavern, additionalScenarios: [tavern.scenario] },
      { ...tavern, scenario: { ...tavern.scenario, graph: { nodes: [], edges: [] } } },
      { ...tavern, world: { ...tavern.world, entities: tavern.world.entities.slice(1) } },
      { ...tavern, world: { ...tavern.world, hiddenTargets: [{ kind: 'structure', id: 'missing' }] } },
      { ...tavern, plan: { ...tavern.plan, structures: [] } },
    ]) {
      expect(isWorldScenarioFile(invalid)).toBe(true)
      expect(parseImportedProject(invalid)).toBeUndefined()
    }
  })
})

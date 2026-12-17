import { describe, expect, it } from 'vitest'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { createJourneyWestScenario } from './worldScenarioJourneyWest'
import { LEGACY_JOURNEY_WEST_ID, LONG_ROAD_ID } from './worldScenarioIds'
import { createDefaultWorldScenario, createDefaultWorldScenarios } from './worldScenarios'

describe('direct world previews', () => {
  it.each(['zh-CN', 'en-US'] as const)('matches every catalog item by its URL ID in %s', locale => {
    const assets = createDefaultWorldScenarios(locale)
    expect(assets.length).toBeGreaterThan(0)
    for (const asset of assets) {
      const preview = createDefaultWorldScenario(locale, asset.id)!
      expect(preview.id).toBe(asset.id)
      expect(preview.title).toBe(asset.title)
      expect(preview.plan.bricks.length).toBe(asset.plan.bricks.length)
      expect(preview.scenario?.id).toBe(asset.scenario?.id)
      expect(preview.plan).not.toBe(asset.plan)
    }
  })

  it('replaces classic Journey in the catalog and maps its old URL to the same campaign', () => {
    const base = createJourneyWestScenario('zh-CN')
    const id = LONG_ROAD_ID
    const preview = createDefaultWorldScenario('zh-CN', id)!
    expect(preview.id).toBe(id)
    expect(preview.world.planId).toBe(preview.plan.id)
    expect(preview.plan.bricks.length).toBeGreaterThanOrEqual(7_950 * 4)
    expect(preview.additionalScenarios?.length).toBe((base.additionalScenarios?.length ?? 0) + 11)
    const imported = startWorldScenario(preview)!
    expect(imported.plan.bricks).toHaveLength(preview.plan.bricks.length)
    expect(imported.world.scenarios.map(scenario => scenario.id)).toHaveLength(1 + preview.additionalScenarios!.length)
    expect(imported.world.scenarios.at(-1)?.areas?.every(area => Boolean(area.shape))).toBe(true)
    const journeys = createDefaultWorldScenarios('zh-CN').filter(asset => asset.id === id || asset.id === LEGACY_JOURNEY_WEST_ID)
    expect(journeys.map(asset => asset.id)).toEqual([id])
    const alias = createDefaultWorldScenario('zh-CN', LEGACY_JOURNEY_WEST_ID)!
    expect(alias.id).toBe(id)
    expect(alias.plan).toEqual(preview.plan)
    expect(imported.world.scenarioAssetId).toBe(id)
    expect(imported.world.elapsedSeconds).toBe(0)
  })

  it('leaves unknown or missing scene parameters to normal project startup', () => {
    for (const id of [null, '', 'unknown', '__proto__']) {
      expect(createDefaultWorldScenario('zh-CN', id)).toBeUndefined()
    }
  })
})

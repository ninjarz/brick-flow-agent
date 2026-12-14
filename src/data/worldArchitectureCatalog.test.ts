import { describe, expect, it } from 'vitest'
import { validateBuildPlanBasics } from '../lib/planUtils'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { createDefaultWorldScenarios } from './worldScenarios'

const countByWorld = {
  'scenario-border-tavern': 4,
  'scenario-journey-west-flaming-mountain': 19,
  'scenario-arthur-holy-grail': 14,
  'scenario-odyssey-nostos': 19,
  'scenario-harry-potter-philosophers-stone': 12,
  'scenario-siege-team-battle': 3,
  'scenario-castle-siege': 14,
}

describe('integrated architecture catalog', () => {
  it.each(['zh-CN', 'en-US'] as const)('imports all 85 registered structures without orphaned memberships in %s', (locale) => {
    const worlds = createDefaultWorldScenarios(locale)
    expect(worlds.map(w => w.id).sort()).toEqual(Object.keys(countByWorld).sort())
    for (const asset of worlds) {
      const { plan } = asset
      expect(plan.structures, asset.id).toHaveLength(countByWorld[asset.id as keyof typeof countByWorld])
      expect(validateBuildPlanBasics(plan), asset.id).toEqual([])
      const sceneBricks = new Set(plan.bricks.map(b => b.id))
      for (const structure of plan.structures!) {
        const memberIds = new Set(structure.brickIds)
        expect(memberIds.size, structure.id).toBe(structure.brickIds.length)
        expect(structure.brickIds.every(id => sceneBricks.has(id)), structure.id).toBe(true)
        expect((structure.roofBrickIds ?? []).every(id => memberIds.has(id)), structure.id).toBe(true)
      }
      let seq = 0
      const loaded = startWorldScenario(asset, prefix => prefix + '-arch-' + seq++)
      expect(loaded, asset.id).toBeDefined()
      expect(loaded!.plan.structures, asset.id).toHaveLength(plan.structures!.length)
      expect(loaded!.world.entities, asset.id).toHaveLength(asset.world.entities.length)
    }
  }, 30000)
})

import { describe, expect, it } from 'vitest'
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

  it('leaves unknown or missing scene parameters to normal project startup', () => {
    for (const id of [null, '', 'unknown', '__proto__']) {
      expect(createDefaultWorldScenario('zh-CN', id)).toBeUndefined()
    }
  })
})

import { describe, expect, it } from 'vitest'
import { getFeaturedLandmarkIds, getSceneLandmarks } from '../lib/sceneLandmarks'
import { startWorldScenario } from '../lib/worldScenarioImport'
import type { BrickStructure } from '../types/bricks'
import type { Locale } from '../types/locale'
import { getCanonicalFeaturedLandmarkNames } from './featuredLandmarkNames.generated'
import { createJourneyWestScenario } from './worldScenarioJourneyWest'
import { builtInScenarioHeaders, canonicalBuiltInScenarioId, findResettableScenarioId } from './worldScenarioIdentity'
import { LEGACY_JOURNEY_WEST_ID, LONG_ROAD_ID } from './worldScenarioIds'
import { createDefaultWorldScenario, createDefaultWorldScenarios } from './worldScenarios'

function expectLandmarkManifestParity(locale: Locale, assetId: string, authored: readonly BrickStructure[] | undefined) {
  const names = getCanonicalFeaturedLandmarkNames(locale, assetId)
  const projection = getFeaturedLandmarkIds(assetId)?.flatMap(id => {
    const match = authored?.find(structure => structure.id === id)
    return match ? [{ id, name: match.name }] : []
  })
  // Labels are generated rather than hand-maintained. Catch missing, stale,
  // reordered and newly public labels in the normal real-factory catalog tests.
  expect(names).toEqual(projection?.length ? projection : undefined)
  const equal = (installed: readonly BrickStructure[] | undefined, hidden = new Set<string>()) => {
    const old = getSceneLandmarks(assetId, installed, authored, hidden)
    expect(getSceneLandmarks(assetId, installed, names, hidden)).toEqual(old)
    return old
  }
  equal(undefined)
  equal(authored)
  if (!authored?.length) return
  const remapped = authored.map((structure, index) => ({ ...structure, id: `saved-${index}` }))
  const available = equal(remapped)
  equal(remapped, new Set(available.filter((_, index) => index % 2 === 0).map(item => item.id)))
  const first = available[0]
  const match = first && remapped.find(structure => structure.id === first.id)
  if (!match) return
  const hiddenDuplicate = { ...match, id: 'another-import-same-label' }
  // An extra imported same-name group is ambiguous even when it is hidden.
  const ambiguous = equal([...remapped, hiddenDuplicate], new Set([hiddenDuplicate.id]))
  expect(ambiguous.some(item => item.canonicalId === first.canonicalId)).toBe(false)
  equal(remapped.map(structure => structure.id === first.id ? { ...structure, brickIds: [] } : structure))
  const renamed = equal(authored.map(structure => structure.id === first.canonicalId
    ? { ...structure, name: 'A renamed canonical group' } : structure))
  expect(renamed.find(item => item.canonicalId === first.canonicalId)?.name).toBe('A renamed canonical group')
}

describe('direct world previews', () => {
  it.each(['zh-CN', 'en-US'] as const)('matches every catalog item by its URL ID in %s', locale => {
    const assets = createDefaultWorldScenarios(locale)
    const title = locale === 'zh-CN' ? 1 : 2
    expect(builtInScenarioHeaders.map(row => [row[0], row[0] + '-plan', row[title]])).toEqual(
      assets.map(asset => [asset.id, asset.plan.id, asset.plan.title]),
    )
    // Use the same already-created assets. No additional scene builds.
    for (const idMatch of [undefined, ...assets]) {
      for (const titleMatch of [undefined, ...assets]) {
        const id = idMatch?.plan.id ?? 'unknown'
        const name = titleMatch?.plan.title ?? 'unknown'
        const first = assets.find(asset => asset.plan.id === id || asset.plan.title === name)
        expect(findResettableScenarioId(locale, id, name)).toBe(first?.id)
        expect(findResettableScenarioId(locale, id, name, 'missing')).toBe(first?.id)
        expect(findResettableScenarioId(locale, id, name, LEGACY_JOURNEY_WEST_ID)).toBe(LONG_ROAD_ID)
      }
    }
    for (const asset of assets) {
      expectLandmarkManifestParity(locale, asset.id, asset.plan.structures)
      const preview = createDefaultWorldScenario(locale, asset.id)!
      expect(preview.id).toBe(asset.id)
      expect(preview.title).toBe(asset.title)
      expect(preview.plan.bricks.length).toBe(asset.plan.bricks.length)
      expect(preview.scenario?.id).toBe(asset.scenario?.id)
      expect(preview.plan).not.toBe(asset.plan)
      if (asset.id === LONG_ROAD_ID) expectLandmarkManifestParity(locale, LEGACY_JOURNEY_WEST_ID, preview.plan.structures)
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
      expect(canonicalBuiltInScenarioId(id)).toBeUndefined()
      expect(getCanonicalFeaturedLandmarkNames('zh-CN', id ?? undefined)).toBeUndefined()
    }
  })
})

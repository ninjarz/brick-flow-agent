import { defaultWorldSettings, type WorldSettings } from '../types/world'
import { safeStorage } from './safeStorage'

export const WORLD_SETTINGS_STORAGE_KEY = 'brick-flow-world-settings-by-scene'

const readSettingsMap = (): Record<string, Partial<WorldSettings>> => {
  const raw = safeStorage.getItem(WORLD_SETTINGS_STORAGE_KEY)
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, Partial<WorldSettings>>)
      : {}
  } catch {
    return {}
  }
}

export const getWorldSettingsScopeKey = (world: { scenarioAssetId?: string; scenarios?: Array<{ assetId?: string }>; planId: string }): string => (
  world.scenarioAssetId ?? world.scenarios?.[0]?.assetId ?? world.planId
)

const hasStoryScenarios = (world: { scenarios?: Array<{ assetId?: string }> }) => (
  (world.scenarios?.length ?? 0) > 0
)

export const loadWorldSettings = (
  scopeKey?: string,
  fallbackAutoOpenStoryDock = defaultWorldSettings.autoOpenStoryDock,
): WorldSettings => {
  const defaults: WorldSettings = {
    ...defaultWorldSettings,
    autoOpenStoryDock: fallbackAutoOpenStoryDock,
  }
  if (!scopeKey) return defaults
  const map = readSettingsMap()
  const entry = map[scopeKey]
  if (!entry || typeof entry !== 'object') return defaults
  return {
    autoOpenStoryDock: typeof entry.autoOpenStoryDock === 'boolean' ? entry.autoOpenStoryDock : defaults.autoOpenStoryDock,
    gravityCollapseEnabled: typeof entry.gravityCollapseEnabled === 'boolean' ? entry.gravityCollapseEnabled : defaults.gravityCollapseEnabled,
    showSpeechBubbles: typeof entry.showSpeechBubbles === 'boolean' ? entry.showSpeechBubbles : defaults.showSpeechBubbles,
    showNameplates: typeof entry.showNameplates === 'boolean' ? entry.showNameplates : defaults.showNameplates,
  }
}

export const resolveWorldSettings = (world: {
  scenarioAssetId?: string
  scenarios?: Array<{ assetId?: string }>
  planId: string
  settings?: WorldSettings
}): WorldSettings => {
  const scopeKey = getWorldSettingsScopeKey(world)
  const defaultAutoOpen = hasStoryScenarios(world)
  const stored = loadWorldSettings(scopeKey, defaultAutoOpen)
  return {
    ...defaultWorldSettings,
    ...stored,
    ...(world.settings ?? {}),
  }
}

export const saveWorldSettings = (settings: WorldSettings, scopeKey?: string): boolean => {
  if (!scopeKey) return false
  const map = readSettingsMap()
  map[scopeKey] = {
    autoOpenStoryDock: settings.autoOpenStoryDock,
    gravityCollapseEnabled: settings.gravityCollapseEnabled,
    showSpeechBubbles: settings.showSpeechBubbles,
    showNameplates: settings.showNameplates,
  }
  return safeStorage.setItem(WORLD_SETTINGS_STORAGE_KEY, JSON.stringify(map))
}

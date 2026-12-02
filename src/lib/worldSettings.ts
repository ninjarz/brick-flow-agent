import { defaultWorldSettings, type WorldSettings } from '../types/world'
import { safeStorage } from './safeStorage'

export const WORLD_SETTINGS_STORAGE_KEY = 'brick-flow-world-settings'

export const loadWorldSettings = (): WorldSettings => {
  const raw = safeStorage.getItem(WORLD_SETTINGS_STORAGE_KEY)
  if (!raw) return defaultWorldSettings
  try {
    const parsed = JSON.parse(raw) as Partial<WorldSettings>
    return { ...defaultWorldSettings, ...parsed }
  } catch {
    return defaultWorldSettings
  }
}

export const saveWorldSettings = (settings: WorldSettings): boolean => (
  safeStorage.setItem(WORLD_SETTINGS_STORAGE_KEY, JSON.stringify(settings))
)

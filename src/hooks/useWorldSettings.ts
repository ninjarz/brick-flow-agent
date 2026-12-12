import { useCallback, useMemo } from 'react'
import { getWorldSettingsScopeKey, resolveWorldSettings, saveWorldSettings } from '../lib/worldSettings'
import type { WorldSettings, WorldState } from '../types/world'

export const useWorldSettings = (
  world: WorldState,
  editWorld: (updater: (current: WorldState) => WorldState) => void,
) => {
  const worldSettings = useMemo<WorldSettings>(
    () => resolveWorldSettings({
      planId: world.planId,
      scenarioAssetId: world.scenarioAssetId,
      scenarios: world.scenarios,
      settings: world.settings,
    }),
    [world.planId, world.scenarioAssetId, world.scenarios, world.settings],
  )

  const updateWorldSettings = useCallback((patch: Partial<WorldSettings>) => {
    editWorld((current) => {
      const key = getWorldSettingsScopeKey(current)
      const base = resolveWorldSettings(current)
      const next: WorldSettings = { ...base, ...patch }
      saveWorldSettings(next, key)
      return {
        ...current,
        settings: next,
      }
    })
  }, [editWorld])

  const setGravityCollapseEnabled = useCallback((value: boolean | ((current: boolean) => boolean)) => {
    editWorld((current) => {
      const key = getWorldSettingsScopeKey(current)
      const base = resolveWorldSettings(current)
      const nextEnabled = typeof value === 'function' ? value(base.gravityCollapseEnabled) : value
      const next: WorldSettings = { ...base, gravityCollapseEnabled: nextEnabled }
      saveWorldSettings(next, key)
      return {
        ...current,
        settings: next,
      }
    })
  }, [editWorld])

  return {
    worldSettings,
    updateWorldSettings,
    gravityCollapseEnabled: worldSettings.gravityCollapseEnabled,
    setGravityCollapseEnabled,
  }
}

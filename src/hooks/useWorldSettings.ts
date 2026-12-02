import { useCallback, useState } from 'react'
import { loadWorldSettings, saveWorldSettings } from '../lib/worldSettings'
import type { WorldSettings } from '../types/world'

export const useWorldSettings = () => {
  const [worldSettings, setWorldSettings] = useState<WorldSettings>(loadWorldSettings)

  const updateWorldSettings = useCallback((patch: Partial<WorldSettings>) => {
    setWorldSettings((current) => {
      const next = { ...current, ...patch }
      saveWorldSettings(next)
      return next
    })
  }, [])

  const setGravityCollapseEnabled = useCallback((value: boolean | ((current: boolean) => boolean)) => {
    setWorldSettings((current) => {
      const nextEnabled = typeof value === 'function' ? value(current.gravityCollapseEnabled) : value
      const next = { ...current, gravityCollapseEnabled: nextEnabled }
      saveWorldSettings(next)
      return next
    })
  }, [])

  return {
    worldSettings,
    updateWorldSettings,
    gravityCollapseEnabled: worldSettings.gravityCollapseEnabled,
    setGravityCollapseEnabled,
  }
}

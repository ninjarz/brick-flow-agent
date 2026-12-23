import { createContext, useContext } from 'react'
import { getWorldFactions } from '../lib/worldFactions'
import { useOptionalI18n } from '../lib/i18n'
import type { WorldFactionDefinition } from '../types/world'

const fallback = {
  'zh-CN': getWorldFactions({ entities: [] }, 'zh-CN'),
  'en-US': getWorldFactions({ entities: [] }, 'en-US'),
}
export const WorldFactionContext = createContext<WorldFactionDefinition[] | undefined>(undefined)
export function useWorldFactionOptions(locale?: 'zh-CN' | 'en-US') {
  const i18n = useOptionalI18n()
  return useContext(WorldFactionContext) ?? fallback[locale ?? i18n?.locale ?? 'zh-CN']
}

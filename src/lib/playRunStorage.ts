import { readLargeStoredValue, removeLargeStoredValue, writeLargeStoredValue } from './browserStorage'
import type { WorkspaceSnapshot } from './workspaceSession'

type PlayRunRecord = { scope: string; base: WorkspaceSnapshot; live: Omit<WorkspaceSnapshot, 'plan'> & { plan?: WorkspaceSnapshot['plan'] } }
const playRunMarker = 'brick-flow-agent:tab-play-run:v1'
const playRunKey = (id: string) => `play-run:v1:${id}`
const readPlayRunMarker = (): { scope: string; id: string } | undefined => {
  try {
    const item = JSON.parse(sessionStorage.getItem(playRunMarker) ?? 'null')
    if (typeof item?.scope === 'string' && typeof item?.id === 'string' && /^[0-9a-f-]{36}$/.test(item.id)) return item
  } catch { /* unavailable storage */ }
}
/** The project's editor snapshot never contains a live run. One tab's resume
 * marker points to a separate atomic IndexedDB record with its exact baseline. */
export const createPlayRunStorage = () => {
  let active: { scope: string; id: string } | undefined
  let writing = false
  let pending: { key: string; record: PlayRunRecord } | undefined
  let lastLive: WorkspaceSnapshot | undefined
  const drain = async () => {
    if (writing) return
    writing = true
    try {
      while (pending) {
        const entry = pending
        pending = undefined
        try { await writeLargeStoredValue(entry.key, entry.record) } catch { lastLive = undefined }
        if (active?.id !== entry.key.slice('play-run:v1:'.length)) {
          await removeLargeStoredValue(entry.key).catch(() => undefined)
        }
      }
    } finally { writing = false }
  }
  return {
    async read(scope: string) {
      const marker = readPlayRunMarker()
      if (marker?.scope !== scope) return undefined
      try {
        const record = await readLargeStoredValue<PlayRunRecord>(playRunKey(marker.id))
        if (readPlayRunMarker()?.id !== marker.id || record?.scope !== scope) return undefined
        if (!record.base?.plan || record.base.world?.planId !== record.base.plan.id
          || record.live?.world?.planId !== record.base.plan.id || (record.live.plan && record.live.plan.id !== record.base.plan.id)) return undefined
        return { id: marker.id, base: record.base, live: { ...record.live, plan: record.live.plan ?? record.base.plan } }
      } catch { return undefined }
    },
    begin(scope: string, id?: string) {
      const prior = readPlayRunMarker()
      try {
        active = { scope, id: id ?? crypto.randomUUID() }
        sessionStorage.setItem(playRunMarker, JSON.stringify(active))
      } catch { active = undefined }
      lastLive = undefined
      if (prior && prior.id !== active?.id) void removeLargeStoredValue(playRunKey(prior.id)).catch(() => undefined)
    },
    save(base: WorkspaceSnapshot, live: WorkspaceSnapshot) {
      if (!active || lastLive === live || live.plan.id !== base.plan.id || live.world.planId !== base.plan.id) return
      lastLive = live
      const { plan, ...state } = live
      pending = { key: playRunKey(active.id), record: { scope: active.scope, base, live: plan === base.plan ? state : live } }
      void drain()
    },
    clear() {
      const item = active ?? readPlayRunMarker()
      active = undefined
      lastLive = undefined
      pending = undefined
      try { sessionStorage.removeItem(playRunMarker) } catch { /* unavailable storage */ }
      if (item) void removeLargeStoredValue(playRunKey(item.id)).catch(() => undefined)
    },
  }
}

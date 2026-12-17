import { playRunTransaction } from './playRunDatabase'
import { snapshotForStorage } from './workspaceSerialization'
import type { WorkspaceSnapshot } from './workspaceSession'

export type RenovationGuide = { routeId: string; actorId: string }
export type RunMarker = { scope: string; id: string; owner?: string }
export type RunIndex = Required<RunMarker> & { version: 1; locked: boolean; updatedAt: number; revision: number }
type LegacyIndex = { version: 0; id: string; observedAt: number }
export type RunSnapshot = { base: WorkspaceSnapshot; live: WorkspaceSnapshot; renovation?: RenovationGuide }
type RecordV1 = Omit<RunSnapshot, 'live'> & { scope: string; live: Omit<WorkspaceSnapshot, 'plan'> & { plan?: WorkspaceSnapshot['plan'] } }
export type Lease = Required<RunMarker> & { release?: () => void; expected?: RunIndex }
const payloadPrefix = 'play-run:v1:'
const payloadKey = (id: string) => payloadPrefix + id
const indexKey = (id: string) => `play-run-meta:v1:${id}`
const expiration = 7 * 24 * 60 * 60 * 1000
export const validRunId = (id: unknown): id is string => typeof id === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id)
const validIndex = (value: unknown, id: string): value is RunIndex => {
  const row = value as RunIndex | undefined
  return row?.version === 1 && row.id === id && validRunId(row.owner)
    && typeof row.scope === 'string' && /^(project|linked):.+$/.test(row.scope)
    && typeof row.locked === 'boolean' && Number.isSafeInteger(row.updatedAt) && row.updatedAt >= 0
    && Number.isSafeInteger(row.revision) && row.revision > 0
}
const matches = (value: unknown, row: RunIndex) => validIndex(value, row.id) && value.owner === row.owner
  && value.scope === row.scope && value.revision === row.revision && value.updatedAt === row.updatedAt && value.locked === row.locked

// A browser-owned lock survives pause/backgrounding but ends on tab destruction.
// Never assume a missing, denied or contested lock means the other tab is gone.
const acquire = async (id: string) => {
  try {
    return await new Promise<(() => void) | undefined>(resolve => {
      void navigator.locks.request(payloadKey(id), { ifAvailable: true }, lock => {
        if (!lock) return resolve(undefined)
        return new Promise<void>(release => resolve(release))
      }).catch(() => resolve(undefined))
    })
  } catch { return undefined }
}

export const loadRun = (marker: RunMarker) => playRunTransaction('readonly', async store => {
  const index = await store.get(indexKey(marker.id)) as RunIndex | LegacyIndex | undefined
  if (index !== undefined && !(index?.version === 0 && index.id === marker.id)
    && (!validIndex(index, marker.id) || index.scope !== marker.scope)) return
  const record = await store.get(payloadKey(marker.id)) as RecordV1 | undefined
  if (record?.scope !== marker.scope || !record.base?.plan || record.base.world?.planId !== record.base.plan.id
    || record.live?.world?.planId !== record.base.plan.id || (record.live.plan && record.live.plan.id !== record.base.plan.id)) return
  const { base, live, renovation } = record
  return {
    index: index?.version === 1 ? index : undefined,
    snapshot: {
      id: marker.id, base: snapshotForStorage(base), live: { ...snapshotForStorage(live), plan: live.plan ?? base.plan },
      renovation: typeof renovation?.routeId === 'string' && typeof renovation.actorId === 'string' ? renovation : undefined,
    },
  }
})

export const leaseRun = async (scope: string, expected?: RunIndex): Promise<Lease> => {
  const owner = crypto.randomUUID()
  if (expected?.locked && expected.scope === scope) {
    const release = await acquire(expected.id)
    if (release) return { scope, id: expected.id, owner, expected, release }
  }
  const id = crypto.randomUUID()
  return { scope, id, owner, release: await acquire(id) }
}

// Check the exact revision read before acquiring the lease. Even if a delayed
// lock request succeeded after another tab saved and quit, it cannot overwrite
// later changes or resurrect a deleted record.
export const writeRun = (lease: Lease, { base, live, renovation }: RunSnapshot) => playRunTransaction('readwrite', async store => {
  const { id, scope, owner, expected } = lease
  const current = await store.get(indexKey(id))
  if (expected ? !matches(current, expected) : current !== undefined || await store.has(payloadKey(id))) return
  const row: RunIndex = {
    version: 1, id, scope, owner, locked: Boolean(lease.release), updatedAt: Date.now(), revision: (expected?.revision ?? 0) + 1,
  }
  const { plan, ...state } = live
  store.put(payloadKey(id), { scope, base: snapshotForStorage(base), live: snapshotForStorage(plan === base.plan ? state : live), renovation })
  store.put(indexKey(id), row)
  return row
})

export const removeRun = (row: RunIndex) => playRunTransaction('readwrite', async store => {
  if (!matches(await store.get(indexKey(row.id)), row)) return
  store.remove(payloadKey(row.id))
  store.remove(indexKey(row.id))
})

export const collectExpiredPlayRuns = async (preserveId?: string) => {
  const cutoff = Date.now() - expiration
  const expired = await playRunTransaction('readwrite', async store => {
    // Only read keys and compact index entries. Never deserialize a payload
    // for collection, or treat pre-lock/unknown writers as confirmed inactive.
    const ids = (await store.keys(payloadPrefix)).map(key => String(key).slice(payloadPrefix.length)).filter(validRunId)
    return Promise.all(ids.map(async id => {
      const index = await store.get(indexKey(id))
      if (index === undefined) store.put(indexKey(id), { version: 0, id, observedAt: Date.now() } satisfies LegacyIndex)
      if (id !== preserveId && validIndex(index, id) && index.locked && index.updatedAt <= cutoff) return index
    }))
  })
  for (const row of expired) {
    if (!row) continue
    const release = await acquire(row.id)
    if (!release) continue
    try { await removeRun(row) } finally { release() }
  }
}

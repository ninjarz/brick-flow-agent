import { LEGACY_JOURNEY_WEST_ID } from '../data/worldScenarioIds'
import {
  collectExpiredPlayRuns, leaseRun, loadRun, removeRun, validRunId, writeRun,
  type Lease, type RenovationGuide, type RunIndex, type RunMarker, type RunSnapshot,
} from './playRunLedger'
import type { WorkspaceSnapshot } from './workspaceSession'

const playRunMarker = 'brick-flow-agent:tab-play-run:v1'
const readMarker = (): RunMarker | undefined => {
  try {
    const item = JSON.parse(sessionStorage.getItem(playRunMarker) ?? 'null')
    if (typeof item?.scope === 'string' && validRunId(item.id)) return item
  } catch { /* unavailable storage */ }
}
const sameMarker = (a?: RunMarker, b?: RunMarker) => a?.scope === b?.scope && a?.id === b?.id && a?.owner === b?.owner
type ActiveRun = {
  scope: string
  marker?: RunMarker
  expected?: RunIndex
  lease?: Lease
  latest?: RunSnapshot
  writing?: Promise<void>
}

const retire = async (run: ActiveRun, remove: boolean) => {
  await run.writing
  const lease = run.lease
  if (!lease) return
  try {
    if (remove && lease.expected?.owner === lease.owner) await removeRun(lease.expected)
  } catch { /* failed cleanup leaves an orphan for a later sweep */ }
  finally { lease.release?.() }
}

/** The editor snapshot never contains a live run. A copied sessionStorage
 * marker grants read access only, not permission to overwrite or delete. */
export const createPlayRunStorage = () => {
  let active: ActiveRun | undefined
  let resumed: { marker: RunMarker; index?: RunIndex } | undefined
  let generation = 0
  let collected = false
  let failed = false
  const listeners = new Set<() => void>()
  const setFailed = (value: boolean) => {
    if (failed === value) return
    failed = value
    listeners.forEach(listener => listener())
  }

  const flush = (run: ActiveRun) => {
    run.writing ??= Promise.resolve().then(async () => {
      try {
        while (active === run && run.latest) {
          const snapshot = run.latest
          run.lease ??= await leaseRun(run.scope, run.expected)
          if (active !== run) break
          if (!sameMarker(run.marker, readMarker())) throw new Error('PLAY_RUN_MARKER_CHANGED')
          let row = await writeRun(run.lease, snapshot)
          if (!row && active === run) {
            // An owner changed between read and write. Fork instead of stealing.
            run.lease.release?.()
            run.lease = await leaseRun(run.scope)
            if (active !== run) break
            row = await writeRun(run.lease, snapshot)
          }
          if (!row) throw new Error('PLAY_RUN_CONFLICT')
          run.lease.expected = row
          if (active !== run) break
          // Never redirect the tab to an uncommitted snapshot (e.g. on quota failure).
          if (!sameMarker(run.marker, readMarker())) throw new Error('PLAY_RUN_MARKER_CHANGED')
          if (!sameMarker(run.marker, row)) {
            const marker = { scope: row.scope, id: row.id, owner: row.owner }
            sessionStorage.setItem(playRunMarker, JSON.stringify(marker))
            run.marker = marker
          }
          setFailed(false)
          if (snapshot === run.latest) break
        }
      } catch { if (active === run) setFailed(true) }
      finally { run.writing = undefined }
    })
    return run.writing
  }

  return {
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } },
    getFailed: () => failed,
    retry: () => active && flush(active),
    async read(scope: string) {
      if (active) return
      const marker = readMarker()
      if (!collected) {
        collected = true
        void collectExpiredPlayRuns(marker?.id).catch(() => undefined)
      }
      if (marker?.scope !== scope) return
      const ticket = ++generation
      try {
        const result = await loadRun(marker)
        if (!result || ticket !== generation || !sameMarker(marker, readMarker())) return
        // Never restore old stock Journey progress over the replacement map.
        // Project data is in a different store and is not modified. Imported
        // and independent user-authored campaigns do not inherit this policy.
        const { base, live } = result.snapshot
        if (!base.world.scenarioSource && !live.world.scenarioSource
          && base.world.scenarioAssetId === LEGACY_JOURNEY_WEST_ID
          && live.world.scenarioAssetId === LEGACY_JOURNEY_WEST_ID) return
        resumed = { marker, index: result.index }
        return result.snapshot
      } catch { return undefined }
    },
    begin(scope: string, id?: string) {
      generation++
      if (active) void retire(active, false)
      const marker = readMarker()
      const restore = marker?.scope === scope && marker.id === id && sameMarker(marker, resumed?.marker)
      active = { scope, marker, expected: restore ? resumed?.index : undefined }
      resumed = undefined
      setFailed(false)
    },
    save(base: WorkspaceSnapshot, live: WorkspaceSnapshot, renovation?: RenovationGuide) {
      const run = active
      if (!run || base.world.planId !== base.plan.id || live.plan.id !== base.plan.id || live.world.planId !== base.plan.id) return
      const previous = run.latest
      if (previous?.live === live && previous.base.plan === base.plan && previous.base.world === base.world
        && previous.base.prompt === base.prompt && previous.renovation?.routeId === renovation?.routeId
        && previous.renovation?.actorId === renovation?.actorId) return run.writing
      run.latest = { base, live, renovation }
      if (!failed) return flush(run)
    },
    clear(scope?: string) {
      const run = active
      const currentMarker = readMarker()
      if (scope && (run ? run.scope !== scope : currentMarker?.scope !== scope)) return
      generation++
      resumed = undefined
      active = undefined
      setFailed(false)
      // If the user closes a linked preview while its saved run is still
      // loading, detach only that scope's tab marker. There is no owner
      // lease yet and therefore no authority to delete the stored run.
      const markerToClear = run ? run.marker : scope ? currentMarker : undefined
      // Clear this tab's marker even if its replacement did not save. It
      // may still point at a previous run; don't auto-resume it after exit.
      // This is independent of the ownership checks on the shared record.
      if (markerToClear && sameMarker(markerToClear, currentMarker)) {
        try { sessionStorage.removeItem(playRunMarker) } catch { /* unavailable storage */ }
      }
      if (run) return retire(run, true)
    },
  }
}

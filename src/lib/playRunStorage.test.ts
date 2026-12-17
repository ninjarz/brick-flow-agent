import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PlayRunStore } from './playRunDatabase'
import { collectExpiredPlayRuns } from './playRunLedger'
import { createPlayRunStorage } from './playRunStorage'
import { createWorkspaceSession, type WorkspaceSnapshot } from './workspaceSession'
import { createEmptyWorldState } from './worldEntity'

const db = vi.hoisted(() => ({
  values: new Map<string, unknown>(),
  reads: [] as string[],
  pending: Promise.resolve(),
  beforeCommit: undefined as (() => Promise<void>) | undefined,
  quota: false,
}))
// Serialize transactions and publish their draft only on success. Simulate
// quota failure after writing the large payload but before indexing it.
vi.mock('./playRunDatabase', () => ({
  playRunTransaction: (mode: string, run: (store: PlayRunStore) => Promise<unknown>) => {
    const transaction = db.pending.then(async () => {
      const draft = new Map(db.values)
      const result = await run({
        get: async key => { db.reads.push(key); return structuredClone(draft.get(key)) },
        has: async key => draft.has(key),
        keys: async prefix => [...draft.keys()].filter(key => key.startsWith(prefix)),
        put: (key, value) => {
          if (db.quota && key.startsWith('play-run-meta:')) throw new DOMException('Quota exceeded', 'QuotaExceededError')
          draft.set(key, structuredClone(value))
        },
        remove: key => { draft.delete(key) },
      })
      if (mode === 'readwrite') {
        await db.beforeCommit?.()
        db.values = draft
      }
      return result
    })
    db.pending = transaction.then(() => undefined, () => undefined)
    return transaction
  },
}))
const markerKey = 'brick-flow-agent:tab-play-run:v1'
const marker = (): {scope: string; id: string; owner: string} => JSON.parse(sessionStorage.getItem(markerKey)!)
const payload = (id: string) => 'play-run:v1:' + id
const index = (id: string) => 'play-run-meta:v1:' + id
const locks = new Set<string>()
const day = 86_400_000
const newTab = (copy?: string | null) => {
  const map = new Map<string, string>()
  if (copy) map.set(markerKey, copy)
  vi.stubGlobal('sessionStorage', {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v) },
    removeItem: (k: string) => { map.delete(k) },
  })
}
beforeEach(() => {
  db.values.clear()
  db.reads = []
  db.quota = false
  db.beforeCommit = undefined
  locks.clear()
  vi.spyOn(Date, 'now').mockReturnValue(10 * day)
  vi.stubGlobal('navigator', { locks: {
    request: async (key: string, options: LockOptions, run: (lock: object | null) => Promise<void>) => {
      if (!options.ifAvailable) throw new Error('Lock must not block')
      if (locks.has(key)) return run(null)
      locks.add(key)
      try { await run({}) } finally { locks.delete(key) }
    },
  } })
  newTab()
})
afterEach(async () => {
  await db.pending
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const scene = (id: string): WorkspaceSnapshot => ({
  plan: { id, title: 'Start', prompt: '', source: 'template-local', bricks: [], steps: [] },
  world: { ...createEmptyWorldState(id), paused: true },
  prompt: '',
})
describe('tab-local play resumes', () => {
  it.each([
    ['stock classic', 'scenario-journey-west-flaming-mountain', undefined, false],
    ['file with the classic ID', 'scenario-journey-west-flaming-mountain', 'file', true],
    ['user project', undefined, undefined, true],
    ['Long Road', 'scenario-journey-west-long-road', undefined, true],
    ['other built-in', 'scenario-odyssey-nostos', undefined, true],
  ] as const)('filters only the obsolete stock run: %s', async (_, scenarioAssetId, scenarioSource, resumable) => {
    const base = scene('release-switch')
    base.world = { ...base.world, scenarioAssetId, scenarioSource }
    const live = { ...base, world: { ...base.world, elapsedSeconds: 12 } }
    const storage = createPlayRunStorage()
    storage.begin('project:saved')
    await storage.save(base, live)
    const saved = marker()
    const oldPayload = db.values.get(payload(saved.id))

    const restored = await createPlayRunStorage().read('project:saved')
    expect(restored?.live.world.elapsedSeconds).toBe(resumable ? 12 : undefined)
    expect(db.values.get(payload(saved.id))).toBe(oldPayload)
    expect(marker()).toEqual(saved)
  })

  it('does not consume a classic linked run when the alias opens the canonical route', async () => {
    const source = createPlayRunStorage()
    const base = scene('classic-linked')
    base.world.scenarioAssetId = 'scenario-journey-west-flaming-mountain'
    source.begin('linked:scenario-journey-west-flaming-mountain')
    await source.save(base, { ...base, world: { ...base.world, elapsedSeconds: 12 } })
    const saved = marker()
    await expect(createPlayRunStorage().read('linked:scenario-journey-west-long-road')).resolves.toBeUndefined()
    expect(db.values.has(payload(saved.id))).toBe(true)
  })

  it('does not persist or replay a transient teleport when resuming either a new or older save', async () => {
    const source = createPlayRunStorage()
    const base = scene('travel')
    const cue = { id: 'jump', atSeconds: 0, from: { x: 0, y: 0, z: 0 }, to: { x: 8, y: 0, z: 0 } }
    const focus = { id: 'arrival', entityId: 'traveler', kind: 'arrival' as const, requestedAtSeconds: 0 }
    const live = { ...base, world: { ...base.world, teleportCue: cue, cameraFocusRequest: focus } }
    source.begin('project:travel')
    await source.save(base, live)
    const saved = db.values.get(payload(marker().id)) as { live: WorkspaceSnapshot }
    expect(saved.live.world).not.toHaveProperty('teleportCue')
    expect(saved.live.world).not.toHaveProperty('cameraFocusRequest')
    expect(live.world.teleportCue).toBe(cue)
    saved.live.world.teleportCue = cue
    saved.live.world.cameraFocusRequest = focus
    const restored = await createPlayRunStorage().read('project:travel')
    expect(restored?.live.world).toEqual(base.world)
  })

  it('cancels a linked restore on exit before acquiring an owner lease', async () => {
    const scope = 'linked:gray-raven'
    const source = createPlayRunStorage()
    const base = scene('gray-raven')
    source.begin(scope)
    await source.save(base, base)
    const saved = marker()
    const savedPayload = db.values.get(payload(saved.id))
    newTab(sessionStorage.getItem(markerKey))

    let unlock!: () => void
    db.pending = new Promise<void>(resolve => { unlock = resolve })
    const reopened = createPlayRunStorage()
    const restoring = reopened.read(scope)
    try {
      reopened.clear('linked:different-scene')
      expect(marker()).toEqual(saved)
      reopened.clear(scope)
      expect(sessionStorage.getItem(markerKey)).toBeNull()
    } finally {
      unlock()
    }

    await expect(restoring).resolves.toBeUndefined()
    expect(db.values.get(payload(saved.id))).toEqual(savedPayload)
    expect(db.values.has(index(saved.id))).toBe(true)
  })

  it('restores current progress separately from the fixed reset snapshot and editor save', async () => {
    const base = scene('authored')
    const edit = createWorkspaceSession(base)
    const saves = createPlayRunStorage()
    saves.begin('project:1')
    edit.beginPlaytest({ ...base.world, paused: false, elapsedSeconds: 12 })
    const live = edit.getSnapshot()
    await saves.save(base, live)
    expect(edit.getPersistentSnapshot()).toBe(base)
    const reopened = createPlayRunStorage()
    const loaded = await reopened.read('project:1')
    expect(loaded?.live.world).toMatchObject({ elapsedSeconds: 12, paused: false })
    expect(loaded?.live.plan).toEqual(loaded?.base.plan)
    expect(loaded?.base.world).toMatchObject({ elapsedSeconds: 0, paused: true })
    await expect(reopened.read('project:2')).resolves.toBeUndefined()
    reopened.begin('project:1', loaded?.id)
    await reopened.save(loaded!.base, loaded!.base)
    await expect(createPlayRunStorage().read('project:1')).resolves.toMatchObject({ live: { world: { elapsedSeconds: 0, paused: true } } })
    await reopened.clear()
    await expect(createPlayRunStorage().read('project:1')).resolves.toBeUndefined()
  })
  it.each(['project:1', 'linked:scene-id'])('isolates restart, reset, reload and exit for %s', async (scope) => {
    const editor = scene('editor-plan')
    const session = createWorkspaceSession(editor)
    const linked = scope.startsWith('linked:')
    const initial = linked ? scene('preview-plan') : editor
    const saves = createPlayRunStorage()
    if (linked) session.beginPlaytest(initial.world, { plan: initial.plan, prompt: initial.prompt })
    else session.beginPlaytest(initial.world)
    saves.begin(scope)
    await saves.save(initial, initial)
    const baseline = {
      ...initial,
      plan: { ...initial.plan, title: 'Second opening' },
      world: { ...createEmptyWorldState(initial.plan.id), id: 'second-run', paused: true },
    }
    session.restartPlaytest({ ...baseline, world: { ...baseline.world, paused: false } })
    session.setWorld(world => ({ ...world, elapsedSeconds: 15 }))
    await saves.save(baseline, session.getSnapshot())

    await vi.waitFor(async () => {
      expect(await createPlayRunStorage().read(scope)).toMatchObject({
        base: { plan: { title: 'Second opening' }, world: { id: 'second-run', elapsedSeconds: 0 } },
        live: { world: { id: 'second-run', elapsedSeconds: 15 } },
      })
    })
    expect(session.getPersistentSnapshot()).toBe(editor)
    session.restoreEditingSnapshot(baseline, session.getHistory())
    await saves.save(baseline, session.getSnapshot())
    await vi.waitFor(async () => {
      expect(await createPlayRunStorage().read(scope)).toMatchObject({
        live: { plan: { title: 'Second opening' }, world: { id: 'second-run', elapsedSeconds: 0, paused: true } },
      })
    })
    session.restorePlaytest()
    expect(session.getSnapshot()).toBe(editor)
  })

  it('keeps the original scene ID and changed layout for a link that generates a new ID each launch', async () => {
    const base = scene('link-plan-first')
    const altered = { ...base, plan: { ...base.plan, title: 'Damage-state fixture' }, world: { ...base.world, elapsedSeconds: 15 } }
    const saves = createPlayRunStorage()
    saves.begin('linked:scene-id')
    await saves.save(base, altered)
    const loaded = await createPlayRunStorage().read('linked:scene-id')
    expect(loaded?.base.plan).toMatchObject({ id: 'link-plan-first', title: 'Start' })
    expect(loaded?.live.plan).toMatchObject({ id: 'link-plan-first', title: 'Damage-state fixture' })
    await expect(createPlayRunStorage().read('linked:other')).resolves.toBeUndefined()
  })
})

describe('play-run ownership', () => {
  const scope = 'project:alpha'
  const base = scene('shared-plan-id')
  const progress = (elapsedSeconds: number) => ({ ...base, world: { ...base.world, elapsedSeconds } })
  const start = async () => {
    const runs = createPlayRunStorage()
    runs.begin(scope)
    await runs.save(base, progress(10))
    return runs
  }

  it('resumes a paused run with its guide, rotates ownership on refresh and keeps the same ID', async () => {
    const tab = await start()
    const guide = { routeId: 'troy', actorId: 'visitor' }
    await tab.save(base, progress(31), guide)
    const first = marker()
    locks.clear() // browser destroyed the previous document
    const next = createPlayRunStorage()
    const restored = (await next.read(scope))!
    expect(restored).toMatchObject({ renovation: guide, live: { world: { paused: true, elapsedSeconds: 31 } } })
    next.begin(scope, restored.id)
    await next.save(restored.base, restored.live, restored.renovation)
    expect(marker().id).toBe(first.id)
    expect(marker().owner).not.toBe(first.owner)
    // A delayed exit from the old document does not remove the new copy.
    await tab.clear()
    expect(marker().id).toBe(first.id)
    expect(db.values.get(index(first.id))).toMatchObject({ scope, owner: marker().owner, version: 1 })
    await next.save(restored.base, restored.live)
    expect((await createPlayRunStorage().read(scope))?.renovation).toBeUndefined()
  })

  it('forks inherited markers and cannot delete the original tab on exit', async () => {
    await start()
    const parent = marker()
    newTab(sessionStorage.getItem(markerKey))
    const copy = createPlayRunStorage()
    const loaded = (await copy.read(scope))!
    copy.begin(scope, loaded.id)
    await copy.save(loaded.base, progress(25))
    const child = marker()
    expect(child.id).not.toBe(parent.id)
    expect(db.values.get(payload(child.id))).toMatchObject({ live: { world: { elapsedSeconds: 25 } } })
    expect(db.values.get(payload(parent.id))).toMatchObject({ live: { world: { elapsedSeconds: 10 } } })
    await copy.clear()
    expect(db.values.has(payload(child.id))).toBe(false)
    expect(db.values.has(index(child.id))).toBe(false)
    expect(db.values.get(index(parent.id))).toMatchObject(parent)
    expect(locks.has(payload(parent.id))).toBe(true)
  })

  it('checks revision in the same transaction even after acquiring a released lock', async () => {
    const parent = await start()
    const original = sessionStorage.getItem(markerKey)
    const copy = createPlayRunStorage()
    const loaded = (await copy.read(scope))!
    await parent.save(base, progress(19))
    locks.clear()
    newTab(original)
    copy.begin(scope, loaded.id)
    await copy.save(loaded.base, progress(27))
    expect(marker().id).not.toBe(loaded.id)
    expect(db.values.get(payload(loaded.id))).toMatchObject({ live: { world: { elapsedSeconds: 19 } } })
    expect(db.values.get(payload(marker().id))).toMatchObject({ live: { world: { elapsedSeconds: 27 } } })
  })

  it('isolates two projects with identical plan ids and discards forged cross-scope markers', async () => {
    await start()
    const first = marker()
    const second = createPlayRunStorage()
    const other = 'project:beta'
    newTab(JSON.stringify({ ...first, scope: other }))
    expect(await second.read(other)).toBeUndefined()
    second.begin(other, first.id)
    await second.save(base, progress(42))
    expect(marker().id).not.toBe(first.id)
    expect(db.values.get(index(marker().id))).toMatchObject({ scope: other })
    await second.clear()
    newTab(JSON.stringify(first))
    expect(await createPlayRunStorage().read(scope)).toMatchObject({ live: { world: { elapsedSeconds: 10 } } })
  })

  it('drops queued updates on exit and deletes only after the in-flight transaction settles', async () => {
    const tab = await start()
    let resume!: () => void
    let signal!: () => void
    const blocked = new Promise<void>(resolve => { resume = resolve })
    const writing = new Promise<void>(resolve => { signal = resolve })
    db.beforeCommit = async () => { signal(); await blocked }
    void tab.save(base, progress(12))
    await writing
    void tab.save(base, progress(25))
    const exit = tab.clear()
    expect(sessionStorage.getItem(markerKey)).toBeNull()
    resume()
    await exit
    expect(db.values.size).toBe(0)
    expect(locks.size).toBe(0)
  })

  it('keeps the previous atomic snapshot on quota failure; retry uses latest progress, exit never waits', async () => {
    const tab = await start()
    const old = marker()
    const status = vi.fn()
    const unsubscribe = tab.subscribe(status)
    db.quota = true
    await tab.save(base, progress(20))
    expect(tab.getFailed()).toBe(true)
    expect(db.values.get(payload(old.id))).toMatchObject({ live: { world: { elapsedSeconds: 10 } } })
    expect(db.values.get(index(old.id))).toMatchObject({ revision: 1 })
    await tab.save(base, progress(30))
    db.quota = false
    await tab.retry()
    expect(status).toHaveBeenCalledTimes(2)
    expect(tab.getFailed()).toBe(false)
    expect(db.values.get(payload(old.id))).toMatchObject({ live: { world: { elapsedSeconds: 30 } } })
    expect(db.values.get(index(old.id))).toMatchObject({ revision: 2 })
    unsubscribe()
    db.quota = true
    await tab.save(base, progress(40))
    await tab.clear()
    expect(tab.getFailed()).toBe(false)
    expect(sessionStorage.getItem(markerKey)).toBeNull()
    expect(db.values.size).toBe(0)
  })

  it.each([false, true])('clears an inherited marker without deleting its record on early exit (quota failure: %s)', async fail => {
    await start()
    const first = marker()
    newTab(JSON.stringify(first))
    const tab = createPlayRunStorage()
    tab.begin(scope)
    if (fail) {
      db.quota = true
      await tab.save(base, progress(25))
      expect(tab.getFailed()).toBe(true)
    }
    await tab.clear()
    expect(sessionStorage.getItem(markerKey)).toBeNull()
    expect(await createPlayRunStorage().read(scope)).toBeUndefined()
    expect(db.values.get(payload(first.id))).toMatchObject({ live: { world: { elapsedSeconds: 10 } } })
  })

  it('observes legacy rows once, resumes them into a fresh record and preserves unprovable ownership', async () => {
    const id = crypto.randomUUID()
    const old = { scope, base, live: progress(20) }
    db.values.set(payload(id), old)
    newTab(JSON.stringify({ scope, id }))
    await collectExpiredPlayRuns()
    expect(db.values.get(index(id))).toEqual({ version: 0, id, observedAt: 10 * day })
    vi.mocked(Date.now).mockReturnValue(19 * day)
    const tab = createPlayRunStorage()
    const restored = (await tab.read(scope))!
    expect(restored.live).toEqual(old.live)
    tab.begin(scope, restored.id)
    await tab.save(restored.base, progress(30))
    expect(marker().id).not.toBe(id)
    await tab.clear()
    await collectExpiredPlayRuns()
    expect(db.values.get(payload(id))).toEqual(old)
    expect(db.values.get(index(id))).toMatchObject({ observedAt: 10 * day })
  })

  it('does not take over or collect records without reliable Web Locks', async () => {
    vi.stubGlobal('navigator', {})
    await start()
    const first = marker()
    const tab = createPlayRunStorage()
    const restored = (await tab.read(scope))!
    tab.begin(scope, restored.id)
    await tab.save(restored.base, restored.live)
    expect(marker().id).not.toBe(first.id)
    await tab.clear()
    vi.mocked(Date.now).mockReturnValue(23 * day)
    await collectExpiredPlayRuns()
    expect(db.values.get(index(first.id))).toMatchObject({ locked: false })
    expect(db.values.has(payload(first.id))).toBe(true)
  })

  it('reaps only expired, confirmed inactive runs, by index, and is idempotent', async () => {
    await start()
    const old = marker()
    db.values.set('project-checkpoint:untouched', { keep: true })
    const unknown = crypto.randomUUID()
    db.values.set(index(unknown), { ...old, id: unknown, version: 2, updatedAt: 1, locked: true, revision: 1 })
    db.values.set(payload(unknown), { keep: true })
    db.reads = []
    vi.mocked(Date.now).mockReturnValue(19 * day)
    await collectExpiredPlayRuns()
    expect(db.values.has(payload(old.id))).toBe(true) // paused, still held
    locks.clear()
    await collectExpiredPlayRuns(old.id)
    expect(db.values.has(payload(old.id))).toBe(true) // restoring
    newTab()
    await start()
    const recent = marker()
    locks.clear()
    await collectExpiredPlayRuns()
    await collectExpiredPlayRuns()
    expect(db.values.has(payload(old.id))).toBe(false)
    expect(db.values.has(index(old.id))).toBe(false)
    expect(db.values.has(payload(recent.id))).toBe(true)
    expect(db.values.has(index(recent.id))).toBe(true)
    expect(db.values.has('project-checkpoint:untouched')).toBe(true)
    expect(db.values.has(payload(unknown))).toBe(true)
    expect(db.reads.every(key => key.startsWith('play-run-meta:v1:'))).toBe(true)
  })
})

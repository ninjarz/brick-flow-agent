import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createWorkspaceSession, type WorkspaceSnapshot } from '../lib/workspaceSession'
import { createEmptyWorldState } from '../lib/worldEntity'
import type { Project } from '../lib/projectStore'
import { makeBrick } from '../lib/planUtils'
import { useWorkspacePersistence } from './useWorkspacePersistence'

const mocks = vi.hoisted(() => ({
  hydrated: false,
  effects: [] as Array<() => void | (() => void)>,
  store: { switchRenovation: vi.fn(), isCurrent: vi.fn(), list: vi.fn(), initialize: vi.fn(), create: vi.fn(), activate: vi.fn(), checkpoints: vi.fn(), checkpoint: vi.fn(), read: vi.fn(), restore: vi.fn(), removeAndActivate: vi.fn(), save: vi.fn() },
  backup: vi.fn(), draft: vi.fn(),
}))
vi.mock('react', () => ({
  useCallback: (fn: unknown) => fn,
  useRef: (current: unknown) => ({ current }),
  useState: () => [mocks.hydrated, vi.fn()],
  useEffect: (fn: () => void | (() => void)) => mocks.effects.push(fn),
}))
vi.mock('../lib/projectStore', () => ({ projectStore: mocks.store, ProjectConflict: class extends Error {} }))
vi.mock('../lib/workspaceDraft', () => ({ getWorkspaceRecovery: () => undefined, loadWorkspaceDraftFromIndexedDb: mocks.draft, saveWorkspaceDraft: mocks.backup }))
vi.mock('../lib/projectAnalysisStorage', () => ({ claimLegacyProjectAnalysis: vi.fn(), clearProjectAnalysis: vi.fn() }))

const snapshot = (title: string): WorkspaceSnapshot => ({
  plan: { id: 'plan', title, prompt: '', source: 'template-local', bricks: [], steps: [] },
  prompt: '', world: createEmptyWorldState('plan'),
})
const project = (title: string): Project => ({ id: 'formal', name: title, revision: 1, schemaVersion: 1, savedAt: 1, snapshot: snapshot(title) })
const deferred = <T,>() => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}
const tick = () => new Promise(resolve => setTimeout(resolve, 0))

describe('workspace persistence across asynchronous storage', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.hydrated = false
    mocks.effects.length = 0
    mocks.store.list.mockResolvedValue([project('Authoritative')])
    mocks.store.initialize.mockResolvedValue(project('Authoritative'))
    mocks.store.checkpoints.mockResolvedValue([])
    mocks.backup.mockResolvedValue(true)
    mocks.store.create.mockImplementation(async (value: WorkspaceSnapshot, name: string) => ({ ...project(name), id: 'copy', snapshot: value }))
    mocks.store.save.mockImplementation(async (id: string, revision: number, value: WorkspaceSnapshot) => ({ ...project(value.plan.title), id, revision: revision + 1, snapshot: value }))
  })

  it('saves first, opens an independent example once and restores the exact editor undo chain', async () => {
    const session = createWorkspaceSession(snapshot('Robot'))
    const persistence = useWorkspacePersistence(session)
    mocks.effects[0]()
    await persistence.retry()
    session.setPlan(plan => ({ ...plan, title: 'Robot with edits' }))
    session.setPrompt('Keep the prompt')
    const original = session.getSnapshot()
    const history = session.getHistory()
    const sample = snapshot('Coast')
    const built = { ...project('Coast'), id: 'sample', snapshot: sample, renovationOriginId: 'formal' }
    mocks.store.switchRenovation.mockResolvedValueOnce(built).mockResolvedValueOnce({
      ...project('Robot'), snapshot: original, revision: 2,
    })
    const prepare = vi.fn(async () => sample)
    const signal = new AbortController().signal
    const pending = persistence.switchRenovation(signal, prepare)
    expect(await persistence.switchRenovation(signal, prepare)).toBe(false)
    expect(await pending).toBe(true)
    expect(mocks.store.save).toHaveBeenCalledExactlyOnceWith('formal', 1, original)
    expect(mocks.store.save).toHaveBeenCalledBefore(prepare)
    expect(prepare).toHaveBeenCalledBefore(mocks.store.switchRenovation)
    expect(mocks.store.switchRenovation).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: 'formal', revision: 2 }), expect.any(AbortSignal), sample)
    expect(session.getSnapshot()).toBe(sample)
    expect(session.getHistory().past).toHaveLength(0)
    expect(persistence.isCurrentProject('formal')).toBe(false)
    expect(persistence.isCurrentProject('sample')).toBe(true)
    mocks.store.isCurrent.mockResolvedValueOnce(false)
    expect(await persistence.verifyCurrentProject('sample')).toBe(false)
    session.setPlan(plan => ({ ...plan, title: 'New coast' }))
    expect(await persistence.switchRenovation(signal)).toBe(true)
    expect(mocks.store.save).toHaveBeenLastCalledWith('sample', 1,
      expect.objectContaining({ plan: expect.objectContaining({ title: 'New coast' }) }))
    expect(session.getSnapshot()).toBe(original)
    expect(session.getHistory()).toBe(history)
    expect(session.undo()).toBe(true)
    expect(session.getSnapshot().plan.title).toBe('Authoritative')
  })

  it('never starts an example without a saved original and never promotes a failed import or write', async () => {
    const session = createWorkspaceSession(snapshot('Robot'))
    const persistence = useWorkspacePersistence(session)
    const signal = new AbortController().signal
    const prepare = vi.fn(async () => snapshot('Coast'))
    expect(await persistence.switchRenovation(signal, prepare)).toBe(false)
    mocks.effects[0]()
    await persistence.retry()
    session.setPrompt('Unsaved edit')
    const original = session.getSnapshot()
    const history = session.getHistory()
    mocks.store.save.mockRejectedValueOnce(new Error('quota'))
    expect(await persistence.switchRenovation(signal, prepare)).toBe(false)
    expect(prepare).not.toHaveBeenCalled()
    prepare.mockRejectedValueOnce(new Error('geometry'))
    await expect(persistence.switchRenovation(signal, prepare)).rejects.toThrow('geometry')
    expect(mocks.store.switchRenovation).not.toHaveBeenCalled()
    mocks.store.switchRenovation.mockRejectedValueOnce(new Error('quota'))
    expect(await persistence.switchRenovation(signal, prepare)).toBe(false)
    expect(session.getSnapshot()).toBe(original)
    expect(session.getHistory()).toBe(history)
    expect(persistence.isCurrentProject('formal')).toBe(true)
    session.beginPlaytest(original.world)
    expect(await persistence.switchRenovation(signal, prepare)).toBe(false)
    expect(mocks.store.switchRenovation).toHaveBeenCalledTimes(1)
  })

  it('releases autosave on cancellation even if the geometry worker is not responding', async () => {
    const session = createWorkspaceSession(snapshot('Robot'))
    const persistence = useWorkspacePersistence(session)
    mocks.effects[0]()
    await persistence.retry()
    const stalled = deferred<WorkspaceSnapshot>()
    const controller = new AbortController()
    const pending = persistence.switchRenovation(controller.signal, () => stalled.promise)
    await tick()
    controller.abort()
    session.setPrompt('Back in editor')
    await persistence.retry()
    expect(await pending).toBe(false)
    expect(mocks.store.save).toHaveBeenCalledExactlyOnceWith('formal', 1, session.getSnapshot())
    stalled.resolve(snapshot('Late sample'))
    await tick()
    expect(mocks.store.switchRenovation).not.toHaveBeenCalled()
    expect(session.getSnapshot().prompt).toBe('Back in editor')
  })

  it('cancels on dismissal or intervening edits, including the IDB completion boundary', async () => {
    const session = createWorkspaceSession(snapshot('Robot'))
    const persistence = useWorkspacePersistence(session)
    mocks.effects[0]()
    await persistence.retry()
    for (const close of [true, false]) {
      const controller = new AbortController()
      const pending = persistence.switchRenovation(controller.signal, async guard => {
        if (close) controller.abort()
        else session.setPrompt('During validation')
        guard.throwIfAborted()
        return snapshot('Coast')
      })
      expect(await pending).toBe(false)
      expect(mocks.store.switchRenovation).not.toHaveBeenCalled()
    }
    expect(session.getSnapshot().prompt).toBe('During validation')
    const gate = deferred<Project>()
    mocks.store.switchRenovation.mockReturnValueOnce(gate.promise)
    const switching = persistence.switchRenovation(new AbortController().signal, async () => snapshot('Coast'))
    await tick()
    session.setPrompt('At commit')
    gate.resolve({ ...project('Coast'), id: 'sample' })
    expect(await switching).toBe(false)
    expect(mocks.store.activate).toHaveBeenCalledExactlyOnceWith('formal', 'sample')
    expect(session.getSnapshot().prompt).toBe('At commit')
    expect(persistence.isCurrentProject('formal')).toBe(true)
    await persistence.retry()
    expect(mocks.store.save).toHaveBeenLastCalledWith('formal', 2, session.getSnapshot())
  })

  it('debounces world-only progress while the simulation is paused', async () => {
    mocks.hydrated = true
    const session = createWorkspaceSession(snapshot('Initial'))
    const persistence = useWorkspacePersistence(session)
    mocks.effects[0]()
    await persistence.retry()
    vi.useFakeTimers()
    vi.stubGlobal('window', { setTimeout, clearTimeout, setInterval, clearInterval })
    vi.stubGlobal('document', { addEventListener: vi.fn(), removeEventListener: vi.fn() })
    let cleanup: void | (() => void) = undefined
    try {
      cleanup = mocks.effects[1]()
      await persistence.retry()
      mocks.store.save.mockClear()
      session.setWorld(world => ({ ...world, paused: true, elapsedSeconds: 5 }))
      await vi.advanceTimersByTimeAsync(120)
      await persistence.refresh()
      expect(mocks.store.save.mock.calls.at(-1)?.[2].world).toMatchObject({ paused: true, elapsedSeconds: 5 })
    } finally {
      if (typeof cleanup === 'function') cleanup()
      vi.useRealTimers()
      vi.unstubAllGlobals()
    }
  })

  it('saves live simulation progress to the project without rewriting the compatibility draft on every tick', async () => {
    mocks.hydrated = true
    const battle = project('Battle')
    battle.snapshot.plan.bricks = [
      makeBrick('brick-2x4', 'gray', 0, 0, 0),
      makeBrick('brick-2x4', 'gray', 4, 0, 0),
    ]
    mocks.store.initialize.mockResolvedValueOnce(battle)
    const session = createWorkspaceSession(battle.snapshot)
    const persistence = useWorkspacePersistence(session)
    mocks.effects[0]()
    await persistence.retry()
    vi.useFakeTimers()
    vi.stubGlobal('window', { setTimeout, clearTimeout, setInterval, clearInterval })
    vi.stubGlobal('document', { addEventListener: vi.fn(), removeEventListener: vi.fn() })
    let cleanup: void | (() => void) = undefined
    try {
      cleanup = mocks.effects[1]()
      await persistence.refresh()
      mocks.store.save.mockClear()
      mocks.backup.mockClear()
      session.setWorld(world => ({ ...world, paused: false, elapsedSeconds: 1 }))
      const editRevision = session.getEditRevision()
      session.applyBattleDamage(plan => ({ ...plan, bricks: plan.bricks.slice(1) }))
      expect(session.getEditRevision()).toBe(editRevision)
      await vi.advanceTimersByTimeAsync(500)
      expect(mocks.store.save).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1_500)
      expect(mocks.store.save.mock.calls.at(-1)?.[2].world.elapsedSeconds).toBe(1)
      expect(mocks.store.save.mock.calls.at(-1)?.[2].plan.bricks).toHaveLength(1)
      expect(mocks.backup).not.toHaveBeenCalled()

      await persistence.retry()
      expect(mocks.store.save).toHaveBeenCalledTimes(1)
      expect(mocks.backup.mock.calls.at(-1)?.[2].elapsedSeconds).toBe(1)

      session.setPrompt('Edited during battle')
      session.setWorld(world => ({ ...world, elapsedSeconds: 2 }))
      await vi.advanceTimersByTimeAsync(120)
      expect(mocks.backup.mock.calls.at(-1)?.slice(1)).toEqual([
        'Edited during battle', expect.objectContaining({ elapsedSeconds: 2 }),
      ])

      session.undo()
      await vi.advanceTimersByTimeAsync(120)
      expect(mocks.store.save.mock.calls.at(-1)?.[2].plan.bricks).toHaveLength(2)
      expect(mocks.store.save.mock.calls.at(-1)?.[2].world.elapsedSeconds).toBe(2)
    } finally {
      if (typeof cleanup === 'function') cleanup()
      vi.useRealTimers()
      vi.unstubAllGlobals()
    }
  })

  it('restores the authoritative project despite a simulation update during hydration', async () => {
    const listed = deferred<Project[]>()
    mocks.store.list.mockReturnValueOnce(listed.promise)
    const session = createWorkspaceSession(snapshot('Stale backup'))
    const persistence = useWorkspacePersistence(session)
    mocks.effects[0]()
    await tick()
    session.setWorld(world => ({ ...world, elapsedSeconds: 0.1 }))
    listed.resolve([project('Authoritative')])
    await persistence.retry()
    expect(session.getSnapshot().plan.title).toBe('Authoritative')
    expect(mocks.store.create).not.toHaveBeenCalled()
    expect(mocks.store.save).not.toHaveBeenCalled()
    expect(mocks.backup.mock.calls[0][0].title).toBe('Authoritative')
  })

  it('migrates the newer IndexedDB draft despite a simulation update', async () => {
    const draft = deferred<WorkspaceSnapshot>()
    mocks.store.list.mockResolvedValue([])
    mocks.draft.mockReturnValueOnce(draft.promise)
    mocks.store.initialize.mockImplementation(async (value: WorkspaceSnapshot) => ({ ...project(value.plan.title), snapshot: value }))
    const session = createWorkspaceSession(snapshot('Stale inline'))
    const persistence = useWorkspacePersistence(session)
    mocks.effects[0]()
    await tick()
    session.setWorld(world => ({ ...world, elapsedSeconds: 0.1 }))
    draft.resolve(snapshot('Newer IndexedDB draft'))
    await persistence.retry()
    expect(session.getSnapshot().plan.title).toBe('Newer IndexedDB draft')
  })

  it('preserves pre-hydration user edits in a separate project without overwriting the formal project', async () => {
    const initialized = deferred<Project>()
    mocks.store.initialize.mockReturnValueOnce(initialized.promise)
    mocks.store.activate.mockImplementation(async () => ({ ...project('Edit'), id: 'copy', snapshot: snapshot('Edit') }))
    const session = createWorkspaceSession(snapshot('Stale backup'))
    const persistence = useWorkspacePersistence(session)
    mocks.effects[0]()
    await tick()
    session.setPlan(plan => ({ ...plan, title: 'Edit' }))
    initialized.resolve(project('Authoritative'))
    await persistence.retry()
    expect(mocks.store.create.mock.calls[0][0].plan.title).toBe('Edit')
    expect(session.getSnapshot().plan.title).toBe('Edit')
    expect(session.getHistory().past).toHaveLength(1)
    session.undo()
    expect(session.getSnapshot().plan.title).toBe('Stale backup')
    expect(mocks.store.save.mock.calls.every(([id]) => id !== 'formal')).toBe(true)
  })

  it('keeps plan, world and prompt edits made during both save-as creation and activation', async () => {
    const created = deferred<Project>()
    const activated = deferred<Project>()
    mocks.store.create.mockReturnValueOnce(created.promise)
    mocks.store.activate.mockReturnValueOnce(activated.promise)
    const session = createWorkspaceSession(snapshot('Before'))
    const persistence = useWorkspacePersistence(session)
    const saved = persistence.saveAs('Copy')
    await tick()
    session.setPlan(plan => ({ ...plan, title: 'During creation' }))
    created.resolve({ ...project('Before'), id: 'copy' })
    await tick()
    session.editWorld(world => ({ ...world, paused: true }))
    session.setPrompt('During activation')
    activated.resolve({ ...project('Before'), id: 'copy' })
    await saved
    expect(session.getSnapshot()).toMatchObject({ plan: { title: 'During creation' }, world: { paused: true }, prompt: 'During activation' })
    expect(mocks.store.save.mock.calls[0][2]).toEqual(session.getSnapshot())
  })

  it('retries saving when another edit arrives during the catch-up write', async () => {
    const created = deferred<Project>()
    const write = deferred<Project>()
    mocks.store.create.mockReturnValueOnce(created.promise)
    mocks.store.activate.mockResolvedValue({ ...project('Before'), id: 'copy' })
    mocks.store.save.mockReturnValueOnce(write.promise)
    const session = createWorkspaceSession(snapshot('Before'))
    const saved = useWorkspacePersistence(session).saveAs('Copy')
    await tick()
    session.setPrompt('First edit')
    created.resolve({ ...project('Before'), id: 'copy' })
    await tick()
    const written = session.getSnapshot()
    session.setPrompt('Latest edit')
    write.resolve({ ...project('Before'), id: 'copy', revision: 2, snapshot: written })
    await saved
    expect(mocks.store.save).toHaveBeenCalledTimes(2)
    expect(session.getSnapshot().prompt).toBe('Latest edit')
  })

  it('does not install a late restore after the effect has been canceled', async () => {
    const initialized = deferred<Project>()
    mocks.store.initialize.mockReturnValueOnce(initialized.promise)
    const session = createWorkspaceSession(snapshot('Initial'))
    const persistence = useWorkspacePersistence(session)
    const cleanup = mocks.effects[0]()
    await tick()
    if (typeof cleanup === 'function') cleanup()
    initialized.resolve(project('Authoritative'))
    await persistence.refresh()
    expect(session.getSnapshot().plan.title).toBe('Initial')
    expect(mocks.backup).not.toHaveBeenCalled()
  })

  it('saves source edits made during activation and the final catch-up write before opening another project', async () => {
    const activated = deferred<Project>()
    const written = deferred<Project>()
    const target = { ...project('Target'), id: 'target' }
    mocks.store.read.mockResolvedValue(target)
    mocks.store.activate.mockReturnValueOnce(activated.promise)
    const session = createWorkspaceSession(snapshot('Initial'))
    const persistence = useWorkspacePersistence(session)
    mocks.effects[0]()
    await persistence.retry()
    mocks.store.save.mockReturnValueOnce(written.promise)
    const opened = persistence.open(target.id)
    await tick()
    session.setPrompt('During activation')
    activated.resolve(target)
    await tick()
    const first = session.getPersistentSnapshot()
    session.setPlan((plan) => ({ ...plan, title: 'During catch-up' }))
    written.resolve({ ...project('Authoritative'), revision: 2, snapshot: first })
    await opened
    expect(mocks.store.save.mock.calls.at(-1)?.[0]).toBe('formal')
    expect(mocks.store.save.mock.calls.at(-1)?.[2]).toMatchObject({ plan: { title: 'During catch-up' }, prompt: 'During activation' })
    expect(session.getSnapshot().plan.title).toBe('Target')
  })

  it('preserves edits during new-project activation in the source project', async () => {
    const activated = deferred<Project>()
    mocks.store.activate.mockReturnValueOnce(activated.promise)
    const session = createWorkspaceSession(snapshot('Initial'))
    const persistence = useWorkspacePersistence(session)
    mocks.effects[0]()
    await persistence.retry()
    const created = persistence.create('New')
    await tick()
    session.setPrompt('Late source edit')
    activated.resolve({ ...project('New'), id: 'copy' })
    await created
    expect(mocks.store.save.mock.calls.at(-1)?.[2].prompt).toBe('Late source edit')
    expect(session.getSnapshot().plan.title).toBe('New')
  })

  it('checkpoints edits arriving during restore and during checkpoint creation', async () => {
    const restored = deferred<Project>()
    const checkpoint = deferred<void>()
    mocks.store.restore.mockReturnValueOnce(restored.promise)
    mocks.store.checkpoint.mockReturnValueOnce(checkpoint.promise).mockResolvedValue(undefined)
    const session = createWorkspaceSession(snapshot('Initial'))
    const persistence = useWorkspacePersistence(session)
    mocks.effects[0]()
    await persistence.retry()
    const restoring = persistence.restore('checkpoint')
    await tick()
    session.setPrompt('During restore')
    restored.resolve({ ...project('Restored'), revision: 2 })
    await tick()
    session.setPrompt('During checkpoint')
    checkpoint.resolve()
    await restoring
    expect(mocks.store.checkpoint).toHaveBeenCalledTimes(2)
    expect(mocks.store.checkpoint.mock.calls.at(-1)?.[2].prompt).toBe('During checkpoint')
    expect(session.getSnapshot().plan.title).toBe('Restored')
  })

  it('checkpoints new edits made while reloading the current project', async () => {
    const activated = deferred<Project>()
    mocks.store.read.mockResolvedValue(project('Reloaded'))
    mocks.store.activate.mockReturnValueOnce(activated.promise)
    mocks.store.checkpoint.mockResolvedValue(undefined)
    const session = createWorkspaceSession(snapshot('Initial'))
    const persistence = useWorkspacePersistence(session)
    mocks.effects[0]()
    await persistence.retry()
    const reloading = persistence.reload()
    await tick()
    session.setPrompt('During reload')
    activated.resolve(project('Reloaded'))
    await reloading
    expect(mocks.store.checkpoint.mock.calls[0][2].prompt).toBe('During reload')
    expect(session.getSnapshot().plan.title).toBe('Reloaded')
  })

  it('keeps edits arriving during deletion in a separate recoverable project', async () => {
    const removed = deferred<Project>()
    const target = { ...project('Target'), id: 'target' }
    mocks.store.list.mockResolvedValue([project('Authoritative'), target])
    mocks.store.removeAndActivate.mockReturnValueOnce(removed.promise)
    const session = createWorkspaceSession(snapshot('Initial'))
    const persistence = useWorkspacePersistence(session)
    mocks.effects[0]()
    await persistence.retry()
    const removing = persistence.remove()
    await tick()
    session.setPrompt('Arrived during delete')
    removed.resolve(target)
    await removing
    expect(mocks.store.create.mock.calls.at(-1)?.[0].prompt).toBe('Arrived during delete')
    expect(session.getSnapshot().plan.title).toBe('Target')
  })

})

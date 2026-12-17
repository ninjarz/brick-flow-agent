import { useCallback, useEffect, useRef, useState } from 'react'
import type { createWorkspaceSession, WorkspaceHistory, WorkspaceSnapshot } from '../lib/workspaceSession'
import { getWorkspaceRecovery, loadWorkspaceDraftFromIndexedDb, saveWorkspaceDraft } from '../lib/workspaceDraft'
import { projectStore, ProjectConflict, type Project, type ProjectIndex, type ProjectCheckpoint } from '../lib/projectStore'
import { createEmptyWorldState } from '../lib/worldEntity'
import { claimLegacyProjectAnalysis, clearProjectAnalysis } from '../lib/projectAnalysisStorage'
import type { BuildPlan } from '../types/bricks'

type Status = 'loading' | 'saving' | 'saved' | 'unavailable' | 'recovery' | 'conflict'
export const useWorkspacePersistence = (
  session: ReturnType<typeof createWorkspaceSession>,
  resolveDefaultSnapshot?: () => Promise<WorkspaceSnapshot>,
) => {
  const [hydrated, setHydrated] = useState(false)
  const [status, setStatus] = useState<Status>('loading')
  const [saveSequence, setSaveSequence] = useState(0)
  const [projects, setProjects] = useState<ProjectIndex[]>([])
  const [current, setCurrent] = useState<Project>()
  const [checkpoints, setCheckpoints] = useState<ProjectCheckpoint[]>([])
  const [busy, setBusy] = useState(false)
  const active = useRef<Project>()
  const switchingRenovation = useRef(false)
  const blocked = useRef(false)
  const lastSaved = useRef<WorkspaceSnapshot>()
  const lastBackedUp = useRef<WorkspaceSnapshot>()
  const lastNotifiedEdit = useRef(0)
  const histories = useRef(new Map<string, WorkspaceHistory>())
  const resolveDefaultRef = useRef(resolveDefaultSnapshot)
  resolveDefaultRef.current = resolveDefaultSnapshot
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const enqueue = useCallback(<T,>(operation: () => Promise<T>): Promise<T> => {
    const next = queue.current.then(operation)
    queue.current = next.catch(() => undefined)
    return next
  }, [])
  const backupDraft = useCallback(async (snapshot: WorkspaceSnapshot) => {
    if (lastBackedUp.current === snapshot) return
    if (await saveWorkspaceDraft(snapshot.plan, snapshot.prompt, snapshot.world)) {
      lastBackedUp.current = snapshot
    }
  }, [])
  const refresh = useCallback(async () => {
    setProjects(await projectStore.list())
    setCheckpoints(active.current ? await projectStore.checkpoints(active.current.id) : [])
  }, [])
  const install = useCallback((project: Project, reload = false) => {
    claimLegacyProjectAnalysis(project.id, project.snapshot.plan.id)
    if (active.current && !reload) histories.current.set(active.current.id, session.getPersistentHistory())
    active.current = project
    lastSaved.current = project.snapshot
    blocked.current = false
    session.switchProject(project.snapshot, reload ? undefined : histories.current.get(project.id))
    lastNotifiedEdit.current = session.getEditRevision()
    setCurrent(project)
    setStatus('saved')
  }, [session])
  // Editing stays available while storage is busy. Re-save changes made during
  // creation or activation before installing the new project's snapshot.
  const createCurrentProject = useCallback(async (name: string, canceled: () => boolean = () => false) => {
    let revision = session.getRevision()
    let project = await projectStore.create(session.getPersistentSnapshot(), name)
    if (canceled()) return undefined
    project = await projectStore.activate(project.id)
    while (!canceled() && session.getRevision() !== revision) {
      revision = session.getRevision()
      project = await projectStore.save(project.id, project.revision, session.getPersistentSnapshot())
    }
    return canceled() ? undefined : project
  }, [session])
  useEffect(() => {
    let canceled = false
    const editing = session.getEditRevision()
    const initial = session.getPersistentSnapshot()
    void enqueue(async () => {
      const existing = await projectStore.list()
      if (canceled) return
      let project: Project
      if (existing.length) {
        project = await projectStore.initialize(initial)
      } else {
        const draft = await loadWorkspaceDraftFromIndexedDb()
        if (canceled) return
        if (getWorkspaceRecovery()) { setStatus('recovery'); setHydrated(true); return }
        let seed = draft ?? initial
        const resolveDefault = resolveDefaultRef.current
        if (!draft && resolveDefault && session.getEditRevision() === editing) {
          try {
            const resolved = await resolveDefault()
            if (canceled) return
            if (session.getEditRevision() === editing) seed = resolved
          } catch { /* Fall back to synchronous initial snapshot if default model fails to load. */ }
        }
        project = await projectStore.initialize(seed)
      }
      if (canceled) return
      if (session.getEditRevision() !== editing) {
        // Never attach edits made before hydration to the authoritative project.
        // Keep that project intact and preserve the edits in a separate copy.
        const recovered = await createCurrentProject(session.getPersistentSnapshot().plan.title || project.name, () => canceled)
        if (!recovered) return
        project = recovered
        // The recovered copy contains the same edits; retain their undo chain.
        histories.current.set(project.id, session.getPersistentHistory())
      }
      install(project)
      await backupDraft(session.getPersistentSnapshot())
      if (canceled) return
      setHydrated(true)
      await refresh()
    }).catch(() => { if (!canceled) { setStatus('unavailable'); setHydrated(true) } })
    return () => { canceled = true }
  }, [session, enqueue, install, refresh, createCurrentProject, backupDraft])

  const saveCurrent = useCallback(async (includeBackup = true) => {
    if (getWorkspaceRecovery() && !active.current) { setStatus('recovery'); return false }
    if (blocked.current) return false
    const editing = session.getEditRevision()
    const snapshot = session.getPersistentSnapshot()
    // Live simulation snapshots still go to the authoritative project at the
    // normal cadence. Catch up the older draft format at a stable save boundary.
    const shouldBackUp = includeBackup || snapshot.world.paused || lastNotifiedEdit.current !== editing
    if (snapshot === lastSaved.current && active.current) {
      if (shouldBackUp) await backupDraft(snapshot)
      return true
    }
    setStatus('saving')
    try {
      if (!active.current) active.current = await projectStore.initialize(snapshot)
      const saved = await projectStore.save(active.current.id, active.current.revision, snapshot)
      active.current = saved
      lastSaved.current = snapshot
      setCurrent(saved)
      setStatus('saved')
      // Compatibility backup for older releases; project content is authoritative.
      if (shouldBackUp) await backupDraft(snapshot)
      if (session.getEditRevision() !== editing) {
        // Newer edits arrived while writing. Storage is healthy; the session
        // subscription has already scheduled the follow-up save.
        setStatus('saving')
        return false
      }
      if (lastNotifiedEdit.current !== editing) {
        lastNotifiedEdit.current = editing
        setSaveSequence(sequence => sequence + 1)
      }
      return true
    } catch (error) {
      blocked.current = error instanceof ProjectConflict
      setStatus(blocked.current ? 'conflict' : 'unavailable')
      return false
    }
  }, [backupDraft, session])
  const saveUntilStable = useCallback(async () => {
    while (true) {
      const revision = session.getRevision()
      const saved = await saveCurrent()
      if (session.getRevision() === revision) return saved
      if (blocked.current) return false
    }
  }, [saveCurrent, session])
  const installAfterSaving = useCallback(async (project: Project) => {
    if (!await saveUntilStable()) return
    // Opening the current project must use the revision just saved above.
    install(project.id === active.current?.id ? active.current : project)
  }, [install, saveUntilStable])
  const preserveLateEdits = useCallback(async (project: Project, revision: number) => {
    let recovered: Project | undefined
    while (session.getRevision() !== revision) {
      revision = session.getRevision()
      const snapshot = session.getPersistentSnapshot()
      if (project.id === active.current?.id) {
        await projectStore.checkpoint(project.id, project.revision, snapshot, 'Edits made during project replacement')
      } else if (recovered) {
        recovered = await projectStore.save(recovered.id, recovered.revision, snapshot)
      } else {
        recovered = await projectStore.create(snapshot, `${active.current?.name ?? snapshot.plan.title} (recovered edits)`)
      }
    }
  }, [session])
  const save = useCallback(() => enqueue(saveCurrent), [enqueue, saveCurrent])
  useEffect(() => {
    if (!hydrated) return
    let timeoutId = 0
    let previous = session.getPersistentSnapshot()
    let previousEdit = session.getEditRevision()
    const unsubscribe = session.subscribe(() => {
      const next = session.getPersistentSnapshot()
      if (next === previous) return
      const editing = session.getEditRevision()
      const liveTick = !next.world.paused && editing === previousEdit
        && (next.world.elapsedSeconds > previous.world.elapsedSeconds || next.plan.bricks.length < previous.plan.bricks.length)
      previous = next
      previousEdit = editing
      if (liveTick) return
      window.clearTimeout(timeoutId)
      timeoutId = window.setTimeout(() => void save(), 120)
    })
    const unreplace = session.onReplace(snapshot => {
      void enqueue(async () => {
        if (!active.current || blocked.current) return
        try { await projectStore.checkpoint(active.current.id, active.current.revision, snapshot, 'Before replacement'); await refresh() }
        catch (error) { blocked.current = true; setStatus(error instanceof ProjectConflict ? 'conflict' : 'unavailable') }
      })
    })
    void save()
    const intervalId = window.setInterval(() => void enqueue(() => saveCurrent(false)), 2_000)
    const onHidden = () => { if (document.hidden) void save() }
    document.addEventListener('visibilitychange', onHidden)
    return () => { unsubscribe(); unreplace(); window.clearTimeout(timeoutId); window.clearInterval(intervalId); document.removeEventListener('visibilitychange', onHidden) }
  }, [hydrated, save, saveCurrent, session, enqueue, refresh])
  const action = useCallback((operation: () => Promise<void>) => {
    setBusy(true)
    return enqueue(operation).catch(error => {
      if (error instanceof ProjectConflict) blocked.current = true
      setStatus(error instanceof ProjectConflict ? 'conflict' : 'unavailable')
    }).finally(() => setBusy(false))
  }, [enqueue])
  // Never build against the live draft. An edit during saving, compilation,
  // validation or activation cancels the switch instead of adopting that edit.
  const switchRenovation = (signal: AbortSignal, prepare?: (signal: AbortSignal) => Promise<WorkspaceSnapshot>) => {
    const from = active.current
    if (!from || switchingRenovation.current || signal.aborted || blocked.current ||
        session.getPersistentSnapshot() !== session.getSnapshot()) return Promise.resolve(false)
    switchingRenovation.current = true
    setBusy(true)
    const controller = new AbortController()
    const cancel = () => controller.abort()
    signal.addEventListener('abort', cancel)
    const unedit = session.subscribe(cancel)
    const invalidate = session.onInvalidate(cancel)
    const { signal: guard } = controller
    return enqueue(async () => {
      if (guard.aborted || !await saveCurrent() || guard.aborted || active.current?.id !== from.id) return false
      let example: WorkspaceSnapshot | undefined
      if (prepare) {
        // Geometry loading need not be abortable. Release the persistence
        // queue immediately on cancellation so later edits can still autosave.
        const canceled = new Promise<undefined>(resolve => guard.addEventListener('abort', () => resolve(undefined), { once: true }))
        try { example = await Promise.race([prepare(guard), canceled]) } catch (error) {
          if (guard.aborted) return false
          throw error
        }
        if (!example) return false
      }
      if (guard.aborted) return false
      try {
        const target = await projectStore.switchRenovation(active.current, guard, example)
        // A final edit can arrive between IDB commit and its completion event.
        // Keep the editor in place, and don't override another tab's activation.
        if (guard.aborted) {
          await projectStore.activate(from.id, target.id)
          return false
        }
        install(target)
      } catch (error) {
        if (guard.aborted && !(error instanceof ProjectConflict)) return false
        blocked.current = error instanceof ProjectConflict
        setStatus(blocked.current ? 'conflict' : 'unavailable')
        return false
      }
      await backupDraft(session.getPersistentSnapshot())
      await refresh().catch(() => setStatus('unavailable'))
      return true
    }).finally(() => {
      signal.removeEventListener('abort', cancel)
      unedit()
      invalidate()
      switchingRenovation.current = false
      setBusy(false)
    })
  }
  return {
    switchRenovation,
    isCurrentProject: (id?: string) => active.current?.id === id && !blocked.current && !switchingRenovation.current,
    verifyCurrentProject: (id?: string) => enqueue(async () => {
      if (blocked.current || switchingRenovation.current || active.current?.id !== id) return false
      // Preserve the original file-only workflow when IndexedDB was not available.
      return !active.current || projectStore.isCurrent(active.current)
    }).catch(() => false),
    status, saveSequence, hydrated, retry: save, recovery: getWorkspaceRecovery(), projects, current, checkpoints, busy,
    refresh: () => enqueue(refresh).catch(error => {
      setStatus(error instanceof ProjectConflict ? 'conflict' : 'unavailable')
    }),
    open: (id: string) => action(async () => {
      const target = await projectStore.read(id)
      if (!target) throw new ProjectConflict()
      if (!await saveUntilStable()) return
      await installAfterSaving(await projectStore.activate(id)); await refresh()
    }),
    create: (name: string, duplicate = false, initialPlan?: BuildPlan) => action(async () => {
      if (!await saveUntilStable()) return
      const snapshot = session.getPersistentSnapshot()
      const id = initialPlan?.id ?? crypto.randomUUID()
      const plan = initialPlan ?? { ...snapshot.plan, id, title: name, bricks: [], steps: [], prompt: '' }
      const next = duplicate ? snapshot : { plan, world: createEmptyWorldState(id), prompt: plan.prompt }
      const created = await projectStore.create(next, name)
      await installAfterSaving(await projectStore.activate(created.id)); await refresh()
    }),
    rename: (name: string) => action(async () => {
      if (!await saveCurrent() || !active.current) return
      const saved = await projectStore.save(active.current.id, active.current.revision, session.getPersistentSnapshot(), name)
      active.current = saved; setCurrent(saved); await refresh()
    }),
    remove: () => action(async () => {
      // Save first, then create a fallback target: a failed save must not
      // leave an orphaned "Untitled" project behind.
      if (!await saveUntilStable() || !active.current) return
      const old = active.current
      // Edits arriving from here on are preserved by preserveLateEdits below.
      const revision = session.getRevision()
      const others = (await projectStore.list()).filter(item => item.id !== old.id)
      // Keep a formal project available so a legacy backup is never re-migrated.
      const id = crypto.randomUUID()
      const target = others[0] ?? await projectStore.create({ ...old.snapshot, plan: { ...old.snapshot.plan, id, bricks: [], steps: [], prompt: '', title: 'Untitled' }, prompt: '', world: createEmptyWorldState(id) }, 'Untitled')
      const selected = await projectStore.removeAndActivate(old.id, old.revision, target.id)
      await preserveLateEdits(selected, revision)
      clearProjectAnalysis(old.id)
      install(selected); histories.current.delete(old.id); await refresh()
    }),
    checkpoint: (name: string) => action(async () => {
      if (!await saveCurrent() || !active.current) return
      await projectStore.checkpoint(active.current.id, active.current.revision, session.getPersistentSnapshot(), name); await refresh()
    }),
    restore: (id: string) => action(async () => {
      if (!await saveCurrent() || !active.current) return
      const revision = session.getRevision()
      const restored = await projectStore.restore(active.current.id, active.current.revision, id, session.getPersistentSnapshot())
      await preserveLateEdits(restored, revision)
      install(restored, true); await refresh()
    }),
    reload: () => action(async () => {
      if (!active.current) return
      const revision = session.getRevision()
      const found = await projectStore.read(active.current.id)
      const target = found?.id ?? (await projectStore.list())[0]?.id
      if (!target) throw new ProjectConflict()
      const restored = await projectStore.activate(target)
      await preserveLateEdits(restored, revision)
      install(restored, true); await refresh()
    }),
    saveAs: (name: string) => action(async () => {
      const project = await createCurrentProject(name)
      if (!project) return
      install(project); await refresh()
    }),
  }
}

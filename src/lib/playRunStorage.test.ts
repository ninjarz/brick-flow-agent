import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPlayRunStorage } from './playRunStorage'
import { createWorkspaceSession, type WorkspaceSnapshot } from './workspaceSession'
import { createEmptyWorldState } from './worldEntity'
const values = vi.hoisted(() => new Map<string, unknown>())
vi.mock('./browserStorage', () => ({
  readLargeStoredValue: async (key: string) => structuredClone(values.get(key)),
  writeLargeStoredValue: async (key: string, v: unknown) => { values.set(key, structuredClone(v)) },
  removeLargeStoredValue: async (key: string) => { values.delete(key) },
}))
beforeEach(() => {
  values.clear()
  const map = new Map<string, string>()
  vi.stubGlobal('sessionStorage', {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v) },
    removeItem: (k: string) => { map.delete(k) },
  })
})
afterEach(() => vi.unstubAllGlobals())
const scene = (id: string): WorkspaceSnapshot => ({
  plan: { id, title: 'Start', prompt: '', source: 'template-local', bricks: [], steps: [] },
  world: { ...createEmptyWorldState(id), paused: true },
  prompt: '',
})
describe('tab-local play resumes', () => {
  it('restores current progress separately from the fixed reset snapshot and editor save', async () => {
    const base = scene('authored')
    const edit = createWorkspaceSession(base)
    const saves = createPlayRunStorage()
    saves.begin('project:1')
    edit.beginPlaytest({ ...base.world, paused: false, elapsedSeconds: 12 })
    const live = edit.getSnapshot()
    saves.save(base, live)
    expect(edit.getPersistentSnapshot()).toBe(base)
    const reopened = createPlayRunStorage()
    const loaded = await reopened.read('project:1')
    expect(loaded?.live.world).toMatchObject({ elapsedSeconds: 12, paused: false })
    expect(loaded?.live.plan).toEqual(loaded?.base.plan)
    expect(loaded?.base.world).toMatchObject({ elapsedSeconds: 0, paused: true })
    await expect(reopened.read('project:2')).resolves.toBeUndefined()
    reopened.begin('project:1', loaded?.id)
    reopened.save(loaded!.base, loaded!.base)
    await expect(createPlayRunStorage().read('project:1')).resolves.toMatchObject({ live: { world: { elapsedSeconds: 0, paused: true } } })
    reopened.clear()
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
    saves.save(initial, initial)
    const baseline = {
      ...initial,
      plan: { ...initial.plan, title: 'Second opening' },
      world: { ...createEmptyWorldState(initial.plan.id), id: 'second-run', paused: true },
    }
    session.restartPlaytest({ ...baseline, world: { ...baseline.world, paused: false } })
    session.setWorld(world => ({ ...world, elapsedSeconds: 15 }))
    saves.save(baseline, session.getSnapshot())

    await vi.waitFor(async () => {
      expect(await createPlayRunStorage().read(scope)).toMatchObject({
        base: { plan: { title: 'Second opening' }, world: { id: 'second-run', elapsedSeconds: 0 } },
        live: { world: { id: 'second-run', elapsedSeconds: 15 } },
      })
    })
    expect(session.getPersistentSnapshot()).toBe(editor)
    session.restoreEditingSnapshot(baseline, session.getHistory())
    saves.save(baseline, session.getSnapshot())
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
    saves.save(base, altered)
    const loaded = await createPlayRunStorage().read('linked:scene-id')
    expect(loaded?.base.plan).toMatchObject({ id: 'link-plan-first', title: 'Start' })
    expect(loaded?.live.plan).toMatchObject({ id: 'link-plan-first', title: 'Damage-state fixture' })
    await expect(createPlayRunStorage().read('linked:other')).resolves.toBeUndefined()
  })
})

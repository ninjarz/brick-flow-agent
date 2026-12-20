import { playRunTransaction } from './playRunDatabase'
import type { PlayRunStore } from './playRunDatabase'
import { snapshotForStorage } from './workspaceSerialization'
import type { WorkspaceSnapshot } from './workspaceSession'

export type PersonalSceneEntry = {
  id: string; name: string; planId: string; savedAt: number; revision: number
  history?: number[]
  partCount: number; characterCount: number; storylineCount: number
}
const indexKey = 'personal-scene-library:index:v1'
const contentKey = (id: string) => 'personal-scene-library:content:v1:' + id
const backupKey = (id: string, revision: number) => 'personal-scene-library:backup:v1:' + id + ':' + revision
const validEntry = (row: unknown): row is PersonalSceneEntry => {
  const e = row as PersonalSceneEntry | null
  return !!e && typeof e.id === 'string' && typeof e.planId === 'string' && typeof e.name === 'string' &&
    Number.isSafeInteger(e.revision) && e.revision > 0 &&
    (e.history === undefined || (Array.isArray(e.history) && e.history.every(r => Number.isSafeInteger(r) && r > 0 && r < e.revision)))
}
const index = async (store: PlayRunStore): Promise<unknown[]> => {
  const rows = await store.get(indexKey)
  if (rows === undefined) return []
  if (!Array.isArray(rows)) throw Error('SCENE_INDEX_INVALID')
  return rows
}
const checkContent = (entry: PersonalSceneEntry, snapshot?: WorkspaceSnapshot) => {
  if (!snapshot?.plan || snapshot.plan.id !== entry.planId || snapshot.world?.planId !== entry.planId ||
    !Array.isArray(snapshot.plan.bricks) || !Array.isArray(snapshot.world.scenarios) ||
    !Array.isArray(snapshot.world.entities) || typeof snapshot.prompt !== 'string') throw Error('SCENE_CONTENT_INVALID')
  return { entry, snapshot }
}
export const makePersonalSceneLibrary = (transact = playRunTransaction) => ({
  list: (onDamaged?: (count: number) => void) => transact('readonly', async store => {
    const rows = await index(store)
    const entries = rows.filter(validEntry)
    if (rows.length !== entries.length) onDamaged?.(rows.length - entries.length)
    return entries
  }),
  read: (id: string, revision?: number) => transact('readonly', async store => {
    const entry = (await index(store)).filter(validEntry).find(row => row.id === id)
    if (!entry) throw Error('SCENE_CONTENT_INVALID')
    if (revision === undefined) return checkContent(entry, await store.get(contentKey(id)) as WorkspaceSnapshot)
    const backup = await store.get(backupKey(id, revision)) as { entry: PersonalSceneEntry; snapshot: WorkspaceSnapshot }
    if (!entry.history?.includes(revision) || !validEntry(backup?.entry) || backup.entry.id !== id ||
        backup.entry.revision !== revision) throw Error('SCENE_CONTENT_INVALID')
    return checkContent(backup.entry, backup.snapshot)
  }),
  save: async (snapshot: WorkspaceSnapshot, name: string, previous?: PersonalSceneEntry) => {
    name = name.trim().slice(0,120)
    if (!name || !snapshot.world.scenarios.length || snapshot.plan.id !== snapshot.world.planId) throw Error('SCENE_INVALID')
    const result = await transact('readwrite', async store => {
      const entries = await index(store)
      const old = previous && entries.filter(validEntry).find(e => e.id === previous.id)
      if (previous && old?.revision !== previous.revision) return undefined
      const history = old ? [old.revision, ...(old.history ?? [])] : []
      if (old) {
        const backup = checkContent(old, await store.get(contentKey(old.id)) as WorkspaceSnapshot)
        for (const revision of history.slice(3)) store.remove(backupKey(old.id, revision))
        store.put(backupKey(old.id, old.revision), backup)
      }
      const entry: PersonalSceneEntry = { id: previous?.id ?? crypto.randomUUID(), revision: (previous?.revision ?? 0) + 1,
        history: history.slice(0, 3), planId: snapshot.plan.id, savedAt: Date.now(), name, partCount: snapshot.plan.bricks.length,
        characterCount: snapshot.world.entities.length, storylineCount: snapshot.world.scenarios.length }
      store.put(contentKey(entry.id), snapshotForStorage({ ...snapshot, plan: { ...snapshot.plan, title: name }, world: { ...snapshot.world, paused: true } }))
      store.put(indexKey, [entry, ...entries.filter(e => !validEntry(e) || e.id !== entry.id)])
      return entry
    })
    if (!result) throw Error('SCENE_CONFLICT')
    return result
  },
})
export const personalSceneLibrary = makePersonalSceneLibrary()
const activeKey = 'brick-flow-agent:active-personal-scene:v1'
export type PersonalBinding = { planId: string; projectId?: string; entry: PersonalSceneEntry }
/** A duplicated workspace project can retain exactly the same plan ID. Legacy
 * session markers lacked project ownership; reopening is safer than updating
 * the wrong library record from another project. Its scene remains readable.
 */
export function activePersonalScene(binding: PersonalBinding | undefined, planId: string, projectId?: string) {
  return binding && binding.planId === planId && binding.projectId === projectId ? binding.entry : undefined
}
export function readPersonalBinding(): PersonalBinding | undefined {
  try {
    const value = JSON.parse(sessionStorage.getItem(activeKey) ?? 'null')
    if (value && typeof value.planId === 'string' && typeof value.entry?.id === 'string' && Number.isInteger(value.entry.revision)) return value
  } catch { /* storage may be disabled */ }
}
export function writePersonalBinding(binding?: PersonalBinding) {
  try { if (binding) sessionStorage.setItem(activeKey, JSON.stringify(binding)); else sessionStorage.removeItem(activeKey) } catch { /* memory remains usable */ }
}

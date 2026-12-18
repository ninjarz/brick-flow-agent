import { playRunTransaction } from './playRunDatabase'
import type { PlayRunStore } from './playRunDatabase'
import { snapshotForStorage } from './workspaceSerialization'
import type { WorkspaceSnapshot } from './workspaceSession'

export type PersonalSceneEntry = {
  id: string; name: string; planId: string; savedAt: number; revision: number
  partCount: number; characterCount: number; storylineCount: number
}
const indexKey = 'personal-scene-library:index:v1'
const contentKey = (id: string) => 'personal-scene-library:content:v1:' + id
const index = async (store: PlayRunStore): Promise<PersonalSceneEntry[]> => {
  const rows = await store.get(indexKey)
  if (rows === undefined) return []
  if (!Array.isArray(rows) || rows.some(row => !row || typeof row.id !== 'string' ||
    typeof row.planId !== 'string' || typeof row.name !== 'string' || !Number.isInteger(row.revision))) throw Error('SCENE_INDEX_INVALID')
  return rows
}
export const makePersonalSceneLibrary = (transact = playRunTransaction) => ({
  list: () => transact('readonly', index),
  read: (id: string) => transact('readonly', async store => {
    const entry = (await index(store)).find(row => row.id === id)
    const snapshot = await store.get(contentKey(id)) as WorkspaceSnapshot | undefined
    if (!entry || !snapshot?.plan || snapshot.plan.id !== entry.planId || snapshot.world?.planId !== entry.planId ||
      !Array.isArray(snapshot.plan.bricks) || !Array.isArray(snapshot.world.scenarios) ||
      !Array.isArray(snapshot.world.entities) || typeof snapshot.prompt !== 'string') throw Error('SCENE_CONTENT_INVALID')
    return { entry, snapshot }
  }),
  save: async (snapshot: WorkspaceSnapshot, name: string, previous?: PersonalSceneEntry) => {
    name = name.trim().slice(0,120)
    if (!name || !snapshot.world.scenarios.length || snapshot.plan.id !== snapshot.world.planId) throw Error('SCENE_INVALID')
    const result = await transact('readwrite', async store => {
      const entries = await index(store)
      if (previous && !entries.some(e => e.id === previous.id && e.revision === previous.revision)) return undefined
      const entry: PersonalSceneEntry = { id: previous?.id ?? crypto.randomUUID(), revision: (previous?.revision ?? 0) + 1,
        planId: snapshot.plan.id, savedAt: Date.now(), name, partCount: snapshot.plan.bricks.length,
        characterCount: snapshot.world.entities.length, storylineCount: snapshot.world.scenarios.length }
      store.put(contentKey(entry.id), snapshotForStorage({ ...snapshot, plan: { ...snapshot.plan, title: name }, world: { ...snapshot.world, paused: true } }))
      store.put(indexKey, [entry, ...entries.filter(e => e.id !== entry.id)])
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

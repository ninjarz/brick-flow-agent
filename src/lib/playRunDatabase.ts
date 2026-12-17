import { openDatabase } from './browserStorage'
import { coordinateStorageWrite } from './storageCoordinator'

// Keep the existing large-values store and v1 payload keys so an upgrade
// doesn't block older tabs or require copying every saved scene.
export type PlayRunStore = {
  get: (key: string) => Promise<unknown>
  has: (key: string) => Promise<boolean>
  keys: (prefix: string) => Promise<IDBValidKey[]>
  put: (key: string, value: unknown) => void
  remove: (key: string) => void
}

const request = <T>(value: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  value.onsuccess = () => resolve(value.result)
  value.onerror = () => reject(value.error)
})

export const playRunTransaction = async <T>(mode: 'readonly' | 'readwrite', run: (store: PlayRunStore) => Promise<T>) => {
  const execute = async () => {
    const db = await openDatabase()
    try {
      const tx = db.transaction('large-values', mode)
      const store = tx.objectStore('large-values')
      const completed = new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve()
        tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('PLAY_RUN_TRANSACTION_FAILED'))
      })
      void completed.catch(() => undefined)
      try {
        const result = await run({
          get: key => request(store.get(key)),
          has: async key => (await request(store.getKey(key))) !== undefined,
          keys: prefix => request(store.getAllKeys(IDBKeyRange.bound(prefix, prefix + '\uffff'))),
          put: (key, value) => { store.put(value, key) },
          remove: key => { store.delete(key) },
        })
        await completed
        return result
      } catch (error) {
        try { tx.abort() } catch { /* already closed */ }
        throw error
      }
    } finally { db.close() }
  }
  if (mode === 'readonly') return execute()
  let result!: T
  const saved = await coordinateStorageWrite(async () => { result = await execute(); return true })
  if (!saved) throw new Error('PLAY_RUN_STORAGE_UNAVAILABLE')
  return result
}

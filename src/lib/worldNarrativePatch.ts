import type { WorldMemory, WorldNarrativeState, WorldRelationship } from '../types/world'

export type WorldHistoryPatch<Entry> = { retained: number; appended: Entry[] }

export function createWorldHistoryPatch<Entry>(before: readonly Entry[], after: readonly Entry[]): WorldHistoryPatch<Entry> {
  const first = before.indexOf(after[0])
  let retained = first < 0 ? 0 : before.length - first
  if (retained > after.length) retained = 0
  for (let index = 0; index < retained; index += 1) {
    if (before[first + index] === after[index]) continue
    retained = 0
    break
  }
  return { retained, appended: after.slice(retained) }
}

export function applyWorldHistoryPatch<Entry>(before: readonly Entry[], patch: WorldHistoryPatch<Entry>): Entry[] {
  return [...before.slice(before.length - patch.retained), ...patch.appended]
}

type RecordPatch<Value> = { changed: Array<[string, Value]>; removed: string[] }
type NarrativeFields = Omit<WorldNarrativeState, 'memoriesByEntityId' | 'relationshipsByEntityId' | 'processedEventIds'>
export type WorldNarrativePatch = {
  fields: Partial<NarrativeFields>
  removeDirectorMemory?: boolean
  processed?: WorldHistoryPatch<string>
  memories?: RecordPatch<WorldHistoryPatch<WorldMemory>>
  relationships?: RecordPatch<Record<string, WorldRelationship>>
}

function diffRecord<Value, Change>(before: Record<string, Value>, after: Record<string, Value>,
  diff: (old: Value | undefined, next: Value) => Change): RecordPatch<Change> | undefined {
  if (before === after) return undefined
  const changed: Array<[string, Change]> = []
  for (const [id, next] of Object.entries(after)) {
    const old = Object.hasOwn(before, id) ? before[id] : undefined
    if (old !== next) changed.push([id, diff(old, next)])
  }
  const removed = Object.keys(before).filter(id => !Object.hasOwn(after, id))
  return changed.length || removed.length ? { changed, removed } : undefined
}

function applyRecord<Value, Change>(before: Record<string, Value>, patch: RecordPatch<Change>,
  apply: (old: Value | undefined, change: Change) => Value): Record<string, Value> {
  const updated = Object.fromEntries(patch.changed.map(([id, change]) =>
    [id, apply(Object.hasOwn(before, id) ? before[id] : undefined, change)]))
  const after = { ...before, ...updated }
  for (const id of patch.removed) delete after[id]
  return after
}

export function createWorldNarrativePatch(before: WorldNarrativeState, after: WorldNarrativeState): WorldNarrativePatch {
  const fields: Partial<NarrativeFields> = {}
  const check = <Key extends keyof NarrativeFields>(key: Key) => {
    if (key in after && (before[key] !== after[key] || !(key in before))) fields[key] = after[key]
  }
  for (const key of ['cluesByEntityId', 'stories', 'directorTurns', 'directorMemory'] as const) check(key)
  return {
    fields,
    removeDirectorMemory: 'directorMemory' in before && !('directorMemory' in after),
    processed: before.processedEventIds === after.processedEventIds ? undefined
      : createWorldHistoryPatch(before.processedEventIds, after.processedEventIds),
    memories: diffRecord(before.memoriesByEntityId, after.memoriesByEntityId,
      (old, next) => createWorldHistoryPatch(old ?? [], next)),
    relationships: diffRecord(before.relationshipsByEntityId, after.relationshipsByEntityId, (_old, next) => next),
  }
}

export function applyWorldNarrativePatch(before: WorldNarrativeState, patch: WorldNarrativePatch): WorldNarrativeState {
  const after = { ...before, ...patch.fields }
  if (patch.removeDirectorMemory) delete after.directorMemory
  if (patch.processed) after.processedEventIds = applyWorldHistoryPatch(before.processedEventIds, patch.processed)
  if (patch.memories) after.memoriesByEntityId = applyRecord(before.memoriesByEntityId, patch.memories,
    (old, change) => applyWorldHistoryPatch(old ?? [], change))
  if (patch.relationships) after.relationshipsByEntityId = applyRecord(before.relationshipsByEntityId, patch.relationships,
    (_old, next) => next)
  return after
}

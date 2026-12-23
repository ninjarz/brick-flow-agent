import type { WorldFactionDefinition, WorldFactionRelation, WorldState } from '../types/world'

const builtIns = [
  ['blue', '蓝方', 'Blue', '#2563eb'],
  ['red', '红方', 'Red', '#dc2626'],
  ['neutral', '中立', 'Neutral', '#64748b'],
] as const
const reserved = new Set<string>(builtIns.map(([id]) => id))
const validId = (id: unknown): id is string =>
  typeof id === 'string' && id.length > 0 && id.length <= 80 && id.trim() === id
const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object'
type Relation = WorldFactionRelation['relation']
const validRelation = (value: unknown): value is Relation =>
  value === 'allied' || value === 'hostile' || value === 'neutral'

/** First valid definition wins: merging imports cannot recolor existing factions. */
export function normalizeWorldFactions(value: unknown): WorldFactionDefinition[] {
  const factions = new Map<string, WorldFactionDefinition>()
  if (Array.isArray(value)) for (const row of value) {
    if (!isObject(row) || !validId(row.id) || reserved.has(row.id) || factions.has(row.id)
      || typeof row.name !== 'string' || !row.name.trim() || typeof row.color !== 'string'
      || !/^#[0-9a-f]{6}$/i.test(row.color)) continue
    factions.set(row.id, { id: row.id, name: row.name.trim().slice(0, 100), color: row.color.toLowerCase() })
  }
  return [...factions.values()]
}

export function normalizeFactionRelations(value: unknown): WorldFactionRelation[] {
  const entries = new Map<string, WorldFactionRelation>()
  if (Array.isArray(value)) for (const row of value) {
    if (!isObject(row) || !validId(row.a) || !validId(row.b) || row.a === row.b || !validRelation(row.relation)) continue
    const [a, b] = row.a < row.b ? [row.a, row.b] : [row.b, row.a]
    const key = JSON.stringify([a, b])
    if (!entries.has(key)) entries.set(key, { a, b, relation: row.relation })
  }
  return [...entries.values()]
}

export function getWorldFactions(world: Pick<WorldState, 'factions'> & { entities: readonly { factionId: string }[] }, locale: 'zh-CN' | 'en-US'): WorldFactionDefinition[] {
  const list = [...builtIns.map(([id, zh, en, color]) => ({ id, name: locale === 'zh-CN' ? zh : en, color })), ...normalizeWorldFactions(world.factions)]
  const known = new Set(list.map(f => f.id))
  const ids = new Set(world.entities.map(e => e.factionId).filter(id => validId(id) && !known.has(id)))
  return [...list, ...[...ids].sort().map(id => ({ id, name: id, color: '#64748b' }))]
}

const relationCache = new WeakMap<WorldFactionRelation[], Map<string, Map<string, Relation>>>()
export function getFactionRelation(world: Pick<WorldState, 'factionRelations' | 'factions'>, a: string, b: string): Relation {
  if (a === b) return a && a !== 'neutral' ? 'allied' : 'neutral'
  const entries = world.factionRelations
  if (entries?.length) {
    let index = relationCache.get(entries)
    if (!index) {
      index = new Map()
      for (const row of entries) {
        if (!index.has(row.a)) index.set(row.a, new Map())
        if (!index.has(row.b)) index.set(row.b, new Map())
        const forward = index.get(row.a)!, reverse = index.get(row.b)!
        if (!forward.has(row.b)) { forward.set(row.b, row.relation); reverse.set(row.a, row.relation) }
      }
      relationCache.set(entries, index)
    }
    const explicit = index.get(a)?.get(b)
    if (explicit) return explicit
  }
  return ((a === 'blue' && b === 'red') || (a === 'red' && b === 'blue')) ? 'hostile' : 'neutral'
}

export function upsertWorldFaction(world: WorldState, faction: WorldFactionDefinition): WorldState {
  const [clean] = normalizeWorldFactions([faction])
  if (!clean) return world
  const existing = world.factions ?? []
  const factions = existing.some(f => f.id === clean.id) ? existing.map(f => f.id === clean.id ? clean : f) : [...existing, clean]
  return { ...world, factions }
}

export function setWorldFactionRelation(world: WorldState, a: string, b: string, relation: Relation): WorldState {
  const [clean] = normalizeFactionRelations([{ a, b, relation }])
  if (!clean) return world
  return { ...world, factionRelations: normalizeFactionRelations([clean, ...(world.factionRelations ?? [])]) }
}

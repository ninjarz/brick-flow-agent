import type { WorldEntity, WorldState } from '../types/world'
import { getFactionRelation } from './worldFactions'

export type Diplomacy = Pick<WorldState, 'factions' | 'factionRelations'>
const empty: Diplomacy = {}
type Member = Pick<WorldEntity, 'factionId'>
const builtin = (id: string) => id === 'blue' || id === 'red' || id === 'neutral'
// Legacy explicit attacks could target teammates. Preserve that exception only
// for untouched built-in pairs; authored alliances must also protect a stale order.
export const protectedAlly = (world: Diplomacy, a: Member, b: Member) =>
  (!builtin(a.factionId) || !builtin(b.factionId) || a.factionId !== b.factionId)
  && allied(world, a, b)
export const allied = (world: Diplomacy = empty, a: Member, b: Member) =>
  getFactionRelation(world, a.factionId, b.factionId) === 'allied'
export const hostile = (world: Diplomacy = empty, a: Member, b: Member) =>
  getFactionRelation(world, a.factionId, b.factionId) === 'hostile'

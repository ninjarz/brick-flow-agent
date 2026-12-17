import type { WorldVoyage, WorldVoyageWalk } from '../types/world'
import { isWorldCoordinate } from './worldCoordinates'
import type { ScenarioImportRefs } from './worldScenarioExtensions'

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object'

const ids = (value: unknown, limit: number): value is string[] =>
  Array.isArray(value) && value.length > 0 && value.length <= limit
  && value.every(id => typeof id === 'string' && id.trim() && id.length <= 256)
  && new Set(value).size === value.length

const offset = (value: unknown) => record(value) && isWorldCoordinate(value.x) && isWorldCoordinate(value.z)
  ? { x: value.x, z: value.z } : undefined

function parseWalks(value: unknown, passengers: string[]): WorldVoyageWalk[] | undefined {
  if (!Array.isArray(value) || value.length > passengers.length) return
  const routes: WorldVoyageWalk[] = []
  for (const route of value) {
    if (!record(route) || typeof route.entityId !== 'string' || !passengers.includes(route.entityId)
      || !Array.isArray(route.points) || route.points.length > 128) return
    const points: WorldVoyageWalk['points'] = []
    for (const point of route.points) {
      if (!record(point) || !isWorldCoordinate(point.x) || !isWorldCoordinate(point.y) || !isWorldCoordinate(point.z)) return
      points.push({ x: point.x, y: point.y, z: point.z })
    }
    routes.push({ entityId: route.entityId, points })
  }
  return new Set(routes.map(route => route.entityId)).size === routes.length ? routes : undefined
}

/** Fail closed: never make an incomplete manifest sail by dropping a missing passenger or waypoint. */
export function parseStoredVoyage(value: unknown, entityIds: Set<string>): WorldVoyage | undefined {
  if (!record(value) || !record(value.deck) || !ids(value.brickIds, 2048) || !ids(value.passengerIds, 64)
    || value.passengerIds.some(id => !entityIds.has(id))) return
  const { phase, walking, durationSeconds, elapsedSeconds, passengerIds, brickIds, holdAreaId } = value
  if (phase !== 'idle' && phase !== 'boarding' && phase !== 'sailing' && phase !== 'docked') return
  if (walking !== undefined && !(walking === 'boarding' && phase === 'boarding')
    && !(walking === 'landing' && phase === 'docked')) return
  if (typeof durationSeconds !== 'number' || !Number.isFinite(durationSeconds) || durationSeconds <= 0
    || typeof elapsedSeconds !== 'number' || !Number.isFinite(elapsedSeconds)
    || elapsedSeconds < 0 || elapsedSeconds > durationSeconds
    || ((phase === 'idle' || phase === 'boarding') && elapsedSeconds !== 0)
    || (phase === 'docked' && elapsedSeconds !== durationSeconds)) return
  const { minX, maxX, minZ, maxZ, y } = value.deck
  if (!isWorldCoordinate(minX) || !isWorldCoordinate(maxX) || !isWorldCoordinate(minZ)
    || !isWorldCoordinate(maxZ) || !isWorldCoordinate(y) || maxX - minX < 1 || maxZ - minZ < 1) return
  if (value.via !== undefined && (!Array.isArray(value.via) || value.via.length > 32)) return
  const displacement = offset(value.displacement)
  if (!displacement) return
  const via = value.via?.map(offset)
  for (const point of [...via ?? [], displacement]) {
    if (!point || !isWorldCoordinate(minX + point.x) || !isWorldCoordinate(maxX + point.x)
      || !isWorldCoordinate(minZ + point.z) || !isWorldCoordinate(maxZ + point.z)) return
  }
  const routes = parseWalks(value.routes, passengerIds)
  const landing = parseWalks(value.landing, passengerIds)
  if (((value.routes !== undefined || walking) && !routes) || (value.landing !== undefined && !landing)) return
  return {
    phase, passengerIds: [...passengerIds], brickIds: [...brickIds], durationSeconds, elapsedSeconds,
    deck: { minX, maxX, minZ, maxZ, y }, displacement,
    ...(via ? { via: via as WorldVoyage['via'] } : {}),
    ...(walking ? { walking } : {}),
    ...(typeof holdAreaId === 'string' && holdAreaId.trim() && holdAreaId.length <= 256 ? { holdAreaId } : {}),
    ...(routes ? { routes } : {}),
    ...(landing ? { landing } : {}),
  }
}

/** Relative course vectors and authored area IDs are unchanged by placement. */
export function remapVoyage(voyage: WorldVoyage, refs: ScenarioImportRefs, importedIds: Set<string>) {
  const { offset, entity, brick } = refs
  const { deck } = voyage
  const remapWalk = (walk: WorldVoyageWalk) => ({
    entityId: entity[walk.entityId],
    points: walk.points.map(p => ({ x: p.x + offset.x, y: p.y + offset.y, z: p.z + offset.z })),
  })
  return parseStoredVoyage({
    ...voyage,
    deck: {
      minX: deck.minX + offset.x, maxX: deck.maxX + offset.x,
      minZ: deck.minZ + offset.z, maxZ: deck.maxZ + offset.z, y: deck.y + offset.y,
    },
    passengerIds: voyage.passengerIds.map(id => entity[id]),
    brickIds: voyage.brickIds.map(id => brick[id]),
    routes: voyage.routes?.map(remapWalk),
    landing: voyage.landing?.map(remapWalk),
  }, importedIds)
}

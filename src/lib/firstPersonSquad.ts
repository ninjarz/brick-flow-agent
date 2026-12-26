import type { WorldEntity, WorldEntityCommand, WorldState } from '../types/world'
import { allied, type Diplomacy } from './worldCombatDiplomacy'
import { isWorldEntityDowned } from './worldScenarioExtensions'
import { canPlayerControlWorldEntity, canPlayerSquadCommandEntity, resolveWorldSettings } from './worldSettings'

type Point = { x: number; y: number; z: number }
export type SquadOrder = { kind: 'rally' } | { kind: 'attack'; targetEntityId: string; targetName: string }
  | ({ kind: 'move' } & Point)

export const hiddenActorIds = (world: WorldState) =>
  new Set(world.hiddenTargets.filter(t => t.kind === 'entity').map(t => t.id))

export const isActiveActor = (actor: WorldEntity, hidden: ReadonlySet<string>, now: number) =>
  actor.health > 0 && !hidden.has(actor.id) && !isWorldEntityDowned(actor, now)

export function nextSquadAlly(world: WorldState, id: string) {
  const leader = world.entities.find(unit => unit.id === id)
  const hidden = hiddenActorIds(world)
  if (!leader || !isActiveActor(leader, hidden, world.elapsedSeconds)) return
  const settings = resolveWorldSettings(world)
  const allies = world.entities.filter(unit => unit === leader ||
    (isActiveActor(unit, hidden, world.elapsedSeconds) &&
      (unit.factionId === leader.factionId || allied(world, leader, unit)) && canPlayerControlWorldEntity(unit, settings)))
  if (allies.length > 1) return allies[(allies.indexOf(leader) + 1) % allies.length]
}

export function squadPing(leader: WorldEntity, actors: readonly WorldEntity[], diplomacy: Diplomacy,
  hidden: ReadonlySet<string>, now: number, point: Point) {
  let nearest: WorldEntity | undefined
  let distance = 3
  for (const unit of actors) {
    if (unit.id === leader.id || !isActiveActor(unit, hidden, now) || allied(diplomacy, leader, unit)) continue
    const d = Math.hypot(unit.transform.x - point.x, unit.transform.z - point.z)
    if (d < distance) { nearest = unit; distance = d }
  }
  const order: SquadOrder = nearest
    ? { kind: 'attack', targetEntityId: nearest.id, targetName: nearest.name }
    : { kind: 'move', ...point }
  return { order, position: nearest?.transform ?? point }
}

export function issueSquadOrder(world: WorldState, id: string, order: SquadOrder) {
  const hidden = hiddenActorIds(world)
  const available = (unit: WorldEntity) => isActiveActor(unit, hidden, world.elapsedSeconds)
  const leader = world.entities.find(unit => unit.id === id)
  if (!leader || !available(leader)) return
  let command: WorldEntityCommand
  if (order.kind === 'rally') {
    command = { type: 'follow', target: { kind: 'entity', id } }
  } else if (order.kind === 'attack') {
    const target = world.entities.find(unit => unit.id === order.targetEntityId)
    if (!target || target === leader || !available(target) || allied(world, leader, target)) return
    command = { type: 'attack', target: { kind: 'entity', id: target.id } }
  } else if (order.kind === 'move') {
    const coords = [order.x, order.y ?? 0, order.z]
    if (!coords.every(Number.isFinite)) return
    command = { type: 'move', target: { kind: 'waypoint', id: 'point:' + coords.map(n => n.toFixed(2)).join(',') } }
  } else return
  const settings = resolveWorldSettings(world)
  let count = 0
  const entities = world.entities.map(unit => {
    if (!available(unit) || !canPlayerSquadCommandEntity(leader, unit, world, settings)) return unit
    if (Math.hypot(unit.transform.x - leader.transform.x, unit.transform.z - leader.transform.z) > 34) return unit
    count++
    return { ...unit, activeCommand: command, commandQueue: [], navigation: { status: 'idle' as const, path: [], pathIndex: 0 } }
  })
  if (count) return { world: { ...world, entities }, count }
}

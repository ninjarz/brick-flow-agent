import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import type { PlacedBrick } from '../types/bricks'
import type { WorldEntity, WorldState, WorldVoyageWalk } from '../types/world'
import { worldWalkingStepStuds } from './worldCoordinates'
import { getWorldEntityCollisionRadius } from './worldEntityCollision'
import { createWorldObstacleIndex, queryWorldObstacleBounds, type WorldObstacleIndex } from './worldObstacleIndex'

const obstacles = new WeakMap<PlacedBrick[], WorldObstacleIndex>()
const EPS = .001
const pace = 7.5
type Point = WorldVoyageWalk['points'][number]

/** Resolve the real floor underneath each footstep. A missing gangway,
 * a wall inserted by the editor or a still-closed gate stops the walk. */
function tryStep(index: WorldObstacleIndex, actor: WorldEntity, x: number, z: number, previousY: number) {
  const radius = getWorldEntityCollisionRadius(actor) - EPS
  const height = worldEntityDefinitionById.get(actor.definitionId)?.body.heightStuds ?? 4.8
  const bounds = { minX: x - radius, minZ: z - radius, maxX: x + radius, maxZ: z + radius }
  const nearby = queryWorldObstacleBounds(index, bounds).filter(b =>
    b.maxX > bounds.minX && b.minX < bounds.maxX && b.maxZ > bounds.minZ && b.minZ < bounds.maxZ)
  let y = 0
  for (const b of nearby) {
    if (b.maxY <= previousY + worldWalkingStepStuds + EPS) y = Math.max(y, b.maxY)
  }
  if (previousY - y > worldWalkingStepStuds + EPS ||
      nearby.some(b => b.maxY > y + EPS && b.minY < y + height - EPS)) return
  return { x, y, z }
}

function takeStep(index: WorldObstacleIndex, actor: WorldEntity, destination: Point, budget: number) {
  const { x, z } = actor.transform
  const dx = destination.x - x, dz = destination.z - z
  const distance = Math.hypot(dx, dz)
  const step = Math.min(budget, distance)
  let foot: Point = actor.transform
  const steps = Math.ceil(step / .25)
  for (let n = 1; n <= steps; n++) {
    const fraction = (n / steps) * (step / distance)
    const next = tryStep(index, actor, x + dx * fraction, z + dz * fraction, foot.y)
    if (!next) return
    foot = next
  }
  const reached = step >= distance - EPS
  if (reached && Math.abs(foot.y - destination.y) > worldWalkingStepStuds + EPS) return
  const heading = distance < EPS ? actor.transform.rotationRadians : Math.atan2(dx, dz)
  return { transform: { ...foot, rotationRadians: heading }, reached }
}

/** A late departure can find a sailor behind a pier rather than on the
 * mustering beach. Rejoin the first mark by a bounded local detour; each
 * edge still has to pass exactly the same collision check as the walk. */
function findApproach(index: WorldObstacleIndex, actor: WorldEntity, destination: Point) {
  const queue = [{ transform: actor.transform, parent: -1 }]
  const visited = new Set<string>()
  for (let i = 0; i < queue.length && i < 512; i++) {
    const from = queue[i].transform
    const probe = { ...actor, transform: from }
    if (Math.hypot(destination.x - from.x, destination.z - from.z) <= 1.5 &&
        takeStep(index, probe, destination, 1.5)?.reached) {
      const path: Point[] = []
      for (let j = i; j > 0; j = queue[j].parent) {
        const { x, y, z } = queue[j].transform
        path.push({ x, y, z })
      }
      return path.reverse()
    }
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = from.x + dx, z = from.z + dz
      const key = Math.round(x) + ':' + Math.round(z)
      if (visited.has(key)) continue
      const next = takeStep(index, probe, { x, z, y: from.y }, 1)
      if (!next) continue
      visited.add(key)
      queue.push({ transform: next.transform, parent: i })
    }
  }
  return []
}

/** Consume spatial checkpoints, not a countdown. Remaining points persist
 * with the voyage, so reload cannot rewind walking or advance a blocked leg. */
export function stepVoyageWalk(world: WorldState, bricks: PlacedBrick[], dt: number): WorldState {
  const { voyage } = world
  if (!voyage?.walking || !voyage.routes?.length || world.paused || dt <= 0) return world
  let index = obstacles.get(bricks)
  if (!index) {
    index = createWorldObstacleIndex(bricks)
    obstacles.set(bricks, index)
  }
  const actors = new Map(world.entities.map(actor => [actor.id, actor]))
  const routes: WorldVoyageWalk[] = []
  const leaders: WorldEntity[] = []
  for (const route of voyage.routes) {
    const actor = actors.get(route.entityId)
    if (!actor || actor.health <= 0 || (actor.combat.downedUntilSeconds ?? 0) > world.elapsedSeconds ||
      world.hiddenTargets.some(target => target.kind === 'entity' && target.id === route.entityId)) {
      routes.push(route)
      continue
    }
    if (!route.points.length) continue
    let points = route.points
    const budget = pace * Math.min(dt, .25)
    let step = takeStep(index, actor, points[0], budget)
    if (!step && voyage.walking === 'boarding' && actor.navigation.status !== 'blocked') {
      const detour = findApproach(index, actor, points[0])
      if (detour.length && detour.length + points.length <= 128) {
        points = [...detour, ...points]
        step = takeStep(index, actor, points[0], budget)
      }
    }
    // Yield to the preceding sailor on narrow gangways. A queue advances
    // only when its head moves, independent of frame rate and save points.
    const waiting = step && leaders.some(({ transform: p }) =>
      Math.hypot(p.x - step.transform.x, p.z - step.transform.z) < 1.48 &&
      Math.hypot(p.x - actor.transform.x, p.z - actor.transform.z) > Math.hypot(p.x - step.transform.x, p.z - step.transform.z))
    const remaining = step?.reached && !waiting ? points.slice(1) : points
    if (remaining.length) routes.push({ ...route, points: remaining })
    const moving = Boolean(step && !waiting && remaining.length)
    const transform = step && !waiting ? step.transform : actor.transform
    const next: WorldEntity = {
      ...actor, transform, activeCommand: undefined, commandQueue: [], physics: undefined,
      navigation: { status: !step ? 'blocked' : moving ? 'moving' : 'idle', path: [], pathIndex: 0 },
      behaviorState: !step ? 'blocked' : moving ? 'moving' : 'idle',
      ...(!remaining.length && { autonomy: { ...actor.autonomy, home: { x: transform.x, z: transform.z } } }),
    }
    if (remaining.length) leaders.push(next)
    actors.set(actor.id, next)
  }
  return {
    ...world,
    entities: world.entities.map(actor => actors.get(actor.id)!),
    voyage: { ...voyage, routes, walking: routes.length ? voyage.walking : undefined },
  }
}

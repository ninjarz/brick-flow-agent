import type { WorkspaceSnapshot } from './workspaceSession'
import { rebuildTargets } from './sceneArchitecture'
import { createSceneRouteValidator, type SceneCheckpoint } from './sceneArchitectureRoutes'
import { createWorldHiddenTargetIndex } from './worldVisibility'
import { canPlayerControlWorldEntity, resolveWorldSettings } from './worldSettings'

const routes = {
  odyssey: { target: rebuildTargets.odyssey, assetId: 'scenario-odyssey-nostos', actorId: 'od-odysseus' },
  'journey-west': { target: rebuildTargets['journey-west'], assetId: 'scenario-journey-west-flaming-mountain', actorId: 'xy-wukong' },
} as const

export type RenovationPlaytestRoute = {
  id: string
  assetId: string
  actorId: string
  checkpoints: readonly SceneCheckpoint[]
}

export const getRenovationPlaytestRoute = (routeId: string): RenovationPlaytestRoute | undefined => {
  for (const { target, actorId, assetId } of Object.values(routes)) {
    for (const route of [target.classic, target.expanded]) {
      if (route.id === routeId) return { id: route.id, assetId, actorId, checkpoints: route.checkpoints }
    }
  }
}

export const prepareRenovationPlaytestStart = (snapshot: WorkspaceSnapshot, route: RenovationPlaytestRoute, startAtRoute: boolean) => {
  const { world, plan } = snapshot
  if (world.scenarioAssetId !== route.assetId || world.planId !== plan.id || !world.paused) {
    return { ok: false, reason: 'stale' } as const
  }
  const hidden = createWorldHiddenTargetIndex(world.hiddenTargets, plan.structures ?? [])
  const actor = world.entities.find(entity => entity.id === route.actorId)
  if (!actor || hidden.hiddenEntityIds.has(actor.id) || !canPlayerControlWorldEntity(actor, resolveWorldSettings(world))) {
    return { ok: false, reason: 'actor' } as const
  }
  const report = createSceneRouteValidator(plan.bricks.filter(brick => !hidden.hiddenBrickIds.has(brick.id)))(route.checkpoints)
  if (!report.valid) return { ok: false, reason: 'route', failure: report.failure } as const
  if (!startAtRoute) return { ok: true, world } as const

  const [start, next] = report.checkpoints
  if (!start || !next) return { ok: false, reason: 'route' } as const
  // Only an explicit, disposable example run may start at an authored route
  // entrance. Do not move archived characters, open doors, or mark progress.
  const atEntrance = {
    ...actor,
    transform: {
      x: start.x, y: start.y, z: start.z,
      rotationRadians: Math.atan2(next.x - start.x, next.z - start.z),
    },
    commandQueue: [],
    activeCommand: undefined,
    areaIds: undefined, // initialise membership silently at the new run entrance
    navigation: { status: 'idle' as const, path: [], pathIndex: 0 },
    physics: undefined,
  }
  return { ok: true, world: {
    ...world, entities: world.entities.map(entity => entity.id === actor.id ? atEntrance : entity),
  } } as const
}

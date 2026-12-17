import { createDefaultWorldScenario, createDefaultWorldScenarios } from '../data/worldScenarios'
import type { Locale } from '../types/locale'
import type { createWorkspaceSession, WorkspaceHistory, WorkspaceSnapshot } from './workspaceSession'
import { startWorldScenario } from './worldScenarioImport'

type Session = ReturnType<typeof createWorkspaceSession>
export type SceneSnapshot = Pick<WorkspaceSnapshot, 'plan' | 'world'>
export type PlayOpening = WorkspaceSnapshot & { history: WorkspaceHistory }

// Snapshot only serializable scene data, never the undo/redo stacks or import metadata.
export const copySceneSnapshot = ({ plan, world }: SceneSnapshot): SceneSnapshot => ({
  plan: JSON.parse(JSON.stringify(plan)),
  world: JSON.parse(JSON.stringify(world)),
})

export const restorePlayOpening = (session: Session, opening: PlayOpening) => {
  const { plan, world } = copySceneSnapshot(opening)
  world.paused = true
  session.restoreEditingSnapshot({ plan, world, prompt: opening.prompt }, opening.history)
}

export const findResettableScenario = (locale: Locale, planId: string, title: string, assetId?: string) =>
  createDefaultWorldScenario(locale, assetId)
    ?? createDefaultWorldScenarios(locale).find(scenario => scenario.plan.id === planId || scenario.plan.title === title)

/** A running playtest owns its exact opening, even for an edited built-in scene.
 * Only legacy sessions without that opening may rebuild a scenario or fall back
 * to a captured plan. Never treat a file-derived scene as its catalog original. */
export const resetWorkspaceScene = (session: Session, {
  locale, opening, baseline,
}: { locale: Locale; opening?: PlayOpening; baseline: SceneSnapshot | null }) => {
  if (opening) {
    restorePlayOpening(session, opening)
    return { kind: 'play' } as const
  }

  const { plan, world } = session.getSnapshot()
  if (!world.scenarioSource) {
    const assetId = world.scenarioAssetId ?? world.scenarios[0]?.assetId
    const scenario = findResettableScenario(locale, plan.id, plan.title, assetId)
    const fresh = scenario && startWorldScenario(scenario)
    if (fresh) {
      const next = copySceneSnapshot(fresh)
      session.replace({ plan: fresh.plan, world: fresh.world, prompt: fresh.plan.prompt })
      return { kind: 'built-in', baseline: next } as const
    }
  }

  if (baseline?.plan.id === plan.id) {
    const restored = copySceneSnapshot(baseline)
    restored.world.paused = true
    restored.world.elapsedSeconds = 0
    restored.world.entities = restored.world.entities.map(entity => ({
      ...entity,
      combat: { ...entity.combat, totals: undefined },
    }))
    session.replace({ ...restored, prompt: restored.plan.prompt })
    return { kind: 'baseline' } as const
  }

  // With no matching snapshot, recover actors in place; do not replace the plan.
  session.setWorld(current => ({
    ...current,
    paused: true,
    elapsedSeconds: 0,
    pendingImpacts: [],
    entities: current.entities.map(entity => ({
      ...entity,
      health: entity.maxHealth,
      behaviorState: 'idle',
      activeCommand: undefined,
      commandQueue: [],
      speech: undefined,
      transform: { ...entity.transform, x: entity.autonomy.home.x, z: entity.autonomy.home.z },
      navigation: { status: 'idle', path: [], pathIndex: 0 },
      combat: { cooldownRemainingSeconds: 0 },
    })),
  }))
  return { kind: 'home' } as const
}

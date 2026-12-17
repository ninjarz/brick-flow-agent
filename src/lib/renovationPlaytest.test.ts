import { describe, expect, it } from 'vitest'
import { compileSceneArchitecture, rebuildTargets } from './sceneArchitecture'
import { parseImportedProject } from './planFileIO'
import { prepareSceneRenovation } from './sceneRenovation'
import { getRenovationPlaytestRoute, prepareRenovationPlaytestStart } from './renovationPlaytest'
import { createWorkspaceSession } from './workspaceSession'
import { applyScenarioSimulationPass } from './worldScenarioSimulation'
import { advanceWorldScenarios } from './worldScenarioRuntime'
import type { WorldClue, WorldEvent } from '../types/world'

describe('renovation playtest', () => {
  it.each(['odyssey', 'journey-west'] as const)('walks only from the authored %s route entrance in a disposable run', scene => {
    const entry = compileSceneArchitecture({
      scene, edition: 'expanded', additions: [],
      rebuild: { target: rebuildTargets[scene].target, variant: 'classic' },
    })
    const imported = parseImportedProject(entry.scene)!
    const { plan, world } = imported
    expect(world).toBeDefined()
    const initial = { plan, world: world!, prompt: plan.prompt }
    const session = createWorkspaceSession(initial)
    const applied = prepareSceneRenovation(initial)
    session.setPlan(applied.plan)
    const editing = session.getSnapshot()
    const beforeHistory = session.getHistory()
    const route = getRenovationPlaytestRoute(applied.report.after.routeId)!
    expect(route.id).toBe(rebuildTargets[scene].expanded.id)
    const launch = prepareRenovationPlaytestStart(editing, route, true)
    expect(launch.ok).toBe(true)
    if (!launch.ok) throw new Error(launch.reason)
    const entrance = route.checkpoints[0]
    const before = editing.world.entities.find(entity => entity.id === route.actorId)!
    const actor = launch.world.entities.find(entity => entity.id === route.actorId)!
    expect(actor.transform).toMatchObject({ x: entrance.x, y: entrance.y, z: entrance.z })
    expect(launch.world).toMatchObject({ narrative: editing.world.narrative, hiddenTargets: editing.world.hiddenTargets })
    expect(editing.world.entities.find(e => e.id === route.actorId)).toBe(before)
    for (const entity of editing.world.entities.filter(entity => entity.id !== route.actorId)) {
      expect(launch.world.entities.find(e => e.id === entity.id)).toBe(entity)
    }
    expect(prepareRenovationPlaytestStart(editing, route, false)).toEqual({ ok: true, world: editing.world })

    session.beginPlaytest({ ...launch.world, paused: false })
    session.setWorld(current => ({ ...current, elapsedSeconds: 12 }))
    expect(session.getPersistentSnapshot()).toBe(editing)
    session.restorePlaytest()
    expect(session.getSnapshot()).toBe(editing)
    expect(session.getHistory()).toBe(beforeHistory)
    session.undo()
    expect(session.getSnapshot().plan).toBe(plan)
    session.redo()
    expect(session.getSnapshot().plan).toBe(applied.plan)
  })

  it('preserves the Moyun area trigger and its story prerequisite after renovation', () => {
    const imported = parseImportedProject(compileSceneArchitecture({
      scene: 'journey-west', edition: 'expanded', additions: [],
      rebuild: { target: rebuildTargets['journey-west'].target, variant: 'classic' },
    }).scene)!
    const source = { plan: imported.plan, world: imported.world!, prompt: imported.plan.prompt }
    const { plan, report } = prepareSceneRenovation(source)
    const route = getRenovationPlaytestRoute(report.after.routeId)!
    const start = prepareRenovationPlaytestStart({ ...source, plan }, route, true)
    expect(start.ok).toBe(true)
    if (!start.ok) throw new Error(start.reason)
    const active = advanceWorldScenarios({ ...start.world, paused: false }, { plan })
    const actorBefore = active.entities.find(entity => entity.id === route.actorId)!
    const audience = route.checkpoints.find(point => point.id === 'audience')!
    const initialized: typeof active.entities = [{ ...actorBefore, areaIds: undefined }]
    applyScenarioSimulationPass([], initialized, [], 1, active.scenarios, plan)
    expect(initialized[0].areaIds).not.toContain('xy-area-moyun')
    const atGoal = [{
      ...initialized[0],
      transform: { ...actorBefore.transform, x: audience.x, y: audience.y!, z: audience.z },
    }]
    const events: WorldEvent[] = []
    applyScenarioSimulationPass(initialized, atGoal, events, 2, active.scenarios, plan)
    const [actorAtGoal] = atGoal
    expect(events.some(event => event.type === 'area-enter' && event.actorId === route.actorId && event.targetId === 'xy-area-moyun')).toBe(true)
    const entered = { ...active, entities: active.entities.map(entity => entity.id === route.actorId ? actorAtGoal : entity), events, elapsedSeconds: 2 }
    const clue: WorldClue = { id: 'xy-clue-seek-bull', holderId: 'xy-tang', kind: 'fact', text: '摩云洞', confidence: 1, tags: [], learnedAtSeconds: 1 }
    const runCount = (clues: WorldClue[]) => advanceWorldScenarios({
      ...entered,
      narrative: { ...entered.narrative, cluesByEntityId: { ...entered.narrative.cluesByEntityId, 'xy-tang': clues } },
    }, { plan }).scenarios.find(scenario => scenario.id === 'xy-side-bull-king')?.graphState?.nodeRunCounts['xy-s5-1'] ?? 0
    expect(runCount([])).toBe(0)
    expect(runCount([clue])).toBe(1)
  })

  it('does not launch a route in an unrelated or running project', () => {
    const imported = parseImportedProject(compileSceneArchitecture({ scene: 'odyssey', edition: 'expanded', additions: [] }).scene)!
    const { plan, world } = imported
    const route = getRenovationPlaytestRoute('moyun-audience')!
    expect(prepareRenovationPlaytestStart({ plan, world: world!, prompt: plan.prompt }, route, true))
      .toEqual({ ok: false, reason: 'stale' })
    expect(getRenovationPlaytestRoute('untrusted')).toBeUndefined()
  })

  it('keeps the route unavailable when the story hides its protagonist', () => {
    const imported = parseImportedProject(compileSceneArchitecture({ scene: 'odyssey', edition: 'expanded', additions: [] }).scene)!
    const route = getRenovationPlaytestRoute('troy-slipway')!
    const world = { ...imported.world!, hiddenTargets: [
      ...imported.world!.hiddenTargets, { kind: 'entity' as const, id: route.actorId },
    ] }
    expect(prepareRenovationPlaytestStart({ plan: imported.plan, world, prompt: '' }, route, true))
      .toEqual({ ok: false, reason: 'actor' })
  })
})

import { describe, expect, it } from 'vitest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { createEmptyWorldState, createWorldEntity } from './worldEntity'
import { makeBrick } from './planUtils'
import { createWorkspaceSession, type WorkspaceSnapshot } from './workspaceSession'
import { copySceneSnapshot, resetWorkspaceScene } from './workspaceSceneReset'

const scene = (): WorkspaceSnapshot => {
  const actor = createWorldEntity(worldEntityDefinitionById.get('knight')!, {
    id: 'walker', name: '旅人', transform: { x: 2, z: 3 },
  })
  actor.combat.totals = { damage: 12, healing: 0, defeats: 1 }
  return {
    plan: {
      id: 'edited', title: '林中小径', prompt: 'plan prompt', source: 'template-local',
      bricks: [makeBrick('brick-2x2', 'gray', 6, 0, 0)], steps: [],
    },
    world: {
      ...createEmptyWorldState('edited'), elapsedSeconds: 6, entities: [actor],
      scenarioAssetId: 'scenario-border-tavern',
    },
    prompt: 'editor prompt',
  }
}

describe('workspace scene reset priority', () => {
  it('restores the exact opening before any rebuild, keeping both undo branches and the outer checkpoint', () => {
    const session = createWorkspaceSession(scene())
    session.setPlan(plan => ({ ...plan, title: 'opening' }))
    session.setPlan(plan => ({ ...plan, title: 'future' }))
    session.undo()
    const editor = session.getSnapshot()
    const opening = { ...editor, history: session.getHistory() }
    session.beginPlaytest(editor.world)
    session.applyBattleDamage(plan => ({ ...plan, bricks: [] }))
    session.setWorld(world => ({ ...world, elapsedSeconds: 50, entities: [] }))

    const result = resetWorkspaceScene(session, { locale: 'zh-CN', opening, baseline: scene() })
    expect(result.kind).toBe('play')
    const reset = session.getSnapshot()
    expect(reset).toEqual({ ...editor, world: { ...editor.world, paused: true } })
    expect(reset.plan.bricks[0]).not.toBe(editor.plan.bricks[0])
    expect(reset.world.entities[0]).not.toBe(editor.world.entities[0])
    expect(session.getHistory()).toBe(opening.history)
    expect(session.getPersistentSnapshot()).toBe(editor)
    expect(editor.world.paused).toBe(false)
    session.restorePlaytest()
    expect(session.getSnapshot()).toBe(editor)
    expect(session.redo()).toBe(true)
    expect(session.getSnapshot().plan.title).toBe('future')
    session.undo()
    session.undo()
    expect(session.getSnapshot().plan.title).toBe('林中小径')
  })

  it('rebuilds a known built-in before using a partial baseline and refreshes the independent snapshot', () => {
    const session = createWorkspaceSession(scene())
    const result = resetWorkspaceScene(session, { locale: 'zh-CN', baseline: scene() })
    expect(result.kind).toBe('built-in')
    if (result.kind !== 'built-in') throw Error('expected a new baseline')
    const reset = session.getSnapshot()
    expect(reset.plan.title).toBe('灰鸦边境酒馆')
    expect(reset.plan.id).toBe(reset.world.planId)
    expect(reset.plan.bricks.length).toBeGreaterThan(1)
    expect(result.baseline.plan.id).toBe(reset.plan.id)
    expect(result.baseline.plan.bricks[0]).not.toBe(reset.plan.bricks[0])
    expect(result.baseline.world.entities[0]).not.toBe(reset.world.entities[0])
  })

  it('keeps an imported scene even with a matching asset ID, clearing elapsed time and totals only on the copy', () => {
    const imported = scene()
    imported.world.scenarioSource = 'file'
    const baseline = copySceneSnapshot(imported)
    const session = createWorkspaceSession(imported)
    session.applyBattleDamage(plan => ({ ...plan, bricks: [] }))
    const result = resetWorkspaceScene(session, { locale: 'zh-CN', baseline })
    expect(result.kind).toBe('baseline')
    const reset = session.getSnapshot()
    expect(reset.plan).toEqual(imported.plan)
    expect(reset.prompt).toBe(imported.plan.prompt)
    expect(reset.world).toMatchObject({ elapsedSeconds: 0, paused: true, scenarioSource: 'file' })
    expect(reset.world.entities[0].combat.totals).toBeUndefined()
    expect(baseline.world.entities[0].combat.totals?.damage).toBe(12)
    expect(baseline.world.elapsedSeconds).toBe(6)
  })

  it('ignores a stale plan snapshot and returns actors home without replacing the current work', () => {
    const current = scene()
    current.world.scenarioSource = 'file'
    const actor = current.world.entities[0]
    actor.health = 0
    actor.transform.x = 9
    actor.activeCommand = { type: 'wander' }
    actor.commandQueue = [{ type: 'stop' }]
    const session = createWorkspaceSession(current)
    const stale = scene()
    stale.plan.id = stale.world.planId = 'previous'
    const result = resetWorkspaceScene(session, { locale: 'zh-CN', baseline: stale })
    expect(result.kind).toBe('home')
    const reset = session.getSnapshot()
    expect(reset.plan).toBe(current.plan)
    expect(reset.prompt).toBe(current.prompt)
    expect(reset.world).toMatchObject({ elapsedSeconds: 0, paused: true, pendingImpacts: [] })
    expect(reset.world.entities[0]).toMatchObject({
      transform: actor.autonomy.home, health: actor.maxHealth, behaviorState: 'idle',
      commandQueue: [], activeCommand: undefined, navigation: { status: 'idle' },
    })
    expect(session.undo()).toBe(false)
  })
})

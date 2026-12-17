import { describe, expect, it, vi } from 'vitest'
import { createRenovationExample, localRenovationScene, previewEditorRenovation } from './editorSceneRenovation'
import { normalizeProjectSnapshot } from './projectSnapshot'
import { createWorkspaceSession } from './workspaceSession'

// Real geometry is exercised through the browser worker. Avoid loading a
// second complete LDraw cache when running the full unit suite in CI.
vi.mock('./editorAnalysisClient', () => ({ getEditorValidation: vi.fn(async () => []) }))

describe('renovation examples through the compiler, project and session boundaries', () => {
  for (const scene of ['odyssey', 'journey-west'] as const) {
    it(`keeps ${scene} isolated and promotes just the landmark in one undo step`, async () => {
      const signal = new AbortController().signal
      const sample = await createRenovationExample(scene, signal)
      const session = createWorkspaceSession(normalizeProjectSnapshot(structuredClone(sample)))
      const before = session.getSnapshot()
      expect(localRenovationScene(session)).toBe(scene)
      expect(before.world.scenarioSource).toBe('renovation-example')
      expect(before.world.planId).toBe(sample.plan.id)
      const history = session.getHistory()
      let current = true
      const preview = await previewEditorRenovation(session, signal, () => current)
      const { report } = preview
      expect(report.edition).toBe('expanded')
      expect(report.before.variant).toBe('classic')
      expect(report.after.variant).toBe('expanded')
      expect(report.after.checkpoints.length).toBeGreaterThan(report.before.checkpoints.length)
      expect(session.getSnapshot()).toBe(before)
      expect(session.getHistory()).toBe(history)
      current = false
      expect(preview.apply).toThrow('stale')
      expect(session.getHistory()).toBe(history)
      current = true
      preview.apply()
      const after = session.getSnapshot()
      expect(after.world).toBe(before.world)
      expect(after.prompt).toBe(before.prompt)
      expect(after.plan.id).toBe(before.plan.id)
      const outside = new Set(after.plan.bricks)
      const replaced = new Set(before.plan.structures!.find(s => s.id === report.target)!.brickIds)
      const retainedCount = before.plan.bricks.filter(b => !replaced.has(b.id) && outside.has(b)).length
      expect(retainedCount).toBe(before.plan.bricks.length - replaced.size - report.before.exteriorBrickCount)
      expect(session.getHistory().past).toHaveLength(1)
      session.undo()
      expect(session.getSnapshot().plan).toBe(before.plan)
      expect(session.getHistory().past).toHaveLength(0)
      session.redo()
      expect(session.getSnapshot().plan).toBe(after.plan)
      expect(session.getSnapshot().world).toBe(before.world)
    }, 30_000)
  }
})

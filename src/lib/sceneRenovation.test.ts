import { describe, expect, it } from 'vitest'
import { brickById } from '../data/basicBricks'
import { parseImportedProject } from './planFileIO'
import { prepareAnalysisGeometry } from './prepareAnalysisGeometry'
import { compileSceneArchitecture } from './sceneArchitecture'
import { isSceneProject, sceneProjectFormat } from './sceneProject'
import { prepareSceneRenovation, previewSceneRenovation } from './sceneRenovation'
import { createWorkspaceSession } from './workspaceSession'

// Mirror the two JSON import paths and the normalization at the editor boundary.
function open(spec: unknown, compact = false) {
  const json = JSON.parse(JSON.stringify(compact ? { format: sceneProjectFormat, spec } : compileSceneArchitecture(spec).scene))
  const { plan, world } = parseImportedProject(isSceneProject(json) ? compileSceneArchitecture(json.spec).scene : json)!
  const initial = { plan, world: world!, prompt: 'workspace prompt' }
  const session = createWorkspaceSession(initial)
  session.replace(initial)
  return session
}

const landmarks = [
  {
    scene: 'odyssey', target: 'struct-troy-shore', shared: 'step-od-sea',
    classic: { brickCount: 161, roofBrickCount: 0, exteriorBrickCount: 2, routeId: 'troy-muster' },
    expanded: { brickCount: 503, roofBrickCount: 74, exteriorBrickCount: 2, routeId: 'troy-slipway' },
    addition: { id: 'port-1', intent: 'gate', scale: 'compact', palette: 'jade', x: -78, z: -18, rotation: 1 },
    added: 503, removed: 161, moved: 2,
  },
  {
    scene: 'journey-west', target: 'struct-moyun-cave', shared: 'step-xy-roads',
    classic: { brickCount: 132, roofBrickCount: 0, exteriorBrickCount: 0, routeId: 'moyun-porch' },
    expanded: { brickCount: 256, roofBrickCount: 83, exteriorBrickCount: 104, routeId: 'moyun-audience' },
    addition: { id: 'tea-semantic-gate', intent: 'pavilion', scale: 'compact', palette: 'jade', x: -64, z: -48, rotation: 2 },
    added: 354, removed: 126, moved: 6,
  },
] as const

describe('local scene renovation', () => {
  for (const landmark of landmarks) for (const edition of ['classic', 'expanded'] as const) {
    const { scene, target, shared, addition } = landmark
    const variant = edition === 'classic' ? 'expanded' : 'classic'
    it(`proves both directions of ${scene}/${edition} without replacing its story, prompt or additions`, () => {
      const spec = { scene, edition, additions: [addition] }
      const session = open(spec, edition === 'classic')
      const before = session.getSnapshot()
      const { plan, report, beforeProject, afterProject } = prepareSceneRenovation(before)
      expect(session.getSnapshot()).toBe(before)
      expect(beforeProject).toEqual({ format: sceneProjectFormat, spec })
      expect(afterProject).toEqual({ format: sceneProjectFormat, spec: { ...spec, rebuild: { target, variant } } })
      expect(report).toMatchObject({
        scene, edition, target, exteriorStepId: shared,
        before: { variant: edition, ...landmark[edition], routeChecked: true, totalBrickCount: before.plan.bricks.length },
        after: { variant, ...landmark[variant], routeChecked: true, totalBrickCount: plan.bricks.length },
        added: edition === 'classic' ? landmark.added : landmark.removed,
        removed: edition === 'classic' ? landmark.removed : landmark.added,
        moved: landmark.moved,
      })
      expect(report.anchorCount).toBeGreaterThan(0)
      expect(report.routeCount).toBe(report.after.routeIds.length)
      for (const side of [report.before, report.after]) expect(side.routeIds).toContain(side.routeId)
      expect(Boolean(report.classicCampaignWarning)).toBe(edition === 'classic')
      expect(plan.id).toBe(before.plan.id)
      expect(plan.prompt).toBe(before.plan.prompt)
      expect(plan.bricks.length - before.plan.bricks.length).toBe(report.added - report.removed)
      const kept = new Set(plan.bricks)
      const extra = before.plan.structures!.find(s => s.id === 'scene-add-' + addition.id)!
      expect(plan.structures).toContain(extra)
      const outside = new Set(extra.brickIds)
      if (scene === 'odyssey') { outside.add('od-sea-11'); outside.add('od-sea-12') }
      expect(before.plan.bricks.filter(b => outside.has(b.id)).every(b => kept.has(b))).toBe(true)
      for (const step of before.plan.steps) {
        if (step.id !== shared && step.id !== 'step-' + target) expect(plan.steps).toContain(step)
      }
      const imported = open(afterProject.spec, true).getSnapshot().plan
      expect(plan).toEqual({ ...imported, prompt: before.plan.prompt, title: before.plan.title })
      session.setPlan(plan)
      const now = session.getSnapshot()
      expect(now.world).toBe(before.world)
      const restored = prepareSceneRenovation(now)
      expect(restored.afterProject).toEqual(beforeProject)
      expect(restored.plan).toEqual(before.plan)
    }, 30_000)
  }

  it('keeps Circe at her exact authored classic floor across asynchronous geometry loading, not a nearby point', async () => {
    const state = open({ scene: 'odyssey', edition: 'classic' }, true).getSnapshot()
    const parts = [...new Set(state.plan.bricks.map(b => b.brickId))].map(id => brickById.get(id)!)
    await prepareAnalysisGeometry(parts, [])
    const withCirce = (y: number, x = 50) => ({
      ...state, world: { ...state.world, entities: state.world.entities.map(actor => actor.id === 'od-circe'
        ? { ...actor, transform: { ...actor.transform, y, x } } : actor) },
    })
    for (const y of [.4, .6]) {
      const candidate = withCirce(y)
      expect(prepareSceneRenovation(candidate).report.after.routeChecked).toBe(true)
      expect(candidate.world.entities.find(actor => actor.id === 'od-circe')!.transform.y).toBe(y)
    }
    for (const candidate of [withCirce(.5), withCirce(.4, 50.001)]) {
      expect(() => prepareSceneRenovation(candidate)).toThrow(/Story, cast/)
    }
  }, 20_000)

  it('rejects shifted, remapped, edited or already running imports even when IDs or titles still match', () => {
    const { plan, world } = open({ scene: 'odyssey', edition: 'classic' }).getSnapshot()
    const altered = (index: number) => ({
      ...plan, bricks: plan.bricks.map((b, i) => i === index ? { ...b, pose: { ...b.pose, xStud: b.pose.xStud + 1 } } : b),
    })
    for (const edited of [altered(0), altered(plan.bricks.length - 1), {
      ...plan, structures: plan.structures!.map(s => ({ ...s, id: 'remapped-' + s.id })),
    }]) expect(() => prepareSceneRenovation({ plan: edited, world })).toThrow(/geometry|remapped/)
    for (const patch of [
      { scenarioSource: undefined }, { elapsedSeconds: 1 }, { paused: false }, { planId: 'unrelated' },
      { scenarios: world.scenarios.slice(1) }, { hiddenTargets: [] },
      { hiddenTargets: [...world.hiddenTargets, { kind: 'brick' as const, id: 'od-troy-1' }] },
    ]) expect(() => prepareSceneRenovation({ plan, world: { ...world, ...patch } })).toThrow()
  }, 20_000)

  it('does not restore the slipway on top of a later addition', () => {
    const session = open({
      scene: 'odyssey', rebuild: { target: 'struct-troy-shore', variant: 'classic' },
      additions: [{ id: 'tea', intent: 'pavilion', scale: 'compact', x: -47, z: -23, rotation: 1 }],
    })
    const source = session.getSnapshot()
    expect(() => prepareSceneRenovation(source)).toThrow(/existing additions/)
    expect(session.getSnapshot()).toBe(source)
  }, 10_000)

  it('accepts one change only, never a no-op, cross-edition edit, foreign target or changed addition', () => {
    const before = { scene: 'odyssey' }, rebuild = { target: 'struct-troy-shore', variant: 'classic' }
    const after = { ...before, rebuild }
    for (const request of [
      null, {}, { before, after, submit: true }, { before, after: before }, { before: after, after },
      { before: { ...before, edition: 'classic' }, after }, { before: { scene: 'journey-west' }, after },
      { before, after: { ...after, additions: [landmarks[0].addition] } },
      { before, after: { ...before, rebuild: { ...rebuild, target: 'struct-axe-line' } } },
      { before, after: { ...before, rebuild: { ...rebuild, target: 'struct-moyun-cave' } } },
    ]) expect(() => previewSceneRenovation(request)).toThrow()
  })
})

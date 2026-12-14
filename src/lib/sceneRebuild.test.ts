import { describe, expect, it } from 'vitest'
import { brickById } from '../data/basicBricks'
import { createJourneyWestScenario, JOURNEY_WEST_ENTITY_IDS as J } from '../data/worldScenarioJourneyWest'
import { createOdysseyScenario, ODYSSEY_ENTITY_IDS as O } from '../data/worldScenarioOdyssey'
import type { BuildPlan } from '../types/bricks'
import type { WorldState } from '../types/world'
import { parseImportedProject } from './planFileIO'
import { getBlockingBuildPlanIssues, getBrickBounds, validateBuildPlan, validateBuildPlanBasics } from './planUtils'
import { prepareAnalysisGeometry } from './prepareAnalysisGeometry'
import { compileSceneArchitecture, inspectSceneArchitecture, parseSceneArchitectureSpec } from './sceneArchitecture'
import { isSceneProject, sceneProjectFormat } from './sceneProject'
import { suggestSceneSites } from './sceneSites'
import { issueWorldEntityCommand } from './worldEntity'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from './worldScenarioRuntime'
import { advanceWorldSimulationSteps } from './worldSimulationRuntime'
import { getWorldStoryActions } from './worldStoryActions'

const regions = [
  {
    scene: 'odyssey', target: 'struct-troy-shore', factory: createOdysseyScenario,
    classic: 'troy-muster', expanded: 'troy-slipway', exterior: (id: string) => ['od-sea-9', 'od-sea-10'].includes(id),
  },
  {
    scene: 'journey-west', target: 'struct-moyun-cave', factory: createJourneyWestScenario,
    classic: 'moyun-porch', expanded: 'moyun-audience', exterior: (id: string) => id.startsWith('xy-cloud-path-'),
  },
] as const

// Split at exact component boundaries, not spatial windows: the other harbor
// marker pair, cave trigger, unrelated road details and all mechanisms stay put.
function split(plan: BuildPlan, { target, exterior }: typeof regions[number]) {
  const structure = plan.structures!.find(s => s.id === target)!
  const step = plan.steps.find(s => s.id === `step-${target}`)!
  const ids = new Set(structure.brickIds)
  const belongs = (id: string) => ids.has(id) || exterior(id)
  return {
    local: {
      structure, step, bricks: plan.bricks.filter(b => belongs(b.id)),
      exteriorSteps: plan.steps.map(s => ({ id: s.id, ids: s.brickIds.filter(exterior) })).filter(s => s.ids.length),
    },
    rest: {
      structures: plan.structures!.filter(s => s.id !== target), bricks: plan.bricks.filter(b => !belongs(b.id)),
      steps: plan.steps.filter(s => s.id !== step.id).map(s => ({ ...s, brickIds: s.brickIds.filter(id => !exterior(id)) })),
    },
  }
}

async function checkMap(plan: BuildPlan) {
  const parts = [...new Set(plan.bricks.map(b => b.brickId))].map(id => brickById.get(id)!)
  await prepareAnalysisGeometry(parts, [])
  expect(validateBuildPlanBasics(plan)).toEqual([])
  expect(getBlockingBuildPlanIssues(validateBuildPlan(plan))).toEqual([])
  // Same tolerances for studs and mould faces as the two authored map suites.
  const boxes = plan.bricks.map(b => ({ id: b.id, ...getBrickBounds(b)! })).sort((a, b) => a.minX - b.minX)
  for (const [i, a] of boxes.entries()) {
    for (let j = i + 1; j < boxes.length && boxes[j].minX < a.maxX - 1e-3; j++) {
      const b = boxes[j]
      if (Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ) <= 1e-3) continue
      if (Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY) > 0.22) throw new Error(`Overlap: ${a.id}, ${b.id}`)
    }
  }
}

function replayTrigger({ scene, report }: ReturnType<typeof compileSceneArchitecture>) {
  const { plan, world } = parseImportedProject(JSON.parse(JSON.stringify(scene)))!
  const options = { plan, enableAi: false }
  const engine = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false, suspendAutomaticControllers: true }
  let state: WorldState = { ...world!, paused: false }
  const until = (ready: () => boolean) => {
    for (let tick = 0; !ready() && tick < 120; tick++) state = advanceWorldSimulationSteps(state, plan, 1, engine)
    expect(ready()).toBe(true)
  }
  const act = (label: string) => {
    const action = getWorldStoryActions(state, plan.structures).find(a => a.label === label)!
    const issued = issueWorldEntityCommand(state, action.actorId, action.command,
      target => target.kind === 'structure' || target.kind === 'entity', 'replace')
    expect(issued.ok).toBe(true)
    state = advanceWorldScenarios(issued.world, options)
  }
  if (report.scene === 'odyssey') {
    state = advanceWorldScenarios(state, options)
    const hero = () => state.entities.find(e => e.id === O.odysseus)!
    const { x, y, z } = report.routes.find(r => r.id === report.rebuild!.routeId)!.checkpoints.at(-1)!
    const detour = issueWorldEntityCommand(state, O.odysseus, {
      type: 'move', target: { kind: 'waypoint', id: `point:${x},${y},${z}` },
    }, target => target.kind === 'waypoint', 'replace')
    expect(detour.ok).toBe(true)
    state = detour.world
    until(() => !hero().activeCommand && !hero().commandQueue.length)
    expect(Math.hypot(hero().transform.x - x, hero().transform.z - z)).toBeLessThan(0.36)
    expect(hero().transform.y).toBeCloseTo(y)
    act('特洛伊整军出航')
    until(() => state.events.some(e => e.type === 'interaction' && e.actorId === O.odysseus && e.targetId === O.eurylochus))
    expect(state.narrative.cluesByEntityId[O.odysseus].some(c => c.id === 'od-clue-maron-wine')).toBe(true)
    return
  }

  // Resume S5 with the prerequisite clue, not a fabricated entry event.
  const side = state.scenarios.find(s => s.id === 'xy-side-bull-king')!
  state = advanceWorldScenarios({
    ...state, scenarios: [{ ...state.scenarios[0], enabled: false }, side],
    entities: state.entities.filter(e => [J.tang, J.wukong, J.bullKing, J.yumian].some(id => id === e.id))
      .map(e => e.id === J.wukong ? { ...e, transform: { ...e.transform, x: 20, y: 0.4, z: 0 } } : e),
    narrative: { ...state.narrative, cluesByEntityId: { [J.tang]: [{
      id: 'xy-clue-seek-bull', holderId: J.tang, text: '寻牛王', kind: 'fact', confidence: 1, tags: [], learnedAtSeconds: 0,
    }] } },
  }, options)
  act('访摩云洞')
  until(() => !state.hiddenTargets.some(t => t.id === J.bullKing))
  const at = (id: string) => state.scenarios[1].graphState!.tokens.some(token => token.nodeId === id)
  expect(at('xy-s5-1-say')).toBe(true)
  for (let i = 0; i < 20 && !at('xy-s5-2'); i++) {
    state = advanceWorldScenarioDialogue(state, side.id, options)
    state = advanceWorldSimulationSteps({ ...state, paused: false }, plan, 1, engine)
  }
  act('向玉面公主强索芭蕉扇')
  until(() => at('xy-s5-2-press-say'))
  expect(state.entities.find(e => e.id === J.wukong)!.transform.z).toBeLessThan(-10)
}

describe('independent authored rebuilds', () => {
  for (const region of regions) for (const edition of ['expanded', 'classic'] as const) {
    const { scene, target, factory } = region
    const variant = edition === 'classic' ? 'expanded' : 'classic'
    const spec = { scene, edition, rebuild: { target, variant } }
    it(`${edition} ${scene} changes only ${target} and its exterior and keeps the original trigger playable`, async () => {
      const original = compileSceneArchitecture({ scene, edition })
      expect(original.spec).toEqual({ scene, edition, additions: [] })
      const mixed = compileSceneArchitecture(spec)
      const { plan, world, scenario, additionalScenarios } = mixed.scene
      expect({ ...world, id: '' }).toEqual({ ...original.scene.world, id: '' })
      expect(scenario).toEqual(original.scene.scenario)
      expect(additionalScenarios).toEqual(original.scene.additionalScenarios)
      const { local, rest } = split(plan, region)
      expect(local).toEqual(split(factory('zh-CN', variant).plan, region).local)
      expect(rest).toEqual(split(original.scene.plan, region).rest)
      expect(plan.prompt).toContain(local.structure.description)
      const en = factory('en-US', edition, variant).plan
      expect(en.prompt).toContain(split(factory('en-US', variant).plan, region).local.structure.description)
      expect(mixed.report.rebuild).toMatchObject({
        target, campaignEdition: edition, variant, routeId: region[variant], undo: expect.stringContaining('Remove rebuild'),
      })
      expect(Boolean(mixed.report.classicCampaignWarning)).toBe(edition === 'classic')
      expect(mixed.report.routes.find(r => r.id === region[variant])?.passes).toBe(true)
      expect(mixed.report.routes.filter(r => r.id !== region[variant]))
        .toEqual(original.report.routes.filter(r => r.id !== region[edition]))
      const json = JSON.parse(JSON.stringify({ format: sceneProjectFormat, spec: mixed.spec }))
      expect(isSceneProject(json)).toBe(true)
      expect(compileSceneArchitecture(json.spec).scene.plan).toEqual(plan)
      await checkMap(plan)
      replayTrigger(mixed)
    }, 30_000)
  }

  it('advertises the only allowed target, rejects hidden or foreign targets and explains how to revert', () => {
    const scene = 'odyssey', target = 'struct-troy-shore'
    expect(inspectSceneArchitecture({ scene }).rebuildTargets).toMatchObject([{
      target, exteriorStepId: 'step-od-sea', variants: [{ variant: 'classic' }, { variant: 'expanded' }],
    }])
    for (const wrong of ['struct-moyun-cave', 'struct-axe-line', 'struct-cyclops-boulder', '__proto__']) {
      expect(() => parseSceneArchitectureSpec({ scene, rebuild: { target: wrong, variant: 'classic' } })).toThrow(/Only/)
    }
    for (const rebuild of [null, [], { target }, { target, variant: 'custom' }, { target, variant: 'classic', bricks: [] }]) {
      expect(() => parseSceneArchitectureSpec({ scene, rebuild })).toThrow()
    }
    expect(() => parseSceneArchitectureSpec({ scene, rebuild: { target, variant: 'expanded' } })).toThrow(/Remove rebuild/)
  })

  it('keeps a local swap through site suggestions and rejects a later conflict when restoring the ship', () => {
    const scene = 'odyssey', rebuild = { target: 'struct-troy-shore', variant: 'classic' }
    const { suggestions } = suggestSceneSites({ scene, rebuild, near: 'beached-hull', building: { intent: 'pavilion', scale: 'compact' } })
    expect(suggestions.length).toBeGreaterThan(0)
    expect(suggestions.every(s => s.spec.rebuild?.variant === 'classic')).toBe(true)
    expect(compileSceneArchitecture(suggestions[0].spec).report.rebuild).toMatchObject(rebuild)
    const additions = [{ id: 'tea', intent: 'pavilion', scale: 'compact', x: -47, z: -23, rotation: 1 }]
    expect(compileSceneArchitecture({ scene, rebuild, additions }).spec.additions).toHaveLength(1)
    expect(() => compileSceneArchitecture({ scene, additions })).toThrow(/occupies existing space/)
  }, 15_000)
})

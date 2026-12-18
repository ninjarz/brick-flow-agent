import { expect, it } from 'vitest'
import { issueWorldEntityCommand, joinWorldParty } from '../lib/worldEntity'
import { graphHasDialogueToken } from '../lib/worldScenarioGraph'
import { startGraphAtNode } from '../lib/worldScenarioGraphAuthoring'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getWorldStoryActions } from '../lib/worldStoryActions'
import type { WorldEntityCommand } from '../types/world'
import { ARTHUR_ENTITY_IDS as E, createArthurScenario } from './worldScenarioArthur'

const checkpoint = (node: string, castPositions: Array<[string, x: number, z: number]>, party: string[] = [], open: string[] = [], priorMainStage?: string) => {
  const asset = createArthurScenario()
  let i = 0
  const { world, plan } = startWorldScenario(asset, prefix => `${prefix}-route-${++i}`)!
  const ids = Object.fromEntries(world.entities.map(entity => [entity.autonomy.decisionKey!, entity.id]))
  const origin = asset.world.entities.find(entity => entity.id === E.arthur)!.transform
  const k = world.entities.find(entity => entity.id === ids[E.arthur])!
  const dx = k.transform.x - origin.x, dz = k.transform.z - origin.z
  for (const [name, x, z] of castPositions) {
    const entity = world.entities.find(entity => entity.id === ids[name])!
    entity.transform = { ...entity.transform, x: dx + x, z: dz + z }
  }
  for (const entity of world.entities) entity.autonomy.holdPositionWhenIdle = true
  // Reproduce the checkpoint after the preceding chapter opened the gate.
  for (const text of open) {
    const structure = plan.structures?.find(a=>a.name===text)
    if (!structure) throw Error(text + JSON.stringify(plan.structures?.map(s=>s.name)))
    world.hiddenTargets.push({kind: 'structure', id: structure.id})
  }
  const active = world.scenarios.find(scenario => scenario.graph.nodes.some(n => n.id === node))!
  const opts = { plan, enableAi: false }
  const engine = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false }
  let w = { ...world, paused: false, scenarios: world.scenarios.map(s => {
    if (s === active) return startGraphAtNode(s, node, world)!
    if (priorMainStage && s.graph.nodes.some(n => n.id === priorMainStage)) {
      // A side-story checkpoint after main chapter coronation. Only the
      // prior run record is seeded, never the pending scene or area event.
      const completed = startGraphAtNode(s, priorMainStage, world)!
      return { ...completed, enabled: false, graphState: {
        ...completed.graphState!, tokens: [], nodeRunCounts: { [priorMainStage]: 1 },
      } }
    }
    return { ...s, enabled: false }
  }) }
  for (const member of party) w = joinWorldParty(w, ids[member], ids[E.arthur])
  w = advanceWorldScenarios(w, opts)
  const live = () => w.scenarios.find(s => s.id === active.id)!
  const hero = () => w.entities.find(e => e.id === ids[E.arthur])!
  const suggestions = () => getWorldStoryActions(w, plan.structures)
  const run = (n: string) => live().graphState!.nodeRunCounts[n] ?? 0
  const issue = (command: WorldEntityCommand) => {
    const result = issueWorldEntityCommand(w, ids[E.arthur], command,
      target => target.kind === 'waypoint' || w.entities.some(e => e.id === target.id), 'replace')
    expect(result.ok).toBe(true)
    w = result.world
  }
  const snapshot = () => ({ node, at: Number(w.elapsedSeconds.toFixed(2)),
    actor: { ...hero().transform, x: hero().transform.x - dx, z: hero().transform.z - dz },
    action: hero().activeCommand, nav: hero().navigation, areas: hero().areaIds, tokens: live().graphState!.tokens,
    areaEntry: w.events.filter(e => e.type === 'area-enter' && e.actorId === ids[E.arthur]).map(e => e.targetId), outcome:live().outcomeId })
  const track: Array<{ x: number; y: number; z: number }> = []
  const until = (ready: () => boolean, maxSteps = 250) => {
    for (let i = 0; !ready() && i < maxSteps; i++) {
      if (graphHasDialogueToken(live())) w = advanceWorldScenarioDialogue(w, active.id, opts)
      w = advanceWorldSimulationSteps({ ...w, paused: false }, plan, 1, engine)
      const { x, y, z } = hero().transform
      track.push({ x: x - dx, y, z: z - dz })
    }
    expect(ready(), JSON.stringify(snapshot())).toBe(true)
  }
  const click = (expected: string) => {
    until(() => suggestions().some(action => action.nodeId === expected))
    const action = suggestions().find(action => action.nodeId === expected)!
    issue(action.command)
    return action
  }
  const waypoint = (x: number, y: number, z: number) => issue({ type: 'move', target: { kind: 'waypoint', id:`point:${x+dx},${y},${z+dz}`} })
  return { run, click, until, snapshot, waypoint, live, track,
    opened: (name: string) => w.hiddenTargets.some(t => t.kind === 'structure' && plan.structures?.some(s => s.id === t.id && s.name === name)),
    hasClue: (holder: string, id: string) => w.narrative.cluesByEntityId[ids[holder]]?.some(clue => clue.id === id),
    clue: (holder: string, id: string) => (w.narrative.cluesByEntityId[ids[holder]] ??= []).push(
      { id, holderId: ids[holder], text: id, kind: 'fact', tags: [], confidence: 1, learnedAtSeconds: 0 }),
  }
}

const expectRaisedWaymark = (action: ReturnType<ReturnType<typeof checkpoint>['click']>) =>
  expect(action.command).toMatchObject({ type: 'move', target: { kind: 'waypoint', id: expect.stringMatching(/^point:[^,]+,0\.4,[^,]+$/) } })

it('preserves the secondary path into the Fisher King Hall by physically walking through the south gateway', () => {
  const route = checkpoint('ar-m6', [[E.arthur, 21, 28.3]])
  // The visible action still points to the Wasteland. Separately verify
  // the hall alternative by walking through its actual raised gateway.
  route.waypoint(21, .4, 23)
  route.until(() => route.run('ar-m6') === 1)
  expect(route.snapshot().areaEntry).toContain('ar-area-fisher-hall')
})

it.each([false, true])('uses the raised nave after the portcullis opens (humility: %s)', humility => {
  const route = checkpoint('ar-m8', [[E.arthur, 28, 0], [E.galahad, 27, 0]], [E.galahad], ['危险礼拜堂铁门'])
  if (humility) route.clue(E.gawain, 'ar-clue-gawain-humility')
  expectRaisedWaymark(route.click('ar-m8'))
  route.until(() => route.run('ar-m8') === 1)
  expect(route.snapshot().areaEntry).toContain('ar-area-perilous-nave')
  route.until(() => Boolean(route.hasClue(E.arthur, 'ar-clue-grail-question')))
  expect(route.run(humility ? 'ar-m8-yield-hermit' : 'ar-m8-fight-hermit')).toBe(1)
})

it('opens the actual Grail Bridge by returning to the Fisher King, then walks across to the Galahad ending', () => {
  const route = checkpoint('ar-m9', [[E.arthur, 21, 23.3], [E.galahad, 21, 25.9]], [E.galahad])
  route.clue(E.arthur, 'ar-clue-grail-question')
  const bridge = '圣杯剑桥封印'
  expect(route.opened(bridge)).toBe(false)
  route.click('ar-m9')
  expectRaisedWaymark(route.click('ar-m10'))
  expect(route.opened(bridge)).toBe(true)
  route.until(() => route.run('ar-m10') === 1)
  expect(route.snapshot().areaEntry).toContain('ar-area-grail-altar')
  route.until(() => route.live().outcomeId === 'ar-ending-galahad-grail')
})

it('walks with Gawain up to the Green Chapel, then hears the Green Knight', () => {
  const route = checkpoint('ar-s2-3', [[E.arthur, -27, -26], [E.gawain, -26, -26]], [E.gawain])
  expectRaisedWaymark(route.click('ar-s2-3'))
  route.until(() => route.run('ar-s2-3') === 1)
  expect(route.snapshot().areaEntry).toContain('ar-area-green-altar')
  route.until(() => route.run('ar-s2-3-say') === 1)
})

it('takes Arthur and Gawain from the south entrance to the Christmas challenge', () => {
  const route = checkpoint('ar-s2-1', [[E.arthur, 0, 3], [E.gawain, 0, 4.7]], [E.gawain], [], 'ar-m3')
  expectRaisedWaymark(route.click('ar-s2-1'))
  route.until(() => route.run('ar-s2-1') === 1)
  expect(route.snapshot().areaEntry).toContain('ar-area-round-table')
  route.until(() => route.run('ar-s2-1-chal') === 1)
})


it('walks through the Fisher King’s north postern on the way from the actual audience to the Grail', () => {
  // Resume in front of the Fisher King’s south gate with Galahad after
  // the curse. No opened doors or bridge (or matching entry events) seeded.
  const route = checkpoint('ar-m7', [[E.arthur, 21, 28.5], [E.galahad, 19, 30]], [E.galahad])
  route.clue(E.gawain, 'ar-clue-gawain-humility')
  expect(route.opened('危险礼拜堂铁门')).toBe(false)
  expect(route.opened('圣杯剑桥封印')).toBe(false)
  route.click('ar-m7')
  route.until(() => route.run('ar-m7') === 1)
  expect(route.snapshot().areaEntry).toContain('ar-area-fisher-hall')
  const traceStart = route.track.length
  expectRaisedWaymark(route.click('ar-m8'))
  expect(route.opened('危险礼拜堂铁门')).toBe(true)
  expect(route.opened('圣杯剑桥封印')).toBe(false)
  route.until(() => route.run('ar-m8') === 1, 350)
  const postern = route.track.slice(traceStart).find(({ x, y, z }) => x > 16.6 && x < 19.4 && y === .4 && z > 10 && z < 12)
  expect(postern, 'the actor must physically walk out through the new north arch').toBeDefined()
  expect(route.snapshot().areaEntry).toContain('ar-area-perilous-nave')
  route.click('ar-m9')
  expectRaisedWaymark(route.click('ar-m10'))
  expect(route.opened('圣杯剑桥封印')).toBe(true)
  route.until(() => route.run('ar-m10') === 1)
  expect(route.snapshot().areaEntry).toContain('ar-area-grail-altar')
  route.until(() => route.live().outcomeId === 'ar-ending-galahad-grail')
}, 20_000)

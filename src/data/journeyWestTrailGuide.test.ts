import { describe, expect, it } from 'vitest'
import { issueWorldEntityCommand, parseStoredWorldState } from '../lib/worldEntity'
import { createScenarioGraphState } from '../lib/worldScenarioGraph'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getWorldStoryActions } from '../lib/worldStoryActions'
import type { WorldState } from '../types/world'
import { createDefaultWorldScenario } from './worldScenarios'
import { districtTravelOffset, longRoadCoreX, type TravelSlot } from './journeyWestTravelLayout'
import { LONG_ROAD_ID } from './journeyWestLongRoad'

describe('Western travel waymarks in the real Long Road campaign', () => {
  const asset = createDefaultWorldScenario('zh-CN', LONG_ROAD_ID)!
  const loaded = startWorldScenario(asset)!
  const { plan, world } = loaded
  const hero = world.entities.find(e => e.autonomy.decisionKey === 'xy-wukong')!
  const monk = world.entities.find(e => e.autonomy.decisionKey === 'xy-tang')!
  const main = world.scenarios.find(s => s.graph.nodes.some(n => n.id === 'xy-m12-hide-fire'))!
  const pass = world.scenarios.find(s => s.graph.nodes.some(n => n.id === 'pass-start'))!
  const sunset = world.scenarios.find(s => s.graph.nodes.some(n => n.id === 'sunset-start'))!
  const terminus = world.scenarios.find(s => s.graph.nodes.some(n => n.id === 'terminus-start'))!
  const dx = hero.transform.x - 40, dz = hero.transform.z + 24
  const placedX = (slot: TravelSlot, originalX: number) => originalX + districtTravelOffset(slot).x
  const opts = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false, suspendAutomaticControllers: true }
  const hints = (s: WorldState) => getWorldStoryActions(s, plan.structures).filter(a => a.id.includes(':guide:'))
  const at = (s: WorldState, x: number, y: number, z: number): WorldState => ({
    ...s, entities: s.entities.map(e => e.id === hero.id ? {
      ...e, activeCommand: undefined, commandQueue: [], transform: { ...e.transform, x: dx + x, y, z: dz + z },
    } : e),
  })
  const issue = (s: WorldState, command: Parameters<typeof issueWorldEntityCommand>[2]) => {
    const result = issueWorldEntityCommand(s, hero.id, command, () => true, 'replace')
    expect(result.ok).toBe(true)
    return result.world
  }
  const to = (x: number, y: number, z: number) => ({ kind: 'waypoint' as const, id: `point:${dx + x},${y},${dz + z}` })
  const step = (s: WorldState) => advanceWorldSimulationSteps(s, plan, 1, opts)
  const restore = (s: WorldState) => parseStoredWorldState(JSON.parse(JSON.stringify(s)), plan.id)!
  const actor = (s: WorldState) => s.entities.find(e => e.id === hero.id)!
  const active = (s: WorldState) => actor(s).activeCommand
  const ending = (s: WorldState) => s.scenarios.find(v => v.id === main.id)?.outcomeId
  const fire = () => {
    // Do not inject any fire-clear or story outcome event.
    let s: WorldState = at({
      ...world, paused: false,
      narrative: { ...world.narrative, cluesByEntityId: { [monk.id]: [{
        id: 'xy-clue-true-fan', holderId: monk.id, text: '真扇', confidence: 1, tags: [], kind: 'fact', learnedAtSeconds: 0,
      }] } },
      scenarios: world.scenarios.map(v => {
        if (v.id !== main.id && !v.graph.nodes.some(n => n.id === 'xy-s5-5')) return v
        const graphState = createScenarioGraphState(v.graph, 0)
        if (v.id === main.id) graphState.tokens = [{ id: 'token-1', nodeId: 'xy-m12', status: 'waiting', activatedAtSeconds: 0 }]
        else {
          graphState.tokens = []
          graphState.ended = true
          graphState.nodeRunCounts['xy-s5-5'] = 1
        }
        return { ...v, graphState }
      }),
    }, longRoadCoreX(5), .4, 0)
    s = advanceWorldSimulationSteps(issue(s, { type: 'move', target: to(longRoadCoreX(0), .4, 0) }), plan, 30, opts)
    for (let i = 0; !ending(s) && i < 6; i++) s = advanceWorldScenarioDialogue(s, main.id, { plan, enableAi: false })
    // The expanded route waits for the party to cross the pass after dialogue.
    for (let i = 0; i < 420 && !ending(s); i++) s = step(s)
    expect(ending(s)).toBe('xy-ending-united')
    // Its escort order must settle before isolating the route portions.
    for (let i = 0; (active(s) || actor(s).commandQueue.length) && i < 420; i++) s = step(s)
    expect(active(s)).toBeUndefined()
    return s
  }
  function finishSide(s: WorldState, id: string) {
    // Model a completed optional choice, without affecting the tested
    // activation and playback of the canonical fire guard or the guide.
    return { ...s, scenarios: s.scenarios.map(v => v.id === id ? {
      ...v, graphState: { ...createScenarioGraphState(v.graph, s.elapsedSeconds), tokens: [], ended: true },
    } : v) }
  }
  const follow = (s: WorldState, x: number, y: number, z: number) => {
    const [hint, ...others] = hints(s)
    expect(hint, 'from ' + JSON.stringify(actor(s).transform)).toBeDefined()
    expect(others).toEqual([])
    expect(hint.command).toEqual({ type: 'move', target: to(x, y, z) })
    s = advanceWorldScenarios(issue(s, hint.command), { plan, enableAi: false })
    for (let i = 0; i < 420 && (actor(s).activeCommand || actor(s).commandQueue.length); i++) s = step(s)
    expect(actor(s).activeCommand, hint.label).toBeUndefined()
    const p = actor(s).transform
    expect(Math.hypot(p.x - dx - x, p.z - dz - z), hint.label + ': ' + JSON.stringify({ p, nav: actor(s).navigation, tail: s.events.slice(-5) })).toBeLessThan(.4)
    expect(p.y, hint.label).toBeCloseTo(y)
    expect(s.teleportCue).toBeUndefined()
    expect(ending(s)).toBe('xy-ending-united')
    return s
  }

  it('does not expose hints before the fire, away from the fork, or on stale saves without waymarks', () => {
    const strayedPreFire = step(at({ ...world, paused: false }, placedX('cloudPost', -440), .4, -1))
    expect(hints(strayedPreFire)).toHaveLength(0)
    // Even an explorer reaching Cloud Post out of sequence gets no hint
    // when only the wall is hidden (i.e. no recorded M12 and no earned fan).
    const clearVis = { ...strayedPreFire, hiddenTargets: fire().hiddenTargets }
    expect(hints(clearVis)).toHaveLength(0)
    const s = fire()
    expect(hints(step(at(s, placedX('cloudPost', -440), .4, -16)))).toHaveLength(0)
    expect(hints(at(s, placedX('cloudPost', -440), 0, -1))).toHaveLength(0)
    const sameFork = at(s, placedX('cloudPost', -440), .4, -1)
    expect(hints(sameFork)).toHaveLength(1)
    expect(hints(restore({ ...sameFork, scenarios: sameFork.scenarios.map(v => ({
      ...v, areas: v.areas?.filter(a => !a.id.startsWith('xy-trail-guide-')),
    })) }))).toHaveLength(0)
  })

  it('does not steer an unfinished ledger or another party away from the market', () => {
    const atGate = step(at(fire(), placedX('stoneMarket', -223), .4, -1))
    const ledger = atGate.scenarios.find(s => s.graph.nodes.some(n => n.id === 'stone-start'))!
    expect(ledger).toBeDefined()
    expect(hints(atGate)).toHaveLength(0)
    expect(hints({ ...atGate, scenarios: atGate.scenarios.map(s => s.id === ledger.id
      ? { ...s, outcomeId: 'xy-stone-ledger-corrected', castEntityIds: [monk.id] } : s) })).toHaveLength(0)
  })

  it('gives the active gorge chapter priority and never replaces or moves actors on lookup', () => {
    const state = step(at(fire(), placedX('sunsetGorge', -329), .4, -1))
    const actions = getWorldStoryActions(state, plan.structures)
    expect(actions.some(a => a.scenarioId === sunset.id && a.label === '支线 · 到茶棚岔口')).toBe(true)
    expect(hints(state)).toHaveLength(0)
    expect(actor(state).activeCommand).toBeUndefined()
    const elsewhere = step(at(fire(), placedX('sunsetGorge', -395), 5.2, 24))
    const choices = getWorldStoryActions(elsewhere, plan.structures)
    expect(choices.some(a => a.scenarioId === sunset.id && a.label === '支线 · 到茶棚岔口')).toBe(true)
    expect(choices.at(-1)?.label).toBe('路标 · 原路下石阶')
    expect(hints(at(elsewhere, placedX('sunsetGorge', -395), 4.4, 24))).toHaveLength(0)
  })

  it('walks to Sunset and along Cloud Post via explicit human move commands, then defers to the western epilogue', () => {
    let state = finishSide(at(fire(), placedX('highPass', -308), .4, -1), pass.id)
    state = follow(state, placedX('highPass', -328), .4, -1)
    // The boundary arms the actual authored local chapter on the next step.
    // If not yet armed at the boundary radius, this guide can also enter it.
    const chapter = getWorldStoryActions(state, plan.structures).find(a => a.scenarioId === sunset.id)
    if (chapter) expect(hints(state)).toHaveLength(0)
    else state = follow(state, placedX('sunsetGorge', -330), .4, -1)
    // Real final positions of the storm and stars variations are considered
    // in separate ordinary-foot movement probes.
    const complete = finishSide(state, sunset.id)
    let weather = step(at(complete, placedX('sunsetGorge', -348), .8, 24))
    weather = follow(weather, placedX('sunsetGorge', -348), .4, -1)
    weather = follow(weather, placedX('sunsetGorge', -374), 1.6, -1)
    follow(weather, placedX('sunsetGorge', -395), .4, -1)
    state = step(at(complete, placedX('sunsetGorge', -395), 5.2, 24))
    state = follow(state, placedX('sunsetGorge', -395), .4, -1)
    state = follow(state, placedX('sunsetGorge', -422), .4, -1)
    state = follow(restore(state), placedX('cloudPost', -440), .4, -1)
    state = follow(state, placedX('cloudPost', -489), .4, -1)
    state = follow(state, placedX('cloudPost', -518), .4, -1)
    state = step(state)
    const before = getWorldStoryActions(state, plan.structures).find(a => !a.id.includes(':guide:') && a.scenarioId === terminus.id)
    if (before) expect(hints(state)).toHaveLength(0)
    else state = follow(state, placedX('terminus', -520), .4, -1)
    expect(getWorldStoryActions(step(state), plan.structures).some(a =>
      a.scenarioId === terminus.id && a.label === '尾声 · 到归坪路口')).toBe(true)
    expect(ending(state)).toBe('xy-ending-united')
    expect(state.scenarios.find(s => s.id === terminus.id)?.outcomeId).toBeUndefined()
  }, 30_000)
})

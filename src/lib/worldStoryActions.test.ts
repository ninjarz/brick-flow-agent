import type { WorldEvent, WorldState } from '../types/world'
import { stepWorldSimulation } from './worldSimulation'
import { parseStoredWorldState } from './worldEntity'
import { describe, expect, it } from 'vitest'
import { createDefaultWorldScenarios } from '../data/worldScenarios'
import { startWorldScenario } from './worldScenarioImport'
import { graphActiveDialogue, graphHasDialogueToken } from './worldScenarioGraph'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from './worldScenarioRuntime'
import { applyScenarioSimulationPass } from './worldScenarioSimulation'
import { resolveWorldSettings, saveWorldSettings } from './worldSettings'
import { getWorldStoryActions, getWorldStoryPendingTimer } from './worldStoryActions'

const setupScenario = () => startWorldScenario(createDefaultWorldScenarios('zh-CN')[0])!
const setup = () => setupScenario().world
const beginDialogue = (world = setup()) => {
  const action = getWorldStoryActions(world)[0]
  const targetId = 'target' in action.command ? action.command.target.id : ''
  return advanceWorldScenarios({ ...world, events: [{ id: 'investigate', type: 'interaction', actorId: action.actorId, targetId, timeSeconds: world.elapsedSeconds }] })
}

describe('player-facing story actions', () => {
  it('offers the current investigation without leaking locked objectives or recruitment', () => {
    expect(getWorldStoryActions(setup()).map(action => action.label)).toEqual(['询问北路斥候'])
  })
  it('hides actions for paused authoring flows, hidden targets and unavailable actors', () => {
    const world = setup()
    expect(getWorldStoryActions({ ...world, scenarios: world.scenarios.map(scenario => ({ ...scenario, enabled: false })) })).toEqual([])
    const action = getWorldStoryActions(world)[0]
    expect(getWorldStoryActions({ ...world, hiddenTargets: [{ kind: 'entity', id: action.actorId }] })).toEqual([])
    expect(getWorldStoryActions({ ...world, entities: world.entities.map(entity => ({ ...entity, controller: 'ai' })) })).toEqual([])
  })
  it('advances one dialogue line without advancing simulation time or applying future consequences', () => {
    const world = beginDialogue()
    const scenario = world.scenarios.find(candidate => graphHasDialogueToken(candidate))!
    expect(getWorldStoryActions(world)).toEqual([])
    const next = advanceWorldScenarioDialogue(world, scenario.id)
    expect(next.elapsedSeconds).toBe(world.elapsedSeconds)
    expect(next.paused).toBe(world.paused)
    expect(graphActiveDialogue(next, next.scenarios.find(candidate => candidate.id === scenario.id)!)?.lineIndex).toBe(1)
    expect((next.narrative.cluesByEntityId[next.entities.find(entity => entity.controller === 'player')!.id] ?? []).filter(clue => clue.id === 'gray-raven-broken-arrow')).toHaveLength(0)
  })
  it('completes through the runtime, unlocks a meaningful optional companion, and applies effects once', () => {
    const setupResult = setupScenario()
    let world = beginDialogue(setupResult.world)
    const scenarioId = world.scenarios.find(candidate => graphHasDialogueToken(candidate))!.id
    for (let i = 0; i < 3; i++) world = advanceWorldScenarioDialogue(world, scenarioId)
    expect(getWorldStoryActions(world, setupResult.plan.structures).map(action => action.label)).toEqual(['前往采石场查证', '邀请艾琳同行', '向玛拉打听使者来历'])
    expect((world.narrative.cluesByEntityId[world.entities.find(entity => entity.controller === 'player')!.id] ?? []).filter(clue => clue.id === 'gray-raven-broken-arrow')).toHaveLength(1)
    expect(advanceWorldScenarioDialogue(world, scenarioId)).toBe(world)
  })
  it('keeps incoming NPC small talk from making a player recruitment decision', () => {
    let world = beginDialogue()
    const scenarioId = world.scenarios.find(candidate => graphHasDialogueToken(candidate))!.id
    for (let i = 0; i < 3; i++) world = advanceWorldScenarioDialogue(world, scenarioId)
    const invitation = getWorldStoryActions(world).find(action => action.label === '邀请艾琳同行')!
    const eileenId = 'target' in invitation.command ? invitation.command.target.id : ''
    let approaching: WorldState = {
      ...world, paused: false,
      entities: world.entities.filter(entity => [eileenId, invitation.actorId].includes(entity.id)).map(entity => entity.id === eileenId
        ? { ...entity, transform: { ...entity.transform, x: 1.4, z: 0 }, activeCommand: { type: 'interact', target: { kind: 'entity', id: invitation.actorId } }, commandQueue: [] }
        : { ...entity, transform: { ...entity.transform, x: 0, z: 0 }, activeCommand: undefined, commandQueue: [] }),
    }
    for (let i = 0; i < 10; i++) approaching = stepWorldSimulation(approaching, [], .1)
    expect(approaching.events.some(event => event.type === 'interaction' && event.actorId === eileenId && event.targetId === invitation.actorId)).toBe(true)
    const otherScenario = advanceWorldScenarios(approaching).scenarios.find(scenario => scenario.id !== scenarioId)!
    expect(graphHasDialogueToken(otherScenario)).toBe(false)
    expect(getWorldStoryActions(parseStoredWorldState(approaching, approaching.planId)!).map(action => action.label)).toContain('邀请艾琳同行')
  })

  it('defaults autoOpenStoryDock to true for story scenarios and false for non-story worlds while respecting saved overrides', () => {
    const scenarios = createDefaultWorldScenarios('zh-CN')
    const jttw = startWorldScenario(scenarios.find(item => item.id === 'scenario-journey-west-flaming-mountain')!)!
    const arthur = startWorldScenario(scenarios.find(item => item.id === 'scenario-arthur-holy-grail')!)!
    const siege = startWorldScenario(scenarios.find(item => item.id === 'scenario-castle-siege')!)!

    expect(resolveWorldSettings(jttw.world).autoOpenStoryDock).toBe(true)
    expect(resolveWorldSettings(arthur.world).autoOpenStoryDock).toBe(true)
    expect(resolveWorldSettings(siege.world).autoOpenStoryDock).toBe(false)

    // Explicit world.settings override always takes precedence
    expect(resolveWorldSettings({
      ...jttw.world,
      settings: { ...resolveWorldSettings(jttw.world), autoOpenStoryDock: false },
    }).autoOpenStoryDock).toBe(false)

    // Saved localStorage preference per scenario scope overrides the default
    const store = new Map<string, string>()
    const originalWindow = (globalThis as { window?: unknown }).window
    ;(globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => { store.set(key, value) },
        removeItem: (key: string) => { store.delete(key) },
      },
    }
    try {
      expect(saveWorldSettings({ ...resolveWorldSettings(jttw.world), autoOpenStoryDock: false }, jttw.world.scenarioAssetId)).toBe(true)
      expect(resolveWorldSettings(jttw.world).autoOpenStoryDock).toBe(false)
      expect(saveWorldSettings({ ...resolveWorldSettings(jttw.world), autoOpenStoryDock: true }, jttw.world.scenarioAssetId)).toBe(true)
      expect(resolveWorldSettings(jttw.world).autoOpenStoryDock).toBe(true)
    } finally {
      if (originalWindow === undefined) delete (globalThis as { window?: unknown }).window
      else (globalThis as { window?: unknown }).window = originalWindow
    }
  })

  it('keeps one-click story actions unbroken across Journey to the West area-enter, party escort, alternatives, and health-threshold stages', () => {
    const asset = createDefaultWorldScenarios('zh-CN').find(item => item.id === 'scenario-journey-west-flaming-mountain')!
    const started = startWorldScenario(asset)!
    const structures = started.plan.structures ?? []

    const advanceWithDialogue = (state: WorldState, timeSeconds: number, ...events: WorldEvent[]) => {
      let current: WorldState = { ...state, elapsedSeconds: timeSeconds, events: [...state.events, ...events] }
      for (let i = 0; i < 12; i += 1) {
        const before = current.entities
        current = advanceWorldScenarios(current, { plan: started.plan })
        const hiddenIds = new Set(current.hiddenTargets.filter(t => t.kind === 'entity').map(t => t.id))
        const prevVisible = before.filter(e => !hiddenIds.has(e.id))
        const nextVisible = current.entities.filter(e => !hiddenIds.has(e.id)).map(e => ({ ...e }))
        const areaEvents: WorldEvent[] = []
        applyScenarioSimulationPass(prevVisible, nextVisible, areaEvents, current.elapsedSeconds, current.scenarios, started.plan)
        const byId = new Map(nextVisible.map(e => [e.id, e]))
        current = { ...current, entities: current.entities.map(e => byId.get(e.id) ?? e), events: [...current.events, ...areaEvents] }
        if (areaEvents.length > 0) continue
        if (!current.scenarios.some(sc => sc.graphState?.tokens.some(tok => tok.status === 'dialogue' || tok.status === 'queued'))) break
        current = { ...current, elapsedSeconds: current.elapsedSeconds + 15 }
      }
      return current
    }

    let w = advanceWithDialogue(started.world, 0)
    const tick = (dt = 1) => w.elapsedSeconds + dt
    const byKey = (key: string) => w.entities.find(e => e.autonomy.decisionKey === key)!

    // m1: Ancient Temple departure (interaction) — Xumi enclave must NOT leak prematurely
    const m1Actions = getWorldStoryActions(w, structures)
    expect(m1Actions.map(a => a.label)).toEqual(['古寺启程'])
    w = advanceWithDialogue(w, tick(), { id: 'jw-1', timeSeconds: tick(), type: 'interaction', actorId: byKey('xy-wukong').id, targetId: byKey('xy-tang').id })

    // m2: Enter White Bone Ridge (area-enter on escorted party member xy-tang!)
    const m2Actions = getWorldStoryActions(w, structures)
    expect(m2Actions.map(a => a.label)).toEqual(['步入白虎岭'])
    expect(m2Actions[0].actorId).toBe(byKey('xy-wukong').id)
    expect(m2Actions[0].command.type).toBe('move')
    expect(m2Actions[0].companionCommands?.[0]?.entityId).toBe(byKey('xy-tang').id)
    w = advanceWithDialogue(w, tick(), { id: 'jw-2', timeSeconds: tick(), type: 'area-enter', actorId: byKey('xy-tang').id, targetId: 'xy-area-baihu-ridge' })

    // m3: Both reveal (interact) and strike (attack) choices appear!
    const m3Actions = getWorldStoryActions(w, structures)
    expect(m3Actions.map(a => a.label)).toEqual(['火眼揭穿村姑', '一棒打死村姑'])
    w = advanceWithDialogue(w, tick(), { id: 'jw-3', timeSeconds: tick(), type: 'interaction', actorId: byKey('xy-wukong').id, targetId: byKey('xy-maiden').id })
    w = advanceWithDialogue(w, tick(5))

    // m4: Both reveal and strike choices appear for old woman
    expect(getWorldStoryActions(w, structures).map(a => a.label)).toEqual(['火眼揭穿老妇', '二棒打死老妇'])
    w = advanceWithDialogue(w, tick(), { id: 'jw-4', timeSeconds: tick(), type: 'interaction', actorId: byKey('xy-wukong').id, targetId: byKey('xy-oldwoman').id })
    w = advanceWithDialogue(w, tick(5))

    // m5: health-threshold on old man produces an attack action
    const m5Actions = getWorldStoryActions(w, structures)
    expect(m5Actions.map(a => a.label)).toEqual(['逼出尸魔原形'])
    expect(m5Actions[0].command.type).toBe('attack')
    w = advanceWithDialogue(w, tick(), { id: 'jw-5', timeSeconds: tick(), type: 'interaction', actorId: byKey('xy-wukong').id, targetId: byKey('xy-bone-demon').id })

    // m6: defeated Bone Demon
    expect(getWorldStoryActions(w, structures).map(a => a.label)).toEqual(['击杀白骨夫人'])
    w = advanceWithDialogue(w, tick(), { id: 'jw-6', timeSeconds: tick(), type: 'defeated', actorId: byKey('xy-wukong').id, targetId: byKey('xy-bone-demon').id })

    // m7: Escort Tang to Earth-God Shrine
    const m7Actions = getWorldStoryActions(w, structures)
    expect(m7Actions.map(a => a.label)).toEqual(['抵达土地庙'])
    expect(m7Actions[0].companionCommands?.[0]?.entityId).toBe(byKey('xy-tang').id)
    w = advanceWithDialogue(w, tick(), { id: 'jw-7', timeSeconds: tick(), type: 'area-enter', actorId: byKey('xy-tang').id, targetId: 'xy-area-earth-god-temple' })

    // m8: Box area-enter resolves to the remapped waypoint center before Banana Gate
    const bananaArea = w.scenarios.flatMap(sc => sc.areas ?? []).find(area => area.id === 'xy-area-banana-gate-front')!
    expect(bananaArea.shape.kind).toBe('box')
    const box = bananaArea.shape as Extract<typeof bananaArea.shape, { kind: 'box' }>
    const expectedPoint = `point:${Number(((box.minX + box.maxX) / 2).toFixed(2))},0,${Number(((box.minZ + box.maxZ) / 2).toFixed(2))}`
    const m8Actions = getWorldStoryActions(w, structures)
    expect(m8Actions.map(a => a.label)).toEqual(['一借芭蕉扇'])
    expect(m8Actions[0].command).toMatchObject({ type: 'move', target: { kind: 'waypoint', id: expectedPoint } })
  })

  it('surfaces King Arthur circle/box area actions and reports pure stage-timer waits cleanly', () => {
    const asset = createDefaultWorldScenarios('zh-CN').find(item => item.id === 'scenario-arthur-holy-grail')!
    const started = startWorldScenario(asset)!
    const structures = started.plan.structures ?? []
    const advance = (state: WorldState, timeSeconds: number, ...events: WorldEvent[]) => {
      let current: WorldState = { ...state, elapsedSeconds: timeSeconds, events: [...state.events, ...events] }
      for (let i = 0; i < 12; i += 1) {
        current = advanceWorldScenarios(current, { plan: started.plan })
        if (!current.scenarios.some(sc => sc.graphState?.tokens.some(tok => tok.status === 'dialogue' || tok.status === 'queued'))) break
        current = { ...current, elapsedSeconds: current.elapsedSeconds + 15 }
      }
      return current
    }

    let w = advance(started.world, 0)
    const tick = (dt = 1) => w.elapsedSeconds + dt
    const byKey = (key: string) => w.entities.find(e => e.autonomy.decisionKey === key)!

    // ar-m1 -> ar-m2 (circle area-enter) -> ar-m3 (box area-enter) -> ar-m4 -> ar-m5 (pure 6s stage-timer!)
    expect(getWorldStoryActions(w, structures).map(a => a.label)).toEqual(['询问石中剑预言'])
    w = advance(w, tick(), { id: 'ar-1', timeSeconds: tick(), type: 'interaction', actorId: byKey('ar-arthur').id, targetId: byKey('ar-merlin').id })

    const swordArea = w.scenarios.flatMap(sc => sc.areas ?? []).find(area => area.id === 'ar-area-sword-stone')!
    expect(swordArea.shape.kind).toBe('circle')
    const circle = swordArea.shape as Extract<typeof swordArea.shape, { kind: 'circle' }>
    const expectedSwordPoint = `point:${Number(circle.x.toFixed(2))},0,${Number(circle.z.toFixed(2))}`
    const m2Actions = getWorldStoryActions(w, structures)
    expect(m2Actions.map(a => a.label)).toEqual(['拔出石中剑'])
    expect(m2Actions[0].command).toMatchObject({ type: 'move', target: { kind: 'waypoint', id: expectedSwordPoint } })
    w = advance(w, tick(), { id: 'ar-2', timeSeconds: tick(), type: 'area-enter', actorId: byKey('ar-arthur').id, targetId: 'ar-area-sword-stone' })

    // After m2, both ar-m3 (Coronation) and ar-s5-1 (Excalibur at lake shore) are available!
    const m3Labels = getWorldStoryActions(w, structures).map(a => a.label)
    expect(m3Labels).toContain('卡美洛加冕')
    expect(m3Labels).toContain('湖中仙女授剑')
    w = advance(w, tick(), { id: 'ar-3', timeSeconds: tick(), type: 'area-enter', actorId: byKey('ar-arthur').id, targetId: 'ar-area-throne' })

    expect(getWorldStoryActions(w, structures).map(a => a.label)).toContain('危险席位显现')
    w = advance(w, tick(), { id: 'ar-4', timeSeconds: tick(), type: 'interaction', actorId: byKey('ar-arthur').id, targetId: byKey('ar-merlin').id })

    // ar-m5 waits on a 6s stage-timer -> getWorldStoryPendingTimer surfaces countdown info
    const timer = getWorldStoryPendingTimer(w)
    expect(timer?.label).toBe('圣杯显现')
    expect(timer?.remainingSeconds).toBeGreaterThan(0)
  })
})

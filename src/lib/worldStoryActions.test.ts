import type { WorldEvent, WorldState } from '../types/world'
import { stepWorldSimulation } from './worldSimulation'
import { issueWorldEntityCommand, parseStoredWorldState } from './worldEntity'
import { describe, expect, it } from 'vitest'
import { createDefaultWorldScenario, createDefaultWorldScenarios } from '../data/worldScenarios'
import { createJourneyWestScenario } from '../data/worldScenarioJourneyWest'
import { LEGACY_JOURNEY_WEST_ID, LONG_ROAD_ID } from '../data/worldScenarioIds'
import { createArthurScenario } from '../data/worldScenarioArthur'
import { advanceWorldSimulationSteps } from './worldSimulationRuntime'
import { startWorldScenario } from './worldScenarioImport'
import { graphActiveDialogue, graphHasDialogueToken } from './worldScenarioGraph'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from './worldScenarioRuntime'
import { getScenarioStructureBounds } from './worldScenarioExtensions'
import { scenarioOutcomeCause } from './worldScenarioObjectives'
import { applyScenarioSimulationPass } from './worldScenarioSimulation'
import {
  canPlayerControlWorldEntity,
  canPlayerIssueOrderToWorldEntity,
  canPlayerSquadCommandEntity,
  getDefaultWorldSettings,
  getPlayerControlledWorldEntities,
  resolveWorldSettings,
  saveWorldSettings,
} from './worldSettings'
import { getWorldStoryActions, getWorldStoryEnding, getWorldStoryPendingTimer } from './worldStoryActions'

/** Reusable driver that advances any flagship scenario strictly via getWorldStoryActions & getWorldStoryPendingTimer. */
const createOneClickStoryDriver = (assetId: string) => {
  // The original core remains the fixture for deterministic branch walks.
  const asset = assetId === LEGACY_JOURNEY_WEST_ID
    ? createJourneyWestScenario('zh-CN') : createDefaultWorldScenario('zh-CN', assetId)!
  const started = startWorldScenario(asset)!
  const structures = started.plan.structures ?? []
  const mainScenarioId = started.world.scenarios[0].id
  let eventSeq = 1

  const syncAreas = (previousEntities: WorldState['entities'], state: WorldState) => {
    const hiddenIds = new Set(state.hiddenTargets.filter(t => t.kind === 'entity').map(t => t.id))
    const prevVisible = previousEntities.filter(e => !hiddenIds.has(e.id))
    const nextVisible = state.entities.filter(e => !hiddenIds.has(e.id)).map(e => ({ ...e }))
    const areaEvents: WorldEvent[] = []
    applyScenarioSimulationPass(prevVisible, nextVisible, areaEvents, state.elapsedSeconds, state.scenarios, started.plan)
    const byId = new Map(nextVisible.map(e => [e.id, e]))
    const entities = state.entities.map(e => byId.get(e.id) ?? e)
    return {
      world: areaEvents.length > 0 ? { ...state, entities, events: [...state.events, ...areaEvents] } : { ...state, entities },
      addedEvents: areaEvents.length,
    }
  }

  const settle = (state: WorldState, timeSeconds: number, ...newEvents: WorldEvent[]): WorldState => {
    let current: WorldState = {
      ...state,
      elapsedSeconds: timeSeconds,
      events: [...state.events, ...newEvents],
    }
    if (timeSeconds === 0 && newEvents.length === 0) {
      current = syncAreas(current.entities, current).world
    }
    for (let i = 0; i < 40; i += 1) {
      const before = current.entities
      current = advanceWorldScenarios(current, { plan: started.plan })
      const synced = syncAreas(before, current)
      current = synced.world
      if (synced.addedEvents > 0) continue
      // Advancing the clock alone cannot board a crew or move the galley.
      // Run the same fixed steps as Play until the last sailor is ashore.
      if (current.voyage?.phase === 'boarding' || current.voyage?.phase === 'sailing' || current.voyage?.walking) {
        const paused = current.paused
        const engine = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false, suspendAutomaticControllers: true }
        const phases = new Set<string>()
        current = { ...current, paused: false }
        for (let tick = 0; tick < 350 && (current.voyage?.walking || current.voyage?.phase !== 'docked'); tick++) {
          phases.add(current.voyage!.walking ?? current.voyage!.phase)
          current = advanceWorldSimulationSteps(current, started.plan, 1, engine)
        }
        expect([...phases]).toEqual(['boarding', 'sailing', 'landing'])
        expect(current.voyage?.phase).toBe('docked')
        expect(current.voyage?.walking).toBeUndefined()
        current = { ...current, paused }
        continue
      }
      const dialogueScenario = current.scenarios.find(sc => sc.graphState?.tokens.some(tok => tok.status === 'dialogue'))
      if (dialogueScenario) {
        current = advanceWorldScenarioDialogue(current, dialogueScenario.id, { plan: started.plan })
        continue
      }
      if (current.scenarios.some(sc => sc.graphState?.tokens.some(tok => tok.status === 'queued'))) {
        continue
      }
      const nextDelay = current.scenarios
        .flatMap(sc => sc.graphState?.tokens ?? [])
        .filter(tok => tok.status === 'delay' && tok.readyAtSeconds !== undefined)
        .reduce<number | undefined>((min, tok) => min === undefined ? tok.readyAtSeconds : Math.min(min, tok.readyAtSeconds!), undefined)
      if (nextDelay !== undefined && nextDelay > current.elapsedSeconds) {
        current = { ...current, elapsedSeconds: nextDelay + 0.1 }
        continue
      }
      break
    }
    return current
  }

  const actionsOf = (state: WorldState) => getWorldStoryActions(state, structures)

  const clickAction = (state: WorldState, label: string): WorldState => {
    const actions = actionsOf(state)
    const action = actions.find(candidate => candidate.label === label)
    expect(action, `expected one-click action "${label}", got [${actions.map(a => a.label).join(', ')}]`).toBeDefined()
    const nextTime = state.elapsedSeconds + 1

    if (action!.command.type === 'move') {
      const { target } = action!.command
      let x = 0
      let z = 0
      if (target.kind === 'waypoint') {
        const coords = target.id.slice('point:'.length).split(',').map(Number)
        x = coords[0]
        z = coords[2]
      } else if (target.kind === 'structure') {
        const bounds = getScenarioStructureBounds(started.plan, target.id)
        expect(bounds, `missing structure bounds for ${target.id}`).toBeDefined()
        x = (bounds!.minX + bounds!.maxX) / 2
        z = (bounds!.minZ + bounds!.maxZ) / 2
      } else if (target.kind === 'entity') {
        const entity = state.entities.find(e => e.id === target.id)!
        x = entity.transform.x
        z = entity.transform.z
      }
      const movingIds = new Set<string>([
        action!.actorId,
        ...(action!.companionCommands ?? []).map(companion => companion.entityId),
      ])
      const before = state.entities
      const moved: WorldState = {
        ...state,
        elapsedSeconds: nextTime,
        entities: state.entities.map(e => movingIds.has(e.id) ? { ...e, transform: { ...e.transform, x, z } } : e),
      }
      const synced = syncAreas(before, moved).world
      return settle(synced, synced.elapsedSeconds)
    }

    if (action!.command.type === 'interact') {
      const targetId = action!.command.target.id
      const targetEntity = state.entities.find(e => e.id === targetId)!
      const before = state.entities
      const moved: WorldState = {
        ...state,
        elapsedSeconds: nextTime,
        entities: state.entities.map(e => e.id === action!.actorId
          ? { ...e, transform: { ...e.transform, x: targetEntity.transform.x, z: targetEntity.transform.z } }
          : e),
      }
      const synced = syncAreas(before, moved).world
      return settle(synced, synced.elapsedSeconds, {
        id: `click-int-${eventSeq++}`,
        timeSeconds: synced.elapsedSeconds,
        type: 'interaction',
        actorId: action!.actorId,
        targetId,
      })
    }

    expect(action!.command.type).toBe('attack')
    if (action!.command.type !== 'attack') return state
    const targetId = action!.command.target.id
    let cur = state
    for (let hit = 0; hit < 12; hit += 1) {
      const targetNow = cur.entities.find(e => e.id === targetId)
      if (!targetNow || targetNow.health <= 0) break
      const stepDamage = Math.max(1, Math.ceil(targetNow.maxHealth * 0.1))
      const nextHealth = Math.max(0, targetNow.health - stepDamage)
      const hitTime = cur.elapsedSeconds + 0.5
      const before = cur.entities
      const damaged: WorldState = {
        ...cur,
        elapsedSeconds: hitTime,
        entities: cur.entities.map(e => e.id === targetId
          ? {
              ...e,
              health: nextHealth,
              behaviorState: nextHealth <= 0 ? 'dead' as const : e.behaviorState,
              combat: { ...e.combat, lastAttackerId: action!.actorId, lastDamagedAtSeconds: hitTime },
            }
          : e),
      }
      const synced = syncAreas(before, damaged).world
      cur = nextHealth <= 0
        ? settle(synced, synced.elapsedSeconds, {
            id: `click-def-${eventSeq++}`,
            timeSeconds: synced.elapsedSeconds,
            type: 'defeated',
            actorId: action!.actorId,
            targetId,
          })
        : settle(synced, synced.elapsedSeconds)

      const afterTarget = cur.entities.find(e => e.id === targetId)
      const stillSame = actionsOf(cur).some(
        candidate => candidate.id === action!.id
          && candidate.command.type === 'attack'
          && candidate.command.target.id === targetId,
      )
      if (!afterTarget || afterTarget.health <= 0 || !stillSame) break
    }
    return cur
  }

  const waitTimer = (state: WorldState, expectedLabel: string): WorldState => {
    const timer = getWorldStoryPendingTimer(state)
    expect(timer?.label).toBe(expectedLabel)
    return settle(state, state.elapsedSeconds + (timer?.remainingSeconds ?? 0) + 1)
  }

  return { started, structures, mainScenarioId, settle, actionsOf, clickAction, waitTimer }
}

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
  it('waits out a downed story actor across reload without consuming the pending action', () => {
    const world = setup()
    const [before] = getWorldStoryActions(world)
    const expires = world.elapsedSeconds + 8
    const downed: WorldState = { ...world, entities: world.entities.map(entity => entity.id === before.actorId
      ? { ...entity, health: 1, essential: true, combat: { ...entity.combat, downedUntilSeconds: expires } }
      : entity) }
    const restored = parseStoredWorldState(JSON.parse(JSON.stringify(downed)), downed.planId)!
    expect(getWorldStoryActions(restored)).toEqual([])
    expect(getWorldStoryActions({ ...restored, elapsedSeconds: expires - .01 })).toEqual([])
    expect(getWorldStoryActions({ ...restored, elapsedSeconds: expires })).toEqual([before])
  })
  it('requires the named escort to be able to walk before offering the paired story order', () => {
    const { started, settle, actionsOf, clickAction } = createOneClickStoryDriver('scenario-journey-west-flaming-mountain')
    const world = clickAction(settle(started.world, 0), '古寺启程')
    const [before] = actionsOf(world)
    expect(before.label).toBe('步入白虎岭')
    const tang = world.entities.find(entity => entity.autonomy.decisionKey === 'xy-tang')!
    expect(before.companionCommands?.[0]?.entityId).toBe(tang.id)
    const expires = world.elapsedSeconds + 8
    const downed = { ...world, entities: world.entities.map(entity => entity.id === tang.id
      ? { ...entity, essential: true, health: 1, combat: { ...entity.combat, downedUntilSeconds: expires } }
      : entity) }
    expect(actionsOf(downed)).toEqual([])
    expect(actionsOf({ ...downed, elapsedSeconds: expires })).toEqual([before])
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

  it('resolves scene-specific story dock and nameplate defaults without overriding saved preferences', () => {
    const scenarios = createDefaultWorldScenarios('zh-CN')
    const jttw = startWorldScenario(scenarios.find(item => item.id === LONG_ROAD_ID)!)!
    const arthur = startWorldScenario(scenarios.find(item => item.id === 'scenario-arthur-holy-grail')!)!
    const odyssey = startWorldScenario(scenarios.find(item => item.id === 'scenario-odyssey-nostos')!)!
    const harryPotter = startWorldScenario(scenarios.find(item => item.id === 'scenario-harry-potter-philosophers-stone')!)!
    const siege = startWorldScenario(scenarios.find(item => item.id === 'scenario-castle-siege')!)!
    const arena = startWorldScenario(scenarios.find(item => item.id === 'scenario-siege-team-battle')!)!

    expect(resolveWorldSettings(jttw.world).autoOpenStoryDock).toBe(true)
    expect(resolveWorldSettings(arthur.world).autoOpenStoryDock).toBe(true)
    expect(resolveWorldSettings(odyssey.world).autoOpenStoryDock).toBe(true)
    expect(resolveWorldSettings(harryPotter.world).autoOpenStoryDock).toBe(true)
    expect(resolveWorldSettings(siege.world).autoOpenStoryDock).toBe(false)
    for (const { world } of [jttw, arthur, odyssey, harryPotter]) {
      expect(resolveWorldSettings(world)).toMatchObject({ showNameplates: true, showAllNameplates: true })
    }
    for (const { world } of [arena, siege]) {
      expect(resolveWorldSettings(world)).toMatchObject({ showNameplates: true, showAllNameplates: false })
    }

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
      expect(saveWorldSettings({ ...resolveWorldSettings(siege.world), showAllNameplates: true }, siege.world.scenarioAssetId)).toBe(true)
      expect(resolveWorldSettings(siege.world).showAllNameplates).toBe(true)
      expect(getDefaultWorldSettings(siege.world).showAllNameplates).toBe(false)
      expect(saveWorldSettings({ ...resolveWorldSettings(odyssey.world), showNameplates: false, showAllNameplates: false }, odyssey.world.scenarioAssetId)).toBe(true)
      expect(resolveWorldSettings(odyssey.world)).toMatchObject({ showNameplates: false, showAllNameplates: false })
      expect(getDefaultWorldSettings(odyssey.world)).toMatchObject({ showNameplates: true, showAllNameplates: true })
    } finally {
      if (originalWindow === undefined) delete (globalThis as { window?: unknown }).window
      else (globalThis as { window?: unknown }).window = originalWindow
    }
  })

  it('plays Journey to the West continuously from Ancient Temple to xy-ending-root-extinguished using only one-click story actions', () => {
    const { started, mainScenarioId, settle, actionsOf, clickAction, waitTimer } = createOneClickStoryDriver('scenario-journey-west-flaming-mountain')
    let w = settle(started.world, 0)
    const byKey = (key: string) => w.entities.find(e => e.autonomy.decisionKey === key)!

    // m1: Ancient Temple departure (interaction) — Xumi enclave must NOT leak prematurely
    expect(actionsOf(w).map(a => a.label)).toEqual(['古寺启程'])
    w = clickAction(w, '古寺启程')

    // m2: Enter White Bone Ridge (area-enter on escorted party member xy-tang!)
    const m2Actions = actionsOf(w)
    expect(m2Actions.map(a => a.label)).toEqual(['步入白虎岭'])
    expect(m2Actions[0].actorId).toBe(byKey('xy-wukong').id)
    expect(m2Actions[0].command.type).toBe('move')
    expect(m2Actions[0].companionCommands?.[0]?.entityId).toBe(byKey('xy-tang').id)
    w = clickAction(w, '步入白虎岭')

    // m3: Both reveal (interact) and strike (attack) choices appear -> reveal maiden to keep Tang's trust
    expect(actionsOf(w).map(a => a.label)).toEqual(['火眼揭穿村姑', '一棒打死村姑'])
    w = clickAction(w, '火眼揭穿村姑')

    // m4: Both reveal and strike choices appear -> reveal old woman
    expect(actionsOf(w).map(a => a.label)).toEqual(['火眼揭穿老妇', '二棒打死老妇'])
    w = clickAction(w, '火眼揭穿老妇')

    // The third disguise now offers both approaches. Only showing Master the evidence earns trust.
    expect(actionsOf(w).map(a => [a.label, a.command.type])).toEqual([['盘问老翁的红绳', 'interact'], ['逼出尸魔原形', 'attack']])
    const tang = byKey('xy-tang').id
    const monkey = byKey('xy-wukong').id
    const trust = (state: WorldState) => state.narrative.relationshipsByEntityId[tang][monkey].trust
    const forced = clickAction(w, '逼出尸魔原形')
    w = clickAction(w, '盘问老翁的红绳')
    expect(trust(forced)).toEqual(expect.any(Number))
    expect(trust(w)).toBe((trust(forced) ?? 0) + 10)
    expect(actionsOf(forced).map(a => a.label)).toEqual(['击杀白骨夫人'])

    // m6: defeat Bone Demon -> trust intact -> m7
    expect(actionsOf(w).map(a => a.label)).toEqual(['击杀白骨夫人'])
    w = clickAction(w, '击杀白骨夫人')

    // m7: Escort Tang to Earth-God Shrine
    const m7Actions = actionsOf(w)
    expect(m7Actions.map(a => a.label)).toEqual(['抵达土地庙'])
    expect(m7Actions[0].companionCommands?.[0]?.entityId).toBe(byKey('xy-tang').id)
    w = clickAction(w, '抵达土地庙')

    // m8: Box area-enter resolves to the remapped waypoint center before Banana Gate -> blown to Xumi -> auto-triggers s4-1!
    const bananaArea = w.scenarios.flatMap(sc => sc.areas ?? []).find(area => area.id === 'xy-area-banana-gate-front')!
    expect(bananaArea.shape.kind).toBe('box')
    const box = bananaArea.shape as Extract<typeof bananaArea.shape, { kind: 'box' }>
    const expectedPoint = `point:${Number(((box.minX + box.maxX) / 2).toFixed(2))},0.4,${Number(((box.minZ + box.maxZ) / 2).toFixed(2))}`
    const m8Actions = actionsOf(w)
    expect(m8Actions.map(a => a.label)).toEqual(['一借芭蕉扇'])
    expect(m8Actions[0].command).toMatchObject({ type: 'move', target: { kind: 'waypoint', id: expectedPoint } })
    w = clickAction(w, '一借芭蕉扇')

    // s4-2: Speak with Lingji Bodhisattva for Wind-Fixing Pearl -> teleports back to gate -> auto-triggers m9 (false fan)!
    expect(actionsOf(w).map(a => a.label)).toEqual(['求取定风丹'])
    w = clickAction(w, '求取定风丹')

    // m10: Test false fan at the Wall of Fire -> learns Red Boy news & Bull King location
    expect(actionsOf(w).map(a => a.label)).toEqual(['火焰墙前试扇'])
    w = clickAction(w, '火焰墙前试扇')

    // s5-1 -> s5-2 (share Red Boy news -> xy-clue-red-boy-peace!) -> s5-3 (press Bull King below 60% -> departs for banquet)
    expect(actionsOf(w).map(a => a.label)).toEqual(['访摩云洞'])
    w = clickAction(w, '访摩云洞')
    w = parseStoredWorldState(w, w.planId)!
    expect(actionsOf(w).map(a => a.label)).toEqual(['转告红孩儿近况', '向玉面公主强索芭蕉扇'])
    expect(getWorldStoryPendingTimer(w, actionsOf(w))).toMatchObject({ label: '兄弟反目', remainingSeconds: 20 })
    const pressed = clickAction(w, '向玉面公主强索芭蕉扇')
    expect(pressed.elapsedSeconds - w.elapsedSeconds).toBeLessThan(20)
    expect(pressed.narrative.cluesByEntityId[tang]?.some(clue => clue.id === 'xy-clue-red-boy-peace')).toBe(false)
    expect(actionsOf(pressed).map(a => a.label)).toEqual(['与牛王过招'])
    const invited = waitTimer(pressed, '牛王赴碧波潭宴')
    expect(actionsOf(invited).map(a => a.label)).toEqual(['化身牛王智取真扇'])
    w = clickAction(w, '转告红孩儿近况')
    expect(actionsOf(w).map(a => a.label)).toEqual(['与牛王过招'])
    expect(actionsOf(w)[0].command.type).toBe('attack')
    w = clickAction(w, '与牛王过招')

    // m11: Disguise as Bull King at Banana Gate to claim true fan
    expect(actionsOf(w).map(a => a.label)).toEqual(['化身牛王智取真扇'])
    w = clickAction(w, '化身牛王智取真扇')

    // s5-4: Return to Earth-God Shrine -> False Bajie ambush -> s5-5: subdue Bull King below 20% -> xy-bull-redeemed!
    expect(actionsOf(w).map(a => a.label)).toEqual(['携扇回土地庙会合'])
    w = clickAction(w, '携扇回土地庙会合')
    expect(actionsOf(w).map(a => a.label)).toEqual(['降伏牛魔王'])
    expect(actionsOf(w)[0].command.type).toBe('attack')
    w = clickAction(w, '降伏牛魔王')

    // m12: Extinguish Flaming Mountain -> xy-ending-root-extinguished!
    expect(actionsOf(w).map(a => a.label)).toEqual(['三扇熄火过山'])
    w = clickAction(w, '三扇熄火过山')
    expect(w.scenarios.find(sc => sc.id === mainScenarioId)?.outcomeId).toBe('xy-ending-root-extinguished')
    expect(getWorldStoryEnding(w)?.outcomeId).toBe('xy-ending-root-extinguished')
    expect(w.scenarios.find(sc => sc.id === mainScenarioId)?.graphState?.ended).toBe(true)
  })

  it('plays Journey to the West banishment, natural Bowl Cave discovery, rescue, reconciliation, and scattered routes', () => {
    const { started, mainScenarioId, settle, actionsOf, clickAction, waitTimer } = createOneClickStoryDriver('scenario-journey-west-flaming-mountain')
    let w = settle(started.world, 0)
    const byKey = (state: WorldState, key: string) => state.entities.find(e => e.autonomy.decisionKey === key)!
    const findLine = (state: WorldState, nodeId: string) => state.scenarios.find(sc => sc.graph.nodes.some(n => n.id === nodeId))

    // Classic novel path: strike both maiden and old woman -> banished after defeating Bone Demon
    w = clickAction(w, '古寺启程')
    w = clickAction(w, '步入白虎岭')
    w = clickAction(w, '一棒打死村姑')
    w = clickAction(w, '二棒打死老妇')
    w = clickAction(w, '逼出尸魔原形')
    w = clickAction(w, '击杀白骨夫人')

    // Controller switches to Bajie; the ambush is discovered on foot, not offered.
    expect(byKey(w, 'xy-bajie').controller).toBe('player')
    expect(actionsOf(w).map(a => a.label)).toEqual(['抵达土地庙'])

    // The door starts open for exploration and locks only after the abduction.
    const door = w.hiddenTargets.find(t => t.kind === 'brick')!
    expect(started.plan.bricks.some(b => b.id === door.id)).toBe(true)
    // Reproduce the live player handoff at the north bend of the ridge.
    // The fast-forward driver used to teleport both actors through this
    // segment, masking a permanent path failure below the road at y=0.
    const pine = w.scenarios.flatMap(sc => sc.areas ?? []).find(a => a.id === 'xy-area-black-pine')!
    if (pine.shape.kind !== 'box') throw new Error('Missing Black Pine box')
    const dx = pine.shape.minX - 19
    const dz = pine.shape.minZ + 6
    const bajie = byKey(w, 'xy-bajie')
    w = { ...w, entities: w.entities.map(e => e.id === bajie.id
      ? { ...e, transform: { ...e.transform, x: dx + 42.868, y: 0.4, z: dz - 3.843 } } : e) }
    w = parseStoredWorldState(JSON.parse(JSON.stringify(w)), w.planId)!
    expect(actionsOf(w).map(a => a.label)).toEqual(['抵达土地庙'])
    expect(byKey(w, 'xy-tang').activeCommand ?? byKey(w, 'xy-tang').commandQueue[0]).toMatchObject({
      type: 'follow', target: { kind: 'entity', id: bajie.id },
    })

    // Issue both the actor and escort's actions as in the Story Dock,
    // leaving NPCs active rather than injecting area-enter or talk events.
    const playToNextChoice = (state: WorldState, label: string, nextLabel: string, maxSeconds = 58) => {
      const action = actionsOf(state).find(a => a.label === label)
      const orders = action ? [{ entityId: action.actorId, command: action.command }, ...(action.companionCommands ?? [])]
        : label === 'ordinary navigation' ? [{
          entityId: bajie.id,
          command: { type: 'move' as const, target: { kind: 'waypoint' as const, id: `point:${dx + 22.5},0.4,${dz}` } },
        }] : []
      expect(orders.length, label).toBeGreaterThan(0)
      let current = state
      for (const { entityId, command } of orders) {
        const issued = issueWorldEntityCommand(current, entityId, command, target =>
          target.kind === 'structure' ? started.plan.structures!.some(s => s.id === target.id)
            : target.kind === 'waypoint' ? target.id.startsWith('point:')
              : target.kind === 'entity' && state.entities.some(e => e.id === target.id), 'replace')
        expect(issued.ok).toBe(true)
        current = { ...issued.world, paused: false }
      }
      for (let i = 0; i < maxSeconds / 0.16; i++) {
        const step = stepWorldSimulation(current, started.plan.bricks, 0.16, started.plan.structures)
        current = settle(step, step.elapsedSeconds)
        if (actionsOf(current).some(a => a.label === nextLabel)) return current
      }
      throw new Error(`Failed to reach ${nextLabel} from ${label}`)
    }
    w = playToNextChoice(w, 'ordinary navigation', '绕到后洞照月井', 35)
    expect(w.events.some(event => event.type === 'area-enter' && event.actorId === byKey(w, 'xy-tang').id && event.targetId === pine.id)).toBe(true)
    expect(byKey(w, 'xy-bajie').transform.x).toBeLessThan(dx + 38)
    expect(w.hiddenTargets).not.toContainEqual(door)
    expect(actionsOf(w).map(a => a.label)).toEqual(['力克黄袍怪直救师父', '八戒败阵·小白龙劝请大圣', '绕到后洞照月井'])

    // The peaceful route is actionable only after arriving at the well. A
    // save between reading the reflection and speaking preserves the clue.
    {
      const diverted = playToNextChoice(w, '绕到后洞照月井', '沿青灯走到照月井')
      expect(actionsOf(diverted).map(a => a.label)).toEqual(['沿青灯走到照月井'])
      const atWell = playToNextChoice(diverted, '沿青灯走到照月井', '唤出奎木狼真名')
      expect(byKey(atWell, 'xy-bajie').areaIds).toContain('xy-area-moonwell')
      expect(atWell.hiddenTargets).not.toContainEqual(door)
      const restored = parseStoredWorldState(JSON.parse(JSON.stringify(atWell)), atWell.planId)!
      expect(findLine(restored, 'xy-s2-1')?.graphState?.tokens.some(t => t.nodeId === 'xy-s2-2-summon')).toBe(true)
      expect(restored.narrative.cluesByEntityId[byKey(restored, 'xy-tang').id]).toContainEqual(expect.objectContaining({ id: 'xy-clue-moonwell' }))
      expect(actionsOf(restored).map(a => a.label)).toEqual(['唤出奎木狼真名'])
      const freed = playToNextChoice(restored, '唤出奎木狼真名', '抵达土地庙')
      expect(freed.hiddenTargets).toContainEqual(door)
      expect(byKey(freed, 'xy-yellow-robe').health).toBe(byKey(w, 'xy-yellow-robe').health)
      expect(findLine(freed, 'xy-s2-1')?.outcomeId).toBe('xy-bowl-without-monkey')
      expect(actionsOf(freed).map(a => a.label)).toEqual(['抵达土地庙'])
    }

    // Branch A: Direct rescue without Wukong -> xy-bowl-without-monkey -> Earth-God Shrine -> xy-ending-scattered!
    {
      let directW = clickAction(w, '力克黄袍怪直救师父')
      expect(directW.hiddenTargets).toContainEqual(door)
      expect(findLine(directW, 'xy-s2-1')?.outcomeId).toBe('xy-bowl-without-monkey')
      expect(actionsOf(directW).map(a => a.label)).toEqual(['抵达土地庙'])
      directW = clickAction(directW, '抵达土地庙')
      expect(directW.scenarios.find(sc => sc.id === mainScenarioId)?.outcomeId).toBe('xy-ending-scattered')
      expect(directW.scenarios.find(sc => sc.id === mainScenarioId)?.graphState?.ended).toBe(true)
    }

    // Branch B: Retreat -> White Horse turns dragon -> recall Wukong -> rescue -> reconcile -> Heavenly Troops -> xy-ending-united!
    w = clickAction(w, '八戒败阵·小白龙劝请大圣')
    expect(byKey(w, 'xy-white-horse').definitionId).toBe('dragon')
    expect(actionsOf(w).map(a => a.label)).toEqual(['重创黄袍怪救出师父', '腾云赴花果山'])
    expect(getWorldStoryPendingTimer(w)?.nodeId).toBe('xy-s2-2-horse-revert-wait')
    expect(getWorldStoryPendingTimer(w, actionsOf(w))).toBeUndefined()

    w = clickAction(w, '腾云赴花果山')
    expect(actionsOf(w).map(a => a.label)).toEqual(['重创黄袍怪救出师父', '义激美猴王'])

    w = clickAction(w, '义激美猴王')
    expect(byKey(w, 'xy-wukong').controller).toBe('player')
    expect(actionsOf(w).map(a => a.label)).toEqual(['重创黄袍怪救出师父'])

    w = clickAction(w, '重创黄袍怪救出师父')
    expect(w.hiddenTargets).toContainEqual(door)
    expect(findLine(w, 'xy-s2-1')?.outcomeId).toBe('xy-bowl-with-monkey')
    expect(actionsOf(w).map(a => a.label)).toEqual(['抵达土地庙', '师徒和好'])

    w = clickAction(w, '师徒和好')
    expect(findLine(w, 'xy-s3-1')?.outcomeId).toBe('xy-return-reconciled')
    expect(getWorldStoryEnding(w)).toBeUndefined()
    expect(actionsOf(w).map(a => a.label)).toEqual(['抵达土地庙'])

    // Continue through Flaming Mountain taking the anger/Heavenly Troops route (xy-bull-subdued -> xy-ending-united)
    w = clickAction(w, '抵达土地庙')
    w = clickAction(w, '一借芭蕉扇')
    w = clickAction(w, '求取定风丹')
    w = clickAction(w, '火焰墙前试扇')
    w = clickAction(w, '访摩云洞')
    w = waitTimer(w, '兄弟反目')
    w = clickAction(w, '与牛王过招')
    w = clickAction(w, '化身牛王智取真扇')
    w = clickAction(w, '携扇回土地庙会合')
    w = clickAction(w, '降伏牛魔王')
    expect(findLine(w, 'xy-s5-1')?.outcomeId).toBe('xy-bull-subdued')
    expect(actionsOf(w).map(a => a.label)).toEqual(['三扇熄火过山'])

    w = clickAction(w, '三扇熄火过山')
    expect(w.scenarios.find(sc => sc.id === mainScenarioId)?.outcomeId).toBe('xy-ending-united')
    expect(w.scenarios.find(sc => sc.id === mainScenarioId)?.graphState?.ended).toBe(true)
  }, 30_000)

  it('walks the full Arthur cast opening past the plinth and to the throne without injecting events', () => {
    let seq = 1
    const { world, plan } = startWorldScenario(createArthurScenario(), prefix => `${prefix}-${seq++}`)!
    expect(world.entities).toHaveLength(25)
    const options = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false }
    let state = advanceWorldScenarios({ ...world, paused: false }, { enableAi: false, plan })
    const arthur = () => state.entities.find(e => e.autonomy.decisionKey === 'ar-arthur')!
    const actions = () => getWorldStoryActions(state, plan.structures)
    const play = (label: string, next: string) => {
      const action = actions().find(a => a.label === label)!
      const issued = issueWorldEntityCommand(state, action.actorId, action.command, target =>
        target.kind === 'waypoint' ? target.id.startsWith('point:')
          : target.kind === 'entity' && state.entities.some(e => e.id === target.id && e.health > 0), 'replace')
      expect(issued.ok, label).toBe(true)
      state = advanceWorldScenarios(issued.world, { enableAi: false, plan })
      const until = state.elapsedSeconds + 25
      while (state.elapsedSeconds < until) {
        const speaking = state.scenarios.find(s => graphHasDialogueToken(s))
        if (!speaking && actions().some(a => a.label === next)) return
        state = advanceWorldSimulationSteps({ ...state, paused: false }, plan, speaking ? 4 : 1, options)
        if (speaking) state = advanceWorldScenarioDialogue(state, speaking.id, { enableAi: false, plan })
      }
      throw new Error(`${label} → ${next}: ${arthur().navigation.status}`)
    }
    play('询问石中剑预言', '拔出石中剑')
    expect(arthur().areaIds).not.toContain('ar-area-sword-stone')
    state = parseStoredWorldState(JSON.parse(JSON.stringify(state)), state.planId)!
    play('拔出石中剑', '卡美洛加冕')
    expect(arthur().areaIds).toContain('ar-area-sword-stone')
    expect(actions().map(a => a.label)).toContain('湖中仙女授剑')
    play('卡美洛加冕', '高文入席')
    expect(arthur().areaIds).toContain('ar-area-throne')
  }, 30_000)

  it('plays King Arthur continuously from Sword Square to ar-ending-golden-age using only one-click story actions and timer waits', () => {
    const { started, mainScenarioId, settle, actionsOf, clickAction, waitTimer } = createOneClickStoryDriver('scenario-arthur-holy-grail')
    let w = settle(started.world, 0)

    // ar-m1 -> ar-m2 (circle area-enter) -> ar-m3 (box area-enter)
    expect(actionsOf(w).map(a => a.label)).toEqual(['询问石中剑预言'])
    w = clickAction(w, '询问石中剑预言')

    const swordArea = w.scenarios.flatMap(sc => sc.areas ?? []).find(area => area.id === 'ar-area-sword-stone')!
    expect(swordArea.shape.kind).toBe('circle')
    const circle = swordArea.shape as Extract<typeof swordArea.shape, { kind: 'circle' }>
    const expectedSwordPoint = `point:${circle.x},0.4,${circle.z - 2}`
    const m2Actions = actionsOf(w)
    expect(m2Actions.map(a => a.label)).toEqual(['拔出石中剑'])
    expect(m2Actions[0].command).toMatchObject({ type: 'move', target: { kind: 'waypoint', id: expectedSwordPoint } })
    w = clickAction(w, '拔出石中剑')

    // After m2, both ar-m3 (Coronation) and ar-s5-1 (Excalibur at lake shore) are available
    expect(actionsOf(w).map(a => a.label)).toEqual(['卡美洛加冕', '湖中仙女授剑'])
    w = clickAction(w, '卡美洛加冕')

    // Recruit full Round Table (s1-1 Gawain -> s1-2 Lancelot -> s1-3 Percival -> ar-table-full)
    expect(actionsOf(w).map(a => a.label)).toContain('高文入席')
    w = clickAction(w, '高文入席')
    expect(actionsOf(w).map(a => a.label)).toContain('湖上骑士入队')
    w = clickAction(w, '湖上骑士入队')
    expect(actionsOf(w).map(a => a.label)).toContain('招募珀西瓦尔')
    w = clickAction(w, '招募珀西瓦尔')

    // Lancelot & Guinevere side quest (s3-1 -> s3-2 loyal -> ar-lancelot-loyal)
    expect(actionsOf(w).map(a => a.label)).toContain('宫廷初见')
    w = clickAction(w, '宫廷初见')
    expect(actionsOf(w).map(a => a.label)).toContain('向王立誓守忠')
    w = clickAction(w, '向王立誓守忠')

    // Excalibur & Morgan le Fay side quest (s5-1 -> s5-2 -> s5-3 -> s5-4 -> s5-5 -> recovers scabbard & Mordred's letter!)
    w = clickAction(w, '湖中仙女授剑')
    w = clickAction(w, '摩根骗走剑鞘')
    w = clickAction(w, '斩破荆棘结界')
    w = clickAction(w, '闯入摩根大厅')
    expect(actionsOf(w).map(a => a.label)).toContain('重创摩根迫其逃遁')
    w = clickAction(w, '重创摩根迫其逃遁')

    // Green Knight's Wager side quest (s2-1 -> s2-2 -> s2-3 -> s2-4 confess -> ar-clue-gawain-humility)
    w = clickAction(w, '圣诞宴挑战')
    w = clickAction(w, '获赠绿腰带')
    w = clickAction(w, '抵达绿礼拜堂')
    w = clickAction(w, '坦白绿腰带')

    // Main m4 -> m5 (pure 6s stage-timer!) -> m6 + s4-1 (Wasteland & Mordred stays as regent)
    expect(actionsOf(w).map(a => a.label)).toEqual(['危险席位显现'])
    w = clickAction(w, '危险席位显现')
    expect(actionsOf(w)).toEqual([])
    w = waitTimer(w, '圣杯显现')

    expect(actionsOf(w).map(a => a.label)).toEqual(['踏入荒原'])
    w = clickAction(w, '踏入荒原')

    // Exile Mordred with Morgan's letter (ar-mordred-exiled) before finishing the Grail quest!
    expect(actionsOf(w).map(a => a.label)).toEqual(['觐见渔夫王', '凭密信放逐莫德雷德'])
    w = clickAction(w, '凭密信放逐莫德雷德')

    // m7 (Fisher King) -> m8 (humble passage via Gawain's humility!) -> m9 (Percival asks!) -> m10 (Corbenic Golden Age!)
    expect(actionsOf(w).map(a => a.label)).toEqual(['觐见渔夫王'])
    w = clickAction(w, '觐见渔夫王')
    expect(actionsOf(w).map(a => a.label)).toEqual(['谦卑者通过'])
    w = clickAction(w, '谦卑者通过')
    expect(actionsOf(w).map(a => a.label)).toEqual(['珀西瓦尔发问'])
    w = clickAction(w, '珀西瓦尔发问')
    expect(actionsOf(w).map(a => a.label)).toEqual(['圆桌永固'])
    w = clickAction(w, '圆桌永固')

    expect(w.scenarios.find(sc => sc.id === mainScenarioId)?.outcomeId).toBe('ar-ending-golden-age')
    expect(w.scenarios.find(sc => sc.id === mainScenarioId)?.graphState?.ended).toBe(true)
    expect(w.entities.find(e => e.autonomy.decisionKey === 'ar-galahad')?.controller).toBe('player')
  })

  it('plays King Arthur Mordred rebellion and Camlann battle branches (both scabbard-survived and tragedy) via one-click actions', () => {
    // Route A: Court scandal exposed + Excalibur scabbard recovered -> Mordred rebels -> Camlann victory (ar-ending-camlann-survived)
    {
      const { started, mainScenarioId, settle, actionsOf, clickAction, waitTimer } = createOneClickStoryDriver('scenario-arthur-holy-grail')
      const findLine = (state: WorldState, nodeId: string) => state.scenarios.find(sc => sc.graph.nodes.some(n => n.id === nodeId))
      let w = settle(started.world, 0)

      w = clickAction(w, '询问石中剑预言')
      w = clickAction(w, '拔出石中剑')
      w = clickAction(w, '卡美洛加冕')
      w = clickAction(w, '高文入席')
      w = clickAction(w, '湖上骑士入队')
      w = clickAction(w, '招募珀西瓦尔')

      // Recover Excalibur scabbard from Morgan le Fay
      w = clickAction(w, '湖中仙女授剑')
      w = clickAction(w, '摩根骗走剑鞘')
      w = clickAction(w, '斩破荆棘结界')
      w = clickAction(w, '闯入摩根大厅')
      w = clickAction(w, '重创摩根迫其逃遁')

      // Expose court scandal so Mordred gains ar-clue-lancelot-secret
      w = clickAction(w, '宫廷初见')
      expect(actionsOf(w).map(a => a.label)).toContain('宫廷流言败露')
      w = clickAction(w, '宫廷流言败露')
      expect(findLine(w, 'ar-s3-1')?.outcomeId).toBe('ar-lancelot-exposed')

      // March to Wasteland -> Mordred stays as regent; both exile and rebellion confrontation appear!
      w = clickAction(w, '危险席位显现')
      w = waitTimer(w, '圣杯显现')
      w = clickAction(w, '踏入荒原')
      expect(actionsOf(w).map(a => a.label)).toContain('凭密信放逐莫德雷德')
      expect(actionsOf(w).map(a => a.label)).toContain('卡姆兰举旗叛乱')

      // Trigger Mordred's rebellion directly via one-click court confrontation
      w = clickAction(w, '卡姆兰举旗叛乱')
      expect(findLine(w, 'ar-s4-1')?.outcomeId).toBe('ar-mordred-rebelled')

      // Complete Fisher King -> Chapel Perilous (fight Black Knights) -> Percival asks -> Corbenic redirects to Camlann!
      w = clickAction(w, '觐见渔夫王')
      expect(actionsOf(w).map(a => a.label)).toContain('力战黑骑士')
      w = clickAction(w, '力战黑骑士')
      w = clickAction(w, '珀西瓦尔发问')
      expect(actionsOf(w).map(a => a.label)).toContain('莫德雷德叛乱·转战卡姆兰')
      w = clickAction(w, '莫德雷德叛乱·转战卡姆兰')

      // Battle of Camlann: with scabbard, one-click attack targets Mordred -> ar-ending-camlann-survived!
      expect(actionsOf(w).map(a => a.label)).toEqual(['剑鞘护王·击杀莫德雷德', '圣诞宴挑战'])
      expect(actionsOf(w)[0].command.type).toBe('attack')
      w = clickAction(w, '剑鞘护王·击杀莫德雷德')
      expect(w.scenarios.find(sc => sc.id === mainScenarioId)?.outcomeId).toBe('ar-ending-camlann-survived')
      expect(w.scenarios.find(sc => sc.id === mainScenarioId)?.graphState?.ended).toBe(true)
      expect(findLine(w, 'ar-s2-1')?.haltedAtSeconds).toBeDefined()
    }

    // Route B: No Excalibur scabbard + 360s regency timeout -> Camlann tragedy (ar-ending-camlann)
    {
      const { started, mainScenarioId, settle, actionsOf, clickAction, waitTimer } = createOneClickStoryDriver('scenario-arthur-holy-grail')
      let w = settle(started.world, 0)

      w = clickAction(w, '询问石中剑预言')
      w = clickAction(w, '拔出石中剑')
      w = clickAction(w, '卡美洛加冕')
      w = clickAction(w, '危险席位显现')
      w = waitTimer(w, '圣杯显现')
      w = clickAction(w, '踏入荒原')

      // Let 360s regency countdown expire -> Mordred rebels
      w = waitTimer(w, '卡姆兰举旗叛乱')
      w = clickAction(w, '觐见渔夫王')
      w = clickAction(w, '力战黑骑士')
      expect(actionsOf(w).map(a => a.label)).toContain('亚瑟代为发问')
      w = clickAction(w, '亚瑟代为发问')
      expect(actionsOf(w).map(a => a.label)).toContain('莫德雷德叛乱·转战卡姆兰')
      w = clickAction(w, '莫德雷德叛乱·转战卡姆兰')

      // Without scabbard, Camlann battle exposes the tragedy action -> ar-ending-camlann!
      expect(actionsOf(w).map(a => a.label)).toContain('卡姆兰悲剧')
      w = clickAction(w, '卡姆兰悲剧')
      expect(w.scenarios.find(sc => sc.id === mainScenarioId)?.outcomeId).toBe('ar-ending-camlann')
      expect(w.scenarios.find(sc => sc.id === mainScenarioId)?.graphState?.ended).toBe(true)
      expect(w.entities.find(e => e.autonomy.decisionKey === 'ar-arthur')?.health).toBe(1)
    }
  })

  it('plays The Odyssey continuously from Troy Shore across golden homecoming and non-golden endings (fallen, ogygia, alone revenge)', () => {
    const { started, mainScenarioId, settle, actionsOf, clickAction, waitTimer } = createOneClickStoryDriver('scenario-odyssey-nostos')
    const findLine = (state: WorldState, nodeId: string) => state.scenarios.find(sc => sc.graph.nodes.some(n => n.id === nodeId))

    const finishIthacaViaOneClick = (startState: WorldState, battleLabel: string, expectedOutcome: string) => {
      let cur = startState
      expect(actionsOf(cur).map(a => a.label)).toEqual(['造访牧猪人欧迈俄斯庄院'])
      cur = clickAction(cur, '造访牧猪人欧迈俄斯庄院')
      cur = waitTimer(cur, '忒勒马科斯归来')
      expect(actionsOf(cur).map(a => a.label)).toEqual(['与忒勒马科斯父子相认'])
      cur = clickAction(cur, '与忒勒马科斯父子相认')

      // t3: Move to Ithaca Great Hall, then speak with Eurycleia
      expect(actionsOf(cur).map(a => a.label)).toEqual(['在正厅与老奶妈欧律克勒亚交谈'])
      expect(actionsOf(cur)[0].command.type).toBe('move')
      cur = clickAction(cur, '在正厅与老奶妈欧律克勒亚交谈')
      expect(actionsOf(cur).map(a => a.label)).toEqual(['在正厅与老奶妈欧律克勒亚交谈'])
      expect(actionsOf(cur)[0].command.type).toBe('interact')
      cur = clickAction(cur, '在正厅与老奶妈欧律克勒亚交谈')

      // Wait for 8s beggar disguise timer if still active, then t4 (move to chamber + speak with Penelope)
      if (getWorldStoryPendingTimer(cur)?.label === '重披乞丐伪装') {
        cur = waitTimer(cur, '重披乞丐伪装')
      }
      expect(actionsOf(cur).map(a => a.label)).toEqual(['向佩涅罗珀请开弓赛'])
      expect(actionsOf(cur)[0].command.type).toBe('move')
      cur = clickAction(cur, '向佩涅罗珀请开弓赛')
      expect(actionsOf(cur).map(a => a.label)).toEqual(['向佩涅罗珀请开弓赛'])
      expect(actionsOf(cur)[0].command.type).toBe('interact')
      cur = clickAction(cur, '向佩涅罗珀请开弓赛')

      // m12: Step onto Bow Dais
      expect(actionsOf(cur).map(a => a.label)).toEqual(['登台拉弓穿十二斧'])
      cur = clickAction(cur, '登台拉弓穿十二斧')

      // m13: Reckoning in the Great Hall — alive-count attack action persists across all 7 enemies!
      for (let kill = 0; kill < 7; kill += 1) {
        const battleActions = actionsOf(cur)
        expect(battleActions.map(a => a.label)).toEqual([battleLabel])
        expect(battleActions[0].command.type).toBe('attack')
        cur = clickAction(cur, battleLabel)
      }
      expect(cur.scenarios.find(sc => sc.id === mainScenarioId)?.outcomeId).toBe(expectedOutcome)

      // m14: Final olive-tree bed reunion with Penelope preserves locked outcome
      expect(actionsOf(cur).map(a => a.label)).toEqual(['与佩涅罗珀婚床相认'])
      cur = clickAction(cur, '与佩涅罗珀婚床相认')
      expect(cur.scenarios.find(sc => sc.id === mainScenarioId)?.graphState?.ended).toBe(true)
      expect(cur.scenarios.find(sc => sc.id === mainScenarioId)?.outcomeId).toBe(expectedOutcome)
      return cur
    }

    // --- Route 1: Full Golden Crew Homecoming (Troy Shore -> Ithaca Olive-Tree Bed, 100% unbroken) ---
    let w = settle(started.world, 0)

    // m1: Troy Shore
    expect(actionsOf(w).map(a => a.label)).toEqual(['特洛伊整军出航'])
    w = clickAction(w, '特洛伊整军出航')

    // m2: Cyclops Cave (offers both slay & Nobody ruse)
    expect(actionsOf(w).map(a => a.label)).toEqual(['力杀独眼巨人', '献酒行「无人」之计'])
    const atCyclopsCave = w

    // Non-golden Ending A: 葬身巨人洞 (slaying Polyphemus seals the boulder forever -> od-ending-fallen)
    {
      const fallen = clickAction(atCyclopsCave, '力杀独眼巨人')
      expect(fallen.scenarios.find(sc => sc.id === mainScenarioId)?.outcomeId).toBe('od-ending-fallen')
      expect(fallen.scenarios.find(sc => sc.id === mainScenarioId)?.graphState?.ended).toBe(true)
      expect(findLine(fallen, 'od-c1')?.haltedAtSeconds).toBeDefined()
      expect(findLine(fallen, 'od-t1')?.haltedAtSeconds).toBeDefined()
      expect(actionsOf(fallen)).toEqual([])
    }

    // Unlike the other scripted branch checks, this action must walk the
    // giant to the inside face. Do not inject an interaction or skip that delay.
    const wine = actionsOf(w).find(action => action.label === '献酒行「无人」之计')
    if (wine?.command.type !== 'interact') throw new Error('Missing the Cyclops wine interaction')
    const giantId = wine.command.target.id
    const boulder = started.plan.structures?.find(structure => structure.name === '封洞巨石')
    if (!boulder) throw new Error('Missing the physical cave seal')
    const gateOpen = (state: WorldState) => state.hiddenTargets.some(t => t.kind === 'structure' && t.id === boulder.id)
    const hasClue = (state: WorldState) => state.narrative.cluesByEntityId[wine.actorId]?.some(clue => clue.id === 'od-clue-nobody') ?? false
    const giantAtStone = (state: WorldState) => state.entities.find(e => e.id === giantId)?.areaIds?.includes('od-area-cyclops-brace') ?? false
    const order = issueWorldEntityCommand(w, wine.actorId, wine.command, undefined, 'replace')
    expect(order.ok).toBe(true)
    const paused = w.paused
    w = { ...order.world, paused: false }
    const engine = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false }
    for (let tick = 0; tick < 150 && !gateOpen(w); tick++) {
      expect(hasClue(w)).toBe(false)
      const pressed = giantAtStone(w)
      const dialogue = w.scenarios.find(sc => sc.graphState?.tokens.some(token => token.status === 'dialogue'))
      if (dialogue) w = advanceWorldScenarioDialogue(w, dialogue.id, { plan: started.plan })
      w = advanceWorldSimulationSteps(w, started.plan, 1, engine)
      if (gateOpen(w)) expect(pressed).toBe(true)
    }
    expect(gateOpen(w)).toBe(true)
    expect(hasClue(w)).toBe(true)
    expect(w.scenarios.find(sc => sc.id === mainScenarioId)?.graphState?.nodeRunCounts['od-m2-guide']).toBeUndefined()
    w = { ...w, paused }
    // 25s sail window: optional boast approach + active sail countdown
    expect(actionsOf(w).map(a => a.label)).toContain('向独眼巨人报出真名夸口')
    w = waitTimer(w, '启航前往风神岛')

    // m3: Aeolia Hall
    expect(actionsOf(w).map(a => a.label)).toEqual(['拜见风神埃俄罗斯'])
    w = clickAction(w, '拜见风神埃俄罗斯')

    // m4 + c1: Black Ship Deck (guard bag -> early sail without 40s wait)
    expect(actionsOf(w).map(a => a.label)).toEqual(['安排轮班守住风袋'])
    w = clickAction(w, '安排轮班守住风袋')
    expect(actionsOf(w).map(a => a.label)).toEqual(['守住风袋顺风启航'])
    w = clickAction(w, '守住风袋顺风启航')

    // h1-woods -> h1 -> m5 -> c2 -> sail to Underworld
    expect(actionsOf(w).map(a => a.label)).toEqual(['踏入喀耳刻橡树林'])
    w = clickAction(w, '踏入喀耳刻橡树林')
    expect(actionsOf(w).map(a => a.label)).toEqual(['向赫耳墨斯求取魔草'])
    w = clickAction(w, '向赫耳墨斯求取魔草')
    expect(actionsOf(w).map(a => a.label)).toEqual(['携魔草进见喀耳刻'])
    w = clickAction(w, '携魔草进见喀耳刻')
    expect(actionsOf(w).map(a => a.label)).toEqual(['唤醒醉卧东廊的埃尔佩诺尔'])
    w = clickAction(w, '唤醒醉卧东廊的埃尔佩诺尔')
    w = waitTimer(w, '启航前往冥府入口')

    // m6: Underworld Pit -> sail to Siren Reef
    expect(actionsOf(w).map(a => a.label)).toEqual(['冥府祭坑问卜'])
    w = clickAction(w, '冥府祭坑问卜')
    w = waitTimer(w, '启航前往塞壬礁')

    // c3 + m7: Siren Reef (bind to mast -> hear song -> 12s restore ctrl -> 15s sail to Strait)
    expect(actionsOf(w).map(a => a.label)).toEqual(['全员塞蜡驶过塞壬礁', '令船员将自己绑上桅杆'])
    const playQuayOrder = (label: string, ready: () => boolean) => {
      const action = actionsOf(w).find(action => action.label === label)
      if (!action) throw new Error(`Missing Siren quay action: ${label}`)
      const order = issueWorldEntityCommand(w, action.actorId, action.command, target =>
        target.kind === 'waypoint' || w.entities.some(entity => entity.id === target.id), 'replace')
      expect(order.ok).toBe(true)
      const paused = w.paused
      w = { ...order.world, paused: false }
      for (let tick = 0; tick < 180 && !ready(); tick++) {
        const dialogue = w.scenarios.find(sc => sc.graphState?.tokens.some(token => token.status === 'dialogue'))
        if (dialogue) w = advanceWorldScenarioDialogue(w, dialogue.id, { plan: started.plan })
        w = advanceWorldSimulationSteps(w, started.plan, 1, engine)
      }
      expect(ready(), label).toBe(true)
      w = { ...w, paused }
    }
    // The dock action checks the hero's area, not the mate's position. Use
    // actual interaction range and then walk the planks, rather than moving
    // the hero into the mate's occupied cell like the synthetic branch driver.
    playQuayOrder('令船员将自己绑上桅杆', () => actionsOf(w).some(a => a.label === '绑缚桅杆聆听塞壬'))
    expect(actionsOf(w).map(a => a.label)).toEqual(['绑缚桅杆聆听塞壬'])
    playQuayOrder('绑缚桅杆聆听塞壬', () => getWorldStoryPendingTimer(w)?.label === '解开桅杆绳索')
    w = waitTimer(w, '解开桅杆绳索')
    w = waitTimer(w, '驶入斯库拉海峡')

    // m8: Strait of Scylla & Charybdis (offers both South & North channels)
    expect(actionsOf(w).map(a => a.label)).toEqual(['南航道·卡律布狄斯漩涡', '北航道·斯库拉绝壁'])
    w = clickAction(w, '北航道·斯库拉绝壁')
    w = waitTimer(w, '靠泊太阳神岛')

    // Snapshot at Thrinacia Dock for non-golden Ogygia & Alone Revenge branches
    const atThrinaciaDock = w

    // m9 + c4: At Thrinacia Dock, in-area approach offers move to pasture + slaughter option!
    expect(actionsOf(w).map(a => a.label)).toEqual(['神牛遇害·天怒沉船', '劝服船员立誓不碰神牛'])
    // First click walks into pasture (escorting Eurylochus); second click talks to Eurylochus!
    expect(actionsOf(w).find(a => a.label === '劝服船员立誓不碰神牛')?.command.type).toBe('move')
    w = clickAction(w, '劝服船员立誓不碰神牛')
    expect(actionsOf(w).find(a => a.label === '劝服船员立誓不碰神牛')?.command.type).toBe('interact')
    w = clickAction(w, '劝服船员立誓不碰神牛')
    expect(actionsOf(w).map(a => a.label)).toEqual(['神牛遇害·天怒沉船', '守誓回船直航伊萨卡'])
    w = clickAction(w, '守誓回船直航伊萨卡')

    // Golden Ithaca finale: crew homecoming (od-ending-crew-homecoming)
    w = finishIthacaViaOneClick(w, '率船员全歼求婚者', 'od-ending-crew-homecoming')
    expect(findLine(w, 'od-h2')?.haltedAtSeconds).toBeDefined()

    // --- Non-golden Shipwreck -> Ogygia (m10) ---
    const onOgygia = clickAction(atThrinaciaDock, '神牛遇害·天怒沉船')
    expect(actionsOf(onOgygia).map(a => a.label)).toEqual(['走入岩洞·长留仙岛', '走上木筏中央启程归乡'])

    // Non-golden Ending B: 卡吕普索岛不死囚徒 (enter Calypso's cave -> od-ending-ogygia)
    {
      const stayed = clickAction(onOgygia, '走入岩洞·长留仙岛')
      expect(stayed.scenarios.find(sc => sc.id === mainScenarioId)?.outcomeId).toBe('od-ending-ogygia')
      expect(stayed.scenarios.find(sc => sc.id === mainScenarioId)?.graphState?.ended).toBe(true)
      expect(findLine(stayed, 'od-t1')?.haltedAtSeconds).toBeDefined()
      expect(findLine(stayed, 'od-c1')?.haltedAtSeconds).toBeDefined()
      expect(actionsOf(stayed)).toEqual([])
    }

    // Non-golden Ending C: 孤身复仇 (board raft -> lone Ithaca homecoming -> 7-suitor reckoning -> m14 reunion)
    {
      let alone = clickAction(onOgygia, '走上木筏中央启程归乡')
      const onboard = alone.entities.find(entity => entity.controller === 'player')!
      expect(onboard.areaIds).toContain('od-area-ogygia-raft')
      expect(onboard.transform.y).toBeCloseTo(0.4)
      expect(findLine(alone, 'od-m10')?.graphState?.nodeRunCounts['od-m10-tp-ithaca']).toBeUndefined()
      alone = waitTimer(alone, '乘木筏驶向伊萨卡')
      alone = finishIthacaViaOneClick(alone, '全歼盘踞正厅的求婚者', 'od-ending-alone-revenge')
      expect(findLine(alone, 'od-c1')?.haltedAtSeconds).toBeDefined()
    }
  })

  it('plays Harry Potter continuously from Great Hall to both hp-ending-trio-victory and hp-ending-solo-victory via one-click actions', () => {
    // Route 1: Golden Trio Victory (all 5 side quests + Trio Oath + Snape rescue + House Cup celebration)
    {
      const { started, mainScenarioId, settle, actionsOf, clickAction } = createOneClickStoryDriver('scenario-harry-potter-philosophers-stone')
      let w = settle(started.world, 0)

      expect(actionsOf(w).map(a => a.label)).toContain('聆听邓布利多开学警告')
      w = clickAction(w, '聆听邓布利多开学警告')
      w = clickAction(w, '邀请罗恩加入小队')
      w = clickAction(w, '向海格打听古灵阁传闻')

      // Troll crisis -> save Hermione -> recruit Hermione -> Trio Oath
      w = clickAction(w, '向麦格教授打听走廊异动')
      w = clickAction(w, '击退万圣节山地巨怪')
      w = clickAction(w, '邀请赫敏加入小队')
      w = clickAction(w, '结成格兰芬多铁三角誓言')

      // Library -> Quidditch stands hex -> Norbert music -> Forbidden Forest dark parasite
      w = clickAction(w, '前往图书馆查阅尼可·勒梅')
      w = clickAction(w, '在魁地奇球场对峙马尔福')
      w = clickAction(w, '追查魁地奇看台黑咒')
      w = clickAction(w, '重访海格小屋探望幼龙')
      w = clickAction(w, '安抚幼龙诺伯')
      w = clickAction(w, '接受海格委托调查禁林银血')
      w = clickAction(w, '击退禁林黑袍暗影')

      // Underground gauntlet: trust Snape -> lull Fluffy -> Ron chess sacrifice -> Hermione flame riddle -> Snape rescue -> Trio Victory -> Feast!
      expect(actionsOf(w).map(a => a.label)).toEqual(['带着黑咒线索对质斯内普'])
      w = clickAction(w, '带着黑咒线索对质斯内普')
      const musicRoute = '经西门外庭，进廊后为路威奏乐'
      expect(actionsOf(w).find(a => a.label === musicRoute)?.command.type).toBe('move')
      w = clickAction(w, musicRoute)
      expect(actionsOf(w).find(a => a.label === musicRoute)?.command.type).toBe('interact')
      w = clickAction(w, musicRoute)
      expect(actionsOf(w).map(a => a.label)).toContain('罗恩指挥弃子将军')
      w = clickAction(w, '罗恩指挥弃子将军')
      expect(actionsOf(w).map(a => a.label)).toEqual(['赫敏解开魔药火焰谜题'])
      w = clickAction(w, '赫敏解开魔药火焰谜题')
      w = clickAction(w, '穿过门槛，走进魔镜圣殿')
      expect(actionsOf(w).map(a => a.label)).toEqual(['揭穿黑魔法寄生并迎斯内普驰援'])
      w = clickAction(w, '揭穿黑魔法寄生并迎斯内普驰援')
      expect(actionsOf(w).map(a => a.label)).toEqual(['铁三角并肩击败奇洛'])
      w = clickAction(w, '铁三角并肩击败奇洛')
      expect(w.scenarios.find(sc => sc.id === mainScenarioId)?.outcomeId).toBe('hp-ending-trio-victory')

      expect(actionsOf(w).map(a => a.label)).toEqual(['参加学院杯庆典'])
      w = clickAction(w, '参加学院杯庆典')
      expect(w.scenarios.find(sc => sc.id === mainScenarioId)?.outcomeId).toBe('hp-ending-trio-victory')
      expect(w.scenarios.find(sc => sc.id === mainScenarioId)?.graphState?.ended).toBe(true)
    }

    // Route 2: Solo brute-force victory (zero side quests -> hp-ending-solo-victory + unfinished sides halted)
    {
      const { started, mainScenarioId, settle, clickAction } = createOneClickStoryDriver('scenario-harry-potter-philosophers-stone')
      const findLine = (state: WorldState, nodeId: string) => state.scenarios.find(sc => sc.graph.nodes.some(n => n.id === nodeId))
      let w = settle(started.world, 0)

      w = clickAction(w, '聆听邓布利多开学警告')
      w = clickAction(w, '向海格打听古灵阁传闻')
      w = clickAction(w, '前往图书馆查阅尼可·勒梅')
      w = clickAction(w, '前往魔药地牢对质斯内普')
      w = clickAction(w, '力战突破三头犬路威')
      w = clickAction(w, '击碎巫师棋白皇后')
      w = clickAction(w, '强行冲过魔法火焰门槛')
      w = clickAction(w, '穿过门槛，走进魔镜圣殿')
      w = clickAction(w, '在厄里斯魔镜前质问奇洛')
      w = clickAction(w, '正面击败奇洛夺回魔法石')
      expect(w.scenarios.find(sc => sc.id === mainScenarioId)?.outcomeId).toBe('hp-ending-solo-victory')
      expect(findLine(w, 'hp-s2-1')?.haltedAtSeconds).toBeDefined()
      expect(findLine(w, 'hp-s4-1')?.haltedAtSeconds).toBeDefined()

      w = clickAction(w, '参加学院杯庆典')
      expect(w.scenarios.find(sc => sc.id === mainScenarioId)?.outcomeId).toBe('hp-ending-solo-victory')
      expect(w.scenarios.find(sc => sc.id === mainScenarioId)?.graphState?.ended).toBe(true)
      expect(scenarioOutcomeCause(w.scenarios.find(sc => sc.id === mainScenarioId)!)?.title).toBe('结局 · 正面夺石')
    }
  })

  it('resolves complete bilingual (zh-CN / en-US) outcome banner titles via scenarioOutcomeCause for all four flagship scenarios', () => {
    const expectedOutcomes: Array<{
      assetId: string
      storylineIndex: number
      outcomeId: string
      zhTitle: string
      enTitle: string
    }> = [
      // Journey to the West (4 campaign endings)
      { assetId: LONG_ROAD_ID, storylineIndex: 0, outcomeId: 'xy-ending-scattered', zhTitle: '结局 · 师徒离散', enTitle: 'Ending · Fellowship Scattered' },
      { assetId: LONG_ROAD_ID, storylineIndex: 0, outcomeId: 'xy-ending-root-extinguished', zhTitle: '结局 · 断绝火根·师徒圆满', enTitle: 'Ending · Flame Root Extinguished' },
      { assetId: LONG_ROAD_ID, storylineIndex: 0, outcomeId: 'xy-ending-united', zhTitle: '结局 · 师徒齐心过火焰山', enTitle: 'Ending · Across Flaming Mountain Together' },
      { assetId: LONG_ROAD_ID, storylineIndex: 1, outcomeId: 'xy-ending-halted', zhTitle: '结局 · 取经中断', enTitle: 'Ending · Pilgrimage Halted' },
      // King Arthur (7 main endings)
      { assetId: 'scenario-arthur-holy-grail', storylineIndex: 0, outcomeId: 'ar-ending-golden-age', zhTitle: '结局 · 圆桌永固', enTitle: 'Ending · Golden Age of Camelot' },
      { assetId: 'scenario-arthur-holy-grail', storylineIndex: 0, outcomeId: 'ar-ending-galahad-grail', zhTitle: '结局 · 加拉哈德取得圣杯', enTitle: 'Ending · Galahad Achieves the Grail' },
      { assetId: 'scenario-arthur-holy-grail', storylineIndex: 0, outcomeId: 'ar-ending-wasteland-renewed', zhTitle: '结局 · 荒原复苏', enTitle: 'Ending · The Wasteland Renewed' },
      { assetId: 'scenario-arthur-holy-grail', storylineIndex: 0, outcomeId: 'ar-ending-grail-veiled', zhTitle: '结局 · 圣杯隐去', enTitle: 'Ending · The Grail Veiled' },
      { assetId: 'scenario-arthur-holy-grail', storylineIndex: 0, outcomeId: 'ar-ending-camlann-avalon', zhTitle: '结局 · 卡姆兰·提前离场', enTitle: 'Ending · Camlann · Borne to Avalon' },
      { assetId: 'scenario-arthur-holy-grail', storylineIndex: 0, outcomeId: 'ar-ending-camlann-survived', zhTitle: '结局 · 卡姆兰·剑鞘护王', enTitle: 'Ending · Camlann · Saved by the Scabbard' },
      { assetId: 'scenario-arthur-holy-grail', storylineIndex: 0, outcomeId: 'ar-ending-camlann', zhTitle: '结局 · 卡姆兰悲剧', enTitle: 'Ending · Tragedy of Camlann' },
      // The Odyssey (5 main endings)
      { assetId: 'scenario-odyssey-nostos', storylineIndex: 0, outcomeId: 'od-ending-fallen', zhTitle: '结局 · 葬身巨人洞', enTitle: 'Ending · Lost in the Cyclops’s Cave' },
      { assetId: 'scenario-odyssey-nostos', storylineIndex: 0, outcomeId: 'od-ending-ogygia', zhTitle: '结局 · 不死的囚徒', enTitle: 'Ending · Immortal Captive of Ogygia' },
      { assetId: 'scenario-odyssey-nostos', storylineIndex: 0, outcomeId: 'od-ending-athena-peace', zhTitle: '结局 · 雅典娜的和约', enTitle: 'Ending · Peace of Athena' },
      { assetId: 'scenario-odyssey-nostos', storylineIndex: 0, outcomeId: 'od-ending-crew-homecoming', zhTitle: '结局 · 与船员同归', enTitle: 'Ending · Homecoming With the Crew' },
      { assetId: 'scenario-odyssey-nostos', storylineIndex: 0, outcomeId: 'od-ending-alone-revenge', zhTitle: '结局 · 孤身复仇', enTitle: 'Ending · Lone King’s Reckoning' },
      // Harry Potter (3 main endings)
      { assetId: 'scenario-harry-potter-philosophers-stone', storylineIndex: 0, outcomeId: 'hp-ending-phoenix-rescue', zhTitle: '结局 · 凤凰救援', enTitle: 'Ending · Phoenix Rescue' },
      { assetId: 'scenario-harry-potter-philosophers-stone', storylineIndex: 0, outcomeId: 'hp-ending-trio-victory', zhTitle: '结局 · 铁三角完胜', enTitle: 'Ending · Triumph of the Trio' },
      { assetId: 'scenario-harry-potter-philosophers-stone', storylineIndex: 0, outcomeId: 'hp-ending-solo-victory', zhTitle: '结局 · 正面夺石', enTitle: 'Ending · Solo Victory' },
    ]

    const installed = new Map<string, ReturnType<typeof startWorldScenario>>()
    const install = (locale: 'zh-CN' | 'en-US', id: string) => {
      const key = locale + ':' + id
      let started = installed.get(key)
      if (!started) {
        const asset = createDefaultWorldScenario(locale, id)
        expect(asset).toBeDefined()
        started = startWorldScenario(asset!)
        expect(started).toBeDefined()
        installed.set(key, started)
      }
      return started!
    }

    for (const entry of expectedOutcomes) {
      const zhStarted = install('zh-CN', entry.assetId)
      const enStarted = install('en-US', entry.assetId)

      const zhLine = { ...zhStarted.world.scenarios[entry.storylineIndex], outcomeId: entry.outcomeId }
      const enLine = { ...enStarted.world.scenarios[entry.storylineIndex], outcomeId: entry.outcomeId }

      expect(scenarioOutcomeCause(zhLine)?.title, `${entry.assetId} ${entry.outcomeId} zh-CN`).toBe(entry.zhTitle)
      expect(scenarioOutcomeCause(enLine)?.title, `${entry.assetId} ${entry.outcomeId} en-US`).toBe(entry.enTitle)
    }
  })

  it('never suggests walking to passive teleport-only enclaves like Little Mount Meru even on legacy saves without stage-status gates', () => {
    const asset = createJourneyWestScenario('zh-CN')
    const started = startWorldScenario(asset)!
    const structures = started.plan.structures ?? []

    // Simulate a legacy saved world where xy-s4-1 lost its xy-m8 stage-status gate
    const legacyWorld: WorldState = {
      ...started.world,
      scenarios: started.world.scenarios.map(scenario => ({
        ...scenario,
        graph: {
          ...scenario.graph,
          nodes: scenario.graph.nodes.map(node => node.kind === 'wait' && node.id === 'xy-s4-1'
            ? { ...node, cases: node.cases.map(item => ({ ...item, trigger: { ...item.trigger, conditions: undefined } })) }
            : node),
        },
      })),
    }
    const labels = getWorldStoryActions(legacyWorld, structures).map(action => action.label)
    expect(labels).toEqual(['古寺启程'])
    expect(labels).not.toContain('落入小须弥山')
  })

  it('enforces playerControlScope settings (all / player-only / whitelist), persists them, and reports active controlled entities', () => {
    const scenarios = createDefaultWorldScenarios('zh-CN')
    const jttw = startWorldScenario(scenarios.find(item => item.id === LONG_ROAD_ID)!)!
    const siege = startWorldScenario(scenarios.find(item => item.id === 'scenario-castle-siege')!)!

    // Story worlds default to player-only; non-story worlds default to unrestricted (all)
    expect(resolveWorldSettings(jttw.world).playerControlScope).toBe('player-only')
    expect(resolveWorldSettings(siege.world).playerControlScope).toBe('all')

    const wukong = jttw.world.entities.find(e => e.autonomy.decisionKey === 'xy-wukong')!
    const tang = jttw.world.entities.find(e => e.autonomy.decisionKey === 'xy-tang')!
    const bajie = jttw.world.entities.find(e => e.autonomy.decisionKey === 'xy-bajie')!

    // player-only: only Wukong is controllable
    const playerOnly = resolveWorldSettings(jttw.world)
    expect(canPlayerControlWorldEntity(wukong, playerOnly)).toBe(true)
    expect(canPlayerControlWorldEntity(tang, playerOnly)).toBe(false)

    // whitelist: only explicitly listed entities are controllable
    const whitelist = { ...playerOnly, playerControlScope: 'whitelist' as const, controllableEntityIds: [wukong.id, bajie.id] }
    expect(canPlayerControlWorldEntity(wukong, whitelist)).toBe(true)
    expect(canPlayerControlWorldEntity(bajie, whitelist)).toBe(true)
    expect(canPlayerControlWorldEntity(tang, whitelist)).toBe(false)
    expect(canPlayerControlWorldEntity({ ...bajie, health: 0 }, whitelist)).toBe(false)

    // all: any living character is controllable
    const unrestricted = { ...playerOnly, playerControlScope: 'all' as const }
    expect(canPlayerControlWorldEntity(tang, unrestricted)).toBe(true)

    // Persistence across parseStoredWorldState
    const worldWithWhitelist: WorldState = { ...jttw.world, settings: whitelist }
    const restored = parseStoredWorldState(JSON.parse(JSON.stringify(worldWithWhitelist)), worldWithWhitelist.planId)!
    expect(restored.settings?.playerControlScope).toBe('whitelist')
    expect(restored.settings?.controllableEntityIds).toEqual([wukong.id, bajie.id])

    // Active controlled entity reporting (single lead, multi-lead, and third-person override)
    const singleLead = getPlayerControlledWorldEntities(jttw.world)
    expect(singleLead.thirdPersonEntity).toBeUndefined()
    expect(singleLead.playerEntities.map(e => e.id)).toEqual([wukong.id])

    const multiLeadWorld: WorldState = {
      ...jttw.world,
      entities: jttw.world.entities.map(e => e.id === bajie.id ? { ...e, controller: 'player' as const } : e),
    }
    const multiLead = getPlayerControlledWorldEntities(multiLeadWorld, bajie.id)
    expect(multiLead.thirdPersonEntity?.id).toBe(bajie.id)
    expect(multiLead.playerEntities.map(e => e.id)).toEqual([wukong.id, bajie.id])

    // Manual order & Q/E squad command checks respect playerControlScope
    expect(canPlayerIssueOrderToWorldEntity(wukong, playerOnly)).toBe(true)
    expect(canPlayerIssueOrderToWorldEntity(bajie, playerOnly)).toBe(false)
    expect(canPlayerIssueOrderToWorldEntity(bajie, whitelist)).toBe(true)
    expect(canPlayerIssueOrderToWorldEntity(tang, whitelist)).toBe(false)

    // In player-only mode, Q/E squad commands only reach active party members (not non-party blue NPCs like Tang outside the party)
    const withParty: WorldState = {
      ...jttw.world,
      parties: [{
        id: 'party-wukong',
        name: '取经师徒',
        leaderId: wukong.id,
        members: [
          { entityId: wukong.id, status: 'active', joinedAtSeconds: 0 },
          { entityId: bajie.id, status: 'active', joinedAtSeconds: 0 },
        ],
      }],
      entities: jttw.world.entities.map(e => (
        e.id === wukong.id || e.id === bajie.id ? { ...e, partyId: 'party-wukong' } : e
      )),
    }
    const wukongInParty = withParty.entities.find(e => e.id === wukong.id)!
    const bajieInParty = withParty.entities.find(e => e.id === bajie.id)!
    const tangOutsideParty = withParty.entities.find(e => e.id === tang.id)!
    expect(canPlayerSquadCommandEntity(wukongInParty, bajieInParty, withParty, playerOnly)).toBe(true)
    expect(canPlayerSquadCommandEntity(wukongInParty, tangOutsideParty, withParty, playerOnly)).toBe(false)
    expect(canPlayerSquadCommandEntity(wukongInParty, tangOutsideParty, withParty, unrestricted)).toBe(true)
    expect(canPlayerSquadCommandEntity(wukongInParty, tangOutsideParty, withParty, whitelist)).toBe(false)
  })
})

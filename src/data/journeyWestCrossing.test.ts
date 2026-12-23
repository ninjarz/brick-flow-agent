import { expect, it } from 'vitest'
import { PerspectiveCamera, Vector3 } from 'three'
import { createTeleportLens, createTeleportPlayback } from '../lib/teleportPlayback'
import { getStoryCameraCue } from '../lib/storyCameraCue'
import { createHash } from 'node:crypto'
import { createWorldVisibilityIndex } from '../lib/worldVisibility'
import { createEmptyWorldState, issueWorldEntityCommand, issueWorldPartyOrder, parseStoredWorldState } from '../lib/worldEntity'
import { getScenarioStructureBounds } from '../lib/worldScenarioExtensions'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { stepWorldSimulation } from '../lib/worldSimulation'
import { canPlayerSquadCommandEntity, resolveWorldSettings } from '../lib/worldSettings'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getScenarioObjectives } from '../lib/worldScenarioObjectives'
import { getWorldStoryActions, getWorldStoryEnding, getWorldStoryPendingTimer } from '../lib/worldStoryActions'
import type { WorldEntity } from '../types/world'
import type { SceneCheckpoint } from '../lib/sceneArchitectureRoutes'
import { buildJourneyWestRefuge } from './journeyWestRefuge'
import { buildStoneMarket } from './journeyWestStoneMarket'
import { buildHighPass } from './journeyWestHighPass'
import { buildSunsetGorge } from './journeyWestSunsetGorge'
import { buildCloudPost } from './journeyWestCloudPost'
import { travelApproach, placedTravelDistrict, longRoadCoreX } from './journeyWestTravelLayout'
import { LONG_ROAD_BLACK_PINE_PATH } from './journeyWestBlackPine'
import { createDefaultWorldScenario } from './worldScenarios'
import { createJourneyWestScenario, JOURNEY_WEST_ENTITY_IDS as E } from './worldScenarioJourneyWest'

// Exercise the real action buttons, queues, dialogue stops and automatic
// controllers. No manufactured arrival, damage, defeat or timer events.
function startJourney(speechTicks: number, clickTicks: number, longRoad = false) {
  const asset = longRoad ? createDefaultWorldScenario('zh-CN', 'scenario-journey-west-long-road')! : createJourneyWestScenario()
  let seq = 1
  const { plan, world } = startWorldScenario(asset, prefix => `${prefix}-${seq++}`)!
  const options = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false }
  let state = advanceWorldScenarios({ ...world, paused: false }, { enableAi: false, plan })
  const actor = (id: string) => state.entities.find(e => e.autonomy.decisionKey === id)!
  const origin = asset.world.entities.find(e => e.id === E.wukong)!.transform
  const dx = actor(E.wukong).transform.x - origin.x
  const dz = actor(E.wukong).transform.z - origin.z
  const actions = () => getWorldStoryActions(state, plan.structures)
  const talking = () => state.scenarios.find(s => s.graphState?.tokens.some(t => t.status === 'dialogue'))
  // Opt-in only: count real terrain identities and time native tick blocks.
  // Keep assets, authored commands, saves, and outcomes identical for A/B.
  const profile = longRoad && process.env.PROFILE_JOURNEY_NATIVE === '1'
    ? { seen: new WeakSet(), terrainViews: 0, ticks: 0, elapsedMs: 0, peakMs: 0 } : undefined
  const tick = (count: number) => {
    if (!profile) {
      state = advanceWorldSimulationSteps({ ...state, paused: false }, plan, count, options)
      return
    }
    const started = performance.now()
    const terrain = createWorldVisibilityIndex(state, plan.bricks, plan.structures ?? []).visibleBricks
    if (!profile.seen.has(terrain)) { profile.seen.add(terrain); profile.terrainViews++ }
    state = advanceWorldSimulationSteps({ ...state, paused: false }, plan, count, options)
    const elapsed = performance.now() - started
    profile.ticks += count
    profile.elapsedMs += elapsed
    profile.peakMs = Math.max(profile.peakMs, elapsed)
  }
  const reportNative = (outcome: string) => {
    if (!profile) return
    const digest = createHash('sha256').update(JSON.stringify([
      state.elapsedSeconds, state.entities.map(a => [a.id, a.transform, a.navigation.status]),
      state.scenarios.map(s => [s.id, s.outcomeId]), state.hiddenTargets,
    ])).digest('hex')
    console.log('JOURNEY_NATIVE ' + JSON.stringify({ outcome, bricks: plan.bricks.length, ticks: profile.ticks,
      terrainViews: profile.terrainViews, elapsedMs: Math.round(profile.elapsedMs), peakMs: Math.round(profile.peakMs), digest }))
  }
  const until = (label: string, ready: () => boolean, budgetSeconds = 60) => {
    const deadline = state.elapsedSeconds + budgetSeconds
    while (!ready() && state.elapsedSeconds < deadline) {
      const dialogue = talking()
      tick(dialogue ? speechTicks : 1)
      if (dialogue) state = advanceWorldScenarioDialogue(state, dialogue.id, { enableAi: false, plan })
    }
    expect(ready(), `Timed out waiting for ${label} at ${state.elapsedSeconds}s`).toBe(true)
  }
  const ready = (label: string) => until(label, () => !talking() && actions().some(a => a.label === label))
  const click = (label: string) => {
    ready(label)
    if (clickTicks) tick(clickTicks)
    const action = actions().find(a => a.label === label)!
    const orders = [{ entityId: action.actorId, command: action.command }, ...(action.companionCommands ?? [])]
    for (const { entityId, command } of orders) {
      const issued = issueWorldEntityCommand(state, entityId, command, target => {
        if (target.kind === 'structure') return plan.structures!.some(s => s.id === target.id)
        if (target.kind === 'waypoint') return target.id.startsWith('point:')
        return target.kind === 'entity' && state.entities.some(e => e.id === target.id && e.health > 0)
      }, 'replace')
      expect(issued.ok, label).toBe(true)
      state = issued.world
    }
    state = advanceWorldScenarios(state, { enableAi: false, plan })
  }
  const reload = (snapshot = state) => {
    const restored = parseStoredWorldState(JSON.parse(JSON.stringify(snapshot)), plan.id)
    expect(restored).toBeDefined()
    state = restored!
  }
  const walk = (p: SceneCheckpoint, unit: string = E.wukong, interrupt?: () => boolean) => {
    const { x, z, y = .4 } = p
    const leader = state.entities.find(entity => entity.controller === 'player')!
    const walker = actor(unit)
    if (walker.id !== leader.id) {
      // First-person tactical move is allowed for a nearby active party
      // member even when direct control remains with Wukong.
      expect(canPlayerSquadCommandEntity(leader, walker, state, resolveWorldSettings(state))).toBe(true)
      expect(Math.hypot(walker.transform.x - leader.transform.x, walker.transform.z - leader.transform.z)).toBeLessThanOrEqual(34)
    }
    const order = issueWorldEntityCommand(state, walker.id, {
      type: 'move', target: { kind: 'waypoint', id: `point:${dx + x},${y},${dz + z}` },
    }, target => target.kind === 'waypoint' && target.id.startsWith('point:'), 'replace')
    expect(order.ok, p.id).toBe(true)
    state = order.world
    const remaining = () => {
      const q = actor(unit).transform
      return Math.hypot(q.x - dx - x, q.z - dz - z)
    }
    until(p.id, () => interrupt?.() === true || (!actor(unit).activeCommand && actor(unit).commandQueue.length === 0 && remaining() < .36))
    if (interrupt?.()) return
    const actual = actor(unit)
    expect(actual.navigation.status, p.id).toBe('idle')
    expect(actual.transform.y, p.id).toBeCloseTo(y)
    expect(Math.hypot(actual.transform.x - dx - x, actual.transform.z - dz - z), p.id).toBeLessThan(.36)
  }
  const rally = () => {
    const leader = state.entities.find(entity => entity.controller === 'player')!
    state = issueWorldPartyOrder(state, leader.partyId!, 'follow-leader')
  }
  const focusFire = (key: string, targetKey: string) => {
    const leader = state.entities.find(entity => entity.controller === 'player')!
    const unit = actor(key)
    const target = actor(targetKey)
    expect(canPlayerSquadCommandEntity(leader, unit, state, resolveWorldSettings(state))).toBe(true)
    expect(Math.hypot(unit.transform.x - leader.transform.x, unit.transform.z - leader.transform.z)).toBeLessThanOrEqual(34)
    const order = issueWorldEntityCommand(state, unit.id, { type: 'attack', target: { kind: 'entity', id: target.id } },
      ref => ref.kind === 'entity' && ref.id === target.id, 'replace')
    expect(order.ok).toBe(true)
    state = order.world
  }
  return { asset, plan, dx, dz, actor, tick, until, ready, click, actions, reload, walk, rally, focusFire, reportNative, get state() { return state } }
}

function crossWhiteBoneRidge(game: ReturnType<typeof startJourney>, route: 'evidence' | 'force') {
  const { plan, dx, dz, actor, actions, ready, click } = game
  const force = route === 'force'
  const stagedRidge = game.asset.id === 'scenario-journey-west-long-road'
  const disguises = [E.maiden, E.oldwoman, E.boneDemon, E.baihuSpirit]
  const visible = () => disguises.filter(key =>
    !game.state.hiddenTargets.some(t => t.kind === 'entity' && t.id === actor(key).id))
  const trust = () => game.state.narrative.relationshipsByEntityId[actor(E.tang).id][actor(E.wukong).id].trust!
  const areaId = 'xy-area-baihu-ridge'
  const area = game.state.scenarios.flatMap(s => s.areas ?? []).find(a => a.id === areaId)!
  // A new roof or outcrop must not silently move the real, imported trigger.
  if (area.shape.kind !== 'structure') throw new Error('Expected the ridge structure trigger')
  expect(area.shape.padding ?? 0).toBe(0)
  expect(getScenarioStructureBounds(plan, area.shape.structureId)).toMatchObject({
    minX: dx + 28, maxX: dx + 52, minZ: dz - 12, maxZ: dz + 12,
  })

  click('古寺启程')
  ready('步入白虎岭')
  expect(visible()).toEqual([])
  expect(actor(E.tang).areaIds).not.toContain(areaId)
  expect(actions()[0].companionCommands?.map(c => c.entityId)).toContain(actor(E.tang).id)
  click('步入白虎岭')

  ready('火眼揭穿村姑')
  expect(actor(E.tang).areaIds).toContain(areaId)
  expect(visible()).toEqual([E.maiden])
  expect(actions().map(a => a.label)).toEqual(['火眼揭穿村姑', '一棒打死村姑'])
  click(force ? '一棒打死村姑' : '火眼揭穿村姑')
  ready('火眼揭穿老妇')
  expect(visible()).toEqual([E.oldwoman])
  expect(actions().map(a => a.label)).toEqual(['火眼揭穿老妇', '二棒打死老妇'])
  click(force ? '二棒打死老妇' : '火眼揭穿老妇')

  ready('盘问老翁的红绳')
  expect(visible()).toEqual([E.boneDemon])
  expect(actor(E.boneDemon)).toMatchObject({ definitionId: 'disguise-villager', factionId: 'neutral' })
  expect(actions().map(a => a.label)).toEqual(['盘问老翁的红绳', '逼出尸魔原形'])
  const before = trust()
  click(force ? '逼出尸魔原形' : '盘问老翁的红绳')
  ready('击杀白骨夫人')
  expect(visible()).toEqual([E.boneDemon, E.baihuSpirit])
  expect(actor(E.boneDemon)).toMatchObject({ definitionId: 'bone-demon', factionId: 'red' })
  const witnessed = game.state.scenarios[0].graphState?.nodeRunCounts['xy-m5-tang-saw-cord'] === 1
  if (force) expect(witnessed).toBe(false)
  expect(trust()).toBe(before + ((stagedRidge ? witnessed : !force) ? 10 : 0))
  click('击杀白骨夫人')

  ready('抵达土地庙')
  expect(actor(E.boneDemon).health).toBe(0)
  expect(visible()).not.toContain(E.baihuSpirit)
  const clues = game.state.narrative.cluesByEntityId[actor(E.tang).id].map(c => c.id)
  expect(clues).toContain('xy-clue-bone-inscription')
  expect(clues.includes('xy-clue-banishment-letter')).toBe(force)
  expect(actor(force ? E.bajie : E.wukong).controller).toBe('player')
  expect(game.state.scenarios[0].graphState?.nodeRunCounts).toMatchObject({
    'xy-m3-arrival': 1, 'xy-m5-say': 1,
    [force ? 'xy-m6-banish-say' : 'xy-m6-trust-say']: 1,
  })
  for (const greeting of ['xy-m4-arrival', 'xy-m5-arrival']) {
    expect(game.state.scenarios[0].graphState?.nodeRunCounts[greeting]).toBe(stagedRidge && force ? undefined : 1)
  }
}

it('speaks to each disguise only on actual approach (Long Road)', () => {
  const game = startJourney(8, 0, true)
  const opening = (id: string) => game.state.scenarios[0].graphState?.tokens.some(
    token => token.nodeId === id && token.status === 'dialogue',
  ) === true
  const distance = (first: string, second: string) => {
    const a = game.actor(first).transform, b = game.actor(second).transform
    return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
  }
  for (const action of ['古寺启程', '步入白虎岭', '火眼揭穿村姑']) game.click(action)
  game.ready('火眼揭穿老妇')
  expect(distance(E.oldwoman, E.wukong)).toBeGreaterThan(8)
  expect(opening('xy-m4-arrival')).toBe(false)
  game.click('火眼揭穿老妇')
  game.until('elder woman speaks directly to Wukong', () => opening('xy-m4-arrival'))
  expect(game.actor(E.oldwoman).speech?.text).toContain('可曾见我女儿')
  expect(distance(E.oldwoman, E.wukong)).toBeLessThanOrEqual(5)
  game.ready('盘问老翁的红绳')
  expect(opening('xy-m5-arrival')).toBe(false)
  game.click('盘问老翁的红绳')
  game.until('old man speaks directly to Wukong', () => opening('xy-m5-arrival'))
  expect(game.actor(E.boneDemon).speech?.text).toContain('你可见一位提饭篮的姑娘')
  expect(distance(E.boneDemon, E.wukong)).toBeLessThanOrEqual(5)
  game.ready('击杀白骨夫人')
}, 60_000)

it('flies to the built orchard and back to the waiting master before the stranger speaks (Long Road)', () => {
  const game = startJourney(8, 0, true)
  game.click('古寺启程')
  game.click('步入白虎岭')
  const at = (id: string) => game.state.scenarios[0].graphState?.tokens.some(token => token.nodeId === id) === true
  game.until('take-off', () => at('xy-m2-outbound'))
  const outbound = game.state.teleportCue!
  expect(outbound).toMatchObject({ entityId: game.actor(E.wukong).id,
    animation: { path: 'arc', travelEffects: expect.arrayContaining(['mist']) } })
  const distance = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z)
  const ridge = { ...game.actor(E.tang).transform }
  expect(distance(outbound.from, ridge)).toBeLessThan(9)
  expect(distance(outbound.to, outbound.from)).toBeGreaterThan(45)
  expect(outbound.to).toMatchObject({ x: 98 + game.dx, z: 1 + game.dz, y: .4 })
  // The expanded scene has physical fruit at this destination, not just a
  // waypoint on a road carrying a suggestive name.
  const orchard = game.asset.plan.structures!.find(s => s.id === 'struct-xy-peach-trail')!
  const pieces = new Set(orchard.brickIds)
  expect(game.asset.plan.bricks.some(b => pieces.has(b.id) && b.brickId === 'round-1x1-plate' &&
    (b.color === 'pink' || b.color === 'orange') && distance({ x: b.pose.xStud, z: b.pose.zStud },
      { x: outbound.to.x - game.dx, z: outbound.to.z - game.dz }) < 5)).toBe(true)
  game.until('picking', () => at('xy-m2-pick'))
  expect(game.actor(E.wukong).areaIds).toContain('xy-area-peach-grove')
  expect(distance(game.actor(E.tang).transform, ridge)).toBeLessThan(.1)
  expect(game.actions().some(a => a.label === '火眼揭穿村姑')).toBe(false)
  game.reload()
  expect(game.state.teleportCue).toBeUndefined()
  game.until('return flight', () => at('xy-m2-inbound'))
  const home = game.state.teleportCue!
  expect(home).toMatchObject({ entityId: game.actor(E.wukong).id, from: outbound.to, animation: { path: 'arc' } })
  expect(distance(home.to, ridge)).toBeLessThan(5)
  // Sample the exact imported paths through the production follow lens, not a
  // wall-clock WebGL run: this checks composition, not achieved frame rate.
  expect(getStoryCameraCue(game.state).leadId).toBe(home.entityId)
  for (const cue of [outbound, home]) {
    const frame = createTeleportPlayback(cue)!
    const first = new Vector3().copy(cue.from).add(new Vector3(0, 1.6, 0))
    const last = new Vector3().copy(cue.to).add(new Vector3(0, 1.6, 0))
    const offset = new Vector3(6, 12, 22)
    const lens = createTeleportLens(frame, first, first.clone().add(offset), last, last.clone().add(offset))
    for (const t of [.3, .5, .7]) {
      frame.sample(t)
      lens.sample()
      expect(frame.opacity).toBe(1)
      expect(frame.position.y).toBeGreaterThan(8)
      expect(distance(frame.position, cue.from)).toBeGreaterThan(6)
      expect(distance(frame.position, cue.to)).toBeGreaterThan(6)
      for (const aspect of [16 / 9, 9 / 16]) {
        const camera = new PerspectiveCamera(45, aspect, .1, 500)
        camera.position.copy(lens.position)
        camera.lookAt(lens.target)
        camera.updateMatrixWorld()
        const ndc = frame.position.clone().project(camera)
        expect(Math.max(Math.abs(ndc.x), Math.abs(ndc.y), Math.abs(ndc.z))).toBeLessThan(1)
      }
    }
  }
  expect(home.atSeconds - outbound.atSeconds).toBeGreaterThanOrEqual(outbound.animation!.durationSeconds + 1)
  expect(game.state.scenarios[0].graphState?.nodeRunCounts['xy-m3-arrival'] ?? 0).toBe(0)
  game.until('exchange peaches', () => at('xy-m3-arrival'))
  expect(game.state.elapsedSeconds - home.atSeconds).toBeGreaterThanOrEqual(home.animation!.durationSeconds - .01)
  expect(distance(game.actor(E.tang).transform, game.actor(E.maiden).transform)).toBeLessThan(8)
  expect(game.actor(E.wukong).speech?.text).toContain('这两个桃子最红')
  expect(game.state.parties.flatMap(p => p.members).find(m => m.entityId === game.actor(E.tang).id)?.status).toBe('active')
  game.ready('火眼揭穿村姑')
  expect(game.actions().map(a => a.label)).toEqual(['火眼揭穿村姑', '一棒打死村姑'])
}, 60_000)

it('faces the silent maiden on the reveal line, then turns to Tang on his reply after reload', () => {
  const game = startJourney(8, 0)
  for (const label of ['古寺启程', '步入白虎岭', '火眼揭穿村姑']) game.click(label)
  game.until('Wukong speaks to the maiden', () => game.actor(E.wukong).speech?.text?.startsWith('大胆妖精') === true)
  const expectFacing = (speaker: WorldEntity, listener: WorldEntity) => {
    const targetYaw = Math.atan2(listener.transform.x - speaker.transform.x, listener.transform.z - speaker.transform.z)
    expect(Math.cos(speaker.transform.rotationRadians - targetYaw)).toBeCloseTo(1, 5)
  }
  const wukong = game.actor(E.wukong)
  const maiden = game.actor(E.maiden)
  expect(wukong.id).not.toBe(E.wukong)
  expect(maiden.id).not.toBe(E.maiden)
  expectFacing(wukong, maiden)
  expectFacing(maiden, wukong)
  expect(maiden.speech?.message).not.toBe('scenario-dialogue')

  const restored = parseStoredWorldState(JSON.parse(JSON.stringify(game.state)), game.plan.id)!
  const scenario = restored.scenarios[0]
  const reveal = scenario.graph.nodes.find((node) => node.id === 'xy-m3-reveal-say')
  expect(reveal).toMatchObject({
    kind: 'dialogue', lines: [
      { speakerId: wukong.id, listenerId: maiden.id },
      { speakerId: game.actor(E.tang).id, listenerId: wukong.id },
    ],
  })
  const reply = advanceWorldScenarioDialogue(restored, scenario.id, { enableAi: false, plan: game.plan })
  const respondingTang = reply.entities.find((entity) => entity.id === game.actor(E.tang).id)!
  const listeningWukong = reply.entities.find((entity) => entity.id === wukong.id)!
  expect(respondingTang.speech?.text).toMatch(/^悟空，怎可/)
  expectFacing(respondingTang, listeningWukong)
  expectFacing(listeningWukong, respondingTang)
}, 60_000)

// Old autosaves embed both pre-truce graphs, including remapped actor IDs.
function beforeExileFix(game: ReturnType<typeof startJourney>) {
  const saved = structuredClone(game.state)
  const hero = saved.entities.find(e => e.id === game.actor(E.wukong).id)!
  delete hero.autonomy.holdPositionWhenIdle
  for (const id of ['xy-m6-exile-truce', 'xy-s3-2-rejoin-blue']) {
    const { graph } = saved.scenarios.find(s => s.graph.nodes.some(n => n.id === id))!
    graph.nodes = graph.nodes.filter(n => n.id !== id)
    graph.edges.find(e => e.to === id)!.to = graph.edges.find(e => e.from.nodeId === id)!.to
    graph.edges = graph.edges.filter(e => e.from.nodeId !== id)
  }
  return { saved, hero }
}

const placedPinePath = LONG_ROAD_BLACK_PINE_PATH.map(p => ({ ...p, x: longRoadCoreX(p.x) }))
const BLACK_PINE_AREA = 'xy-area-black-pine'
const BLACK_PINE_LINE = 'xy-s2-1'

function walkBajieIntoBlackPine(game: ReturnType<typeof startJourney>, needsRally = false) {
  expect(game.actor(E.bajie).controller).toBe('player')
  const checkFollower = () => expect(game.actor(E.tang).activeCommand ?? game.actor(E.tang).commandQueue[0]).toMatchObject({
    type: 'follow', target: { kind: 'entity', id: game.actor(E.bajie).id },
  })
  if (!needsRally) checkFollower()
  const metDemon = () => game.state.scenarios.some(s => s.graphState?.tokens.some(t =>
    t.nodeId === 'xy-s2-1-say' && t.status === 'dialogue'))
  if (game.asset.id === 'scenario-journey-west-long-road') {
    game.walk(placedPinePath[0], E.bajie)
    if (needsRally) {
      // A pre-fix save already past the handoff has no authored follow order.
      // The ordinary follow command at the crossroads works on those saves.
      game.rally()
      checkFollower()
    }
    game.walk(placedPinePath[1], E.bajie)
    expect(game.actor(E.tang).areaIds).not.toContain(BLACK_PINE_AREA)
    game.walk({ id: 'far side of the glade', x: longRoadCoreX(22), y: .4, z: 14 }, E.bajie, metDemon)
  } else {
    game.walk({ id: 'through the forest crossroads', x: 22.5, y: .4, z: 0 }, E.bajie, metDemon)
  }
}

it('lets the party cross the deeper Black Pine glade without an ambush if Tang has not banished Wukong', () => {
  const game = startJourney(8, 0, true)
  crossWhiteBoneRidge(game, 'evidence')
  const tang = () => game.actor(E.tang)
  expect(game.state.narrative.cluesByEntityId[tang().id].some(c => c.id === 'xy-clue-banishment-letter')).toBe(false)
  const start = game.state.elapsedSeconds
  // A direct move to the ordinary road is not entering the woods. The
  // subsequent move orders trace the glade without a story button.
  expect(game.actor(E.wukong).controller).toBe('player')
  game.rally()
  game.walk({ id: 'beside the crossroads', x: longRoadCoreX(20), y: .4, z: 0 })
  expect(tang().areaIds).not.toContain(BLACK_PINE_AREA)
  for (const stop of placedPinePath.slice(1, 3)) game.walk(stop)
  game.walk({ id: 'far side of the clearing', x: longRoadCoreX(23), y: .4, z: 14 }, E.wukong, () => !!tang().areaIds?.includes(BLACK_PINE_AREA))
  game.until('Tang follows Wukong into the clearing', () => !!tang().areaIds?.includes(BLACK_PINE_AREA))
  expect(tang().areaIds).toContain(BLACK_PINE_AREA)
  expect(game.state.events.find(e => e.timeSeconds >= start && e.type === 'area-enter'
    && e.actorId === tang().id && e.targetId === BLACK_PINE_AREA)).toBeDefined()
  game.tick(30)
  expect(game.state.scenarios.find(s => s.graph.nodes.some(n => n.id === BLACK_PINE_LINE))
    ?.graphState?.nodeRunCounts[BLACK_PINE_LINE] ?? 0).toBe(0)
  expect(game.state.hiddenTargets).toContainEqual({ kind: 'entity', id: game.actor(E.yellowRobe).id })
  expect(tang().factionId).toBe('blue')
}, 30_000)

it('stages the Long Road ambush inside the glade but preserves the shrine branch, cell, and Wukong rescue', () => {
  const game = startJourney(13, 0, true)
  crossWhiteBoneRidge(game, 'force')
  const tang = () => game.actor(E.tang)
  const bajie = () => game.actor(E.bajie)
  const side = () => game.state.scenarios.find(s => s.graph.nodes.some(n => n.id === BLACK_PINE_LINE))!
  const savedBeforeChoice = game.state
  const activeCase = side().graph.nodes.find(n => n.id === BLACK_PINE_LINE)
  expect(activeCase?.title).toBe('黑松林遇妖') // Authoring title stays unchanged.
  expect(getScenarioObjectives(side()).some(o => o.id === BLACK_PINE_LINE)).toBe(false)
  // A loaded v80 save may have the old player label and spoiler description.
  const legacy = { ...side(), graph: { ...side().graph, nodes: side().graph.nodes.map(n => n.id === BLACK_PINE_LINE && n.kind === 'wait'
    ? { ...n, description: '悟空被逐后，唐僧踏入黑松林恐遭波月洞黄袍怪截擒。', cases: n.cases.map(c => ({ ...c, label: '黑松林遇妖' })) }
    : n) } }
  expect(getScenarioObjectives(legacy).some(o => o.id === BLACK_PINE_LINE)).toBe(false)
  const legacySave = {
    ...savedBeforeChoice,
    scenarios: savedBeforeChoice.scenarios.map(s => s.id === legacy.id ? legacy : s),
    entities: savedBeforeChoice.entities.map(unit => unit.id === tang().id
      ? { ...unit, activeCommand: undefined, commandQueue: [] }
      : unit),
  }
  game.reload(legacySave)
  expect(game.actions().map(a => a.label)).toEqual(['抵达土地庙'])
  game.click('抵达土地庙')
  game.until('the original shrine ending', () => getWorldStoryEnding(game.state)?.outcomeId === 'xy-ending-scattered')
  expect(tang().areaIds).toContain('xy-area-earth-god-temple')
  expect(game.state.events.some(e => e.actorId === tang().id && e.type === 'area-enter' && e.targetId === BLACK_PINE_AREA)).toBe(false)
  expect(side().graphState?.nodeRunCounts[BLACK_PINE_LINE] ?? 0).toBe(0)

  game.reload(legacySave)
  walkBajieIntoBlackPine(game, true)
  game.until('Yellow Robe speaks inside the forest', () => side().graphState?.tokens.some(t =>
    t.nodeId === 'xy-s2-1-say' && t.status === 'dialogue') === true)
  expect(tang().areaIds).toContain(BLACK_PINE_AREA)
  expect(tang().transform.z - game.dz).toBeGreaterThanOrEqual(10)
  expect(side().graphState?.nodeRunCounts[BLACK_PINE_LINE]).toBe(1)
  expect(game.state.events.some(e => e.actorId === tang().id
    && e.type === 'area-enter' && e.targetId === BLACK_PINE_AREA)).toBe(true)
  const speaker = game.actor(E.yellowRobe)
  expect(speaker.speech?.text).toMatch(/既已被逐/)
  expect(Math.hypot(speaker.transform.x - tang().transform.x, speaker.transform.z - tang().transform.z)).toBeLessThan(6)
  game.ready('绕到后洞照月井')
  expect(tang().areaIds).toContain('xy-area-bowl-cell')
  expect(tang().transform).toMatchObject({ x: game.dx + 43, z: game.dz + 61 })
  game.reload()
  expect(tang().areaIds).toContain('xy-area-bowl-cell')

  game.click('八戒败阵·小白龙劝请大圣')
  game.click('腾云赴花果山')
  game.click('义激美猴王')
  game.until('Wukong arrives on the approach to the captive', () => game.actor(E.wukong).controller === 'player')
  expect(game.actor(E.wukong).transform).toMatchObject({ x: game.dx + 40, z: game.dz + 40 })
  expect(Math.hypot(bajie().transform.x - game.dx - 40, bajie().transform.z - game.dz - 37)).toBeLessThanOrEqual(.6)
  expect(Math.hypot(speaker.transform.x - game.dx - 40, speaker.transform.z - game.dz - 40)).toBeGreaterThan(10)
  game.click('重创黄袍怪救出师父')
  game.ready('师徒和好')
  expect(game.state.events.some(e => e.actorId === game.actor(E.wukong).id &&
    e.targetId === game.actor(E.yellowRobe).id && e.type === 'damage')).toBe(true)
  expect(side().outcomeId).toBe('xy-bowl-with-monkey')
  game.click('师徒和好')
  game.until('original reconciliation', () => game.state.scenarios.some(s => s.outcomeId === 'xy-return-reconciled'))
}, 45_000)

it('waits at Huaguo through the ambush, then fights again only after Bajie brings Wukong back', () => {
  const game = startJourney(13, 0)
  crossWhiteBoneRidge(game, 'force')
  const wukong = () => game.actor(E.wukong)
  const { x, z } = wukong().transform
  const atHome = () => {
    expect(wukong()).toMatchObject({ factionId: 'neutral', controller: 'rule', transform: { x, z } })
    expect(wukong().activeCommand).toBeUndefined()
    expect(game.state.events.filter(e => e.actorId === wukong().id && e.type === 'brick-hit')).toEqual([])
  }
  atHome()
  walkBajieIntoBlackPine(game)
  game.ready('绕到后洞照月井')
  expect(game.actor(E.yellowRobe).factionId).toBe('red')
  atHome()
  game.click('八戒败阵·小白龙劝请大圣')
  game.click('腾云赴花果山')
  game.ready('义激美猴王')
  atHome()
  const { saved, hero } = beforeExileFix(game)
  expect(hero.id).not.toBe(E.wukong)
  hero.factionId = 'blue'
  hero.activeCommand = { type: 'attack', autonomous: true, target: { kind: 'entity', id: game.actor(E.yellowRobe).id } }
  hero.combat.attackTargetId = hero.activeCommand.target.id
  hero.combat.lastAttackerId = hero.activeCommand.target.id
  const manual = structuredClone(saved)
  manual.entities.find(e => e.id === hero.id)!.activeCommand = { type: 'move', target: { kind: 'waypoint', id: 'point:1,0,2' } }
  game.reload(manual)
  expect(wukong().activeCommand?.type).toBe('move')
  game.reload(saved)
  expect(wukong().combat.attackTargetId).toBeUndefined()
  expect(wukong().combat.lastAttackerId).toBeUndefined()
  atHome()
  game.reload()
  atHome()
  game.click('义激美猴王')
  game.until('Wukong takes charge', () => wukong().controller === 'player')
  expect(wukong().factionId).toBe('blue')
  // The letter remains until reconciliation; now it must not reapply exile.
  game.reload(beforeExileFix(game).saved)
  expect(wukong()).toMatchObject({ factionId: 'blue', controller: 'player' })
  game.click('重创黄袍怪救出师父')
  game.ready('师徒和好')
  expect(game.state.events.some(e => e.actorId === wukong().id &&
    e.targetId === game.actor(E.yellowRobe).id && e.type === 'damage')).toBe(true)
  expect(game.state.scenarios.some(s => s.outcomeId === 'xy-bowl-with-monkey')).toBe(true)
}, 60_000)

it('escorts Tang out of Moon-Wave Cave and into the shrine when Yellow Robe yields before Wukong returns', () => {
  // Click as soon as the order is available. Different delays before retreat
  // change which side of the wall the two autonomous combatants meet on.
  const game = startJourney(8, 0)
  crossWhiteBoneRidge(game, 'force')
  expect(game.actions().map(a => a.label)).toEqual(['抵达土地庙'])
  walkBajieIntoBlackPine(game)
  game.ready('绕到后洞照月井')
  expect(game.actions().map(a => a.label)).toEqual(['力克黄袍怪直救师父', '八戒败阵·小白龙劝请大圣', '绕到后洞照月井'])
  game.click('八戒败阵·小白龙劝请大圣')
  game.ready('腾云赴花果山')
  // Give the ordinary squad attack order before leaving, rather than relying
  // on an incidental range check at the old story shortcut's arrival frame.
  game.focusFire(E.wujing, E.yellowRobe)
  game.click('腾云赴花果山')
  // Wujing can win while Bajie is away. Let the actual fight finish before
  // asking Wukong back, and head west before choosing reconciliation.
  game.until('Yellow Robe recalled', () => game.state.scenarios.some(s =>
    s.graphState?.tokens.some(t => t.nodeId === 'xy-s2-3-say' && t.status === 'dialogue')))
  game.click('义激美猴王')
  game.ready('师徒和好')
  expect(game.state.scenarios.some(s => s.outcomeId === 'xy-bowl-without-monkey')).toBe(true)
  expect(game.actions().map(a => a.label)).toEqual(['抵达土地庙', '师徒和好'])
  const tang = () => game.actor(E.tang)
  expect(tang().areaIds).toContain('xy-area-bowl-cave')
  game.click('抵达土地庙')
  const departure = game.state.elapsedSeconds
  game.until('Tang walking across open ground', () =>
    tang().transform.y === 0 && game.actor(E.wukong).areaIds?.includes('xy-area-earth-god-temple') === true)
  expect(game.actions()[0]).toMatchObject({
    actorId: game.actor(E.wukong).id, runningActorName: tang().name, running: true,
  })
  // The .4 road lip at (14, 8) used to terminate his move outside the gate.
  game.until('Tang inside the shrine', () => tang().areaIds?.includes('xy-area-earth-god-temple') === true)
  expect(game.state.elapsedSeconds - departure).toBeLessThan(35)
  expect(tang().transform.y).toBeCloseTo(0.4)
  game.ready('一借芭蕉扇')
  expect(game.state.scenarios[0].graphState?.nodeRunCounts['xy-m7-say']).toBe(1)
  expect(game.actions().map(a => a.label)).toContain('师徒和好')
  game.click('师徒和好')
  game.until('reconciliation', () => game.state.scenarios.some(s => s.outcomeId === 'xy-return-reconciled'))
}, 60_000)

it('lands both Meru transfers before the next speaker opens the encounter (Long Road)', () => {
  const game = startJourney(8, 0, true)
  const { actor, click, until } = game
  const dialogue = (id: string) => game.state.scenarios.some(s =>
    s.graphState?.tokens.some(t => t.nodeId === id && t.status === 'dialogue'))
  const afterMotion = (id: string, cue: { atSeconds: number; animation?: { durationSeconds: number } }) => {
    const duration = cue.animation!.durationSeconds
    until(id, () => {
      if (game.state.elapsedSeconds < cue.atSeconds + duration - .000001) {
        expect(dialogue(id)).toBe(false)
        return false
      }
      return dialogue(id)
    })
    // Area-event dispatch, graph delay and line start each use native 0.1s ticks.
    expect(game.state.elapsedSeconds - cue.atSeconds).toBeLessThanOrEqual(duration + .35)
  }
  const wukong = (): WorldEntity => actor(E.wukong)
  const face = (speaker: WorldEntity, listener: WorldEntity) => {
    const a = speaker.transform, b = listener.transform
    const difference = Math.atan2(b.x - a.x, b.z - a.z) - a.rotationRadians
    expect(Math.abs(Math.atan2(Math.sin(difference), Math.cos(difference)))).toBeLessThan(.03)
  }

  crossWhiteBoneRidge(game, 'evidence')
  click('抵达土地庙')
  click('一借芭蕉扇')
  until('wind throws Wukong to Meru', () => {
    const cue = game.state.teleportCue
    return cue?.entityId === wukong().id && cue.animation?.path === 'arc' && cue.animation.durationSeconds === 5
  })
  const wind = game.state.teleportCue!
  expect(wind.to).toMatchObject({ x: game.dx + longRoadCoreX(-34), y: .4, z: game.dz - 29 })
  expect(Math.hypot(wind.to.x - wind.from.x, wind.to.z - wind.from.z)).toBeGreaterThan(55)
  expect(getStoryCameraCue(game.state).leadId).toBe(wukong().id)
  afterMotion('xy-s4-1-say', wind)
  face(actor(E.lingji), wukong())
  face(wukong(), actor(E.lingji))
  click('求取定风丹')
  until('Lingji sends Wukong back', () => {
    const cue = game.state.teleportCue
    return cue?.entityId === wukong().id && cue.animation?.path === 'instant' && cue.animation.durationSeconds === 2.2
  })
  const mist = game.state.teleportCue!
  expect(mist.to).toMatchObject({ x: game.dx + longRoadCoreX(12), y: .4, z: game.dz + 37 })
  const gate = game.plan.structures!.find(s => s.name === '芭蕉洞门')!
  const clues = () => game.state.narrative.cluesByEntityId[actor(E.tang).id]?.map(item => item.id) ?? []
  expect(clues()).toContain('xy-clue-wind-pearl')
  expect(clues()).not.toContain('xy-clue-false-fan')
  afterMotion('xy-m9-say', mist)
  expect(game.state.scenarios[0].graph.nodes.find(n => n.id === 'xy-m9')?.title).toBe('二借·重叩洞门')
  until('the fan is passed through the gate', () => clues().includes('xy-clue-false-fan'))
  expect(clues()).not.toContain('xy-clue-true-fan')
  expect(game.state.hiddenTargets).not.toContainEqual({ kind: 'structure', id: gate.id })
  expect(wukong().areaIds).toContain('xy-area-banana-gate-front')
  expect(wukong().areaIds).not.toContain('xy-area-banana-inner')
}, 30_000)

it.each([
  { choice: '转告红孩儿近况', outcome: 'xy-ending-root-extinguished', speechTicks: 8, clickTicks: 0 },
  { choice: '向玉面公主强索芭蕉扇', outcome: 'xy-ending-united', speechTicks: 13, clickTicks: 4 },
].flatMap(route => [false, true].map(longRoad => ({ ...route, longRoad }))))(
  'walks from the temple to the west road via $choice (Long Road: $longRoad)',
  ({ choice, outcome, speechTicks, clickTicks, longRoad }) => {
  const game = startJourney(speechTicks, clickTicks, longRoad)
  crossWhiteBoneRidge(game, 'evidence')
  const { asset, plan, dx, dz, actor, tick, until, click } = game
  const wall = asset.plan.structures!.find(s => s.id === 'struct-fire-wall')!
  const wallId = plan.structures!.find(s => s.name === wall.name)!.id
  const open = () => game.state.hiddenTargets.some(t => t.kind === 'structure' && t.id === wallId)
  for (const label of [
    '抵达土地庙', '一借芭蕉扇', '求取定风丹', '火焰墙前试扇', '访摩云洞', choice, '与牛王过招',
    '化身牛王智取真扇', '携扇回土地庙会合', '降伏牛魔王',
  ]) click(label)

  expect(open()).toBe(false)
  click('三扇熄火过山')
  // The expanded map includes a real walk from the eastern temple for the
  // rear of the formation; keep all five physical arrival assertions below.
  until(outcome, () => Boolean(getWorldStoryEnding(game.state)), longRoad ? 90 : 60)
  expect(getWorldStoryEnding(game.state)?.outcomeId).toBe(outcome)
  if (longRoad) {
    for (const who of [E.wukong, E.tang, E.bajie, E.wujing, E.whiteHorse]) {
      expect(actor(who).areaIds, who).toContain('xy-area-west-road')
    }
  }
  expect(getWorldStoryPendingTimer(game.state)).toBeUndefined()
  expect(open()).toBe(true)
  const reachedWest = () => actor(E.tang).transform.x < dx + (longRoad ? longRoadCoreX(-34) : -34) && actor(E.wukong).transform.x < dx + (longRoad ? longRoadCoreX(-31) : -31)
  until('the west road', reachedWest)
  // Party-follow must not pull Tang back into the shrine after he arrives.
  tick(100)
  expect(reachedWest()).toBe(true)
  const westStop = actor(E.tang).transform
  if (longRoad) {
    // Path endpoints are accepted within the ordinary movement arrival radius.
    expect(Math.hypot(westStop.x - dx - longRoadCoreX(-35), westStop.z - dz - 5)).toBeLessThan(.36)
    expect(westStop.y).toBeCloseTo(.4)
  } else expect(westStop).toMatchObject({ x: dx - 35, y: 0.4, z: dz + 5 })
  expect(actor(E.wukong).areaIds).toContain('xy-area-west-road')
  if (longRoad) {
    expect(plan.bricks.length).toBeGreaterThan(15_000)
    expect(game.actions().some(action => action.label === '支线 · 到茶旗路口歇脚')).toBe(true)
    click('支线 · 到茶旗路口歇脚')
    until('the first Refuge decision', () => game.actions().some(action => action.label === '沿田埂到泉眼汲水'))
    expect(getWorldStoryEnding(game.state)?.outcomeId).toBe(outcome)
    // The main story deliberately includes authored magical transitions.
    // From this post-fire point on, the western extension is entirely walked
    // on the imported map: no relocation, injected story event or seeded clue.
    finishLongRoad(game, outcome)
    game.reportNative(outcome)
  }
}, 120_000)

function finishLongRoad(game: ReturnType<typeof startJourney>, canonical: string) {
  const { click, ready, walk, reload, actor, until } = game
  expect(game.plan.bricks.length).toBeGreaterThan(30_000)
  const shade = canonical === 'xy-ending-united'
  const done = (id: string) => game.state.scenarios.some(s => s.outcomeId === id)
  if (shade) {
    click('到茶寮取一份热饭')
    click('带着热饭回茶旗路口')
    click('走到送行石，给后来人留一份')
    until('a meal left at the farewell stone', () => done('xy-refuge-meal-left'))
  } else {
    until('arrival at the tea fork', () => !actor(E.wukong).activeCommand)
    for (const p of placedTravelDistrict('refuge', buildJourneyWestRefuge()).routes[0].slice(2)) walk(p)
  }
  const stone = placedTravelDistrict('stoneMarket', buildStoneMarket())
  const stoneEntry = stone.routes[0][0]
  if (shade) {
    // The Farewell Stone is on the join between the two districts. Arriving
    // on its near edge must still offer the next paved destination.
    expect(game.actions().find(a => a.label === '支线 · 到东岸看石市告示')?.command).toMatchObject({
      type: 'move', target: { kind: 'waypoint', id: `point:${game.dx + stone.routes[0][1].x},0.4,${game.dz + stoneEntry.z}` },
    })
  } else {
    walk({ ...stoneEntry, id: 'step-onto-stone-market-road', x: stoneEntry.x - 2 })
  }
  const stoneActions = [
    '支线 · 到东岸看石市告示', '到石秤棚查旧砣', '循原路回东岸桥头', '走上石桥查看赈粮车板',
    '下石桥，到西岸缓坡', '穿过西岸到集市路口', '到公示簿核对净粮', '回到集市路口', '从西门值房继续上路',
  ]
  for (const label of stoneActions) click(label)
  until('a corrected stone-market ledger', () => done('xy-stone-ledger-corrected'))
  const evidence = () => game.state.narrative.cluesByEntityId[actor(E.wukong).id]?.some(c => c.id === 'xy-clue-stone-weights')
  expect(evidence()).toBe(true)
  reload()
  expect(evidence()).toBe(true)
  // A returning player can continue from the market's actual last stop
  // without a manual coordinate command or skipping the next choice.
  const waymark = '路标 · 出鼓楼，沿驿道上高岭'
  ready(waymark)
  const apron = travelApproach('highPass')[3]
  const exitActions = game.actions().filter(a => a.id.includes(':guide:'))
  expect(exitActions).toHaveLength(1)
  expect(exitActions[0].command).toEqual({ type: 'move', target: {
    kind: 'waypoint', id: `point:${game.dx + apron.x},${apron.y},${game.dz + apron.z}`,
  } })
  click(waymark)
  until('walk onto the paved High Pass entrance', () => {
    const hero = actor(E.wukong)
    return !hero.activeCommand && !hero.commandQueue.length &&
      Math.hypot(hero.transform.x - game.dx - apron.x, hero.transform.z - game.dz - apron.z) < .36
  })
  expect(actor(E.wukong).transform.y).toBeCloseTo(apron.y!)
  ready('支线 · 看岔路木牌')
  expect(game.actions().some(a => a.id.includes(':guide:'))).toBe(false)
  expect(getWorldStoryEnding(game.state)?.outcomeId).toBe(canonical)
  const hills = placedTravelDistrict('highPass', buildHighPass())
  const sunset = placedTravelDistrict('sunsetGorge', buildSunsetGorge())
  const cloud = placedTravelDistrict('cloudPost', buildCloudPost())
  for (const district of [hills, sunset, cloud]) {
    for (const p of district.routes[0].slice(1)) {
      walk(p)
      expect(actor(E.wukong).transform.y).toBeGreaterThanOrEqual(.4)
    }
  }
  // Cross the final seam before the invitation becomes actionable.
  walk(travelApproach('terminus')[3])
  for (const label of ['尾声 · 到归坪路口', '走上听雨桥', '过桥，到庭前岔路']) click(label)
  const choice = shade ? '走北折廊，给行路人留一席' : '上题名坪，为后来人留路线'
  ready(choice)
  reload()
  click(choice)
  if (shade) {
    click('循廊到歇风阁')
    until('a dry place for the next traveller', () => done('xy-terminus-shelter-left'))
    expect(actor(E.wukong).transform.y).toBeCloseTo(1.2)
    expect(game.state.narrative.stories.at(-1)?.body).toContain('那张干凳是空着的')
    expect(game.state.narrative.stories.at(-1)?.body).not.toContain('火根断了')
  } else {
    ready('把路信留好，上望霞台')
    expect(game.state.narrative.stories.at(-1)?.body).toContain('石桥市车板')
    click('把路信留好，上望霞台')
    until('the final western terrace', () => done('xy-terminus-directions-left'))
    expect(actor(E.wukong).transform.y).toBeCloseTo(3.6)
    expect(game.state.narrative.stories.at(-1)?.title).toBe('望霞台 · 后来的人还在路上')
  }
  reload()
  expect(done(shade ? 'xy-terminus-shelter-left' : 'xy-terminus-directions-left')).toBe(true)
  expect(getWorldStoryEnding(game.state)?.outcomeId).toBe(canonical)
  expect(game.state.teleportCue).toBeUndefined()
}

it('escorts Tang from bare ground beyond the shrine only after the flame wall opens', () => {
  // Isolate the late-game detour on the authored terrain. The original
  // escort never advanced from here even after the wall was extinguished.
  const { plan, world } = createJourneyWestScenario()
  const tang = world.entities.find(e => e.id === E.tang)!
  const origin = { x: 15.56, y: 0, z: 8, rotationRadians: -2.047 }
  const escort = { ...createEmptyWorldState('walk'), entities: [{ ...tang, transform: origin }] }
  let state = issueWorldEntityCommand(escort, tang.id, {
    type: 'move', target: { kind: 'waypoint', id: 'point:-35,0.4,5' },
  }, () => true, 'replace').world
  const tick = () => { state = stepWorldSimulation(state, plan.bricks, 0.1, plan.structures) }
  tick()
  expect(state.entities[0].navigation.status).toBe('blocked')
  expect(state.entities[0].transform).toEqual(origin)
  state = { ...state, hiddenTargets: [{ kind: 'structure', id: 'struct-fire-wall' }] }
  for (let i = 0; i < 6 && state.entities[0].navigation.status === 'blocked'; i++) tick()
  expect(state.entities[0].navigation.status).toBe('moving')
  let stride = 0
  for (let i = 0; i < 500 && state.entities[0].activeCommand; i++) {
    if (i === 65) state = parseStoredWorldState(JSON.parse(JSON.stringify(state)), 'walk')!
    const before = state.entities[0].transform
    tick()
    const after = state.entities[0].transform
    stride = Math.max(stride, Math.hypot(after.x - before.x, after.z - before.z))
  }
  expect(stride).toBeLessThanOrEqual(0.5)
  expect(state.entities[0].activeCommand).toBeUndefined()
  expect(state.entities[0].transform).toMatchObject({ x: -35, y: 0.4, z: 5 })
}, 30_000)

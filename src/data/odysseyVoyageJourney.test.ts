import { expect, it } from 'vitest'
import { makeBrick } from '../lib/planUtils'
import { issueWorldEntityCommand, parseStoredWorldState } from '../lib/worldEntity'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getWorldStoryActions } from '../lib/worldStoryActions'
import { getWorldVoyageOffset, isVoyagePassengerAboard } from '../lib/worldVoyage'
import { createOdysseyScenario, ODYSSEY_ENTITY_IDS as E } from './worldScenarioOdyssey'

// Use the imported built-in, not fixed entity IDs, synthetic arrival events or a
// shortened graph. IndexedDB/tab reload is exercised separately in Playwright.
it('walks nine aboard at Troy, carries them through a save and only unlocks the cave once ashore', () => {
  let sequence = 0
  const source = createOdysseyScenario()
  const { plan, world } = startWorldScenario(source, prefix => `${prefix}-trip-${sequence++}`)!
  const options = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false }
  let state = advanceWorldScenarios({ ...world, paused: false }, { plan, enableAi: false })
  const actor = (id: string) => state.entities.find(entity => entity.id === id)!
  const heroId = state.entities.find(entity => entity.autonomy.decisionKey === E.odysseus)!.id
  const actions = () => getWorldStoryActions(state, plan.structures)
  const counts = () => state.scenarios.find(scenario => scenario.graph.nodes.some(node => node.id === 'od-m1'))!.graphState!.nodeRunCounts
  const reload = () => {
    const restored = parseStoredWorldState(JSON.parse(JSON.stringify(state)), plan.id)!
    expect(restored.voyage).toEqual(state.voyage)
    for (const id of state.voyage!.passengerIds) {
      expect(restored.entities.find(entity => entity.id === id)?.transform).toEqual(actor(id).transform)
    }
    state = restored
  }
  const step = (activePlan = plan) => {
    const speaking = state.scenarios.find(scenario => scenario.graphState?.tokens.some(t => t.status === 'dialogue'))
    if (speaking) state = advanceWorldScenarioDialogue(state, speaking.id, { plan: activePlan, enableAi: false })
    state = advanceWorldSimulationSteps({ ...state, paused: false }, activePlan, 1, options)
  }

  const start = actions().find(action => action.label === '特洛伊整军出航')!
  expect(start.actorId).toBe(heroId)
  expect(state.voyage?.phase).toBe('idle')
  const issued = issueWorldEntityCommand(state, heroId, start.command, undefined, 'replace')
  expect(issued.ok).toBe(true)
  state = advanceWorldScenarios(issued.world, { enableAi: false, plan })
  const phases = new Set<string>()
  let reloaded = false
  const deckPositions = new Map<string, { x: number; z: number }>()
  let drift = 0
  let largestStep = 0
  for (let i = 0; i < 750; i++) {
    const previous = { ...actor(heroId).transform }
    step()
    const hero = actor(heroId)
    largestStep = Math.max(largestStep, Math.hypot(hero.transform.x - previous.x, hero.transform.z - previous.z))
    const voyage = state.voyage!
    if (voyage.phase === 'idle') continue
    phases.add(voyage.phase)
    if (voyage.phase === 'docked') {
      if (actions().some(action => action.label.includes('献酒'))) break
      continue
    }
    expect(counts()['od-m1-land']).toBeUndefined()
    expect(hero.areaIds ?? []).not.toContain('od-area-cyclops-cave')
    if (voyage.phase !== 'sailing') continue
    const offset = getWorldVoyageOffset(voyage)
    for (const id of voyage.passengerIds) {
      const rider = actor(id)
      expect(isVoyagePassengerAboard(voyage, rider), rider.name).toBe(true)
      const x = rider.transform.x - offset.x, z = rider.transform.z - offset.z
      const position = deckPositions.get(id)
      if (!position) deckPositions.set(id, { x, z })
      else drift = Math.max(drift, Math.hypot(x - position.x, z - position.z))
    }
    if (!reloaded && voyage.elapsedSeconds >= voyage.durationSeconds / 2) {
      reload()
      reloaded = true
    }
  }
  expect([...phases]).toEqual(['boarding', 'sailing', 'docked'])
  expect(deckPositions.size).toBe(9)
  expect(deckPositions.has(heroId)).toBe(true)
  expect(reloaded).toBe(true)
  expect(drift).toBeLessThan(.01)
  expect(largestStep).toBeLessThan(2) // No shore-to-ship or ship-to-cave teleport.
  expect(actor(heroId).areaIds).toContain('od-area-cyclops-cave')
  expect(actions().some(action => action.label.includes('献酒') && !action.running)).toBe(true)
  reload()
  for (let i = 0; i < 50; i++) step()
  expect(counts()).toMatchObject({ 'od-m1': 1, 'od-m1-board': 1, 'od-m1-land': 1, 'od-m1-cyclops-say': 1 })
  expect(state.voyage?.phase).toBe('docked')
  expect(actions().some(action => action.label.includes('特洛伊'))).toBe(false)
  // A late choice on a reloaded game must still open the real archway.
  const wine = actions().find(action => action.label.includes('献酒'))!
  const target = state.entities.find(entity => entity.autonomy.decisionKey === E.polyphemus)!
  const order = issueWorldEntityCommand(state, heroId, wine.command, undefined, 'replace')
  expect(order.ok).toBe(true)
  state = advanceWorldScenarios(order.world, { plan, enableAi: false })
  const stoneName = source.plan.structures!.find(structure => structure.id === 'struct-cyclops-boulder')!.name
  const stoneId = plan.structures!.find(structure => structure.name === stoneName)!.id
  const stoneOpen = () => state.hiddenTargets.some(item => item.kind === 'structure' && item.id === stoneId)
  const hasOpening = () => state.narrative.cluesByEntityId[heroId]?.some(clue => clue.id === 'od-clue-nobody') === true
  const route = () => state.scenarios.find(s => s.graph.nodes.some(node => node.id === 'od-m1'))!
  const inner = () => actor(target.id).areaIds?.includes('od-area-cyclops-brace') === true
  const originalHero = source.world.entities.find(entity => entity.id === E.odysseus)!
  const offsetX = world.entities.find(entity => entity.id === heroId)!.transform.x - originalHero.transform.x
  let beforePush = ''
  let atShoulder = ''
  const path = new Set<number>()
  for (let tick = 0; tick < 120 && !stoneOpen(); tick++) {
    expect(hasOpening()).toBe(false)
    const prev = actor(target.id).transform.x
    const touching = inner()
    step()
    if (route().graphState?.tokens.some(t => t.nodeId === 'od-m2-boulder-d' || t.nodeId === 'od-m2-shoulder')) {
      const x = actor(target.id).transform.x - offsetX
      path.add(Math.floor(x * 2))
      if (!beforePush && x < -8 && x > -11) {
        beforePush = JSON.stringify(state)
        reload()
        expect(stoneOpen()).toBe(false)
      }
      expect(Math.abs(actor(target.id).transform.x - prev)).toBeLessThan(.3)
    }
    if (!atShoulder && route().graphState?.tokens.some(t => t.nodeId === 'od-m2-heave')) atShoulder = JSON.stringify(state)
    if (stoneOpen()) expect(touching).toBe(true)
  }
  expect(beforePush).not.toBe('')
  expect(atShoulder).not.toBe('')
  expect(path.size).toBeGreaterThan(7)
  expect(actor(target.id).transform.x - offsetX).toBeLessThanOrEqual(-13.2)
  expect(counts()['od-m2-guide']).toBeUndefined() // ordinary play did not need a second order
  expect(hasOpening()).toBe(true)
  expect(route().graphState!.tokens.some(t => t.nodeId === 'od-m2-sail-wait')).toBe(true)
  const doorJustOpened = JSON.stringify(state)
  const escaped = () => state.events.some(event => event.type === 'command-complete'
    && event.actorId === target.id && event.commandType === 'move')
  for (let i = 0; i < 260 && !escaped(); i++) step()
  expect(escaped(), JSON.stringify({ ruse: counts()['od-m2-ruse-say'], position: actor(target.id).transform,
    navigation: actor(target.id).navigation.status })).toBe(true)
  expect(actor(target.id).areaIds).toContain('od-area-cyclops-shore')
  // The two actual UI commands remain usable within the original 25 seconds:
  // first go through the opened doorway, then address the giant on the shore.
  state = parseStoredWorldState(JSON.parse(doorJustOpened), plan.id)!
  const boast = () => actions().find(action => action.label.includes('夸口'))
  const onShore = () => actor(heroId).areaIds?.includes('od-area-cyclops-shore')
  const issueBoast = () => {
    const option = boast()!
    expect(option).toBeDefined()
    const result = issueWorldEntityCommand(state, heroId, option.command, t => t.kind === 'waypoint' || state.entities.some(e => e.id === t.id), 'replace')
    expect(result.ok).toBe(true)
    state = result.world
  }
  expect(boast()?.command.type).toBe('move')
  issueBoast()
  for (let i = 0; i < 160 && !onShore(); i++) step()
  expect(onShore()).toBe(true)
  expect(boast()?.command.type).toBe('interact')
  issueBoast()
  const cursed = () => state.narrative.cluesByEntityId[heroId]?.some(c => c.id === 'od-clue-poseidon-wrath')
  for (let i = 0; i < 80 && !cursed(); i++) step()
  expect(cursed()).toBe(true)

  // Interrupt the order during the approach, then jump the story clock.
  // Time alone cannot open the door; one fresh walk order recovers it.
  const restoreApproach = () => { state = parseStoredWorldState(JSON.parse(beforePush), plan.id)! }
  restoreApproach()
  const camera = state.cameraFocusRequest
  const stopped = issueWorldEntityCommand(state, target.id, { type: 'stop' }, undefined, 'replace')
  expect(stopped.ok).toBe(true)
  state = stopped.world
  const skip = () => { state = advanceWorldScenarios({ ...state, elapsedSeconds: state.elapsedSeconds + 8 }, { plan, enableAi: false }) }
  skip()
  expect(stoneOpen()).toBe(false)
  skip()
  expect(stoneOpen()).toBe(false)
  expect(hasOpening()).toBe(false)
  expect(counts()['od-m2-guide']).toBe(1)
  expect(state.cameraFocusRequest).toEqual(camera)
  reload()
  for (let i = 0; i < 90 && !stoneOpen(); i++) step()
  expect(stoneOpen()).toBe(true)
  expect(hasOpening()).toBe(true)
  expect(counts()['od-m2-guide']).toBe(1)

  // An edited doorway can really be blocked. A physical obstruction must
  // not be solved with a timer. Move the prop away and use the recovery hint.
  restoreApproach()
  const offsetZ = world.entities.find(entity => entity.id === heroId)!.transform.z - originalHero.transform.z
  const crate = makeBrick('brick-2x4', 'brown', offsetX - 14, .4, offsetZ - 34, 1)
  const blockedPlan = { ...plan, bricks: [...plan.bricks, crate] }
  for (let i = 0; i < 125; i++) step(blockedPlan)
  expect(stoneOpen()).toBe(false)
  expect(hasOpening()).toBe(false)
  const help = actions().find(action => action.label.includes('让开门道'))
  expect(help).toBeDefined()
  const call = issueWorldEntityCommand(state, heroId, help!.command, undefined, 'replace')
  expect(call.ok).toBe(true)
  state = call.world
  for (let i = 0; i < 150 && !stoneOpen(); i++) step()
  expect(stoneOpen()).toBe(true)
  expect(hasOpening()).toBe(true)

  // If combat interrupts the push, preserve the original cave endings. A
  // downed or dead actor cannot silently open the gate after a timeout.
  for (const [id, end] of [[target.id, 'od-m2-kill-end'], [heroId, 'od-m2-fall-end']]) {
    restoreApproach()
    state = { ...state, entities: state.entities.map(entity => entity.id === id ? { ...entity, health: 0 } : entity) }
    skip()
    step()
    expect(counts()[end]).toBe(1)
    expect(stoneOpen()).toBe(false)
    expect(hasOpening()).toBe(false)
  }
  // A downed hero during the heave cannot lose that outcome just because
  // the original downed event preceded the final position recheck.
  state = parseStoredWorldState(JSON.parse(atShoulder), plan.id)!
  state = { ...state, entities: state.entities.map(entity => entity.id === heroId
    ? { ...entity, combat: { ...entity.combat, downedUntilSeconds: state.elapsedSeconds + 30 } } : entity) }
  expect(actor(heroId).health).toBeGreaterThan(actor(heroId).maxHealth * .25)
  skip()
  step()
  expect(counts()['od-m2-fall-end']).toBe(1)
  expect(stoneOpen()).toBe(false)
  expect(hasOpening()).toBe(false)
  expect(world.voyage?.phase).toBe('idle') // The editor/reset checkpoint is untouched.
}, 30_000)

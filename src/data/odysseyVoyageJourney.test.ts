import { expect, it } from 'vitest'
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
  const { plan, world } = startWorldScenario(createOdysseyScenario(), prefix => `${prefix}-trip-${sequence++}`)!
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
  const step = () => {
    const speaking = state.scenarios.find(scenario => scenario.graphState?.tokens.some(t => t.status === 'dialogue'))
    if (speaking) state = advanceWorldScenarioDialogue(state, speaking.id, { plan, enableAi: false })
    state = advanceWorldSimulationSteps({ ...state, paused: false }, plan, 1, options)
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
  const escaped = () => state.events.some(event => event.type === 'command-complete'
    && event.actorId === target.id && event.commandType === 'move')
  for (let i = 0; i < 260 && !escaped(); i++) step()
  expect(escaped(), JSON.stringify({ ruse: counts()['od-m2-ruse-say'], position: actor(target.id).transform,
    navigation: actor(target.id).navigation.status })).toBe(true)
  expect(actor(target.id).areaIds).toContain('od-area-cyclops-shore')
  expect(world.voyage?.phase).toBe('idle') // The editor/reset checkpoint is untouched.
}, 30_000)

import { expect, it } from 'vitest'
import { getAutoHiddenRoofBrickIds } from '../lib/brickArchitecture'
import { getBrickBounds } from '../lib/planUtils'
import { createThirdPersonCollider, stepThirdPersonPhysics, type ThirdPersonState } from '../lib/thirdPersonPhysics'
import { issueWorldEntityCommand, parseStoredWorldState } from '../lib/worldEntity'
import { graphActiveDialogue } from '../lib/worldScenarioGraph'
import { startGraphAtNode } from '../lib/worldScenarioGraphAuthoring'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getWorldStoryActions } from '../lib/worldStoryActions'
import type { WorldEntityCommand } from '../types/world'
import { createOdysseyScenario, ODYSSEY_ENTITY_IDS as E } from './worldScenarioOdyssey'

it('walks directly from Ogygia landfall to either authored ending route without skipping the raft deck', () => {
  const source = createOdysseyScenario()
  let id = 0
  const { plan, world } = startWorldScenario(source, prefix => `${prefix}-raft-${++id}`)!
  const hero = world.entities.find(entity => entity.autonomy.decisionKey === E.odysseus)!
  const hermes = world.entities.find(entity => entity.autonomy.decisionKey === E.hermes)!
  const calypsoAtLandfall = world.entities.find(entity => entity.autonomy.decisionKey === E.calypso)!
  const original = source.world.entities.find(entity => entity.id === E.odysseus)!.transform
  const dx = hero.transform.x - original.x, dz = hero.transform.z - original.z
  const raftName = source.plan.structures!.find(structure => structure.id === 'struct-ogygia-raft')!.name
  const raft = plan.structures!.find(structure => structure.name === raftName)!
  const raftBrickIds = new Set(raft.brickIds)
  const raftBricks = plan.bricks.filter(brick => raftBrickIds.has(brick.id)).map(brick => getBrickBounds(brick)!)
  const raftFrontZ = Math.min(...raftBricks.map(brick => brick.minZ))

  // Reproduce from the editor's playtest checkpoint, not by injecting an
  // arrival, a clue, or an ending. The authored timer causes the shipwreck.
  const options = { directorPlaybackActive: false, directorSimulationStarted: false, enableAi: false }
  let state = {
    ...world,
    paused: false,
    hiddenTargets: [...world.hiddenTargets, { kind: 'entity' as const, id: hermes.id }],
    scenarios: world.scenarios.map(scenario =>
      scenario.graph.nodes.some(node => node.id === 'od-m9') ? startGraphAtNode(scenario, 'od-m9', world)!
        : scenario.graph.nodes.some(node => node.id === 'od-h2') ? startGraphAtNode(scenario, 'od-h2', world)!
          : { ...scenario, enabled: false }),
  }
  const actor = () => state.entities.find(entity => entity.id === hero.id)!
  const main = () => state.scenarios.find(scenario => scenario.graph.nodes.some(node => node.id === 'od-m9'))!
  const count = (node: string) => main().graphState!.nodeRunCounts[node] ?? 0
  const eventOnRaft = () => state.events.findLast(event => event.type === 'area-enter' && event.actorId === hero.id
    && event.targetId === 'od-area-ogygia-raft')
  const journal = () => state.narrative.stories.find(story => story.title === '孤筏漂流十八日')
  const visible = () => !state.hiddenTargets.some(target => target.id === raft.id)
  const step = (n = 1) => { state = advanceWorldSimulationSteps(state, plan, n, options) }
  const until = (condition: () => boolean, maxSteps: number, skipDialogue = false) => {
    for (let i = 0; i < maxSteps && !condition(); i++) {
      const speaking = skipDialogue && state.scenarios.find(scenario => scenario.graphState?.tokens.some(token => token.status === 'dialogue'))
      if (speaking) state = advanceWorldScenarioDialogue(state, speaking.id, { plan, enableAi: false })
      step()
    }
    expect(condition(), JSON.stringify({ at: actor().transform, command: actor().activeCommand, navigation: actor().navigation.status,
      next: main().graphState!.tokens, elapsed: state.elapsedSeconds })).toBe(true)
  }
  const issue = (command: WorldEntityCommand) => {
    const result = issueWorldEntityCommand(state, hero.id, command, target => target.kind === 'waypoint', 'replace')
    expect(result.ok).toBe(true)
    state = result.world
  }
  const move = (x: number, y: number, z: number) => issue({ type: 'move', target: { kind: 'waypoint', id: `point:${x + dx},${y},${z + dz}` } })

  state = advanceWorldScenarios(state, { plan, enableAi: false })
  state = advanceWorldScenarios({ ...state, elapsedSeconds: 151 }, { plan, enableAi: false })
  expect(count('od-m9-starve-story')).toBe(1)
  expect(visible()).toBe(false)
  const gods = () => state.scenarios.find(scenario => scenario.graph.nodes.some(node => node.id === 'od-h2'))!
  const speech = () => graphActiveDialogue(state, gods())
  until(() => state.teleportCue?.entityId === hero.id, 120)
  const wreck = state.teleportCue!
  expect(wreck.animation?.durationSeconds).toBe(2.4)
  const finishArrival = (endsAt: number, beforeNextTick: () => void) => {
    for (let tick = 0; tick < 40 && state.elapsedSeconds < endsAt - .001; tick++) {
      expect(speech()).toBeUndefined()
      expect(visible()).toBe(false)
      beforeNextTick()
      step()
    }
    expect(state.elapsedSeconds).toBeGreaterThanOrEqual(endsAt - .001)
  }
  finishArrival(wreck.atSeconds + 2.4, () => expect(state.teleportCue?.id).toBe(wreck.id))
  until(() => state.teleportCue?.entityId === hermes.id, 25)
  const messenger = state.teleportCue!
  expect(messenger.atSeconds).toBeGreaterThanOrEqual(wreck.atSeconds + 2.4 - .001)
  expect(messenger.animation).toMatchObject({ durationSeconds: 1.2, arrivalEffects: ['spark', 'mist', 'fade'] })
  // The visual cue itself is transient; the script must still wait after reload.
  state = { ...parseStoredWorldState(JSON.parse(JSON.stringify({ ...state, teleportCue: undefined })), plan.id)!, paused: false }
  finishArrival(messenger.atSeconds + 1.2, () => expect(state.teleportCue).toBeUndefined())
  until(() => Boolean(speech()), 25)
  expect(speech()?.generatedDialogue[0]).toMatchObject({ speakerId: hermes.id, listenerId: calypsoAtLandfall.id })
  state = advanceWorldScenarioDialogue(state, gods().id, { plan, enableAi: false })
  expect(speech()?.generatedDialogue[1]).toMatchObject({ speakerId: calypsoAtLandfall.id, listenerId: hero.id })
  expect(visible()).toBe(false)
  state = advanceWorldScenarioDialogue(state, gods().id, { plan, enableAi: false })
  const promisedAt = state.elapsedSeconds
  until(visible, 120)
  expect(state.elapsedSeconds).toBeGreaterThanOrEqual(promisedAt + 6 - .001)
  expect(state.narrative.cluesByEntityId[hero.id].some(clue => clue.id === 'od-clue-hermes-decree')).toBe(true)
  expect(actor().transform).toMatchObject({ x: dx - 22, y: .4, z: dz + 20 })
  const landfall = JSON.stringify(state)
  const reload = (checkpoint: string) => { state = { ...parseStoredWorldState(JSON.parse(checkpoint), plan.id)!, paused: false } }
  const islandName = source.plan.structures!.find(item => item.id === 'struct-ogygia')!.name
  const island = plan.structures!.find(structure => structure.name === islandName)!
  const hiddenRoof = () => getAutoHiddenRoofBrickIds(plan.structures, plan.bricks, state)

  // The old radius fired at z=28.5 on the boardwalk. Here the
  // player stops and waits beyond the full length of the departure delay.
  move(-22, .4, 28.95)
  until(() => actor().transform.z >= dz + 28.5, 150)
  issue({ type: 'stop' })
  step(45)
  expect(actor().transform.z).toBeLessThan(raftFrontZ)
  expect(eventOnRaft()).toBeUndefined()
  expect(count('od-m10')).toBe(0)
  expect(journal()).toBeUndefined()
  expect(main().outcomeId).toBeUndefined()
  const savedOnShore = JSON.stringify(state)
  expect(hiddenRoof()).toEqual([])

  // Use the actual story button, whose ground marker is now on the raft.
  const board = () => {
    const action = getWorldStoryActions(state, plan.structures).find(option => option.label.includes('木筏'))!
    expect(action.command).toEqual({ type: 'move', target: { kind: 'waypoint', id: `point:${dx - 22},0.4,${dz + 31}` } })
    issue(action.command)
  }
  // Replay from the actual landfall, no separate pathing order before
  // the raft story action. It must take the hero all the way to the deck.
  reload(landfall)
  board()
  until(() => count('od-m10') === 1, 120)
  expect(actor().transform.y).toBeCloseTo(.4)
  expect(hiddenRoof()).toEqual([])
  const firstBoarding = eventOnRaft()!.id
  move(-22, .4, 28.2)
  until(() => actor().transform.z < raftFrontZ, 35)
  issue({ type: 'stop' })
  step(45)
  expect(count('od-m10')).toBe(1)
  expect(count('od-m10-tp-ithaca')).toBe(0)
  expect(eventOnRaft()!.id).toBe(firstBoarding)
  expect(journal()).toBeUndefined()
  board()
  until(() => count('od-m10') === 2, 120)
  expect(eventOnRaft()!.id).not.toBe(firstBoarding)
  const boarded = { ...actor().transform }
  expect(eventOnRaft()).toBeDefined()
  expect(boarded.z).toBeGreaterThan(raftFrontZ)
  expect(raftBricks.some(brick => Math.abs(brick.maxY - boarded.y) < .001
    && boarded.x > brick.minX && boarded.x < brick.maxX && boarded.z > brick.minZ && boarded.z < brick.maxZ)).toBe(true)
  expect(journal()).toBeUndefined()
  reload(JSON.stringify(state))
  until(() => count('od-m11') === 1, 90)
  expect(state.teleportCue?.from).toMatchObject({ y: boarded.y })
  expect(state.teleportCue!.from.z).toBeGreaterThan(raftFrontZ)
  expect(actor().transform).toMatchObject({ x: dx + 5, y: .4, z: dz + 17 })
  expect(journal()!.eventIds).toEqual([expect.stringContaining('-od-m10-raft-d-')])
  expect(state.narrative.stories.filter(story => story.title === '孤筏漂流十八日')).toHaveLength(1)
  expect(main().outcomeId).toBeUndefined()

  // The alternative story button crosses the spring from the same
  // landfall, without moving the camera or speaking across the island.
  const expectStayed = () => {
    until(() => main().outcomeId === 'od-ending-ogygia', 180, true)
    expect(eventOnRaft()).toBeUndefined()
    expect(count('od-m10-tp-ithaca')).toBe(0)
    expect(journal()).toBeUndefined()
  }
  reload(landfall)
  const focusAtLandfall = state.cameraFocusRequest
  const cave = getWorldStoryActions(state, plan.structures).find(option => option.label.includes('长留'))!
  expect(cave.command).toEqual({ type: 'move', target: { kind: 'waypoint', id: `point:${dx - 12},0.4,${dz + 22}` } })
  issue(cave.command)
  until(() => count('od-m10-stay-say') === 1 || main().graphState?.tokens.some(token =>
    token.nodeId === 'od-m10-stay-say' && token.status === 'dialogue') === true, 120)
  expect(actor().areaIds).toContain('od-area-ogygia-cave')
  expect(actor().transform.y).toBeCloseTo(.4)
  const calypso = state.entities.find(entity => entity.autonomy.decisionKey === E.calypso)!
  expect(Math.hypot(calypso.transform.x - actor().transform.x, calypso.transform.z - actor().transform.z)).toBeLessThan(4)
  expect(hiddenRoof()).toEqual(island.roofBrickIds)
  expect(state.cameraFocusRequest).toEqual(focusAtLandfall)
  expectStayed()

  // Manual first-person movement remains an independent route to the cave.
  reload(savedOnShore)
  move(-22, .4, 22)
  until(() => Math.abs(actor().transform.z - dz - 22) < .26, 150)
  const islandBrickIds = new Set(island.brickIds)
  const collider = createThirdPersonCollider(plan.bricks.filter(brick => islandBrickIds.has(brick.id)))
  let motion: ThirdPersonState = { ...actor().transform, vy: 0, grounded: true, moving: false }
  for (let frame = 0; frame < 12 * 8; frame++) {
    motion = stepThirdPersonPhysics(motion, {
      forward: true, backward: false, left: false, right: false, jump: false, sprint: false,
      cameraForwardX: 1, cameraForwardZ: 0,
    }, collider, 1 / 60, 5.5)
    actor().transform = { x: motion.x, y: motion.y, z: motion.z, rotationRadians: motion.rotationRadians }
    if (frame % 6 === 5) step()
  }
  expectStayed()
})

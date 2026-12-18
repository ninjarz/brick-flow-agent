import { expect, it } from 'vitest'
import { issueWorldEntityCommand } from '../lib/worldEntity'
import { graphActiveDialogue } from '../lib/worldScenarioGraph'
import { startGraphAtNode } from '../lib/worldScenarioGraphAuthoring'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { hasWorldLineOfSight, isWorldEntityGroundPointBlockedByBricks } from '../lib/worldSimulation'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getWorldStoryActions } from '../lib/worldStoryActions'
import { createWorldVisibilityIndex } from '../lib/worldVisibility'
import { createHarryPotterScenario, HP_ENTITY_IDS as E } from './worldScenarioHarryPotter'

it.each(['zh-CN', 'en-US'] as const)('has McGonagall face Hermione in the corridor before sending her away (%s)', locale => {
  const asset = createHarryPotterScenario(locale)
  let serial = 0
  const { plan, world } = startWorldScenario(asset, prefix => `${prefix}-troll-rescue-${++serial}`)!
  const dx = plan.bricks[0].pose.xStud - asset.plan.bricks[0].pose.xStud
  const dz = plan.bricks[0].pose.zStud - asset.plan.bricks[0].pose.zStud
  const cast = (key: string) => world.entities.find(e => e.autonomy.decisionKey === key)!
  const harry = cast(E.harry), hermione = cast(E.hermione), professor = cast(E.mcgonagall), troll = cast(E.troll)
  const main = world.scenarios.find(s => s.graph.nodes.some(n => n.id === 'hp-m2'))!
  const side = world.scenarios.find(s => s.graph.nodes.some(n => n.id === 'hp-s3-1'))!
  // Seed the checkpoint after the Vault 713 conversation, near the
  // professor. Hermione starts above the threshold. No new events,
  // actor positions or health are supplied once the button is issued.
  harry.transform = { ...harry.transform, x: professor.transform.x + 1, y: professor.transform.y, z: professor.transform.z + 2 }
  hermione.health = Math.floor(hermione.maxHealth * .35)
  const opts = { plan, enableAi: false }
  const engine = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false }
  let state = advanceWorldScenarios({
    ...world, paused: false,
    scenarios: world.scenarios.map(s => {
      if (s === side) return startGraphAtNode(s, 'hp-s3-1', world)!
      if (s !== main) return { ...s, enabled: false }
      const chapter = startGraphAtNode(s, 'hp-m2', world)!
      return { ...chapter, enabled: false, graphState: { ...chapter.graphState!, tokens: [], nodeRunCounts: { 'hp-m2': 1 } } }
    }),
  }, opts)
  const live = () => state.scenarios.find(s => s.id === side.id)!
  const actor = (id: string) => state.entities.find(e => e.id === id)!
  const visibleBricks = () => createWorldVisibilityIndex(state, plan.bricks, plan.structures!).visibleBricks
  const button = getWorldStoryActions(state, plan.structures).find(a => a.nodeId === 'hp-s3-1')!
  expect(button).toMatchObject({ actorId: harry.id, command: { type: 'interact', target: { kind: 'entity', id: professor.id } } })
  const order = issueWorldEntityCommand(state, button.actorId, button.command, target => target.id === professor.id, 'replace')
  expect(order.ok).toBe(true)
  state = order.world
  const cameraBefore = state.cameraFocusRequest
  let heardWarning = false, evacuationAt: number | undefined, spokenAt: number | undefined
  const damageHits = new Set<string>()
  for (let tick = 0; tick < 360 && !live().outcomeId; tick++) {
    const dialogue = graphActiveDialogue(state, live())
    if (dialogue?.stageId === 'hp-s3-1-say') heardWarning = true
    if (dialogue?.stageId === 'hp-s3-2-b-say' && spokenAt === undefined) {
      const teacher = actor(professor.id), pupil = actor(hermione.id), threat = actor(troll.id)
      const p = teacher.transform, q = pupil.transform
      const x = q.x - p.x, z = q.z - p.z
      expect(dialogue.generatedDialogue[0].listenerId).toBe(hermione.id)
      expect(Math.hypot(x, z)).toBeLessThan(3)
      expect(q.z).toBeLessThan(dz - 10)
      expect(p.rotationRadians).toBeCloseTo(Math.atan2(x, z), 2)
      expect(q.rotationRadians).toBeCloseTo(Math.atan2(-x, -z), 2)
      expect(isWorldEntityGroundPointBlockedByBricks(teacher, p, visibleBricks())).toBe(false)
      expect(hasWorldLineOfSight(teacher, pupil, visibleBricks())).toBe(true)
      // The old placement also put the giant directly between them.
      expect(threat.transform.x).toBeGreaterThan(Math.max(p.x, q.x))
      expect(threat.factionId).toBe('neutral')
      expect(state.hiddenTargets.some(target => target.kind === 'entity' && target.id === troll.id)).toBe(false)
      spokenAt = state.elapsedSeconds
    }
    if (dialogue && state.elapsedSeconds >= (dialogue.lineEndsAtSeconds ?? 0)) {
      state = advanceWorldScenarioDialogue(state, live().id, opts)
    }
    state = advanceWorldSimulationSteps(state, plan, 1, engine)
    for (const event of state.events) {
      if (event.type !== 'damage' || event.actorId !== troll.id) continue
      expect(spokenAt === undefined || event.timeSeconds <= spokenAt).toBe(true)
      if (event.targetId === hermione.id) damageHits.add(event.id)
    }
    const cue = state.teleportCue
    if (spokenAt !== undefined && cue?.entityId === hermione.id && cue.atSeconds > spokenAt) {
      expect(cue.from.z).toBeLessThan(dz - 10)
      expect(cue.to).toEqual({ x: dx - 4, y: .4, z: dz + 4 })
      evacuationAt = cue.atSeconds
    }
  }
  expect(heardWarning).toBe(true)
  expect(damageHits.size).toBeGreaterThan(0)
  expect(spokenAt).toBeDefined()
  expect(evacuationAt! - spokenAt!).toBeGreaterThan(0)
  expect(live().outcomeId).toBe('hp-troll-teacher-saved')
  for (let tick = 0; tick < 20; tick++) state = advanceWorldSimulationSteps(state, plan, 1, engine)
  expect(live().graphState?.nodeRunCounts).toMatchObject({ 'hp-s3-2-b-say': 1, 'hp-s3-2-b1-3': 1 })
  expect(state.events.some(event => event.type === 'area-enter' && event.actorId === professor.id && event.timeSeconds >= spokenAt!)).toBe(false)
  expect(state.cameraFocusRequest).toEqual(cameraBefore)
  expect(actor(hermione.id).health).toBe(Math.round(hermione.maxHealth * .5))
  expect(state.hiddenTargets.some(target => target.kind === 'entity' && target.id === troll.id)).toBe(true)
}, 10_000)

it('preserves the player victory without neutralizing the troll or moving Hermione', () => {
  const asset = createHarryPotterScenario('en-US')
  let serial = 0
  const { plan, world } = startWorldScenario(asset, prefix => `${prefix}-troll-victory-${++serial}`)!
  const cast = (key: string) => world.entities.find(e => e.autonomy.decisionKey === key)!
  const harry = cast(E.harry), hermione = cast(E.hermione), professor = cast(E.mcgonagall), troll = cast(E.troll)
  const side = world.scenarios.find(s => s.graph.nodes.some(n => n.id === 'hp-s3-2'))!
  const opts = { plan, enableAi: false }
  const engine = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false }
  // A checkpoint late in the real fight, before the player's final attack.
  harry.transform = { ...troll.transform, x: troll.transform.x - 1, z: troll.transform.z + 2 }
  hermione.transform = { ...troll.transform, x: troll.transform.x - 1, z: troll.transform.z - 2 }
  troll.health = 6
  let state = advanceWorldScenarios({
    ...world,
    paused: false,
    hiddenTargets: world.hiddenTargets.filter(target => target.kind !== 'entity' || target.id !== troll.id),
    scenarios: world.scenarios.map(s => s === side ? startGraphAtNode(s, 'hp-s3-2', world)! : { ...s, enabled: false }),
  }, opts)
  const button = getWorldStoryActions(state, plan.structures).find(a => a.nodeId === 'hp-s3-2')!
  expect(button).toMatchObject({ actorId: harry.id, command: { type: 'attack', target: { kind: 'entity', id: troll.id } } })
  const order = issueWorldEntityCommand(state, button.actorId, button.command, target => target.id === troll.id, 'replace')
  expect(order.ok).toBe(true)
  state = order.world
  const victory = () => state.narrative.stories.some(story => story.title === 'Halloween Troll Defeated')
  for (let i = 0; i < 200 && !victory(); i++) state = advanceWorldSimulationSteps(state, plan, 1, engine)
  expect(victory()).toBe(true)
  expect(state.events.some(event => event.type === 'defeated' && event.actorId === harry.id && event.targetId === troll.id)).toBe(true)
  expect(state.entities.find(e => e.id === troll.id)?.factionId).toBe('red')
  expect(state.scenarios.find(s => s.id === side.id)?.graphState?.nodeRunCounts['hp-s3-2-b1-3']).toBeUndefined()
  expect([hermione.id, professor.id]).not.toContain(state.teleportCue?.entityId)
}, 10_000)

import { expect, it } from 'vitest'
import { issueWorldEntityCommand, parseStoredWorldState } from '../lib/worldEntity'
import { createScenarioGraphState, graphActiveDialogue } from '../lib/worldScenarioGraph'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { hasWorldLineOfSight, isWorldEntityGroundPointBlockedByBricks } from '../lib/worldSimulation'
import { createWorldVisibilityIndex } from '../lib/worldVisibility'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getWorldStoryActions } from '../lib/worldStoryActions'
import type { Locale } from '../types/locale'
import type { WorldState } from '../types/world'
import { createHarryPotterScenario, HP_ENTITY_IDS as E } from './worldScenarioHarryPotter'

const engine = { enableAi: false, directorSimulationStarted: false, directorPlaybackActive: false, suspendAutomaticControllers: true }

// Seed the already-open chamber and prerequisites, then use the same interaction,
// fixed simulation ticks, dialogue, and save parser as the running game.
function enterMirror(locale: Locale, clueIds: string[], port: string) {
  let seq = 0
  const asset = createHarryPotterScenario(locale)
  const { plan, world } = startWorldScenario(asset, prefix => prefix + ++seq)!
  const dx = plan.bricks[0].pose.xStud - asset.plan.bricks[0].pose.xStud
  const dz = plan.bricks[0].pose.zStud - asset.plan.bricks[0].pose.zStud
  const actor = (w: WorldState, key: string) => w.entities.find(e => e.autonomy.decisionKey === key)!
  const harry = actor(world, E.harry), quirrell = actor(world, E.quirrell)
  const main = world.scenarios.find(s => s.graph.nodes.some(n => n.id === 'hp-m8'))!
  main.graphState = createScenarioGraphState(main.graph, 0)
  main.graphState.tokens[0] = { ...main.graphState.tokens[0], nodeId: 'hp-m8', status: 'waiting' }
  let w: WorldState = { ...world, paused: false, scenarios: [main] }
  harry.transform = { ...harry.transform, x: dx + 46, z: dz + 2 }
  quirrell.transform = { ...quirrell.transform, x: dx + 49, z: dz + 2 }
  w.narrative.cluesByEntityId[harry.id] = clueIds.map(id => ({
    id, holderId: harry.id, text: id, kind: 'fact', confidence: 1, tags: [], learnedAtSeconds: 0,
  }))
  w = advanceWorldScenarios(w, { plan })
  const button = getWorldStoryActions(w, plan.structures).find(a => a.nodeId === 'hp-m8' && a.id.endsWith(':' + port))!
  expect(button.command.type).toBe('interact')
  const press = issueWorldEntityCommand(w, harry.id, button.command, t => t.id === quirrell.id, 'replace')
  expect(press.ok).toBe(true)
  w = press.world
  const tick = () => { w = advanceWorldSimulationSteps(w, plan, 1, engine) }
  const active = () => graphActiveDialogue(w, w.scenarios[0])
  const line = () => { const d = active(); return d?.generatedDialogue[d.lineIndex] }
  const next = () => { w = advanceWorldScenarioDialogue(w, main.id, { plan, enableAi: false }) }
  const until = (ready: () => boolean) => {
    for (let i = 0; !ready() && i < 180; ++i) tick()
    expect(ready(), JSON.stringify(w.scenarios[0].graphState?.tokens)).toBe(true)
  }
  until(() => !!active())
  return { actor: (key: string) => actor(w, key), active, line, next, tick, until, state: () => w,
    visibleBricks: () => createWorldVisibilityIndex(w, plan.bricks, plan.structures!).visibleBricks,
    reload: () => { w = { ...parseStoredWorldState(JSON.parse(JSON.stringify(w)), plan.id)!, paused: false } } }
}

it.each(['zh-CN', 'en-US'] as const)('stages Snape before his intervention and hostile orders, including a mid-arrival reload (%s)', locale => {
  const p = enterMirror(locale, ['hp-clue-dark-parasite', 'hp-clue-snape-trusted'], 'parasiteSnape')
  const snape = () => p.actor(E.snape), harry = () => p.actor(E.harry), quirrell = () => p.actor(E.quirrell)
  const distance = () => Math.hypot(snape().transform.x - harry().transform.x, snape().transform.z - harry().transform.z)
  const hp = quirrell().health
  expect(p.line()?.speakerId).toBe(harry().id)
  expect(distance()).toBeGreaterThan(70)
  p.next()
  expect(p.line()?.speakerId).toBe(quirrell().id)
  expect(distance()).toBeGreaterThan(70)
  p.next()
  const cue = p.state().teleportCue!
  expect(cue).toMatchObject({ entityId: snape().id, animation: { path: 'instant', durationSeconds: .9 } })
  const end = cue.atSeconds + cue.animation!.durationSeconds
  p.tick()
  p.reload()
  while (p.state().elapsedSeconds < end - .001) {
    expect(p.active()).toBeUndefined()
    expect(quirrell().health).toBe(hp)
    p.tick()
  }
  p.until(() => p.line()?.speakerId === snape().id)
  expect(distance()).toBeLessThan(9)
  expect(p.state().elapsedSeconds).toBeGreaterThanOrEqual(end - .001)
  expect(isWorldEntityGroundPointBlockedByBricks(snape(), snape().transform, p.visibleBricks())).toBe(false)
  expect(hasWorldLineOfSight(snape(), harry(), p.visibleBricks())).toBe(true)
  const faces = (who: typeof harry) => Math.atan2(who().transform.x - snape().transform.x, who().transform.z - snape().transform.z)
  expect(p.line()?.listenerId).toBe(quirrell().id)
  expect(snape().transform.rotationRadians).toBeCloseTo(faces(quirrell), 3)
  expect(snape().speech?.text).toBe(p.line()?.text)
  p.next()
  expect(p.line()?.speakerId).toBe(snape().id)
  expect(p.line()?.listenerId).toBe(harry().id)
  expect(snape().transform.rotationRadians).toBeCloseTo(faces(harry), 3)
  expect(snape().speech?.text).toBe(p.line()?.text)
  expect(quirrell().factionId).not.toBe('red')
  expect(quirrell().health).toBe(hp)
  p.next()
  p.until(() => quirrell().factionId === 'red')
  expect(snape().factionId).toBe('blue')
  expect(quirrell().health).toBe(hp - 48)
})

it.each([
  [['hp-clue-dark-parasite'], 'parasiteOnly', 48],
  [['hp-clue-snape-trusted'], 'default', 0],
] as const)('does not summon Snape without both clues (%s)', (clues, port, damage) => {
  const p = enterMirror('en-US', [...clues], port)
  const hp = p.actor(E.quirrell).health
  const old = { ...p.actor(E.snape).transform }
  for (let i = 0; i < 4 && p.active(); i++) p.next()
  p.until(() => p.actor(E.quirrell).factionId === 'red')
  expect(p.state().teleportCue?.entityId).not.toBe(p.actor(E.snape).id)
  expect(p.actor(E.snape).transform.x).toBe(old.x)
  expect(p.actor(E.quirrell).health).toBe(hp - damage)
})

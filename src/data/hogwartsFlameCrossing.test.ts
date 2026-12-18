import { expect, it } from 'vitest'
import { issueWorldEntityCommand, parseStoredWorldState } from '../lib/worldEntity'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getWorldStoryActions } from '../lib/worldStoryActions'
import type { WorldEntityCommand } from '../types/world'
import type { Locale } from '../types/locale'
import { createHarryPotterScenario, HP_ENTITY_IDS } from './worldScenarioHarryPotter'

const playback = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false, suspendAutomaticControllers: true }

// Play the registered scene with the same high-level commands as the story
// buttons. No actor repositioning, fabricated events, graph edits or shortcuts.
function play(locale: Locale) {
  let id = 0
  const { world, plan } = startWorldScenario(createHarryPotterScenario(locale), p => p + '-' + ++id)!
  let w = advanceWorldScenarios({ ...world, paused: false }, { plan })
  const hero = () => w.entities.find(e => e.autonomy.decisionKey === HP_ENTITY_IDS.harry)!
  const tick = () => {
    w = advanceWorldSimulationSteps(w, plan, 1, playback)
    const dialogue = w.scenarios.find(s => s.enabled !== false && s.graphState?.tokens.some(t => t.status === 'dialogue'))
    if (dialogue) w = advanceWorldScenarioDialogue(w, dialogue.id, { plan, enableAi: false })
  }
  const until = (done: () => boolean, why: string, limit = 720) => {
    for (let i = 0; i < limit && !done(); i++) tick()
    expect(done(), why + ': ' + JSON.stringify({ position: hero().transform, navigation: hero().navigation.status })).toBe(true)
  }
  const order = (command: WorldEntityCommand) => {
    const result = issueWorldEntityCommand(w, hero().id, command, () => true, 'replace')
    expect(result.ok).toBe(true)
    w = result.world
  }
  const available = (nodeId: string, port?: string) => getWorldStoryActions(w, plan.structures).find(
    a => a.nodeId === nodeId && (!port || a.id.endsWith(':' + port)))
  const press = (nodeId: string, port?: string) => {
    const get = () => available(nodeId, port)
    until(() => !!get(), 'missing story button ' + nodeId, 120)
    const action = get()!
    order(action.command)
    until(() => !w.scenarios.find(s => s.id === action.scenarioId)?.graphState?.tokens.some(t => t.nodeId === nodeId), action.label)
    return action
  }
  const walk = (x: number, z: number) => {
    order({ type: 'move', target: { kind: 'waypoint', id: `point:${x},0.4,${z}` } })
    until(() => Math.hypot(hero().transform.x - x, hero().transform.z - z) < .65, 'walk to ' + x + ',' + z)
  }
  const checkpoint = () => {
    const save = JSON.stringify(w)
    return () => { w = parseStoredWorldState(JSON.parse(save), plan.id)! }
  }
  const reload = () => checkpoint()()
  return { state: () => w, structures: plan.structures, hero, available, order, press, walk, reload, checkpoint, tick, until }
}

it.each([['en-US', false], ['zh-CN', true]] as const)(
  'physically crosses after chess, remembers the potion decision and never reapplies burns (%s; potion %s)', (locale, potion) => {
    const p = play(locale)
    expect(p.state().entities).toHaveLength(21)
    p.press('hp-s2-1', 'ron')
    for (const n of ['hp-m1', 'hp-m2', 'hp-m3', 'hp-m4']) p.press(n)
    if (potion) {
      p.press('hp-s3-1') // Walk right up to McGonagall, then earn Hermione's trust.
      p.press('hp-s3-2', 'defeatTroll')
      p.press('hp-s2-2', 'hermione')
    }
    p.press('hp-m5', 'fight')
    p.press('hp-m6', 'ronSacrifice')
    const hp = p.hero().health
    const storyCount = () => p.state().narrative.stories.filter(s => ['硬闯黑火门槛', 'Braved the Black Fire'].includes(s.title)).length
    p.press('hp-m7', potion ? 'hermionePuzzle' : 'bruteForce')
    const main = () => p.state().scenarios.find(s => s.graph.nodes.some(n => n.id === 'hp-m7'))!
    const near = main().areas!.find(a => a.id === 'hp-area-flame-front')!.shape
    if (near.kind !== 'box') throw Error('missing flame entrance')
    const z = (near.minZ + near.maxZ) / 2
    // A player may pause, save, or back away on the near side. Neither a
    // completed arrival nor 30 HP of damage is due yet.
    for (let i = 0; i < 20; i++) p.tick()
    p.reload()
    expect(p.hero().areaIds).not.toContain('hp-area-mirror-chamber')
    expect(p.hero().health).toBe(hp)
    expect(storyCount()).toBe(0)
    p.walk(near.minX - 4, z)
    expect(main().graphState?.tokens.some(t => t.nodeId === 'hp-m7-cross')).toBe(true)
    expect(storyCount()).toBe(0)
    const west = p.hero().transform.x
    p.press('hp-m7-cross')
    expect(p.hero().areaIds).toContain('hp-area-mirror-chamber')
    expect(p.hero().transform.x - west).toBeGreaterThan(8)
    const after = potion ? hp : hp - 30
    expect(p.hero().health).toBe(after)
    expect(storyCount()).toBe(potion ? 0 : 1)
    p.reload()
    p.walk(near.minX + 1, z)
    expect(p.hero().areaIds).not.toContain('hp-area-mirror-chamber')
    p.press('hp-m8', 'default') // Actual return walk and face-to-face interaction.
    expect(p.hero().areaIds).toContain('hp-area-mirror-chamber')
    expect(p.hero().health).toBe(after)
    expect(storyCount()).toBe(potion ? 0 : 1)
  }, 15_000,
)

it('revisits Norbert and actually reaches the west corridor from the pumpkin patch before playing the lullaby', () => {
  const p = play('zh-CN')
  p.press('hp-s2-1', 'ron')
  for (const n of ['hp-m1', 'hp-m2', 'hp-m3', 'hp-m4']) p.press(n)
  p.press('hp-s5-1', 'visit')
  expect(p.hero().areaIds).toContain('hp-area-hagrid-hut')
  p.press('hp-s5-2', 'soothe')
  expect(p.state().narrative.cluesByEntityId[p.hero().id]?.some(c => c.id === 'hp-clue-fluffy-music')).toBe(true)

  const corridor = 'hp-area-corridor-west', courtyard = 'hp-area-forbidden-forecourt'
  const action = () => p.available('hp-m5', 'music')
  const seal = p.structures!.find(s => s.name === '活板门封板')!
  const trapdoorOpen = () => p.state().hiddenTargets.some(t => t.kind === 'structure' && t.id === seal.id)
  const fluffy = () => p.state().entities.find(e => e.autonomy.decisionKey === HP_ENTITY_IDS.fluffy)!
  p.until(() => !!action(), 'music route available after Norbert speaks')
  const atYard = action()!
  expect(atYard.targetName).toBe('禁区西门外庭石径')
  p.order(atYard.command)
  p.until(() => p.hero().areaIds?.includes(courtyard) === true, 'arrive at the north courtyard')
  p.reload()
  expect(p.hero().areaIds).not.toContain(corridor)
  expect(fluffy().factionId).toBe('red')
  expect(trapdoorOpen()).toBe(false)
  expect(p.available('hp-m5', 'fight')).toBeDefined()
  expect(action()?.targetName).toBe(fluffy().name)
  expect(atYard.label).toContain('进廊后')
  const resumeCourtyard = p.checkpoint()
  const west = p.state().scenarios.flatMap(s => s.areas ?? []).find(a => a.id === corridor)!.shape
  if (west.kind !== 'box') throw Error('Missing west corridor')
  p.walk((west.minX + west.maxX) / 2, (west.minZ + west.maxZ) / 2)
  expect(p.hero().areaIds).toContain(corridor)
  expect(fluffy().factionId).toBe('red') // Walking through with the clue is not playing.
  expect(trapdoorOpen()).toBe(false)
  resumeCourtyard()
  p.press('hp-m5', 'fight') // Visiting the approach must not lock the choice.
  expect(fluffy().health).toBe(0)
  expect(trapdoorOpen()).toBe(true)
  expect(p.state().narrative.stories.some(s => s.title === '乐声催眠路威')).toBe(false)
  resumeCourtyard()
  expect(p.available('hp-m5', 'music')?.targetName).toBe(fluffy().name)
  p.press('hp-m5', 'music')
  expect(Math.hypot(p.hero().transform.x - fluffy().transform.x, p.hero().transform.z - fluffy().transform.z)).toBeLessThan(6)
  expect(fluffy().factionId).toBe('neutral')
  expect(trapdoorOpen()).toBe(true)
  p.press('hp-m6', 'ronSacrifice')
}, 15_000)

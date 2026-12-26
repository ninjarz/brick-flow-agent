import { getFactionRelation } from '../lib/worldFactions'
import { expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { WorldEntityEditorPanel } from '../components/WorldEntityEditorPanel'
import { WorldUnitRoster } from '../components/WorldUnitRoster'
import { I18nProvider } from '../lib/i18n'
import { issueWorldEntityCommand, parseStoredWorldState } from '../lib/worldEntity'
import { createScenarioGraphState, graphActiveDialogue, graphHasDialogueToken } from '../lib/worldScenarioGraph'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getWorldStoryActions, getWorldStoryEnding } from '../lib/worldStoryActions'
import { createWorldVisibilityIndex } from '../lib/worldVisibility'
import type { WorldScenarioRuntime } from '../types/world'
import { longRoadCoreX } from './journeyWestTravelLayout'
import { LONG_ROAD_ID } from './journeyWestLongRoad'
import { createJourneyWestScenario, JOURNEY_WEST_ENTITY_IDS as E } from './worldScenarioJourneyWest'
import { createDefaultWorldScenario } from './worldScenarios'

it.each(['nearby', 'distant', 'absent', 'hidden', 'defeated', 'downed'] as const)(
  'plays the shrine ambush with a local warning and a hidden identity (Bajie: %s)', status => {
  const asset = createDefaultWorldScenario('zh-CN', LONG_ROAD_ID)!
  let i = 0
  const { plan, world } = startWorldScenario(asset, prefix => `${prefix}-ambush-${i++}`)!
  const dx = plan.bricks[0].pose.xStud - asset.plan.bricks[0].pose.xStud
  const dz = plan.bricks[0].pose.zStud - asset.plan.bricks[0].pose.zStud
  const importedCast = new Map(world.entities.map(e => [e.autonomy.decisionKey, e]))
  const character = (key: string) => importedCast.get(key)!
  // Restore the canonical positions just after acquiring the true fan. No
  // fabricated player arrival, NPC sound, damage, timer or defeat events.
  const retained = [E.wukong, E.tang, E.bajie, E.bullKing, E.ironFan, E.nezha, E.liJing]
  world.entities = retained.filter(key => status !== 'absent' || key !== E.bajie).map(character)
  const place = (key: string, x: number, z: number) => {
    const actor = character(key)
    actor.transform = { ...actor.transform, x: dx + longRoadCoreX(x), y: .4, z: dz + z }
    actor.autonomy.holdPositionWhenIdle = true
  }
  // Start outside the expanded shrine so the walk produces a real entry event.
  place(E.wukong, 14, 14)
  place(E.tang, 8, 0)
  if (status !== 'absent') place(E.bajie, ...(status === 'distant' ? [48, 14] : [10, 4]) as [number, number])
  if (status === 'hidden') world.hiddenTargets.push({ kind: 'entity', id: character(E.bajie).id })
  if (status === 'defeated') character(E.bajie).health = 0
  if (status === 'downed') {
    character(E.bajie).health = 1
    character(E.bajie).combat.downedUntilSeconds = 20
  }
  world.hiddenTargets = world.hiddenTargets.filter(t => t.kind !== 'entity' || world.entities.some(e => e.id === t.id))
  if (!world.hiddenTargets.some(t => t.kind === 'entity' && t.id === character(E.bullKing).id)) {
    world.hiddenTargets.push({ kind: 'entity', id: character(E.bullKing).id })
  }
  const [main] = world.scenarios
  const bull = world.scenarios.find(s => s.graph.nodes.some(n => n.id === 'xy-s5-4'))!
  const wait = (s: WorldScenarioRuntime, nodeId: string, nodeRunCounts: Record<string, number> = {}) => ({
    ...s, graphState: {
      ...createScenarioGraphState(s.graph, 0), nodeRunCounts,
      tokens: [{ id: 'token-1', status: 'waiting' as const, activatedAtSeconds: 0, nodeId }],
    },
  })
  world.scenarios = [wait(main, 'xy-m12', { 'xy-m11': 1 }), wait(bull, 'xy-s5-4')]
  const monkId = character(E.tang).id
  world.narrative.cluesByEntityId[monkId] = [{
    id: 'xy-clue-true-fan', holderId: monkId, text: '真扇', kind: 'fact', confidence: 1, tags: [], learnedAtSeconds: 0,
  }]
  const opts = { plan, enableAi: false }
  const engine = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false }
  let state = advanceWorldScenarios({ ...world, paused: false }, opts)
  const actor = (key: string) => state.entities.find(e => e.id === character(key).id)!
  const actions = () => getWorldStoryActions(state, plan.structures)
  const reload = () => {
    state = parseStoredWorldState(JSON.parse(JSON.stringify(state)), plan.id)!
  }
  const ambushLine = () => graphActiveDialogue(state, state.scenarios.find(s => s.id === bull.id)!)
  const clue = () => state.narrative.cluesByEntityId[monkId]?.some(c => c.id === 'xy-clue-true-fan')
  const lines: Array<{ speaker: string; text: string; distance: number }> = []
  const until = (label: string, ready: () => boolean) => {
    const end = state.elapsedSeconds + 40
    while (!ready() && state.elapsedSeconds < end) {
      const talking = state.scenarios.find(graphHasDialogueToken)
      if (talking) {
        const dialogue = graphActiveDialogue(state, talking)
        const line = dialogue?.generatedDialogue[dialogue.lineIndex]
        if (line) {
          const a = state.entities.find(e => e.id === line.speakerId)!.transform
          const b = actor(E.wukong).transform
          lines.push({ speaker: line.speakerId, text: line.text, distance: Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) })
        }
        state = advanceWorldScenarioDialogue(state, talking.id, opts)
      }
      state = advanceWorldSimulationSteps({ ...state, paused: false }, plan, 1, engine)
    }
    expect(ready(), `${label}: ${JSON.stringify([actor(E.wukong).transform, actor(E.wukong).navigation.status, actions().map(a => a.label)])}`).toBe(true)
  }
  const click = (label: string) => {
    until(label, () => actions().some(a => a.label === label))
    const { actorId, command } = actions().find(a => a.label === label)!
    const result = issueWorldEntityCommand(state, actorId, command, t => t.kind === 'waypoint'
      || state.entities.some(e => e.id === t.id) || Boolean(plan.structures?.some(s => s.id === t.id)), 'replace')
    expect(result.ok).toBe(true)
    state = result.world
  }
  expect(plan.bricks.length).toBeGreaterThan(30_000)
  const realBull = character(E.bullKing)
  const realBajie = character(E.bajie)
  const assertVisibleIdentity = (name: string, description: string, definitionId: string) => {
    const impostor = actor(E.bullKing)
    expect(impostor).toMatchObject({ id: realBull.id, name, description, definitionId, factionId: 'neutral' })
    const entities = createWorldVisibilityIndex(state, plan.bricks, plan.structures!).visibleEntities
    expect(entities).toContain(impostor)
    const roster = renderToStaticMarkup(createElement(I18nProvider, null, createElement(WorldUnitRoster, {
      children: null, entities, parties: state.parties, selectedId: impostor.id, onSelect: () => {},
    })))
    const details = renderToStaticMarkup(createElement(I18nProvider, null, createElement(WorldEntityEditorPanel, {
      entity: impostor, mode: 'play', commandTargets: [], onUpdate: () => {}, onIssueCommand: () => true,
      onDelete: () => {}, onClose: () => {},
    })))
    expect(roster).toContain(`title="${name}"`)
    expect(details).toContain(description)
    if (name === realBajie.name) {
      expect(roster).not.toContain(realBull.name)
      expect(details).not.toContain(realBull.name)
    }
  }
  expect(actor(E.bullKing)).toMatchObject({ id: realBull.id, name: realBull.name, definitionId: 'bull-demon-king' })
  if (status === 'nearby') reload()
  click('携扇回土地庙会合')
  until('the disguised request', () => ambushLine()?.stageId === 'xy-s5-4-say')
  assertVisibleIdentity(realBajie.name, realBajie.description, 'rake-warrior')
  if (status === 'nearby') {
    reload()
    expect(ambushLine()?.stageId).toBe('xy-s5-4-say')
    assertVisibleIdentity(realBajie.name, realBajie.description, 'rake-warrior')
  }
  until('revealed before the confession', () => ambushLine()?.stageId === 'xy-s5-4-taken')
  assertVisibleIdentity(realBull.name, realBull.description, 'bull-demon-king')
  if (status === 'nearby') {
    reload()
    expect(ambushLine()?.stageId).toBe('xy-s5-4-taken')
    assertVisibleIdentity(realBull.name, realBull.description, 'bull-demon-king')
  }
  if (status !== 'absent') expect(actor(E.bajie)).toMatchObject({ id: realBajie.id, name: realBajie.name, definitionId: 'rake-warrior' })
  until('the impostor takes the fan', () => !clue() && actions().some(a => a.label === '降伏牛魔王'))
  expect(actor(E.bullKing)).toMatchObject({ id: realBull.id, name: realBull.name, factionId: 'journey-moyun' })
  expect(getFactionRelation(state, actor(E.bullKing).factionId, actor(E.wukong).factionId)).toBe('hostile')
  expect(actor(E.wukong).areaIds).toContain('xy-area-earth-god-temple')
  const bajieLines = lines.filter(line => line.speaker === character(E.bajie).id)
  expect(bajieLines, JSON.stringify(bajieLines)).toHaveLength(status === 'nearby' ? 1 : 0)
  expect(bajieLines.every(line => line.distance <= 8)).toBe(true)
  if (status !== 'nearby') expect(lines.some(line => line.speaker === character(E.wukong).id && line.text.includes('牛魔王'))).toBe(true)
  click('降伏牛魔王')
  until('the original handover', () => clue() && actions().some(a => a.label === '三扇熄火过山'))
  expect(state.scenarios.find(s => s.id === bull.id)?.outcomeId).toBe('xy-bull-subdued')
  click('三扇熄火过山')
  until('the original Great Road ending', () => getWorldStoryEnding(state)?.outcomeId === 'xy-ending-united')
}, 30_000)

it.each(['zh-CN', 'en-US'] as const)('takes both identities from the localized cast (%s)', locale => {
  const asset = createJourneyWestScenario(locale)
  const cast = asset.world.entities
  const bull = asset.additionalScenarios!.find(s => s.graph.nodes.some(n => n.id === 'xy-s5-4'))!
  for (const [nodeId, characterId, definitionId] of [
    ['xy-s5-4-disguise-2', E.bajie, 'rake-warrior'],
    ['xy-s5-4-reveal-1', E.bullKing, 'bull-demon-king'],
  ]) {
    const { name, description } = cast.find(e => e.id === characterId)!
    expect(bull.graph.nodes.find(n => n.id === nodeId)).toMatchObject({
      kind: 'action',
      action: { type: 'set-definition', entityId: E.bullKing, definitionId, identity: { name, description } },
    })
  }
})

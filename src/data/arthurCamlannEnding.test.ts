import { expect, it } from 'vitest'
import { issueWorldEntityCommand } from '../lib/worldEntity'
import { isWorldEntityGroundPointBlockedByBricks } from '../lib/worldSimulation'
import { graphActiveDialogue } from '../lib/worldScenarioGraph'
import { startGraphAtNode } from '../lib/worldScenarioGraphAuthoring'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getWorldStoryActions } from '../lib/worldStoryActions'
import { createWorldVisibilityIndex } from '../lib/worldVisibility'
import type { WorldTeleportCue } from '../types/world'
import { ARTHUR_ENTITY_IDS as E, createArthurScenario } from './worldScenarioArthur'

it.each([
  ['zh-CN', false], ['en-US', false], ['zh-CN', true], ['en-US', true],
] as const)('plays the actual Camlann attack and distinguishes the two retreats (%s, early: %s)', (locale, early) => {
  const asset = createArthurScenario(locale)
  let nextId = 0
  const { plan, world } = startWorldScenario(asset, prefix => `${prefix}-camlann-${++nextId}`)!
  const dx = plan.bricks[0].pose.xStud - asset.plan.bricks[0].pose.xStud
  const dz = plan.bricks[0].pose.zStud - asset.plan.bricks[0].pose.zStud
  const cast = (id: string) => world.entities.find(entity => entity.autonomy.decisionKey === id)!
  const king = cast(E.arthur), rebel = cast(E.mordred), lady = cast(E.ladyLake)
  // A bounded late-fight save: the march and rebellion already happened.
  // After clicking the order, positions, health and events are all engine-driven.
  king.definitionId = 'crowned-knight'
  king.maxHealth = 220
  king.health = early ? 44 : 220
  king.transform = { ...king.transform, x: dx - 17, y: 0, z: dz + 31 }
  rebel.essential = false
  rebel.factionId = 'red'
  rebel.health = early ? rebel.maxHealth : 6
  rebel.transform = { ...rebel.transform, x: dx - 10, y: 0, z: dz + 31 }

  const main = world.scenarios.find(s => s.graph.nodes.some(n => n.id === 'ar-m11'))!
  const opts = { plan, enableAi: false }
  const engine = {
    enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false, suspendAutomaticControllers: true,
  }
  let state = advanceWorldScenarios({
    ...world, paused: false,
    scenarios: world.scenarios.map(s => s === main ? startGraphAtNode(s, 'ar-m11', world)! : { ...s, enabled: false }),
  }, opts)
  const study = () => state.scenarios.find(s => s.id === main.id)!
  const current = (id: string) => state.entities.find(entity => entity.id === id)!
  const acted = getWorldStoryActions(state, plan.structures).find(button => button.nodeId === 'ar-m11')!
  expect(acted).toMatchObject({ actorId: king.id, command: { type: 'attack', target: { kind: 'entity', id: rebel.id } } })
  // The control puts a real rebel counterattack in the queue; it does not
  // inject damage or threshold events.
  if (early) {
    const counter = issueWorldEntityCommand(state, rebel.id, {
      type: 'attack', target: { kind: 'entity', id: king.id },
    }, target => target.id === king.id, 'replace')
    expect(counter.ok).toBe(true)
    state = counter.world
  }
  const order = issueWorldEntityCommand(state, acted.actorId, acted.command, target => target.id === rebel.id, 'replace')
  expect(order.ok).toBe(true)
  state = order.world
  const stillOnBattlefield = current(king.id).transform
  let relocation: WorldTeleportCue | undefined
  let summon: WorldTeleportCue | undefined
  let spokeEarlyLine = false
  let spokeLastLine = false
  const earlyTitle = locale === 'zh-CN' ? '结局 · 卡姆兰·提前离场' : 'Ending · Camlann · Borne to Avalon'
  const title = locale === 'zh-CN' ? '结局 · 卡姆兰悲剧' : 'Ending · Tragedy of Camlann'
  for (let tick = 0; tick < 300 && !study().outcomeId; tick += 1) {
    const dialogue = graphActiveDialogue(state, study())
    if (early) {
      if (state.teleportCue?.entityId === lady.id) summon ??= state.teleportCue
      if (dialogue?.stageId === 'ar-m11-avalon-say') {
        expect(summon).toBeDefined()
        expect(state.elapsedSeconds - summon!.atSeconds).toBeGreaterThanOrEqual(summon!.animation!.durationSeconds!)
        expect(dialogue.generatedDialogue[0].text).toContain(locale === 'zh-CN' ? '栈道' : 'jetty')
        spokeEarlyLine = true
      }
      if (!relocation || state.elapsedSeconds - relocation.atSeconds < relocation.animation!.durationSeconds!) {
        expect(state.narrative.stories.some(story => story.title === earlyTitle)).toBe(false)
      }
    }
    if (dialogue?.stageId === 'ar-m11-tragedy-say' && dialogue.lineIndex === 1) {
      const line = dialogue.generatedDialogue[1].text
      expect(line).toContain(locale === 'zh-CN' ? '阿瓦隆就在那片雾之后' : 'Avalon lies beyond the mist')
      expect(state.narrative.stories.some(story => story.title === title)).toBe(false)
      expect(current(king.id).transform.z).toBe(stillOnBattlefield.z)
      spokeLastLine = true
    }
    if (dialogue && state.elapsedSeconds >= (dialogue.lineEndsAtSeconds ?? 0)) {
      state = advanceWorldScenarioDialogue(state, main.id, opts)
    }
    state = advanceWorldSimulationSteps(state, plan, 1, engine)
    if (state.teleportCue?.entityId === king.id && !relocation) {
      relocation = state.teleportCue
      expect(study().outcomeId).toBeUndefined()
    }
  }
  expect(study().outcomeId).toBe(early ? 'ar-ending-camlann-avalon' : 'ar-ending-camlann')
  expect(state.events.some(event => early
    ? event.type === 'damage' && event.targetId === king.id
    : event.type === 'defeated' && event.actorId === king.id && event.targetId === rebel.id)).toBe(true)
  expect(relocation!.from.z).toBeCloseTo(31 + dz, 1)
  expect(relocation?.to).toEqual({ x: dx - 28, y: .4, z: dz + 18 })
  expect(relocation?.animation).toMatchObject(early
    ? { path: 'arc', durationSeconds: 3.6, travelEffects: ['mist'] }
    : { path: 'instant', durationSeconds: 2, arrivalEffects: ['mist', 'fade', 'spark'] })
  expect(current(king.id).health).toBe(early ? 88 : 1)
  expect(state.events.some(e => e.type === 'area-enter' && e.actorId === king.id && e.targetId === 'ar-area-lake-shore')).toBe(false)
  expect(state.narrative.cluesByEntityId[king.id]?.some(clue => clue.id === 'ar-clue-excalibur') ?? false).toBe(false)
  const visible = createWorldVisibilityIndex(state, plan.bricks, plan.structures!).visibleBricks
  expect(isWorldEntityGroundPointBlockedByBricks(current(king.id), current(king.id).transform, visible)).toBe(false)
  if (early) {
    expect(spokeEarlyLine).toBe(true)
    expect(state.elapsedSeconds - relocation!.atSeconds).toBeGreaterThanOrEqual(relocation!.animation!.durationSeconds!)
    expect(state.narrative.stories.find(story => story.title === earlyTitle)?.body)
      .toContain(locale === 'zh-CN' ? '送到了栈道' : 'reaches the jetty')
  } else {
    expect(spokeLastLine).toBe(true)
    expect(state.elapsedSeconds - relocation!.atSeconds).toBeGreaterThanOrEqual(2)
    expect(state.cameraFocusRequest).toMatchObject({ kind: 'arrival', entityId: king.id })
    expect(current(lady.id).transform).toMatchObject({ x: dx - 28, y: .4, z: dz + 20 })
    expect(isWorldEntityGroundPointBlockedByBricks(current(lady.id), current(lady.id).transform, visible)).toBe(false)
    const body = state.narrative.stories.find(story => story.title === title)?.body
    expect(body).toContain(locale === 'zh-CN' ? '来到雾里的栈道' : 'the mistbound jetty')
  }
}, 10_000)

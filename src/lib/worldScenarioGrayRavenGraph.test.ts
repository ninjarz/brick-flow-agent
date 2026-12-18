import { describe, expect, it } from 'vitest'
import { createDefaultWorldScenario } from '../data/worldScenarios'
import type { WorldEvent, WorldState } from '../types/world'
import type { WorldScenarioAsset } from '../types/worldScenario'
import { parseStoredWorldState } from './worldEntity'
import { runWorldScenarioScript } from './worldScenarioDiagnostics'
import { startWorldScenario } from './worldScenarioImport'
import { getWorldScenarioObjectives } from './worldScenarioObjectives'
import { validateWorldScenario } from './worldScenarioValidation'

const asset = createDefaultWorldScenario('zh-CN', 'scenario-border-tavern')!

const load = (source: WorldScenarioAsset) => {
  let index = 0
  return startWorldScenario(source, (prefix) => `${prefix}-gr-${index++}`)!
}

const observe = (world: WorldState) => ({
  outcomes: world.scenarios.map((scenario) => scenario.outcomeId ?? null),
  factions: world.entities.map((entity) => `${entity.name}:${entity.factionId}`),
  hidden: world.hiddenTargets.map((target) => `${target.kind}:${target.id}`).sort(),
  clues: Object.entries(world.narrative.cluesByEntityId)
    .map(([holder, clues]) => `${holder}:${clues.map((clue) => clue.id).sort().join(',')}`).sort(),
  parties: world.parties.map((party) => `${party.leaderId}:${party.members.map((member) => member.entityId).join(',')}`),
  stories: world.narrative.stories.map((story) => `${story.title}|${story.body}`),
  commands: world.entities.map((entity) => {
    const command = entity.activeCommand ?? entity.commandQueue[0]
    return `${entity.name}:${command?.type ?? '-'}:${command && 'target' in command ? command.target.id : ''}`
  }),
})

type Ids = ReturnType<typeof idsOf>
const idsOf = (world: WorldState) => {
  const byName = (name: string) => world.entities.find((entity) => entity.name === name)!.id
  const structures = asset.plan.structures!
  return {
    roland: byName('罗兰'), eileen: byName('艾琳'), mara: byName('玛拉'), envoy: byName('黑岩使者'), gareth: byName('加雷斯'),
    quarry: structures.find((structure) => structure.id.endsWith('quarry-entrance'))!.id,
    courtyard: structures.find((structure) => structure.id.endsWith('courtyard'))!.id,
    raidApproach: world.scenarios[0].areas![0].id,
    guestbook: world.scenarios[2].areas![0].id,
  }
}

/** Structures keep their asset ids on import into an empty plan; entity ids are remapped. */
const structureIdOf = (world: ReturnType<typeof load>, assetStructureId: string) => (
  world.plan.structures?.find((structure) => structure.name === asset.plan.structures!.find((item) => item.id === assetStructureId)!.name)!.id
)

const talk = (id: string, time: number, actorId: string, targetId: string): WorldEvent => ({ id, timeSeconds: time, type: 'interaction', actorId, targetId })
const arrive = (id: string, time: number, actorId: string, targetId: string): WorldEvent => ({ id, timeSeconds: time, type: 'command-complete', commandType: 'move', actorId, targetId })
const attackOrder = (id: string, time: number, actorId: string, targetId: string): WorldEvent => ({ id, timeSeconds: time, type: 'command-issued', commandType: 'attack', actorId, targetId })
const defeat = (id: string, time: number, actorId: string, targetId: string): WorldEvent => ({ id, timeSeconds: time, type: 'defeated', actorId, targetId })

const paths: Record<string, (ids: Ids) => WorldEvent[]> = {
  'fight here': (ids) => [
    talk('investigate', 1, ids.roland, ids.eileen),
    arrive('quarry', 20, ids.roland, ids.quarry),
    talk('confront', 21, ids.roland, ids.envoy),
    attackOrder('fight', 50, ids.roland, ids.envoy),
    defeat('victory', 90, ids.roland, ids.envoy),
    talk('rescue', 100, ids.roland, ids.gareth),
  ],
  'fall back to the yard': (ids) => [
    talk('investigate', 1, ids.roland, ids.eileen),
    arrive('quarry', 20, ids.roland, ids.quarry),
    talk('confront', 21, ids.roland, ids.envoy),
    arrive('yard', 50, ids.roland, ids.courtyard),
    defeat('victory', 90, ids.roland, ids.envoy),
    talk('rescue', 100, ids.roland, ids.gareth),
  ],
  'rush the outpost': (ids) => [
    talk('investigate', 1, ids.roland, ids.eileen),
    arrive('quarry', 20, ids.roland, ids.quarry),
    talk('confront', 21, ids.roland, ids.envoy),
    { id: 'raid', timeSeconds: 50, type: 'area-enter', actorId: ids.roland, targetId: ids.raidApproach },
    defeat('victory', 90, ids.roland, ids.envoy),
    talk('rescue', 100, ids.roland, ids.gareth),
  ],
  'truce and retreat': (ids) => [
    talk('investigate', 1, ids.roland, ids.eileen),
    arrive('quarry', 20, ids.roland, ids.quarry),
    talk('confront', 21, ids.roland, ids.envoy),
    attackOrder('fight', 50, ids.roland, ids.envoy),
    defeat('loss', 80, ids.envoy, ids.roland),
    talk('too-late', 100, ids.roland, ids.gareth),
  ],
  'both side stories, then the main line': (ids) => [
    talk('eileen-too-early', 0.5, ids.roland, ids.eileen),
    talk('mara-too-early', 0.7, ids.roland, ids.mara),
    talk('investigate', 1, ids.roland, ids.eileen),
    talk('recruit', 20, ids.roland, ids.eileen),
    talk('ask-mara', 40, ids.roland, ids.mara),
    { id: 'read-guestbook', timeSeconds: 58, type: 'area-enter', actorId: ids.roland, targetId: ids.guestbook },
    talk('ask-mara-again', 60, ids.roland, ids.mara),
    arrive('quarry', 70, ids.roland, ids.quarry),
    talk('confront', 71, ids.roland, ids.envoy),
    attackOrder('fight', 100, ids.roland, ids.envoy),
    defeat('victory', 130, ids.roland, ids.envoy),
    talk('rescue', 140, ids.roland, ids.gareth),
  ],
  'out of order': (ids) => [
    talk('confront-too-early', 1, ids.roland, ids.envoy),
    arrive('quarry-too-early', 2, ids.roland, ids.quarry),
    talk('investigate', 3, ids.roland, ids.eileen),
    talk('confront-before-quarry', 20, ids.roland, ids.envoy),
    arrive('quarry', 30, ids.roland, ids.quarry),
    defeat('victory-too-early', 31, ids.roland, ids.envoy),
    talk('confront', 40, ids.roland, ids.envoy),
  ],
}

const play = (source: WorldScenarioAsset, path: (ids: Ids) => WorldEvent[]) => {
  const loaded = load(source)
  const fixStructures = (event: WorldEvent): WorldEvent => {
    const structureIds = asset.plan.structures!.map((structure) => structure.id)
    return event.targetId && structureIds.includes(event.targetId) ? { ...event, targetId: structureIdOf(loaded, event.targetId) } : event
  }
  let world: WorldState = { ...loaded.world, paused: false }
  const trace = []
  for (const event of path(idsOf(world)).map(fixStructures)) {
    const result = runWorldScenarioScript(world, [event], { plan: loaded.plan })
    expect(result.stalled).toBe(false)
    world = result.world
    trace.push({ after: event.id, ...observe(world) })
  }
  return { world, trace }
}

describe('Gray Raven storylines as node graphs', () => {
  it('are node graphs with no validation problems', () => {
    const loaded = load(asset)
    const entityIds = loaded.world.entities.map((entity) => entity.id)
    const structureIds = loaded.plan.structures?.map((structure) => structure.id) ?? []
    for (const scenario of loaded.world.scenarios) {
      expect(validateWorldScenario(scenario, { entityIds, structureIds, brickIds: loaded.plan.bricks.map((brick) => brick.id) })).toEqual([])
    }
    for (const locale of ['zh-CN', 'en-US'] as const) {
      const other = createDefaultWorldScenario(locale, 'scenario-border-tavern')!
      expect(other.scenario?.graph?.nodes.length).toBe(asset.scenario?.graph?.nodes.length)
    }
  })

  it('plays all main and side paths to their expected outcomes', () => {
    for (const name of ['fight here', 'fall back to the yard', 'rush the outpost'] as const) {
      const result = play(asset, paths[name])
      expect(result.world.scenarios[0].outcomeId).toBe('completed')
      expect(result.world.scenarios[0].graphState?.ended).toBe(true)
    }
    const retreat = play(asset, paths['truce and retreat'])
    expect(retreat.world.scenarios[0].outcomeId).toBe('gray-raven-retreat')
    expect(retreat.world.scenarios[0].graphState?.ended).toBe(true)

    const allSides = play(asset, paths['both side stories, then the main line'])
    expect(allSides.world.scenarios.map((scenario) => scenario.outcomeId)).toEqual(['completed', 'completed', 'completed'])
    expect(allSides.world.parties.some((party) => party.members.length >= 2)).toBe(true)

    const outOfOrder = play(asset, paths['out of order'])
    expect(outOfOrder.world.scenarios[0].outcomeId).toBeUndefined()
    expect(getWorldScenarioObjectives(outOfOrder.world)[0].id).toBe('scenario-border-tavern-stand-off')
  })

  it('needs a fresh conversation for a side story whose condition was not met yet', () => {
    const early = (ids: Ids) => [
      talk('mara-too-early', 0.5, ids.roland, ids.mara),
      talk('investigate', 1, ids.roland, ids.eileen),
      arrive('quarry', 20, ids.roland, ids.quarry),
    ]
    const maraStory = (world: WorldState) => world.narrative.stories.some((story) => story.title === '支线 · 玛拉的宿客名录')
    const graph = play(asset, early).world
    expect(maraStory(graph)).toBe(false)
    const ids = idsOf(graph)
    const asked = runWorldScenarioScript(graph, [talk('ask-mara', 30, ids.roland, ids.mara)]).world
    expect(maraStory(asked)).toBe(false)
    expect(asked.scenarios[2].outcomeId).toBeUndefined()
    const read = (id: string, timeSeconds: number): WorldEvent => ({
      id, timeSeconds, type: 'area-enter', actorId: ids.roland, targetId: ids.guestbook,
    })
    const finished = runWorldScenarioScript(asked, [read('first-read', 60), read('second-entry', 70)]).world
    expect(maraStory(finished)).toBe(true)
    expect(finished.narrative.stories.filter(story => story.title === '支线 · 玛拉的宿客名录')).toHaveLength(1)
    expect(finished.scenarios[2].outcomeId).toBe('completed')
  })

  it('ends with the same outcomes and shows the right objectives along the way', () => {
    const fight = play(asset, paths['fight here'])
    expect(fight.world.scenarios.map((scenario) => scenario.outcomeId)).toEqual(['completed', undefined, undefined])
    expect(fight.world.scenarios[0].graphState?.ended).toBe(true)
    const retreat = play(asset, paths['truce and retreat'])
    expect(retreat.world.scenarios[0].outcomeId).toBe('gray-raven-retreat')

    const loaded = load(asset)
    let world = { ...loaded.world, paused: false }
    world = runWorldScenarioScript(world, [{ id: 'tick', timeSeconds: 0.1, type: 'interaction', actorId: 'nobody', targetId: 'nobody' }]).world
    expect(getWorldScenarioObjectives(world).map((objective) => objective.title)).toEqual(['询问北路斥候', '邀请艾琳同行', '向玛拉打听使者来历'])
    expect(getWorldScenarioObjectives(world)[0].description).toContain('让罗兰与艾琳交谈')
  })

  it('survives a save and reload in the middle of the stand-off', () => {
    const loaded = load(asset)
    const ids = idsOf(loaded.world)
    const quarry = structureIdOf(loaded, asset.plan.structures!.find((structure) => structure.id.endsWith('quarry-entrance'))!.id)!
    let world = runWorldScenarioScript({ ...loaded.world, paused: false }, [
      talk('investigate', 1, ids.roland, ids.eileen),
      arrive('quarry', 20, ids.roland, quarry),
      talk('confront', 21, ids.roland, ids.envoy),
    ], { plan: loaded.plan }).world
    expect(getWorldScenarioObjectives(world)[0].id).toBe('scenario-border-tavern-stand-off')
    world = parseStoredWorldState(JSON.parse(JSON.stringify(world)), world.planId)!
    expect(getWorldScenarioObjectives(world)[0].id).toBe('scenario-border-tavern-stand-off')
    world = runWorldScenarioScript(world, [
      attackOrder('fight', 50, ids.roland, ids.envoy),
      defeat('victory', 90, ids.roland, ids.envoy),
      talk('rescue', 100, ids.roland, ids.gareth),
    ], { plan: loaded.plan }).world
    expect(world.scenarios[0].outcomeId).toBe('completed')
  })
})

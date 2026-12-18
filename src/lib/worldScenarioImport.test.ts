import { parseStoredWorldState } from './worldStateStorage'
import { describe, expect, it } from 'vitest'
import { createDefaultWorldScenarios } from '../data/worldScenarios'
import type { BuildPlan } from '../types/bricks'
import type { WorldScenarioRuntime } from '../types/world'
import { createEmptyWorldState, createWorldEntity } from './worldEntity'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { addWorldScenario, startWorldScenario } from './worldScenarioImport'
import { advanceWorldScenarios } from './worldScenarioRuntime'
import { createBuildGraph, getBlockingBuildPlanIssues, makeBrick, validateBuildPlan } from './planUtils'
import { loadLDrawGeneratedVisual } from './ldrawGeneratedVisualLoader'
import { createWorldObstacleIndex } from './worldObstacleIndex'
import { resolveStructuralHitDestruction } from './worldDestruction'
import { getWorldEntityCollisionRadius } from './worldEntityCollision'
import { hasWorldLineOfSight, isWorldEntityGroundPointBlockedByBricks, stepWorldSimulation } from './worldSimulation'
import { findScenarioTrigger, getScenarioObjectives, isScenarioFinished } from './worldScenarioObjectives'
import { startGraphAtNode } from './worldScenarioGraphAuthoring'
import { graphActiveDialogue, graphHasDialogueToken } from './worldScenarioGraph'

const deterministicIds = () => {
  let index = 0
  return (prefix: string) => `${prefix}-scenario-${index++}`
}

const waitingAt = (world: { scenarios: WorldScenarioRuntime[] }) => getScenarioObjectives(world.scenarios[0]).map((objective) => objective.id)
const graphActions = (scenario: WorldScenarioRuntime) => (scenario.graph?.nodes ?? []).flatMap((node) => node.kind === 'action' ? [node.action] : [])

describe('world scenario import', () => {
  const finishDialogue = (world: ReturnType<typeof createEmptyWorldState>) => {
    let next = world
    while (next.scenarios.some((scenario) => graphHasDialogueToken(scenario))) {
      const scenario = next.scenarios.find((candidate) => graphHasDialogueToken(candidate))!
      const endsAt = graphActiveDialogue(next, scenario)?.lineEndsAtSeconds ?? next.elapsedSeconds
      next = advanceWorldScenarios({ ...next, elapsedSeconds: endsAt })
    }
    return next
  }

  it('starts a self-contained scenario with remapped references', () => {
    const asset = createDefaultWorldScenarios('zh-CN')[0]
    const result = startWorldScenario(asset, deterministicIds())!

    expect(result.plan.id).not.toBe(asset.plan.id)
    expect(result.world.planId).toBe(result.plan.id)
    expect(result.world.entities).toHaveLength(6)
    expect(result.world.paused).toBe(true)
    expect(result.world.narrative.stories[0].characterIds).toEqual(result.importedEntityIds.slice(0, 4))
    expect(result.world.scenarios).toHaveLength(3)
    expect(result.world.entities.every((entity) => entity.storylineId === result.world.scenarios[0].id)).toBe(true)
    expect(result.world.scenarios[0].castEntityIds).toEqual(result.importedEntityIds)
    expect(result.world.scenarios[1].castEntityIds).toEqual(result.importedEntityIds.slice(1, 3))
    expect(result.world.scenarios[2].castEntityIds).toEqual([result.importedEntityIds[1], result.importedEntityIds[0]])
    const recruit = findScenarioTrigger(result.world.scenarios[1], 'recruit-eileen')!
    expect(recruit).toMatchObject({
      actorId: result.importedEntityIds[1],
      targetId: result.importedEntityIds[2],
    })
    expect(recruit.conditions?.mode).toBe('all')
    expect(recruit.conditions?.conditions[0]).toMatchObject({
      type: 'clue',
      entityId: result.importedEntityIds[1],
      clueId: 'gray-raven-broken-arrow',
    })
    expect(waitingAt(result.world)).toEqual(['scenario-border-tavern-investigate'])
    expect(findScenarioTrigger(result.world.scenarios[0], 'investigate')?.actorId).toBe(result.importedEntityIds[1])
    expect(findScenarioTrigger(result.world.scenarios[0], 'investigate')?.targetId).toBe(result.importedEntityIds[2])
    expect(result.world.entities[1].controller).toBe('player')
    expect(result.world.entities[3].factionId).toBe('neutral')
    expect(result.world.entities[3]).toMatchObject({ health: 180, maxHealth: 180 })
    expect(result.world.hiddenTargets).toHaveLength(4)
    expect(result.world.hiddenTargets.filter((target) => target.kind === 'structure')).toHaveLength(2)
    expect(result.world.hiddenTargets.filter((target) => target.kind === 'entity')).toHaveLength(2)
    expect(result.plan.structures).toHaveLength(5)
    expect(result.world.hiddenTargets.every((target) => (
      target.kind === 'structure'
        ? result.plan.structures?.some((structure) => structure.id === target.id)
        : result.world.entities.some((entity) => entity.id === target.id)
    ))).toBe(true)
    for (const entity of result.world.entities) {
      expect(isWorldEntityGroundPointBlockedByBricks(
        entity,
        { x: entity.transform.x, z: entity.transform.z },
        result.plan.bricks,
      )).toBe(false)
    }
    expect(result.world.entities.flatMap((entity) => entity.commandQueue).some((command) => (
      'target' in command && command.target.kind === 'entity' && result.importedEntityIds.includes(command.target.id)
    ))).toBe(true)
    expect(result.plan.bricks).toHaveLength(asset.plan.bricks.length)
    expect(getBlockingBuildPlanIssues(validateBuildPlan(result.plan))).toEqual([])
  })

  it('adds a scenario without replacing existing bricks, characters, or stories', () => {
    const currentBrick = makeBrick('brick-2x2', 'gray', 0, 0, 0)
    const currentPlan: BuildPlan = {
      id: 'current-plan',
      title: 'Current',
      prompt: 'Current',
      source: 'template-local',
      bricks: [currentBrick],
      steps: [{ id: 'current-step', title: 'Current', description: '', brickIds: [currentBrick.id] }],
    }
    const existing = createWorldEntity(worldEntityDefinitionById.get('knight')!, {
      id: 'existing-entity',
      name: '罗兰',
      transform: { x: -4, z: -4 },
    })
    const currentWorld = {
      ...createEmptyWorldState(currentPlan.id),
      entities: [existing],
      narrative: {
        ...createEmptyWorldState(currentPlan.id).narrative,
        stories: [{
          id: 'existing-story',
          title: 'Existing',
          body: 'Existing story',
          createdAtSeconds: 0,
          eventIds: [],
          characterIds: [existing.id],
          chapterNumber: 1,
          source: 'local' as const,
        }],
      },
    }

    const result = addWorldScenario(currentPlan, currentWorld, createDefaultWorldScenarios('zh-CN')[0], deterministicIds())!

    expect(result.plan.id).toBe(currentPlan.id)
    expect(result.plan.bricks[0]).toBe(currentBrick)
    expect(result.world.entities[0]).toBe(existing)
    expect(result.world.entities).toHaveLength(7)
    expect(new Set(result.world.entities.map((entity) => entity.id)).size).toBe(7)
    expect(new Set(result.world.entities.map((entity) => entity.name)).size).toBe(7)
    expect(result.world.narrative.stories.map((story) => story.id)).toContain('existing-story')
    expect(result.world.narrative.stories.at(-1)?.chapterNumber).toBeUndefined()
    expect(result.world.scenarios).toHaveLength(3)
    expect(graphActions(result.world.scenarios[0])).toContainEqual({
      type: 'issue-command',
      entityId: result.importedEntityIds[3],
      command: { type: 'attack', target: { kind: 'entity', id: result.importedEntityIds[1] } },
    })
    expect(findScenarioTrigger(result.world.scenarios[0], 'defend', 'retreat')).toMatchObject({
      eventType: 'defeated', targetId: result.importedEntityIds[1],
    })
    expect(graphActions(result.world.scenarios[0])).toContainEqual({
      type: 'set-visibility',
      target: { kind: 'entity', id: result.importedEntityIds[3] },
      visible: false,
      delaySeconds: 2.5,
    })
    expect(result.plan.bricks).toHaveLength(1 + createDefaultWorldScenarios('zh-CN')[0].plan.bricks.length)
    expect(getBlockingBuildPlanIssues(validateBuildPlan(result.plan))).toEqual([])
  })

  it('plays the Gray Raven investigation through confrontation, defense, and survivor rescue', () => {
    const result = startWorldScenario(createDefaultWorldScenarios('zh-CN')[0], deterministicIds())!
    const [, rolandId, eileenId, envoyId, sentryId, survivorId] = result.importedEntityIds
    let world = advanceWorldScenarios({
      ...result.world,
      events: [{ id: 'investigated', timeSeconds: 2, type: 'interaction', actorId: rolandId, targetId: eileenId }],
    })
    expect(graphActiveDialogue(world, world.scenarios[0])?.lineIndex).toBe(0)
    world = finishDialogue(world)
    expect(waitingAt(world)).toEqual(['scenario-border-tavern-search-quarry'])
    expect(world.narrative.stories.at(-1)?.title).toContain('断箭')
    expect(world.hiddenTargets).toHaveLength(3)

    const quarry = result.plan.structures!.find(structure => structure.name === '旧采石场密门')!
    world = advanceWorldScenarios({
      ...world,
      events: [...world.events, { id: 'quarry', timeSeconds: 3, type: 'command-complete', commandType: 'move', actorId: rolandId, targetId: quarry.id }],
    })
    expect(world.narrative.cluesByEntityId[rolandId]).toContainEqual(expect.objectContaining({ id: 'gray-raven-cargo-seal' }))

    world = advanceWorldScenarios({
      ...world,
      events: [...world.events, { id: 'confronted', timeSeconds: 4, type: 'interaction', actorId: rolandId, targetId: envoyId }],
    })
    expect(world.entities.find((entity) => entity.id === envoyId)?.factionId).toBe('neutral')
    expect(world.entities.find((entity) => entity.id === rolandId)?.speech?.text).toContain('货封')
    world = finishDialogue(world)
    expect(waitingAt(world)).toEqual(['scenario-border-tavern-stand-off'])
    expect(world.entities.find(entity => entity.id === envoyId)?.factionId).toBe('neutral')
    expect(world.hiddenTargets).toEqual([{ kind: 'entity', id: survivorId }])

    world = advanceWorldScenarios({
      ...world,
      events: [...world.events, { id: 'fight', timeSeconds: 8, type: 'command-issued', commandType: 'attack', actorId: rolandId, targetId: envoyId }],
    })
    expect(world.entities.find((entity) => entity.id === envoyId)?.factionId).toBe('red')
    expect(world.entities.find((entity) => entity.id === sentryId)?.factionId).toBe('red')
    expect(world.entities.find((entity) => entity.id === envoyId)?.commandQueue[0]).toEqual({
      type: 'attack', target: { kind: 'entity', id: rolandId },
    })

    world = advanceWorldScenarios({
      ...world,
      events: [...world.events, { id: 'defended', timeSeconds: 9, type: 'defeated', actorId: rolandId, targetId: envoyId }],
    })
    expect(waitingAt(world)).toEqual(['scenario-border-tavern-rescue'])
    const hatchTargets = world.scenarios[0].graph.nodes.flatMap(node =>
      node.kind === 'action' && node.id.startsWith('defend-open-quarry-')
        && node.action.type === 'set-visibility' && node.action.target.kind === 'brick'
        ? [node.action.target] : [])
    expect(hatchTargets).toHaveLength(11)
    expect(hatchTargets.every(target => quarry.brickIds.includes(target.id))).toBe(true)
    expect(world.hiddenTargets).toEqual([...hatchTargets, { kind: 'entity', id: sentryId }])
    expect(world.narrative.stories.at(-1)?.title).toContain('黎明')

    world = advanceWorldScenarios({
      ...world,
      events: [...world.events, { id: 'rescued', timeSeconds: 12, type: 'interaction', actorId: rolandId, targetId: survivorId }],
    })
    world = finishDialogue(world)
    expect(isScenarioFinished(world.scenarios[0])).toBe(true)
    expect(world.entities.find((entity) => entity.id === survivorId)?.factionId).toBe('blue')
    expect(world.narrative.cluesByEntityId[rolandId]).toContainEqual(expect.objectContaining({ id: 'gray-raven-blackrock-ledger' }))
    expect(world.narrative.stories.at(-1)?.title).toContain('账簿')
  })

  it('removes the Blackrock Envoy from combat when Roland falls', () => {
    const result = startWorldScenario(createDefaultWorldScenarios('zh-CN')[0], deterministicIds())!
    const [, rolandId, eileenId, envoyId] = result.importedEntityIds
    // Jump straight to the defence: one token on its wait node.
    const scenario = startGraphAtNode(result.world.scenarios[0], 'scenario-border-tavern-defend', result.world)!
    let world = advanceWorldScenarios({
      ...result.world,
      paused: false,
      scenarios: [scenario],
      entities: result.world.entities.map((entity) => entity.id === envoyId
        ? {
            ...entity,
            factionId: 'red',
            activeCommand: { type: 'attack', target: { kind: 'entity', id: eileenId } } as const,
            commandQueue: [{ type: 'attack', target: { kind: 'entity', id: eileenId } } as const],
          }
        : entity),
      events: [{ id: 'roland-fell', timeSeconds: 9, type: 'defeated', actorId: envoyId, targetId: rolandId }],
    })
    // Waiting 2.5 s before hiding the envoy (the sixth retreat action).
    expect(world.scenarios[0].graphState?.tokens).toMatchObject([{ nodeId: 'retreat-act-6', status: 'delay' }])
    world = advanceWorldScenarios({ ...world, elapsedSeconds: 2.5 })

    const envoy = world.entities.find((entity) => entity.id === envoyId)!
    expect(world.scenarios[0].outcomeId).toBe('gray-raven-retreat')
    expect(world.hiddenTargets).toContainEqual({ kind: 'entity', id: envoyId })
    expect(envoy.factionId).toBe('neutral')
    expect(envoy.activeCommand).toBeUndefined()
    expect(envoy.commandQueue).toEqual([])
  })

  it('keeps Eileen optional until the shared investigation, then lets her support the fight', () => {
    const result = startWorldScenario(createDefaultWorldScenarios('zh-CN')[0], deterministicIds())!
    const [, rolandId, eileenId, envoyId] = result.importedEntityIds
    const companion = result.world.scenarios.find((scenario) => (
      scenario.assetId === 'scenario-border-tavern-eileen-companion'
    ))!
    const withClue = (hasClue: boolean) => ({
      ...result.world,
      scenarios: [companion],
      events: [{
        id: `talk-${hasClue}`,
        timeSeconds: 2,
        type: 'interaction' as const,
        actorId: rolandId,
        targetId: eileenId,
      }],
      narrative: {
        ...result.world.narrative,
        cluesByEntityId: hasClue ? { [rolandId]: [{
          id: 'gray-raven-broken-arrow', holderId: rolandId, text: 'Broken arrow', kind: 'fact' as const,
          confidence: .94, tags: [], learnedAtSeconds: 1,
        }] } : {},
      },
    })

    const notReady = advanceWorldScenarios(withClue(false))
    expect(graphActiveDialogue(notReady, notReady.scenarios[0])).toBeUndefined()
    expect(waitingAt(notReady)).toEqual(['scenario-border-tavern-recruit-eileen'])
    expect(notReady.entities.find((entity) => entity.id === eileenId)?.factionId).toBe('neutral')

    let recruited = advanceWorldScenarios(withClue(true))
    expect(graphActiveDialogue(recruited, recruited.scenarios[0])?.stageId).toBe('recruit-eileen-say')
    recruited = finishDialogue(recruited)
    const eileen = recruited.entities.find((entity) => entity.id === eileenId)!
    expect(recruited.scenarios[0].outcomeId).toBe('completed')
    expect(eileen.factionId).toBe('blue')
    expect(eileen.partyId).toBe(`party-${rolandId}`)
    expect(recruited.parties[0]).toMatchObject({
      name: '灰鸦调查队',
      leaderId: rolandId,
      members: [
        { entityId: rolandId, status: 'active' },
        { entityId: eileenId, status: 'active' },
      ],
    })
    expect(eileen.commandQueue).toEqual([{ type: 'stop' }])
    expect(recruited.narrative.stories.at(-1)?.title).toContain('北路的约定')

    let combatWorld = {
      ...recruited,
      paused: false,
      entities: recruited.entities.map((entity) => entity.id === envoyId
        ? { ...entity, factionId: 'red' }
        : entity),
    }
    combatWorld = stepWorldSimulation(
      combatWorld,
      result.plan.bricks,
      0.1,
      result.plan.structures ?? [],
    )
    combatWorld = stepWorldSimulation(
      combatWorld,
      result.plan.bricks,
      0.1,
      result.plan.structures ?? [],
    )
    expect(combatWorld.entities.find((entity) => entity.id === eileenId)?.activeCommand).toMatchObject({
      type: 'attack',
      target: { kind: 'entity', id: envoyId },
    })
  })

  it('grounds every brick in the 5v5 team battle and grand castle siege scenarios with zero floating bricks', () => {
    const scenarios = createDefaultWorldScenarios('zh-CN')
    for (const id of ['scenario-siege-team-battle', 'scenario-castle-siege']) {
      const asset = scenarios.find((item) => item.id === id)
      expect(asset, `missing scenario ${id}`).toBeDefined()
      const graph = createBuildGraph(asset!.plan.bricks)
      const floating = asset!.plan.bricks.filter((brick) => !graph.groundedIds.has(brick.id))
      expect(floating, `floating bricks in ${id}`).toHaveLength(0)
    }
  })

  it('gives all 200 castle units clear spawn space before importing the scene', () => {
    const { plan, world } = createDefaultWorldScenarios('zh-CN').find(({ id }) => id === 'scenario-castle-siege')!
    expect(world.entities).toHaveLength(200)
    const spawnIssues: string[] = []
    for (const unit of world.entities) {
      if (isWorldEntityGroundPointBlockedByBricks(unit, unit.transform, plan.bricks)) spawnIssues.push(unit.name + ' / bricks')
      const overlap = world.entities.find(other => other.id !== unit.id
        && Math.abs(unit.transform.y - other.transform.y) < 1
        && Math.hypot(unit.transform.x - other.transform.x, unit.transform.z - other.transform.z)
          < getWorldEntityCollisionRadius(unit) + getWorldEntityCollisionRadius(other) - .02)
      if (overlap) spawnIssues.push(unit.name + ' / ' + overlap.name)
    }
    expect(spawnIssues).toEqual([])
  })

  it('keeps the castle rampart grounded when its three independently targeted gates are breached', () => {
    const asset = createDefaultWorldScenarios('zh-CN').find(({ id }) => id === 'scenario-castle-siege')!
    const { plan } = asset
    expect(validateBuildPlan(plan).filter(({ type }) => type !== 'disconnected-island')).toEqual([])
    const gates = plan.structures!.filter(({ id }) => id.endsWith('-gate'))
    expect(gates).toHaveLength(3)
    for (const gate of gates) {
      expect(asset.world.entities.some(({ commandQueue }) => commandQueue.some((command) =>
        command.type === 'attack' && command.target.kind === 'structure' && command.target.id === gate.id,
      ))).toBe(true)
    }
    const gateBrickIds = new Set(gates.flatMap(({ brickIds }) => brickIds))
    const breached = plan.bricks.filter(({ id }) => !gateBrickIds.has(id))
    expect(createBuildGraph(breached).groundedIds.size).toBe(breached.length)

    const knight = asset.world.entities.find(({ definitionId, factionId }) => definitionId === 'knight' && factionId === 'red')!
    for (const z of [-24, 0, 24]) {
      expect(isWorldEntityGroundPointBlockedByBricks(knight, { x: -23, z }, plan.bricks)).toBe(true)
      expect(isWorldEntityGroundPointBlockedByBricks(knight, { x: -23, z }, breached)).toBe(false)
    }
    expect(isWorldEntityGroundPointBlockedByBricks(knight, { x: -44, z: 0 }, breached)).toBe(true)
    expect(isWorldEntityGroundPointBlockedByBricks(knight, { x: -44, z: 10 }, breached)).toBe(false)
  })

  it('gives the siege batteries two separate wall objectives that open routes into the courtyard', () => {
    const asset = createDefaultWorldScenarios('zh-CN').find(({ id }) => id === 'scenario-castle-siege')!
    const { plan, world } = asset
    const curtains = plan.structures!.filter(({ id }) => id.endsWith('-curtain'))
    expect(curtains).toHaveLength(2)
    const redUnits = world.entities.filter(({ factionId }) => factionId === 'red')
    const northCurtainBattery = redUnits.find(({ id }) => id === 'siege-red-catapult-2')!
    const northCurtain = curtains.find(({ id }) => id.endsWith('-north-curtain'))!
    const northOutpost = plan.structures!.find(({ id }) => id.endsWith('-outpost-1'))!
    expect(northCurtainBattery.commandQueue).toEqual([
      { type: 'attack', target: { kind: 'structure', id: northCurtain.id } },
      { type: 'attack', target: { kind: 'structure', id: northOutpost.id } },
    ])
    const southReserveBattery = redUnits.find(({ id }) => id === 'siege-red-catapult-6')!
    const southOutpost = plan.structures!.find(({ id }) => id.endsWith('-outpost-3'))!
    const southCurtain = curtains.find(({ id }) => id.endsWith('-south-curtain'))!
    expect(southReserveBattery.commandQueue).toEqual([
      { type: 'attack', target: { kind: 'structure', id: southOutpost.id } },
      { type: 'attack', target: { kind: 'structure', id: southCurtain.id } },
    ])
    for (const number of [48, 49, 50]) {
      const reserve = redUnits.find(({ id }) => id === `siege-red-knight-${number}`)!
      expect(reserve.transform.z).toBeGreaterThan(24)
      expect(reserve.commandQueue).toContainEqual({
        type: 'attack', target: { kind: 'structure', id: 'scenario-castle-siege-south-gate' },
      })
    }
    for (const curtain of curtains) {
      expect(redUnits.some(({ definitionId, commandQueue }) => definitionId === 'catapult' &&
        commandQueue.some(command => command.type === 'attack' && command.target.id === curtain.id))).toBe(true)
      const center = Math.min(...plan.bricks.filter(brick => curtain.brickIds.includes(brick.id)).map(brick => brick.pose.zStud)) + 4
      expect(redUnits.some(({ definitionId, commandQueue }) => definitionId === 'knight' &&
        commandQueue.some(command => command.type === 'move' && command.engage &&
          Math.abs(Number(command.target.id.split(',')[2]) - center) < 1))).toBe(true)
    }
    const removed = new Set(curtains.flatMap(({ brickIds }) => brickIds))
    const breached = plan.bricks.filter(({ id }) => !removed.has(id))
    expect(createBuildGraph(breached).groundedIds.size).toBe(breached.length)
    const knight = redUnits.find(({ definitionId }) => definitionId === 'knight')!
    for (const z of [-16, 16]) {
      expect(isWorldEntityGroundPointBlockedByBricks(knight, { x: -24, z }, plan.bricks)).toBe(true)
      for (const x of [-28, -26, -24, -22, -20, -18]) {
        expect(isWorldEntityGroundPointBlockedByBricks(knight, { x, z }, breached)).toBe(false)
      }
    }
  })

  it('replays the same siege decisions after scenario references receive new IDs', () => {
    const asset = createDefaultWorldScenarios('zh-CN').find(({ id }) => id === 'scenario-castle-siege')!
    const replay = (direction: number) => {
      let index = 10_000
      const { plan, world } = startWorldScenario(asset, prefix => `${prefix}-${index += direction}`)!
      expect(parseStoredWorldState(JSON.parse(JSON.stringify(world)), plan.id)?.entities.map(entity => entity.autonomy.decisionKey))
        .toEqual(asset.world.entities.map(entity => entity.id))
      let battle = world
      let bricks = plan.bricks
      const processed = new Set<string>()
      const wear = new WeakMap()
      for (let tick = 0; tick < 160; tick += 1) {
        battle = stepWorldSimulation(battle, bricks, 0.1, plan.structures)
        const { destroyedIds } = resolveStructuralHitDestruction(
          bricks, plan.structures ?? [], battle.events, processed, battle.elapsedSeconds, wear,
        )
        if (destroyedIds.size) bricks = bricks.filter(brick => !destroyedIds.has(brick.id))
      }
      return {
        bricks: bricks.length,
        units: battle.entities.map(({ transform, health, combat }) => ({ transform, health, totals: combat.totals })),
      }
    }
    expect(replay(1)).toEqual(replay(-1))
  }, 20_000)

  it('brings every castle battery into action as the walls take damage', () => {
    const asset = createDefaultWorldScenarios('zh-CN').find(({ id }) => id === 'scenario-castle-siege')!
    const { plan, world } = startWorldScenario(asset, deterministicIds())!
    const batteries = world.entities.filter(({ definitionId }) => definitionId === 'catapult')
    const batteriesThatFired = new Set<string>()
    const processedDestructionEvents = new Set<string>()
    const brickDamage = new WeakMap()
    let battle = world
    let bricks = plan.bricks
    for (let tick = 0; tick < 250 && batteriesThatFired.size < batteries.length; tick += 1) {
      battle = stepWorldSimulation(battle, bricks, 0.1, plan.structures)
      for (const event of battle.events) {
        if (event.type === 'attack' && event.projectileKind === 'stone') batteriesThatFired.add(event.actorId)
      }
      const { destroyedIds } = resolveStructuralHitDestruction(
        bricks, plan.structures ?? [], battle.events, processedDestructionEvents, battle.elapsedSeconds, brickDamage,
      )
      if (destroyedIds.size) bricks = bricks.filter(({ id }) => !destroyedIds.has(id))
    }
    expect(batteries.filter(unit => unit.factionId === 'blue')).toHaveLength(6)
    expect(batteries.filter(unit => unit.factionId === 'red')).toHaveLength(6)
    expect(batteries.filter(({ id }) => !batteriesThatFired.has(id)).map(({ name }) => name)).toEqual([])
    const redBatteries = battle.entities.filter(({ definitionId, factionId }) => definitionId === 'catapult' && factionId === 'red')
    expect(redBatteries.some(({ health, maxHealth }) => health < maxHealth)).toBe(true)
    expect(bricks.length).toBeLessThan(plan.bricks.length)
  }, 20_000)

  it('places all defending archers on clear platforms with detailed geometry loaded', async () => {
    await loadLDrawGeneratedVisual(['3001', '3002', '3003', '3004', '3007'])
    const asset = createDefaultWorldScenarios('zh-CN').find(({ id }) => id === 'scenario-castle-siege')!
    const { plan, world } = startWorldScenario(asset, deterministicIds())!
    const archers = world.entities.filter(({ definitionId, factionId, transform }) => definitionId === 'archer' && factionId === 'blue' && transform.y > 0)
    expect(world.entities).toHaveLength(200)
    expect(world.entities.filter(({ factionId }) => factionId === 'blue')).toHaveLength(100)
    expect(world.entities.filter(({ factionId }) => factionId === 'red')).toHaveLength(100)
    expect(archers).toHaveLength(28)
    const bounds = createWorldObstacleIndex(plan.bricks).bounds
    const { body } = worldEntityDefinitionById.get('archer')!
    if (body.shape !== 'capsule') throw new Error('Expected a capsule-shaped archer')
    const epsilon = 0.001
    for (const { name, transform: { x, y, z } } of archers) {
      for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const footX = x + dx * body.radiusStuds
        const footZ = z + dz * body.radiusStuds
        const column = bounds.filter(({ minX, maxX, minZ, maxZ }) =>
          minX <= footX && footX <= maxX && minZ <= footZ && footZ <= maxZ)
        expect(column.some(({ maxY }) => Math.abs(maxY - y) < epsilon), name).toBe(true)
        expect(column.some(({ minY, maxY }) => maxY > y + epsilon && minY < y + body.heightStuds), name).toBe(false)
      }
    }
    const guard = archers.find(({ name }) => name === '城墙弓手6')!
    const knight = world.entities.find(({ factionId, definitionId }) => factionId === 'blue' && definitionId === 'knight')!
    expect(knight.commandQueue[0]).toEqual({
      type: 'guard',
      target: { kind: 'waypoint', id: `point:${knight.transform.x},0,${knight.transform.z}` },
    })
    const opponent = {
      ...world.entities.find(({ factionId, definitionId }) => factionId === 'red' && definitionId === 'knight')!,
      controller: 'player' as const,
      transform: { x: guard.transform.x + 10, z: guard.transform.z, y: 0, rotationRadians: -Math.PI / 2 },
      commandQueue: [{ type: 'stop' as const }],
    }
    const outOfRangeOpponent = {
      ...opponent,
      id: 'distant-siege-unit',
      transform: { ...opponent.transform, x: opponent.transform.x + 11 },
    }
    expect(hasWorldLineOfSight(guard, opponent, plan.bricks)).toBe(true)
    let combat = {
      ...world,
      entities: [...archers.map(archer => archer.id === guard.id ? {
        ...archer,
        activeCommand: { type: 'attack' as const, target: { kind: 'entity' as const, id: outOfRangeOpponent.id } },
      } : archer), opponent, outOfRangeOpponent],
    }
    let firedFromRampart = false
    for (let step = 0; step < 24; step += 1) {
      combat = stepWorldSimulation(combat, plan.bricks, 0.1, plan.structures)
      firedFromRampart ||= combat.events.some(({ type, actorId, targetId }) => type === 'attack' && actorId === guard.id && targetId === opponent.id)
    }
    for (const [index, archer] of archers.entries()) {
      expect(combat.entities[index].transform.y, archer.name).toBeCloseTo(archer.transform.y)
    }
    expect(firedFromRampart).toBe(true)
  })

  it('lets both rear tower archers reposition and fire without leaving their decks', () => {
    const asset = createDefaultWorldScenarios('zh-CN').find(({ id }) => id === 'scenario-castle-siege')!
    const { plan, world } = startWorldScenario(asset, deterministicIds())!
    const archers = world.entities.filter(({ autonomy }) => autonomy.decisionKey?.startsWith('siege-blue-rear-archer-'))
    expect(archers).toHaveLength(2)
    const attacker = world.entities.find(({ factionId, definitionId }) => factionId === 'red' && definitionId === 'knight')!
    const opponents = archers.map((archer, index) => ({
      ...attacker, id: `tower-opponent-${index}`, controller: 'player' as const, activeCommand: undefined, commandQueue: [],
      transform: {
        ...attacker.transform,
        x: archer.transform.x + 13.75,
        z: archer.transform.z + (index === 0 ? 12 : -12),
      },
    }))
    for (const [index, archer] of archers.entries()) {
      const enemy = opponents[index]
      expect(Math.hypot(archer.transform.x - enemy.transform.x, archer.transform.z - enemy.transform.z)).toBeGreaterThan(18)
    }
    let combat = { ...world, entities: [...archers, ...opponents] }
    for (let step = 0; step < 40; step += 1) {
      combat = stepWorldSimulation(combat, plan.bricks, 0.1, plan.structures)
      for (const [index, archer] of archers.entries()) {
        expect(combat.entities[index].transform.y, archer.name).toBeCloseTo(archer.transform.y)
      }
    }
    for (const [index, archer] of archers.entries()) {
      expect(combat.events).toContainEqual(expect.objectContaining({
        type: 'attack', actorId: archer.id, targetId: opponents[index].id, projectileKind: 'arrow',
      }))
    }
  })

  it('brings both rear tower archers down the stairs and into the full castle battle', () => {
    const asset = createDefaultWorldScenarios('zh-CN').find(({ id }) => id === 'scenario-castle-siege')!
    const { plan, world } = startWorldScenario(asset, deterministicIds())!
    const archers = world.entities.filter(({ autonomy }) => autonomy.decisionKey?.startsWith('siege-blue-rear-archer-'))
    const descending = new Set<string>()
    const fired = new Set<string>()
    const processed = new Set<string>()
    const wear = new WeakMap()
    let battle = world
    let bricks = plan.bricks
    for (let tick = 0; tick < 900 && fired.size < archers.length; tick += 1) {
      battle = stepWorldSimulation(battle, bricks, 0.1, plan.structures)
      for (const archer of archers) {
        const current = battle.entities.find(({ id }) => id === archer.id)!
        if (current.navigation.usesSteps && current.transform.y < archer.transform.y - 0.5) descending.add(archer.id)
        if (descending.has(archer.id) && battle.events.some(event => event.type === 'attack' && event.actorId === archer.id)) {
          fired.add(archer.id)
        }
      }
      const { destroyedIds } = resolveStructuralHitDestruction(bricks, plan.structures ?? [], battle.events, processed, battle.elapsedSeconds, wear)
      if (destroyedIds.size) bricks = bricks.filter(({ id }) => !destroyedIds.has(id))
    }
    expect(archers).toHaveLength(2)
    expect(archers.filter(({ id }) => !descending.has(id)).map(({ name }) => name)).toEqual([])
    expect(archers.filter(({ id }) => !fired.has(id)).map(({ name }) => name)).toEqual([])
  }, 25_000)
})

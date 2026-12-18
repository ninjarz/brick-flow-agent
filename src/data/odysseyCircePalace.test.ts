import { describe, expect, it } from 'vitest'
import { getAutoHiddenRoofBrickIds } from '../lib/brickArchitecture'
import { createBuildGraph } from '../lib/planUtils'
import { validateSceneRoute } from '../lib/sceneArchitectureRoutes'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import { issueWorldEntityCommand, parseStoredWorldState } from '../lib/worldEntity'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarioDialogue, advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getWorldStoryActions } from '../lib/worldStoryActions'
import { CIRCE_PALACE } from './odysseyCircePalace'
import {
  buildOdysseyAreas, createOdysseyScenario, ODYSSEY_CIRCE_ROUTE as route,
  ODYSSEY_ENTITY_IDS as E, ODYSSEY_WAYPOINTS,
} from './worldScenarioOdyssey'

describe('Aeaea: oak grove, potion room and upper sea terrace', () => {
  const asset = createOdysseyScenario()
  const { plan, world } = asset
  const island = plan.structures!.find(s => s.id === CIRCE_PALACE.id)!
  const members = new Set(island.brickIds)
  const bricks = plan.bricks.filter(brick => members.has(brick.id))

  it('grounds each story action on its real plate and hides only the removable gable', () => {
    const classic = buildOdysseyAreas('zh-CN', 'classic')
    const areas = asset.scenario!.areas!
    const marks = [
      ['od-area-aeaea-dock', 'aeaea-pier'],
      ['od-area-aeaea-woods', 'moly'],
      ['od-area-aeaea-palace', 'circe'],
      ['od-area-circe-sty', 'swine'],
    ] as const
    for (const [areaId, mark] of marks) {
      const area = areas.find(a => a.id === areaId)!
      const old = classic.find(a => a.id === areaId)!
      expect(old.waypointY).toBeUndefined()
      expect(area).toEqual({ ...old, waypointY: 0.4 })
      if (area.shape.kind !== 'box') throw new Error(areaId)
      const { minX, maxX, minZ, maxZ } = area.shape
      expect(route.find(p => p.id === mark)).toMatchObject({
        x: (minX + maxX) / 2, y: area.waypointY, z: (minZ + maxZ) / 2,
      })
    }
    const roof = new Set(island.roofBrickIds)
    expect(createBuildGraph(bricks.filter(b => roof.has(b.id))).components).toHaveLength(1)
    const hero = world.entities.find(e => e.id === E.odysseus)!
    const hiddenAt = (mark: string) => getAutoHiddenRoofBrickIds(plan.structures, plan.bricks, {
      ...world, entities: [{ ...hero, transform: { ...hero.transform, ...route.find(p => p.id === mark)! } }],
    })
    expect(hiddenAt('circe')).toEqual(island.roofBrickIds)
    for (const mark of ['aeaea-pier', 'moly', 'swine', 'seaward']) expect(hiddenAt(mark)).toEqual([])
  })

  it('climbs from the dock to the real upper deck and returns without jumping or crossing the sea', () => {
    const collider = createThirdPersonCollider(bricks)
    for (const path of [route, [...route].reverse()]) {
      const result = validateSceneRoute(bricks, path)
      expect(result.failure).toBeUndefined()
      expect(result.minHeadroomStuds).toBeGreaterThanOrEqual(5.5)
      const { x, y, z } = result.checkpoints[0]
      let state = { x, y, z, vy: 0, grounded: true, moving: false, rotationRadians: 0 }
      for (const next of result.checkpoints.slice(1)) {
        const dx = next.x - state.x, dz = next.z - state.z
        const move = {
          forward: true, backward: false, left: false, right: false, sprint: false, jump: false,
          cameraForwardX: Math.sign(dx), cameraForwardZ: Math.sign(dz),
        }
        for (let i = 0; i < 8 * (Math.abs(dx) + Math.abs(dz)); i++) {
          state = stepThirdPersonPhysics(state, move, collider, 1 / (8 * THIRD_PERSON_WALK_SPEED), 5.5)
        }
        // Descending at full speed can leave the player mid-fall at a turn.
        for (let i = 0; !state.grounded && i < 30; i++) {
          state = stepThirdPersonPhysics(state, { ...move, forward: false }, collider, 1 / 60, 5.5)
        }
        expect(state, next.id).toMatchObject({ x: next.x, z: next.z, grounded: true })
        expect(state.y, next.id).toBeCloseTo(next.y)
      }
    }
    expect(validateSceneRoute(bricks, [route[0], { id: 'sea', x: 28, z: -38 }]).valid).toBe(false)
  })

  it('walks real expanded chapter landings, from Troy to the ritual pit and both heroic or failed oaths', () => {
    let seq = 1
    const loaded = startWorldScenario(asset, prefix => `${prefix}-${seq++}`)!
    const opts = { enableAi: false, plan: loaded.plan }
    const engine = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false }
    let state = advanceWorldScenarios({ ...loaded.world, paused: false }, opts)
    const actor = (key: string) => state.entities.find(e => e.autonomy.decisionKey === key)!
    const heroId = actor(E.odysseus).id
    const dx = actor(E.odysseus).transform.x - ODYSSEY_WAYPOINTS.troy.x
    const dz = actor(E.odysseus).transform.z - ODYSSEY_WAYPOINTS.troy.z
    const until = (label: string, ready: () => boolean) => {
      const end = state.elapsedSeconds + 40
      while (!ready() && state.elapsedSeconds < end) {
        const speaker = state.scenarios.find(s => s.graphState?.tokens.some(t => t.status === 'dialogue'))
        state = advanceWorldSimulationSteps({ ...state, paused: false }, loaded.plan, speaker ? 3 : 1, engine)
        if (speaker) state = advanceWorldScenarioDialogue(state, speaker.id, opts)
      }
      expect(ready(), label).toBe(true)
    }
    const click = (label: string, type: 'interact' | 'move' = 'interact') => {
      const button = () => getWorldStoryActions(state, loaded.plan.structures)
        .find(a => a.label.includes(label) && a.command.type === type)
      until(label, () => !!button())
      const action = button()!
      const commands = [{ entityId: action.actorId, command: action.command }, ...(action.companionCommands ?? [])]
      for (const { entityId, command } of commands) {
        const issued = issueWorldEntityCommand(state, entityId, command, target =>
          target.kind === 'waypoint' || state.entities.some(e => e.id === target.id), 'replace')
        expect(issued.ok, label).toBe(true)
        state = issued.world
      }
      state = advanceWorldScenarios(state, opts)
    }
    for (const label of ['特洛伊整军出航', '献酒', '拜见风神', '安排轮班', '守住风袋顺风']) click(label)
    click('踏入喀耳刻橡树林', 'move')
    expect(actor(E.odysseus).transform).toMatchObject({ x: dx + 36, y: .4, z: dz - 38 })
    click('向赫耳墨斯')
    expect(actor(E.polites).transform).toMatchObject({ x: dx + 52, y: .4, z: dz - 24 })
    expect([actor(E.polites), actor(E.sailor4)].every(e => e.definitionId === 'swine')).toBe(true)
    click('携魔草进见')
    click('唤醒醉卧')
    expect(actor(E.elpenor).transform).toMatchObject({ x: dx + 54, y: .4, z: dz - 31 })
    const deadline = state.elapsedSeconds + 30
    const clues = () => state.narrative.cluesByEntityId[heroId].map(c => c.id)
    until('wake Elpenor', () => clues().includes('od-clue-elpenor-safe'))
    expect(state.elapsedSeconds).toBeLessThan(deadline)
    expect(clues()).toEqual(expect.arrayContaining(['od-clue-moly', 'od-clue-beeswax']))
    expect([actor(E.polites), actor(E.sailor4)].map(e => e.definitionId)).toEqual(['pikeman', 'knight'])

    const waiting = (id: string) => state.scenarios.some(s => s.graphState?.tokens.some(node =>
      node.nodeId === id && node.status === 'waiting'))
    const inArea = (id: string) => actor(E.odysseus).areaIds?.includes(id) ?? false
    const reload = () => { state = parseStoredWorldState(JSON.parse(JSON.stringify(state)), loaded.plan.id)! }
    const departure = JSON.stringify(state)
    const [hidden, defeated, downed, reserve] = [E.sailor4, E.perimedes, E.polites, E.sailor3].map(key => actor(key).id)
    // The stock chapter cut can keep its own formation policy, but the
    // new authored posts must not move anybody who is unavailable to play.
    state = {
      ...state,
      hiddenTargets: [...state.hiddenTargets, { kind: 'entity', id: hidden }],
      entities: state.entities.map(entity => entity.id === defeated ? { ...entity, health: 0 }
        : entity.id === downed ? { ...entity, combat: { ...entity.combat, downedUntilSeconds: state.elapsedSeconds + 90 } }
          : entity),
      parties: state.parties.map(party => ({ ...party, members: party.members.map(member =>
        member.entityId === reserve ? { ...member, status: 'reserve' as const } : member) })),
      narrative: { ...state.narrative, cluesByEntityId: {
        ...state.narrative.cluesByEntityId,
        [heroId]: state.narrative.cluesByEntityId[heroId].filter(clue => clue.id !== 'od-clue-elpenor-safe'),
      } },
    }
    until('guarded Underworld landing', () => waiting('od-m6'))
    const runs = state.scenarios.find(s => s.graph.nodes.some(node => node.id === 'od-m6'))?.graphState?.nodeRunCounts
    expect(runs?.['od-m5-underworld-line-1']).toBe(1)
    for (let post = 2; post <= 6; post++) expect(runs?.[`od-m5-underworld-line-${post}`]).toBeUndefined()
    state = parseStoredWorldState(JSON.parse(departure), loaded.plan.id)!
    until('Underworld landing', () => waiting('od-m6'))
    expect(actor(E.odysseus).transform).toMatchObject({ x: dx - 22, z: dz - 6 })
    expect(inArea('od-area-underworld-pit')).toBe(false)
    expect(clues()).not.toContain('od-clue-tiresias')
    reload()
    click('冥府祭坑问卜', 'move')
    until('prophecy', () => clues().includes('od-clue-tiresias'))
    expect(inArea('od-area-underworld-pit')).toBe(true)

    until('Siren dock', () => waiting('od-m7'))
    const atQuay = JSON.stringify(state)
    expect(inArea('od-area-siren-song')).toBe(false)
    reload()
    click('令船员将自己绑上桅杆')
    until('rope ready', () => clues().includes('od-clue-bound-mast'))
    expect(clues()).not.toContain('od-clue-siren-lore')
    expect(inArea('od-area-siren-song')).toBe(false)
    click('绑缚桅杆聆听塞壬', 'move')
    until('walks to the mast before tying the rope', () => inArea('od-area-siren-song'))
    expect(Math.abs(actor(E.odysseus).transform.y - .4)).toBeLessThan(.05)
    until('hears the Sirens', () => clues().includes('od-clue-siren-lore'))
    expect(actor(E.odysseus).controller).toBe('rule')
    until('the hero is untied at sea before the cut', () => actor(E.odysseus).controller === 'player')
    expect(waiting('od-m8')).toBe(false)
    until('west entrance', () => waiting('od-m8'))
    expect(actor(E.odysseus).transform).toMatchObject({ x: dx + 36, z: dz - 3 })
    const atStrait = JSON.stringify(state)
    for (const [route, area, clear] of [
      ['北航道', 'od-area-strait-scylla', true], ['南航道', 'od-area-strait-charybdis', false],
    ] as const) {
      state = parseStoredWorldState(JSON.parse(atStrait), loaded.plan.id)!
      click(route, 'move')
      until('takes the named channel', () => inArea(area))
      until('Thrinacia landfall', () => waiting('od-m9'))
      // The cut deliberately suppresses the dock arrival event; docking on
      // the physical plate must not count as returning after the oath.
      expect(actor(E.odysseus).transform).toMatchObject({ x: dx - 54, y: .4, z: dz + 18 })
      expect(inArea('od-area-thrinacia-pasture')).toBe(false)
      expect(clues()).not.toContain('od-clue-cattle-oath')
      reload()
      click('劝服船员', 'move')
      until('walks to the pasture', () => inArea('od-area-thrinacia-pasture'))
      click('劝服船员')
      if (clear) {
        until('gives the oath', () => clues().includes('od-clue-cattle-oath'))
        expect(inArea('od-area-thrinacia-pasture')).toBe(true)
        click('守誓回船', 'move')
        until('walks back to the dock', () => inArea('od-area-thrinacia-dock'))
        until('lands at Ithaca', () => waiting('od-m11'))
      } else {
        until('refuses the oath after the southern loss', () => state.scenarios.some(s =>
          (s.graphState?.nodeRunCounts['od-c4-fail-say'] ?? 0) > 0))
        expect(clues()).not.toContain('od-clue-cattle-oath')
      }
    }
    // Wax alone uses the very same planks without taking control away from
    // Odysseus or receiving the reward for listening while bound.
    state = parseStoredWorldState(JSON.parse(atQuay), loaded.plan.id)!
    click('全员塞蜡驶过塞壬礁', 'move')
    until('waxed crew reaches the mast passage', () => inArea('od-area-siren-song'))
    until('waxed crew reaches the Strait', () => waiting('od-m8'))
    expect(actor(E.odysseus).controller).toBe('player')
    expect(clues()).not.toContain('od-clue-siren-lore')
  }, 30_000)
})

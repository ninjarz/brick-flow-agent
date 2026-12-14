import { describe, expect, it } from 'vitest'
import { getAutoHiddenRoofBrickIds } from '../lib/brickArchitecture'
import { createBuildGraph } from '../lib/planUtils'
import { validateSceneRoute } from '../lib/sceneArchitectureRoutes'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import { issueWorldEntityCommand } from '../lib/worldEntity'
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

  it('plays from Troy to saving Elpenor using real commands, never injected interactions', () => {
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
      const { actorId, command } = button()!
      const issued = issueWorldEntityCommand(state, actorId, command, target =>
        target.kind === 'waypoint' || state.entities.some(e => e.id === target.id), 'replace')
      expect(issued.ok, label).toBe(true)
      state = advanceWorldScenarios(issued.world, opts)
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
  }, 30_000)
})

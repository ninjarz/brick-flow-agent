import { Euler, Matrix4, Quaternion, Vector3 } from 'three'
import { brickById } from './basicBricks'
import { getLDrawSceneMatrix } from '../lib/ldrawSceneMatrix'
import { MAX_STORY_COLLAPSE_PIECES, spawnDebrisFromBricks, stepDebrisFragments } from '../lib/catapultBallistics'
import { describe, expect, it } from 'vitest'
import { getBrickBounds } from '../lib/planUtils'
import { validateSceneRoute } from '../lib/sceneArchitectureRoutes'
import { createThirdPersonCollider, stepThirdPersonPhysics, THIRD_PERSON_WALK_SPEED } from '../lib/thirdPersonPhysics'
import { issueWorldEntityCommand } from '../lib/worldEntity'
import { createScenarioGraphState } from '../lib/worldScenarioGraph'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarioDialogue } from '../lib/worldScenarioRuntime'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getWorldStoryActions } from '../lib/worldStoryActions'
import { withoutPresentationCues } from '../lib/workspaceSerialization'
import { parseStoredWorldState } from '../lib/worldStateStorage'
import { createWorldVisibilityIndex } from '../lib/worldVisibility'
import type { WorldState } from '../types/world'
import {
  buildJourneyWestMapPlan, createJourneyWestScenario, JOURNEY_WEST_ENTITY_IDS as E,
  JOURNEY_WEST_FIRE_ROUTE as route, JOURNEY_WEST_MAP_BOUNDS as limits,
} from './worldScenarioJourneyWest'

describe('Flaming Mountain: overlook, pass and first rain', () => {
  const asset = createJourneyWestScenario()
  const { plan, world } = asset
  const wall = plan.structures!.find(s => s.id === 'struct-fire-wall')!
  const wallIds = new Set(wall.brickIds)
  const target = { kind: 'structure' as const, id: wall.id }
  const afterFan = { ...world, hiddenTargets: [...world.hiddenTargets, target] }
  const closed = createWorldVisibilityIndex(world, plan.bricks, plan.structures!).visibleBricks
  const open = createWorldVisibilityIndex(afterFan, plan.bricks, plan.structures!).visibleBricks

  it('retains every classic gate part and a solid four-stud spine up to the map edges', () => {
    const classic = buildJourneyWestMapPlan('zh-CN', 'classic')
    expect(classic.structures!.find(s => s.id === wall.id)).toEqual(wall)
    expect(plan.bricks.filter(b => wallIds.has(b.id))).toEqual(classic.bricks.filter(b => wallIds.has(b.id)))
    expect(asset.scenario!.graph.nodes.find(n => n.id === 'xy-m12-hide-fire')).toMatchObject({
      kind: 'action', action: { type: 'set-visibility', visible: false, target, hideEffect: 'collapse' },
    })
    expect(open).toEqual(closed.filter(b => !wallIds.has(b.id)))
    // Sample every cell of the sealed root: a mere row of decorative flames
    // must never count as an obstacle. Only the prescribed breach disappears.
    const core = plan.bricks.map(b => ({ ...getBrickBounds(b)!, gate: wallIds.has(b.id) }))
      .filter(b => b.minX < -6 && b.maxX > -10 && b.minY < 6)
    for (let z = limits.minZ + 0.5; z < limits.maxZ; z++) {
      const row = core.filter(b => b.minZ < z && z < b.maxZ && b.gate === (z > -6 && z < 6))
      for (let x = -9.5; x < -6; x++) {
        for (let y = 0.6; y < 6; y += 1.2) {
          expect(row.some(b => b.minX < x && x < b.maxX && b.minY < y && y < b.maxY), `gap at ${x},${y},${z}`).toBe(true)
        }
      }
    }
  })

  it('replaces every one of the original 55 fire-wall moulds at its exact rendered pose, then drops and dissolves it', () => {
    const source = plan.bricks.filter(b => wallIds.has(b.id))
    const byId = new Map(source.map(b => [b.id, b]))
    let index = 0
    const initial = spawnDebrisFromBricks(source, wallIds, {x: 0,y: 0,z: 0}, () => ++index,
      MAX_STORY_COLLAPSE_PIECES, 'support-loss')
    expect(initial).toHaveLength(55)
    expect(initial).toHaveLength(wallIds.size)
    for (const f of initial) {
      const brick = byId.get(f.collapseBrickId!)!
      expect(f.brickId).toBe(brick.brickId)
      const rendered = new Matrix4().compose(new Vector3(f.x, f.y, f.z),
        new Quaternion().setFromEuler(new Euler(f.rx, f.ry, f.rz)), new Vector3(1,1,1))
      const original = getLDrawSceneMatrix(brickById.get(brick.brickId)!, brick)
      expect(Math.max(...rendered.elements.map((n, i) => Math.abs(n - original.elements[i])))).toBeLessThan(1e-8)
      expect(f.vy).toBe(0)
    }
    const crest = initial.reduce((p, f) => f.y > p.y ? f : p)
    let pieces = initial
    const tick = (count: number) => { for (let i=0;i<count;i++) pieces=stepDebrisFragments(pieces,1/60) }
    tick(24)
    const falling = pieces.find(f => f.id === crest.id)!
    expect(falling.y).toBeLessThan(crest.y-1.8)
    expect(falling.sublimationProgress).toBe(0)
    tick(60)
    expect(pieces.some(f => (f.sublimationProgress ?? 0)>0)).toBe(true)
    tick(110)
    expect(pieces).toHaveLength(0)
  })

  it('walks the lookout before the gate, then crosses in both directions only when the fire is out', () => {
    const solid = createThirdPersonCollider(closed)
    const clear = createThirdPersonCollider(open)
    for (const path of [route, [...route].reverse()]) {
      const { failure } = validateSceneRoute(closed, path)
      expect(failure).toMatchObject({ reason: 'blocked', to: 'fire-wall' })
      expect(wall.brickIds).toContain(failure?.brickId)
      const result = validateSceneRoute(open, path)
      expect(result).toMatchObject({ valid: true, lengthStuds: 72, maxStepStuds: 1.2 })
      expect(result.checkpoints).toEqual(path)
      const { x, y, z } = result.checkpoints[0]
      let state = { x, y, z, vy: 0, rotationRadians: 0, grounded: true, moving: false }
      for (const next of result.checkpoints.slice(1)) {
        const dx = next.x - state.x, dz = next.z - state.z
        const move = {
          forward: true, backward: false, left: false, right: false, jump: false, sprint: false,
          cameraForwardX: Math.sign(dx), cameraForwardZ: Math.sign(dz),
        }
        const frames = 8 * (Math.abs(dx) + Math.abs(dz))
        if (next.id === 'fire-wall') {
          let locked = state
          for (let i = 0; i < frames; i++) locked = stepThirdPersonPhysics(locked, move, solid, 1 / (8 * THIRD_PERSON_WALK_SPEED), 5.5)
          expect(locked.x).toBe(dx < 0 ? -5.5 : -10.5)
        }
        for (let i = 0; i < frames; i++) state = stepThirdPersonPhysics(state, move, clear, 1 / (8 * THIRD_PERSON_WALK_SPEED), 5.5)
        for (let i = 0; !state.grounded && i < 30; i++) {
          state = stepThirdPersonPhysics(state, { ...move, forward: false }, clear, 1 / 60, 5.5)
        }
        expect(state, next.id).toMatchObject({ x: next.x, z: next.z, grounded: true })
        expect(state.y, next.id).toBeCloseTo(next.y)
      }
    }
  })

  it('replays the imported M12 crossing from the shrine, including the remapped west-road destination', () => {
    let seq = 1
    const { world: loaded, plan } = startWorldScenario(asset, prefix => `${prefix}-${seq++}`)!
    const [main] = loaded.scenarios
    const bull = loaded.scenarios.find(s => s.graph.nodes.some(n => n.id === 'xy-s5-5'))!
    const area = main.areas!.find(a => a.id === 'xy-area-fire-front')!
    if (area.shape.kind !== 'box') throw new Error(area.id)
    const { minX, maxX, minZ, maxZ } = area.shape
    const dx = (minX + maxX) / 2 + 2, dz = (minZ + maxZ) / 2
    const atShrine = (id: string, x: number) => {
      const actor = loaded.entities.find(e => e.autonomy.decisionKey === id)!
      return { ...actor, transform: { ...actor.transform, x: x + dx, y: 0.4, z: dz } }
    }
    const tang = atShrine(E.tang, 10)
    // Restore only the two relevant actors and prerequisites. No injected
    // area or completion events: the actual story button must open the pass.
    let state: WorldState = {
      ...loaded, paused: false, entities: [atShrine(E.wukong, 7), tang],
      scenarios: [
        { ...main, graphState: {
          ...createScenarioGraphState(main.graph, 0),
          tokens: [{ id: 'token-1', nodeId: 'xy-m12', status: 'waiting', activatedAtSeconds: 0 }],
        } },
        { ...bull, graphState: {
          ...createScenarioGraphState(bull.graph, 0), tokens: [], nodeRunCounts: { 'xy-s5-5': 1 }, ended: true,
        } },
      ],
      narrative: {
        ...loaded.narrative,
        cluesByEntityId: { [tang.id]: [{
          id: 'xy-clue-true-fan', holderId: tang.id, text: '真扇', kind: 'fact', confidence: 1, tags: [], learnedAtSeconds: 0,
        }] },
      },
    }
    const { actorId, command } = getWorldStoryActions(state, plan.structures).find(a => a.label === '三扇熄火过山')!
    const issued = issueWorldEntityCommand(state, actorId, command, t => t.kind === 'waypoint', 'replace')
    expect(issued.ok).toBe(true)
    state = issued.world
    const options = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false, suspendAutomaticControllers: true }
    const monk = () => state.entities.find(e => e.id === tang.id)!
    const wallId = plan.structures!.find(s => s.name === wall.name)!.id
    const extinguished = () => state.hiddenTargets.some(t => t.kind === 'structure' && t.id === wallId)
    expect(extinguished()).toBe(false)
    for (let tick = 0; tick < 400; tick++) {
      state = advanceWorldSimulationSteps({ ...state, paused: false }, plan, 1, options)
      if (state.scenarios[0].graphState?.tokens.some(t => t.status === 'dialogue')) {
        state = advanceWorldScenarioDialogue(state, main.id, { enableAi: false, plan })
      }
      if (monk().transform.x < dx - 6) expect(extinguished()).toBe(true)
      if (monk().transform.x < dx - 22 && !monk().activeCommand) break
    }
    expect(state.scenarios[0].graphState?.nodeRunCounts).toMatchObject({ 'xy-m12-hide-fire': 1, 'xy-m12-march': 1 })
    expect(state.structureCollapseCues).toEqual([{ sequence: 1, structureId: wallId }])
    const stored = withoutPresentationCues(state)
    expect(stored.structureCollapseCues).toBeUndefined()
    const restored = parseStoredWorldState(JSON.parse(JSON.stringify(stored)), state.planId)!
    expect(restored.scenarios[0].graph.nodes.find(n => n.id === 'xy-m12-hide-fire')).toMatchObject({
      action: { target: { kind: 'structure', id: wallId }, hideEffect: 'collapse' },
    })
    expect(advanceWorldSimulationSteps({ ...restored, paused: false }, plan, 1, options).structureCollapseCues).toBeUndefined()
    expect(state.scenarios[0].outcomeId).toBe('xy-ending-united')
    expect(monk().navigation.status).toBe('idle')
    expect(monk().transform).toMatchObject({ x: dx - 35, y: 0.4, z: dz + 5 })
  }, 15_000)
})

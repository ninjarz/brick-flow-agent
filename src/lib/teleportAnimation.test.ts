import { describe, expect, it } from 'vitest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import type { BuildPlan } from '../types/bricks'
import type { WorldScenarioRuntime, WorldState, WorldTeleportAnimation } from '../types/world'
import { parseImportedProject } from './planFileIO'
import { makeBrick } from './planUtils'
import { easeTeleportProgress, normalizeTeleportAnimation, sampleTeleportPath, teleportAnimationPresets } from './teleportAnimation'
import { createWorldDirectorCheckpoint } from './worldDirectorReplay'
import { createEmptyWorldState, createWorldEntity } from './worldEntity'
import { duplicateWorldScenarioFlow } from './worldScenarioAuthoring'
import { scenarioGraph } from './worldScenarioGraphBuilder'
import { startWorldScenario } from './worldScenarioImport'
import { advanceWorldScenarios } from './worldScenarioRuntime'
import { advanceWorldSimulationSteps } from './worldSimulationRuntime'
import { applyWorldSimulationWorldPatch, createWorldSimulationWorldPatch } from './worldSimulationWorkerProtocol'
import { createWorkspaceSerializer, withoutPresentationCues } from './workspaceSerialization'

const { cloud, mist, dash, lightning } = teleportAnimationPresets
const origin = { x: 0, y: 0, z: 0 }
const end = { x: 10, y: 0, z: 0 }

describe('teleport animation values and shared motion', () => {
  it('preserves presets and independent, stacked phase effects without aliasing input arrays', () => {
    for (const value of [cloud, mist, dash, lightning]) {
      const restored = normalizeTeleportAnimation(value)!
      expect(restored).toEqual(value)
      expect(restored.travelEffects).not.toBe(value.travelEffects)
    }
    for (const phase of [lightning.departureEffects, lightning.arrivalEffects]) {
      expect(phase).toEqual(expect.arrayContaining(['lightning', 'fade']))
    }
    const restored = normalizeTeleportAnimation({
      path: 'arc', durationSeconds: -1, arcAngleDegrees: 150, arcRadiusStuds: 1e6, easing: 'random',
      departureEffects: ['mist', 'unknown', 'fade', 'mist'], travelEffects: [{}, 'spark', null],
      arrivalEffects: ['lightning', 'mist', 'fade', 'spark'], secret: true,
    })
    expect(restored).toEqual({
      path: 'arc', durationSeconds: 0.1, arcAngleDegrees: 90, arcRadiusStuds: 60, easing: 'linear',
      departureEffects: ['mist', 'fade'], travelEffects: ['spark'], arrivalEffects: ['lightning', 'mist', 'fade', 'spark'],
    })
    expect(normalizeTeleportAnimation({ ...mist, arcAngleDegrees: 12, travelEffects: ['spark'] })).toStrictEqual(mist)
    expect(normalizeTeleportAnimation({ path: 'arc', durationSeconds: NaN, arcAngleDegrees: Infinity })).toMatchObject({
      durationSeconds: 0.68, arcAngleDegrees: 0, arcRadiusStuds: 6, arrivalEffects: [],
    })
    for (const value of [undefined, null, 'dash', [], {}, { path: 'unknown' }]) expect(normalizeTeleportAnimation(value)).toBeUndefined()
  })

  it('pins both endpoints, follows the selected tempo and uses a stable tilt on vertical jumps', () => {
    const out = { ...origin }
    for (const preset of [cloud, mist, dash, lightning]) {
      expect(sampleTeleportPath(origin, end, preset, -0.2, out)).toBe(out)
      expect(out).toEqual(origin)
      expect(sampleTeleportPath(origin, end, preset, 1.2, out)).toEqual(end)
      expect(sampleTeleportPath(origin, origin, preset, 0.5)).toEqual(origin)
    }
    expect(easeTeleportProgress(0.25, 'linear')).toBe(0.25)
    expect(easeTeleportProgress(0.25, 'ease-in')).toBeLessThan(0.25)
    expect(easeTeleportProgress(0.25, 'ease-out')).toBeGreaterThan(0.25)
    expect(easeTeleportProgress(0.25, 'ease-in-out')).toBeCloseTo(1 - easeTeleportProgress(0.75, 'ease-in-out'))
    expect(sampleTeleportPath(origin, end, dash, 0.5).x).toBe(7.5)
    expect(sampleTeleportPath(origin, end, lightning, 0.49)).toEqual(origin)
    expect(sampleTeleportPath(origin, end, lightning, 0.5)).toEqual(end)
    expect(sampleTeleportPath(origin, end, cloud, 0.5)).toEqual({ x: 5, y: 6, z: 0 })
    const tilted = { ...cloud, arcAngleDegrees: -90, arcRadiusStuds: 4 }
    expect(sampleTeleportPath(origin, end, tilted, 0.5).z).toBeCloseTo(-4)
    const vertical = sampleTeleportPath(origin, { x: 0, y: 8, z: 0 }, tilted, 0.5)
    expect(vertical.y).toBeCloseTo(4)
    expect(vertical.z).toBeCloseTo(-4)
  })

  it('linear means equal distances along the arc, not a slowdown at its crest', () => {
    const path = { ...cloud, easing: 'linear' as const, arcRadiusStuds: 12 }
    const length = [0, 0, 0, 0]
    let previous = origin
    for (let i = 1; i <= 400; i++) {
      const point = sampleTeleportPath(origin, end, path, i / 400)
      length[Math.floor((i - 1) / 100)] += Math.hypot(point.x - previous.x, point.y - previous.y)
      previous = point
    }
    expect(Math.max(...length) - Math.min(...length)).toBeLessThan(0.002)
  })
})

const plan: BuildPlan = {
  id: 'travel', title: 'Travel', prompt: '', source: 'template-local',
  bricks: [makeBrick('brick-2x2', 'gray', -4, 0, -4)], steps: [],
}
const scene = (animation?: WorldTeleportAnimation, x = 10, hold = false) => {
  const g = scenarioGraph()
  g.chain(g.start(), g.act('jump', {
    type: 'teleport', entityId: 'traveler', target: { kind: 'waypoint', id: `point:${x},0,0` },
    ...(animation ? { animation } : {}),
  }), ...(hold ? [g.delay('hold', animation!.durationSeconds)] : []), g.outcome('done', 'arrived'))
  const scenario: WorldScenarioRuntime = {
    id: 'flight', assetId: 'travel', title: 'Flight', description: 'Flight', graph: g.build(),
    castEntityIds: ['traveler'], processedEventIds: [],
  }
  const world: WorldState = {
    ...createEmptyWorldState(plan.id), paused: false, scenarios: [scenario],
    entities: [createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'traveler', name: 'Traveler', transform: origin })],
  }
  return world
}
const jump = (scenario: WorldScenarioRuntime) => {
  const node = scenario.graph.nodes.find(node => node.id === 'jump')
  if (node?.kind !== 'action' || node.action.type !== 'teleport') throw new Error('Missing jump')
  return node.action
}

describe('teleport action through the story graph', () => {
  it('supports short authored cues, preserving old thresholds and avoiding stationary and hidden actors', () => {
    const old = advanceWorldScenarios(scene())
    expect(old.teleportCue).toEqual({ id: expect.any(String), atSeconds: 0, from: origin, to: end })
    expect(advanceWorldScenarios(scene(undefined, 0.25)).teleportCue).toBeUndefined()
    expect(advanceWorldScenarios(scene(dash, 0.25)).teleportCue).toMatchObject({ entityId: 'traveler', animation: dash, to: { x: 0.25 } })
    expect(advanceWorldScenarios(scene(cloud, 0)).teleportCue).toBeUndefined()
    const hidden = advanceWorldScenarios({ ...scene(cloud), hiddenTargets: [{ kind: 'entity', id: 'traveler' }] })
    expect(hidden.teleportCue).toBeUndefined()
    expect(hidden.entities[0].transform.x).toBe(10)
  })

  it('lands logically in the first simulation tick, waits only for explicit delays, and never fires a story event', () => {
    const step = (world: WorldState) => advanceWorldSimulationSteps(world, { bricks: [] }, 1, {
      enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false, suspendAutomaticControllers: true,
    })
    const base = scene(cloud)
    const moved = step(base)
    expect(moved.entities[0].transform).toMatchObject(end)
    expect(moved.scenarios[0].outcomeId).toBe('arrived')
    expect(moved.teleportCue?.animation).toEqual(cloud)
    expect(moved.events).toEqual(step(scene()).events)
    const patch = structuredClone(createWorldSimulationWorldPatch(base, moved))
    expect(applyWorldSimulationWorldPatch(base, patch).teleportCue).toEqual(moved.teleportCue)
    const staged = step(scene(cloud, 10, true))
    expect(staged.entities).toEqual(moved.entities)
    expect(staged.scenarios[0].outcomeId).toBeUndefined()
    const arrived = advanceWorldScenarios({ ...staged, elapsedSeconds: staged.elapsedSeconds + cloud.durationSeconds })
    expect(arrived.scenarios[0].outcomeId).toBe('arrived')
  })

  it('uses the standable point, not the requested point, as the end of an authored flight', () => {
    const pillars = [0, 1.2].map(y => makeBrick('brick-2x2', 'gray', 9, y, -1))
    const staged = advanceWorldScenarios(scene(cloud), { plan: { bricks: pillars } })
    const { x, y, z } = staged.entities[0].transform
    expect({ x, y, z }).not.toEqual(end)
    expect(staged.teleportCue?.to).toEqual({ x, y, z })
    expect(staged.teleportCue?.animation).toEqual(cloud)
  })

  it('resolves consecutive jumps without queuing stale playback or blocking either action', () => {
    const world = scene(cloud)
    const graph = scenarioGraph()
    const first = jump(world.scenarios[0])
    graph.chain(graph.start(), graph.act('first', first), graph.act('next', {
      ...first, target: { kind: 'waypoint', id: 'point:15,0,0' }, animation: lightning,
    }))
    world.scenarios[0].graph = graph.build()
    const moved = advanceWorldScenarios(world)
    expect(moved.entities[0].transform.x).toBe(15)
    expect(moved.teleportCue).toMatchObject({ animation: lightning, from: end, to: { x: 15 } })
  })

  it('round-trips a custom action through scene file, duplicate, remap, draft, export and reload, without a live cue', () => {
    const animation = { ...cloud, arcAngleDegrees: -32, arcRadiusStuds: 13, arrivalEffects: lightning.arrivalEffects }
    const world = scene(animation)
    const scenario = world.scenarios[0]
    jump(scenario).focusCamera = true
    const asset = { id: 'travel', title: 'Travel', description: '', category: 'story', plan, world, scenario }
    const file = parseImportedProject(JSON.parse(JSON.stringify(asset)))!.world!
    expect(jump(file.scenarios[0]).animation).toEqual(animation)
    const copied = duplicateWorldScenarioFlow(file.scenarios[0], file.scenarios, [], 'zh-CN')
    expect(jump(copied).animation).toEqual(animation)
    expect(jump(copied).animation?.travelEffects).not.toBe(jump(file.scenarios[0]).animation?.travelEffects)
    const imported = startWorldScenario(asset)!
    const remapped = jump(imported.world.scenarios[0])
    expect(remapped.entityId).toBe(imported.importedEntityIds[0])
    expect(remapped.animation).toEqual(animation)
    expect(remapped.animation?.arrivalEffects).not.toBe(animation.arrivalEffects)
    const moved = advanceWorldScenarios(imported.world)
    expect(moved.teleportCue).toMatchObject({ animation, entityId: remapped.entityId })
    expect(moved.cameraFocusRequest).toMatchObject({ kind: 'arrival', entityId: remapped.entityId })
    const draft = createWorkspaceSerializer()(imported.plan, '', moved, 1e6)
    const exported = { plan: imported.plan, world: withoutPresentationCues(moved) }
    for (const snapshot of [draft.value, JSON.parse(draft.serialized!), exported]) {
      expect(snapshot.world).not.toHaveProperty('teleportCue')
      expect(snapshot.world).not.toHaveProperty('cameraFocusRequest')
      const restored = parseImportedProject(snapshot)!.world!
      expect(jump(restored.scenarios[0]).animation).toEqual(animation)
      expect(advanceWorldScenarios(restored).teleportCue).toBeUndefined()
    }
    expect(createWorldDirectorCheckpoint(moved)).not.toHaveProperty('teleportCue')
    expect(moved.teleportCue?.animation).toEqual(animation)
  })
})

import { describe, expect, it } from 'vitest'
import { createOdysseyScenario } from '../data/worldScenarioOdyssey'
import { createJourneyWestScenario } from '../data/worldScenarioJourneyWest'
import { startWorldScenario } from './worldScenarioImport'
import { frameSceneLandmark, frameStoryTravel, getSceneLandmarks } from './sceneLandmarks'

describe('story landmark camera guides', () => {
  it.each([createJourneyWestScenario, createOdysseyScenario])('guides the actual remapped world without changing it', make => {
    const source = make('en-US')
    let serial = 0
    const world = startWorldScenario(source, p => `${p}-${++serial}`)!
    const snapshot = JSON.stringify(world)
    const landmarks = getSceneLandmarks(source.id, world.plan.structures, source.plan.structures, new Set())
    expect(landmarks.length).toBeGreaterThanOrEqual(6)
    expect(landmarks.every(item => !item.id.startsWith('struct-'))).toBe(true)
    for (const item of landmarks) {
      expect(frameSceneLandmark(world.plan, item.id, new Set())).toEqual(expect.objectContaining({ radius: expect.any(Number) }))
    }
    expect(JSON.stringify(world)).toBe(snapshot)
  })
  it('omits hidden or ambiguous remapped targets, and ignores hidden members', () => {
    const source = makeFixture()
    const canon = [{ ...source, id: 'struct-ithaca-palace' }]
    expect(getSceneLandmarks('scenario-odyssey-nostos', [source], canon, new Set([source.id]))).toEqual([])
    expect(getSceneLandmarks('scenario-odyssey-nostos', [source, { ...source, id: 'other' }], canon, new Set())).toEqual([])
    expect(frameSceneLandmark({ bricks: [], structures: [source] }, source.id, new Set(['roof']))).toBeUndefined()
  })
  it('reveals a distant, visible travel destination, not near steps or other commands', () => {
    const asset = createJourneyWestScenario('en-US')
    const plan = asset.plan
    const landmarks = getSceneLandmarks(asset.id, plan.structures, plan.structures, new Set())
    const well = landmarks.find(item => item.id === 'struct-xy-moonwell')!
    const viewer = { x: -100, z: -100 }
    const hidden = new Set<string>()
    const target = { kind: 'structure', id: well.id } as const
    const shot = frameStoryTravel(plan, { type: 'move', target }, viewer, landmarks, hidden)!
    expect(shot).toEqual({ ...frameSceneLandmark(plan, well.id, hidden), azimuthDegrees: 167 })
    expect(frameStoryTravel(plan, { type: 'move', target }, shot, landmarks, hidden)).toBeUndefined()
    expect(frameStoryTravel(plan, { type: 'move', target }, viewer, [], hidden)).toBeUndefined()
    expect(frameStoryTravel(plan, { type: 'interact', target }, viewer, landmarks, hidden)).toBeUndefined()
    expect(frameStoryTravel(plan, { type: 'move', target: { kind: 'waypoint', id: 'point:22,.4,5' } }, viewer, landmarks, hidden))
      .toEqual({ x: 22, y: 1.9, z: 5, radius: 10 })
    expect(frameStoryTravel(plan, { type: 'move', target: { kind: 'waypoint', id: 'point:22,,5' } }, viewer, landmarks, hidden)).toBeUndefined()
  })
  it('frames the Flaming Mountain pass from the ridge independently of the fire barrier', () => {
    const asset = createJourneyWestScenario('en-US')
    const plan = asset.plan
    const ridge = 'struct-flaming-mountain-north'
    const barrier = plan.structures!.find(structure => structure.id === 'struct-fire-wall')!
    const shot = { x: -8, y: 6, z: 0, radius: 17, elevationDegrees: 47 }
    expect(frameSceneLandmark(plan, ridge, new Set())).toEqual(shot)
    expect(frameSceneLandmark(plan, ridge, new Set(barrier.brickIds))).toEqual(shot)
    let next = 0
    const started = startWorldScenario(asset, tag => `${tag}-${++next}`)!
    const guided = getSceneLandmarks(asset.id, started.plan.structures, plan.structures, new Set())
      .find(item => item.canonicalId === ridge)!
    expect(guided.azimuthDegrees).toBe(67)
    expect(frameSceneLandmark(started.plan, guided.id, new Set(), guided.canonicalId))
      .toMatchObject({ radius: 17, elevationDegrees: 47 })
  })
  it('looks up the Moyun approach from a linked preview and keeps its entrance framed with the roof hidden', () => {
    const asset = createJourneyWestScenario('en-US', 'expanded')
    let next = 0
    const { plan } = startWorldScenario(asset, tag => `${tag}-${++next}`)!
    const guide = getSceneLandmarks(asset.id, plan.structures, asset.plan.structures, new Set())
      .find(item => item.canonicalId === 'struct-moyun-cave')!
    expect(guide.azimuthDegrees).toBe(16)
    const cave = plan.structures!.find(s => s.id === guide.id)!
    expect(cave.roofBrickIds?.length).toBeGreaterThan(0)
    const shot = frameSceneLandmark(plan, guide.id, new Set(), guide.canonicalId)!
    expect(shot).toMatchObject({ radius: 12, elevationDegrees: 37 })
    expect(frameSceneLandmark(plan, guide.id, new Set(cave.roofBrickIds), guide.canonicalId)).toEqual(shot)
  })
  it('guides the remapped Troy shoreline from the open side of the slipway', () => {
    const asset = createOdysseyScenario('en-US', 'expanded')
    let next = 0
    const { plan } = startWorldScenario(asset, tag => `${tag}-${++next}`)!
    const guide = getSceneLandmarks(asset.id, plan.structures, asset.plan.structures, new Set())
      .find(item => item.canonicalId === 'struct-troy-shore')!
    expect(guide.azimuthDegrees).toBe(35)
    expect(frameSceneLandmark(plan, guide.id, new Set(), guide.canonicalId))
      .toMatchObject({ radius: 20, elevationDegrees: 36 })
  })
})
const makeFixture = () => ({ id: 'remapped', name: 'Palace', description: '', brickIds: ['roof'] })

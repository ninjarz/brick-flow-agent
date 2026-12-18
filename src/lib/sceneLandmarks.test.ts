import { describe, expect, it } from 'vitest'
import { createOdysseyScenario } from '../data/worldScenarioOdyssey'
import { createJourneyWestScenario } from '../data/worldScenarioJourneyWest'
import { createDefaultWorldScenario } from '../data/worldScenarios'
import { getCanonicalFeaturedLandmarkNames } from '../data/featuredLandmarkNames.generated'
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
  it.each([
    [createJourneyWestScenario, ['struct-huaguo-mountain', 'struct-xumi-mountain']],
    [createOdysseyScenario, ['struct-ithaca-shore']],
  ] as const)('exposes the new expansion locations without requiring story progress', (make, ids) => {
    const asset = make('en-US', 'expanded')
    let serial = 0
    const { plan } = startWorldScenario(asset, tag => `${tag}-${++serial}`)!
    const guide = getSceneLandmarks(asset.id, plan.structures, asset.plan.structures, new Set())
    for (const id of ids) {
      const entry = guide.find(item => item.canonicalId === id)!
      expect(entry).toMatchObject({ azimuthDegrees: expect.any(Number) })
      const shot = frameSceneLandmark(plan, entry.id, new Set(), id)!
      expect(shot.radius).toBeGreaterThan(4)
    }
  })
  it.each([
    ['scenario-border-tavern', ['scenario-border-tavern-structure', 'scenario-border-tavern-ledger-gallery', 'scenario-border-tavern-courtyard']],
    ['scenario-harry-potter-philosophers-stone', ['struct-great-hall', 'struct-library-tower', 'struct-potions-dungeon', 'struct-hagrid-hut', 'struct-quidditch-pitch']],
  ] as const)('guides public landmarks without spoiling hidden structures in %s', (scene, ids) => {
    const asset = createDefaultWorldScenario('en-US', scene)!
    let serial = 0
    const { plan } = startWorldScenario(asset, tag => `${tag}-${++serial}`)!
    const guide = getSceneLandmarks(asset.id, plan.structures, asset.plan.structures, new Set())
    expect(guide.map(item => item.canonicalId)).toEqual(ids)
    for (const item of guide) {
      expect(frameSceneLandmark(plan, item.id, new Set(), item.canonicalId)).toMatchObject({
        radius: expect.any(Number),
      })
    }
  })
  it.each(['zh-CN', 'en-US'] as const)('offers public manual Arthur stops for direct and saved %s scenes', locale => {
    const id = 'scenario-arthur-holy-grail'
    const asset = createDefaultWorldScenario(locale, id)!
    let serial = 0
    const started = startWorldScenario(asset, tag => `${tag}-${++serial}`)!
    const { plan } = started
    const original = JSON.stringify(started)
    const saved = getCanonicalFeaturedLandmarkNames(locale, id)
    const tour = getSceneLandmarks(id, plan.structures, saved, new Set())
    expect(tour.map(item => item.canonicalId)).toEqual(['struct-camelot', 'struct-sword-square', 'struct-lady-lake'])
    expect(tour.every(item => item.manualOnly && item.id !== item.canonicalId)).toBe(true)
    expect(getSceneLandmarks(id, plan.structures, asset.plan.structures, new Set())).toEqual(tour)
    const lake = tour[2]
    expect(lake.azimuthDegrees).toBe(77)
    expect(frameSceneLandmark(plan, lake.id, new Set(), lake.canonicalId)).toMatchObject({ elevationDegrees: 52 })
    expect(frameStoryTravel(plan, { type: 'move', target: { kind: 'structure', id: lake.id } },
      { x: 75, z: 75 }, tour, new Set())).toBeUndefined()
    expect(frameStoryTravel(plan, { type: 'move', target: { kind: 'waypoint', id: 'point:-28,.4,18' } },
      { x: 75, z: 75 }, tour, new Set())).toBeUndefined()
    const duplicate = { ...plan.structures!.find(group => group.id === lake.id)!, id: 'duplicate-lake' }
    expect(getSceneLandmarks(id, [...plan.structures!, duplicate], saved, new Set()).map(item => item.canonicalId))
      .toEqual(tour.slice(0, 2).map(item => item.canonicalId))
    expect(getSceneLandmarks(id, plan.structures, saved, new Set([lake.id]))).toEqual(tour.slice(0, 2))
    expect(JSON.stringify(started)).toBe(original)
  })
  it('guides Long Road visitors to the actual remapped districts without modifying the save', () => {
    const asset = createDefaultWorldScenario('en-US', 'scenario-journey-west-long-road')!
    const { plan, world } = startWorldScenario(asset)!
    const snapshot = JSON.stringify({ plan, world })
    const guide = getSceneLandmarks(asset.id, plan.structures, asset.plan.structures, new Set())
    for (const canonical of [
      'struct-xy-atlas-market-bell', 'struct-xy-atlas-canal-bridge',
      'struct-xy-atlas-script-library', 'struct-xy-refuge-source',
      'struct-xy-stone-river', 'struct-xy-pass-beacon', 'struct-xy-courier-guesthouse', 'struct-xy-atlas-wetland-marker',
      'struct-xy-atlas-sunset-stars', 'struct-xy-atlas-lantern-bridge', 'struct-xy-reed-north-bridge', 'struct-xy-cloud-gatehouse',
      'struct-xy-atlas-terminus-rain', 'struct-xy-atlas-terminus-overlook',
    ]) {
      const item = guide.find(entry => entry.canonicalId === canonical)!
      expect(item, canonical).toBeDefined()
      expect(item.id).not.toBe(canonical)
      expect(frameSceneLandmark(plan, item.id, new Set(), canonical)?.radius).toBeGreaterThan(2)
    }
    expect(JSON.stringify({ plan, world })).toBe(snapshot)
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
    expect(shot).toEqual({ ...frameSceneLandmark(plan, well.id, hidden), azimuthDegrees: 135 })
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
  it('frames White Bone Ridge from the open shoulder for a remapped preview', () => {
    const source = createJourneyWestScenario('zh-CN', 'expanded')
    let next = 0
    const { plan } = startWorldScenario(source, tag => `${tag}-${++next}`)!
    const id = 'struct-baihu-ridge'
    const landmark = getSceneLandmarks(source.id, plan.structures, source.plan.structures, new Set())
      .find(item => item.canonicalId === id)!
    expect(landmark.azimuthDegrees).toBe(-43)
    const shot = frameSceneLandmark(plan, landmark.id, new Set(), id)!
    expect(shot).toMatchObject({ y: 4.6, elevationDegrees: 37 })
    expect(shot.radius).toBeGreaterThanOrEqual(15)
    expect(frameStoryTravel(plan, { type: 'move', target: { kind: 'structure', id: landmark.id } },
      { x: -90, z: 100 }, [landmark], new Set())).toEqual({ ...shot, azimuthDegrees: -43 })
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
  it('places the remapped Wind Island between Cyclops and Circe in the guide', () => {
    const asset = createOdysseyScenario('en-US', 'expanded')
    let next = 0
    const { plan } = startWorldScenario(asset, tag => `${tag}-${++next}`)!
    const landmarks = getSceneLandmarks(asset.id, plan.structures, asset.plan.structures, new Set())
    const order = landmarks.map(item => item.canonicalId)
    const wind = landmarks.find(item => item.canonicalId === 'struct-aeolia')!
    expect(order.indexOf('struct-aeolia')).toBe(order.indexOf('struct-cyclops-island') + 1)
    expect(order.indexOf('struct-aeaea')).toBe(order.indexOf('struct-aeolia') + 1)
    expect(wind.azimuthDegrees).toBe(-31)
    expect(frameSceneLandmark(plan, wind.id, new Set(), wind.canonicalId))
      .toMatchObject({ elevationDegrees: 33, radius: expect.any(Number) })
  })
  it('frames the remapped Siren deck over its outer gunwale', () => {
    const asset = createOdysseyScenario('en-US', 'expanded')
    let next = 0
    const { plan } = startWorldScenario(asset, tag => `${tag}-${++next}`)!
    const landmarks = getSceneLandmarks(asset.id, plan.structures, asset.plan.structures, new Set())
    const guide = landmarks.find(item => item.canonicalId === 'struct-siren-reef')!
    expect(guide.id).not.toBe(guide.canonicalId)
    expect(guide.azimuthDegrees).toBe(-39)
    expect(landmarks[landmarks.indexOf(guide) - 1].canonicalId).toBe('struct-aeaea')
    expect(frameSceneLandmark(plan, guide.id, new Set(), guide.canonicalId))
      .toMatchObject({ radius: 19.2, elevationDegrees: 44 })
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

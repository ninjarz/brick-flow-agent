import { PerspectiveCamera, Vector3 } from 'three'
import { describe, expect, it, vi } from 'vitest'
import { buildJourneyWestMapPlan } from '../data/worldScenarioJourneyWest'
import { createWorldClearSegmentTest } from './worldSimulation'
import { sampleStoryCamera, stepStoryCamera, type StoryRig } from './storyFollowCamera'

const actor = (id: string, x: number, z: number, y = 0) => ({
  id, kind: 'actor' as const, definitionId: 'knight', health: 10, visualScale: 1,
  transform: { x, z, y, rotationRadians: 0 },
})
const actors = [actor('hero', -4, 2), actor('friend', 4, 2)]
const base = {
  actors, leadId: 'hero', aspect: 16 / 9, verticalFov: 42, now: 0,
  offset: new Vector3(32, 48, -24),
}
const dialogue = { key: 'intro', actorIds: ['hero', 'friend'] }
const group = (input: Parameters<typeof sampleStoryCamera>[1]) => sampleStoryCamera(
  sampleStoryCamera({}, { ...input, now: 0 }), { ...input, now: 260 },
)

describe('story shot ownership and debounce', () => {
  it('waits before entering and leaving a conversation and ignores line order, turns and brief missing samples', () => {
    const intro = sampleStoryCamera({}, { ...base, dialogue })
    expect(intro.shot?.mode).toBe('follow')
    expect(intro.pending?.at).toBe(260)
    const blink = sampleStoryCamera(intro, { ...base, now: 180 })
    expect(blink.pending).toBeUndefined()
    const reply = { key: 'next', actorIds: ['friend', 'hero'] }
    const short = sampleStoryCamera(intro, { ...base, dialogue: reply, now: 259 })
    expect(short.shot?.mode).toBe('follow')
    const pair = sampleStoryCamera(short, { ...base, dialogue: reply, now: 260 })
    expect(pair.shot?.mode).toBe('dialogue')
    expect(pair.shot!.offset.x).toBeCloseTo(0)
    expect(pair.shot!.offset.z).toBeLessThan(0)
    const pause = sampleStoryCamera(pair, { ...base, now: 400 })
    expect(pause.pending?.at).toBe(1250)
    expect(sampleStoryCamera(pause, { ...base, now: 1249 }).shot).toEqual(pair.shot)
    const reversed = [actor('hero', 4, 2), actor('friend', -4, 2)]
    const resumed = sampleStoryCamera(pause, { ...base, actors: reversed, dialogue, now: 1050, offset: new Vector3(0, 3, 9) })
    expect(resumed.pending).toBeUndefined()
    expect(resumed.shot).toEqual(pair.shot)
    const ended = sampleStoryCamera(pause, { ...base, now: 1250 })
    expect(ended.shot).toEqual(intro.shot)
  })

  it('tracks only live actors, handles dialogue during handoff and caps the group', () => {
    expect(sampleStoryCamera({}, { ...base, leadId: 'missing' }).shot).toBeUndefined()
    const missing = group({ ...base, dialogue: { key: 'x', actorIds: ['hero', 'hero', 'missing', 'friend'] },
      actors: [actors[0], { ...actors[1], health: 0 }] })
    expect(missing.shot?.mode).toBe('follow')
    const cast = Array.from({ length: 7 }, (_, i) => actor(String(i), i === 6 ? 120 : i, 0))
    const scene = group({ ...base, actors: cast, leadId: undefined, dialogue: { key: 'x', actorIds: cast.map(a => a.id) } })
    expect(scene.shot?.mode).toBe('dialogue')
    expect(scene.shot!.target.x).toBeCloseTo(2.5)
  })

  it('keeps player zoom and orbit after taking back the camera', () => {
    const pair = group({ ...base, dialogue })
    const offset = new Vector3(7, 6, 12)
    const pending = sampleStoryCamera(pair, { ...base, now: 3000, offset, manualResume: true })
    expect(pending.shot!.offset).toEqual(offset)
    const resumed = sampleStoryCamera(pair, { ...base, dialogue, now: 3000, offset, manualResume: true })
    expect(resumed.shot!.offset).toEqual(offset)
    const next = sampleStoryCamera(resumed, { ...base, dialogue, now: 4000 })
    expect(next.shot!.offset).toEqual(offset)
    const exit = sampleStoryCamera(next, { ...base, now: 5000 })
    expect(sampleStoryCamera(exit, { ...base, now: 6000 }).shot!.offset).toEqual(offset)
  })
})

describe('story composition', () => {
  it('uses an unblocked side once, even if the nearer side is a wall', () => {
    const clearSegment = vi.fn((_start: Vector3 | { x: number }, eye: { z: number }) => eye.z > 2)
    const shot = group({ ...base, dialogue, clearSegment })
    expect(shot.shot!.offset.z).toBeGreaterThan(0)
    expect(clearSegment.mock.calls.length).toBeLessThanOrEqual(24)
    clearSegment.mockClear()
    const reply = sampleStoryCamera(shot, { ...base, dialogue, clearSegment, now: 600 })
    expect(reply.shot).toEqual(shot.shot)
    expect(clearSegment).not.toHaveBeenCalled()
  })

  it('keeps the gate pair clear of the shrine and out of the dock through their own countdown only', () => {
    const pair = [actor('hero', 12, 11.2, .4), actor('friend', 12, 13, .4)]
    const clearSegment = createWorldClearSegmentTest(buildJourneyWestMapPlan().bricks)
    const input = { ...base, actors: pair, clearSegment, dialogueLane: 'main', offset: new Vector3(0, 6, -18) }
    const rig = group({ ...input, dialogue })
    const shot = rig.shot!
    const camera = new PerspectiveCamera(42, input.aspect, .1, 1000)
    camera.position.copy(shot.target).add(shot.offset)
    camera.lookAt(shot.target)
    camera.updateMatrixWorld()
    const heads = pair.map(({ transform: p }) => {
      const face = new Vector3(p.x, p.y + 4.1, p.z)
      expect(clearSegment(face, camera.position)).toBe(true)
      expect(clearSegment({ x: p.x, y: p.y + 2.6, z: p.z }, camera.position)).toBe(true)
      expect((1 - new Vector3(p.x, p.y, p.z).project(camera).y) / 2).toBeLessThan(.60)
      return face.project(camera)
    })
    expect(Math.abs(heads[0].x - heads[1].x)).toBeGreaterThan(.10)
    const delay = sampleStoryCamera(rig, { ...input, now: 1500 })
    const held = sampleStoryCamera(delay, { ...input, now: 6500 })
    expect(held.shot).toEqual(shot)
    expect(sampleStoryCamera(held, { ...input, now: 6600, dialogueLane: 'other' }).shot?.mode).toBe('follow')
    expect(sampleStoryCamera(held, { ...input, now: 6600, manualResume: true }).shot?.offset).toEqual(input.offset)
    const moved = [actor('hero', 12, 10, .4), pair[1]]
    expect(sampleStoryCamera(held, { ...input, now: 6600, actors: moved }).shot?.mode).toBe('follow')
  })

  it('lifts solo follow on a narrow canvas without resetting a manual zoom or going through the floor', () => {
    const offset = new Vector3(9, 8, 13)
    const input = { ...base, aspect: .4, followLift: .11, offset, manualResume: true }
    const shot = sampleStoryCamera({}, input).shot!
    expect(shot.offset).toEqual(offset)
    const camera = new PerspectiveCamera(42, input.aspect, .1, 1000)
    camera.position.copy(shot.target).add(shot.offset)
    camera.lookAt(shot.target)
    camera.updateMatrixWorld()
    const point = new Vector3(-4, 2.6, 2).project(camera)
    expect((1 - point.y) / 2).toBeCloseTo(.39, 5)
    expect(point.x).toBeCloseTo(0, 5)
    const low = sampleStoryCamera({}, { ...input, offset: new Vector3(0, .1, 80) }).shot!
    expect(low.target.y + low.offset.y).toBeGreaterThanOrEqual(.4)
    expect(low.offset.z).toBe(80)
  })

  it.each([16 / 9, 9 / 16, .4])('keeps the side view and actors above the dock at aspect %s', aspect => {
    const shot = group({ ...base, dialogue, aspect, dialogueLift: .14 }).shot!
    const camera = new PerspectiveCamera(42, aspect, .1, 1000)
    camera.position.copy(shot.target).add(shot.offset)
    camera.lookAt(shot.target)
    camera.updateMatrixWorld()
    expect(camera.position.y).toBeGreaterThan(3)
    const centre = new Vector3(0, 2.5, 2).project(camera)
    expect((1 - centre.y) / 2).toBeCloseTo(.36, 5)
    for (const { transform } of actors) for (const dx of [-1, 1]) for (const dz of [-.75, .75]) for (const y of [0, 5.65]) {
      const ndc = new Vector3(transform.x + dx, y, transform.z + dz).project(camera)
      expect(Math.abs(ndc.x)).toBeLessThan(.85)
      expect((1 - ndc.y) / 2).toBeGreaterThan(.04)
      expect((1 - ndc.y) / 2).toBeLessThan(.60)
    }
  })

  it('fits scaled speakers on different floors instead of assuming standard height', () => {
    const cast = [...actors, { ...actor('large', 2, -3, 3), visualScale: 1.6 }]
    const shot = group({ ...base, actors: cast, aspect: .65, dialogue: { key: 'x', actorIds: cast.map(a => a.id) } }).shot!
    const camera = new PerspectiveCamera(42, .65, .1, 1000)
    camera.position.copy(shot.target).add(shot.offset)
    camera.lookAt(shot.target)
    camera.updateMatrixWorld()
    for (const { transform: p, visualScale } of cast) for (const h of [0, 5 * visualScale]) {
      const point = new Vector3(p.x, p.y + h, p.z).project(camera)
      expect(Math.max(Math.abs(point.x), Math.abs(point.y))).toBeLessThan(.9)
    }
  })

  it('damps travel, ignores idle jitter, preserves bearing and sleeps once settled', () => {
    const first = sampleStoryCamera({}, base)
    const offset = first.shot!.offset
    expect(offset.x / offset.z).toBeCloseTo(base.offset.x / base.offset.z)
    const sample = (previous: StoryRig, x: number) => sampleStoryCamera(previous, { ...base, actors: [actor('hero', x, 2)] })
    expect(sample(first, -3.92).shot!.target).toEqual(first.shot!.target)
    const walking = sample(first, 90).shot!
    let target = first.shot!.target, position = target.clone().add(offset)
    const initial = stepStoryCamera(position, target, walking, 10)!
    expect(initial.target.distanceTo(target)).toBeLessThan(11)
    expect(initial.position.clone().sub(initial.target).distanceTo(offset)).toBeLessThan(1e-6)
    for (let i = 0; i < 240; i++) {
      const next = stepStoryCamera(position, target, walking, 1 / 60)
      if (!next) break
      target = next.target
      position = next.position
    }
    expect(target.distanceTo(walking.target)).toBeLessThan(.003)
    expect(stepStoryCamera(position, target, walking, 1 / 60)).toBeUndefined()
  })
})

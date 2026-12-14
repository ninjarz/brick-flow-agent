import { Box3, Matrix4, PerspectiveCamera, Vector3 } from 'three'
import { describe, expect, it, vi } from 'vitest'
import { buildBaihuPass } from '../data/journeyWestBaihuRidge'
import { ArchitectureBuilder } from './brickArchitecture'
import { cameraPeekUniforms, getBrickObbCameraPeekAlpha, updateCameraPeekSphere } from './cameraPeekShader'
import { createStoryCastSampler, createStoryPeekSampler } from './storyCameraPeek'
import { createWorldClearSegmentTest } from './worldSimulation'

const camera = { x: 0, y: 3, z: 20 }
const forward = { x: 0, y: 0, z: -1 }
const hero = { x: 0, y: .4, z: 0, height: 5 }
const open = () => true
const blocked = () => false

describe('local story-camera aperture', () => {
  it('opens the actual Black Pine rescue obstruction at 62.3 studs for both selection and story play', () => {
    // Imported green roof brick on the Banana Cave ridge. It lies 9 studs
    // from the lens and 53 from Bajie, in the gap between the old windows.
    const wall = new ArchitectureBuilder('banana-roof')
    wall.place('brick-2x2', 'green', 53, 9.2, 104)
    const clear = createWorldClearSegmentTest(wall.bricks)
    const box = new Box3(new Vector3(53, 9.2, 104), new Vector3(55, 10.4, 106))
    const actor = { id: 'bajie', x: 80.78, y: .4, z: 61, height: 4.8 }
    const camera = new PerspectiveCamera(42, 1.64)
    camera.position.set(48.511, 11.031, 113.606)
    camera.lookAt(actor.x, actor.y + actor.height * .52, actor.z)
    const forward = camera.getWorldDirection(new Vector3())
    const alpha = () => getBrickObbCameraPeekAlpha(new Matrix4(), box)
    const frame = (manual = false) => updateCameraPeekSphere(camera.position, forward, true,
      cameraPeekUniforms, camera.matrixWorld, manual ? actor : undefined, true)
    try {
      frame()
      expect(alpha()).toBe(1)
      frame(true)
      expect(alpha()).toBe(0)
      const sample = createStoryCastSampler()
      frame()
      sample(0, camera, forward, [actor], clear, true)
      frame()
      sample(.25, camera, forward, [actor], clear, true)
      expect(alpha()).toBe(0)
      frame()
      sample(.3, camera, forward, [], clear, true)
      expect(alpha()).toBe(1)
    } finally {
      updateCameraPeekSphere(camera.position, forward, false)
    }
  })

  it('probes a bounded visible cast at 10 Hz and keeps manual selection independent', () => {
    const camera = new PerspectiveCamera(42, 1.6)
    camera.position.set(0, 3, 24)
    const forward = camera.getWorldDirection(new Vector3())
    const actors = [90, -8, -5, -3, 0, 3, 5, 8, 9].map(x => ({ ...hero, x, id: String(x) }))
    const clear = vi.fn((from: { x: number }) => from.x === 0)
    const sample = createStoryCastSampler()
    const frame = (t: number) => {
      updateCameraPeekSphere(camera.position, forward, true, cameraPeekUniforms, camera.matrixWorld, { ...hero, x: -11 }, true)
      sample(t, camera, forward, actors, clear, true)
    }
    try {
      frame(0)
      expect(cameraPeekUniforms.uPeekExtraCount.value).toBe(0)
      frame(.25)
      expect(cameraPeekUniforms.uPeekExtraCount.value).toBe(6) // one of seven had clear sight
      frame(.26)
      expect(clear).toHaveBeenCalledTimes(16) // two samples × (one ray per blocked actor + torso/head for the clear one)
      expect(clear.mock.calls.every(([point]) => Math.abs(point.x) <= 8)).toBe(true)
      expect(cameraPeekUniforms.uPeekActor.value.x).toBeCloseTo(Math.hypot(24, 11))
    } finally {
      updateCameraPeekSphere(camera.position, forward, false)
    }
  })

  it('uses a bounded face and torso probe, not every foreground or background brick', () => {
    const wall = new ArchitectureBuilder('screen')
    wall.place('plate-4x8', 'tan', -4, 0, -2)
    wall.place('brick-2x4', 'gray', -2, 2.4, -6) // behind the player
    wall.place('brick-2x4', 'gray', 2, 2.4, 8) // beside the sightline
    wall.place('brick-2x4', 'gray', -2, 2.4, 35) // another district
    const sample = createStoryPeekSampler()
    const overview = { ...camera, z: 80 }
    const clear = createWorldClearSegmentTest(wall.bricks)
    expect(sample(0, overview, forward, hero, undefined, clear)).toBeUndefined()
    expect(sample(1, overview, forward, hero, undefined, clear)).toBeUndefined()
    wall.place('brick-2x4', 'gray', -2, 3.6, 8) // catches the head, not the torso
    const lintel = createWorldClearSegmentTest([...wall.bricks])
    expect(sample(1.01, camera, forward, hero, undefined, lintel)?.actor).toBeUndefined()
    expect(sample(1.25, camera, forward, hero, undefined, lintel)).toMatchObject({
      actor: hero, radius: 2.5, scale: 1, settling: false,
    })
  })

  it('waits out a passing post and closes more slowly than it opens, even when a door opens while paused', () => {
    const sample = createStoryPeekSampler()
    const at = (t: number, test: () => boolean) => sample(t, camera, forward, hero, undefined, test)
    expect(at(0, blocked)?.settling).toBe(true)
    expect(at(.04, open)).toBeUndefined()
    expect(at(1, blocked)?.actor).toBeUndefined()
    expect(at(1.15, blocked)?.scale).toBeCloseTo(.5)
    expect(at(1.21, blocked)?.scale).toBe(1)
    expect(at(1.22, open)).toMatchObject({ scale: 1, settling: true })
    expect(at(1.4, open)?.scale).toBe(1)
    expect(at(1.52, open)?.scale).toBeCloseTo(.5)
    expect(at(1.58, open)).toBeUndefined()
  })

  it('targets the only obscured speaker even up close, sharing only when both are hidden', () => {
    const sample = createStoryPeekSampler()
    const partner = { ...hero, x: 4 }
    const clear = vi.fn((p: { x: number }) => p.x === hero.x)
    sample(0, camera, forward, hero, partner, clear)
    expect(sample(.25, camera, forward, hero, partner, clear)).toMatchObject({ actor: partner, radius: 2.5 })
    expect(sample(.4, camera, forward, hero, partner, blocked)?.actor).toEqual(partner)
    const both = sample(.51, camera, forward, hero, partner, blocked)
    expect(both?.actor).toEqual({ ...hero, x: 2 })
    expect(both!.radius).toBeLessThanOrEqual(4.2)
    expect(sample(.52, camera, forward, hero, { ...partner, x: 18 }, clear)).toBeUndefined()
  })

  it('covers both obstructed speakers at the actual White Bone Ridge stop with a single bounded opening', () => {
    // Imported M2 poses, relative to the original landmark coordinates.
    const eye = { x: 59.13, y: 7.11, z: -4.04 }
    const facing = { x: -1, y: -.33, z: -.28 }
    const wukong = { x: 40.5, y: .4, z: -6.18, height: 4.8 }
    const tang = { x: 42, y: .4, z: -12, height: 4.8 }
    const clear = createWorldClearSegmentTest(buildBaihuPass().bricks)
    const sample = createStoryPeekSampler()
    sample(0, eye, facing, wukong, tang, clear)
    const cut = sample(.21, eye, facing, wukong, tang, clear)
    expect(cut?.actor?.x).toBeCloseTo(41.25)
    expect(cut?.actor?.z).toBeCloseTo(-9.09)
    expect(cut!.radius).toBeGreaterThanOrEqual(3.6)
    expect(cut!.radius).toBeLessThanOrEqual(4.2)
  })

  it('opens the cliff in front of a distant partner, giving a persistently obscured lead priority without sweeping', () => {
    const wall = new ArchitectureBuilder('cliff')
    wall.place('brick-2x4', 'gray', 4, 2.4, 8)
    const clear = createWorldClearSegmentTest(wall.bricks)
    const sample = createStoryPeekSampler()
    const partner = { ...hero, x: 9 }
    const at = (t: number, probe = clear) => sample(t, camera, forward, hero, partner, probe)
    at(0)
    expect(at(.21)).toMatchObject({ actor: partner, radius: 2.5, settling: false })
    expect(at(.32, blocked)).toMatchObject({ actor: partner, settling: true })
    expect(at(.4)).toMatchObject({ actor: partner, settling: false }) // short interruption
    expect(at(.51, blocked)?.actor).toEqual(partner)
    expect(at(.62, blocked)).toMatchObject({ actor: hero, radius: 2.5, settling: false })
    expect(at(.73)?.actor).toEqual(hero)
    expect(at(.84)?.actor).toEqual(partner)
    expect(sample(.85, camera, forward, hero, undefined, clear)).toBeUndefined()
  })

  it('does not even probe a partner behind the lens or outside the local dialogue', () => {
    const clear = vi.fn((p: { x: number }) => p.x === hero.x)
    for (const partner of [{ ...hero, x: 13 }, { ...hero, x: 3, z: 6 }]) {
      const sample = createStoryPeekSampler()
      expect(sample(0, { ...camera, z: 4 }, forward, hero, partner, clear)).toBeUndefined()
      expect(sample(1, { ...camera, z: 4 }, forward, hero, partner, clear)).toBeUndefined()
    }
    expect(clear.mock.calls.every(([point]) => point.x === hero.x)).toBe(true)
  })

  it('updates the anchor between probes and drops it immediately for manual views, rear views and teleports', () => {
    const sample = createStoryPeekSampler()
    const probe = vi.fn(blocked)
    sample(0, camera, forward, hero, undefined, probe)
    sample(.23, camera, forward, hero, undefined, probe)
    for (let i = 1; i <= 4; i++) {
      const moving = { ...hero, x: i / 10 }
      expect(sample(.23 + i / 60, camera, forward, moving, undefined, probe)?.actor).toEqual(moving)
    }
    expect(probe).toHaveBeenCalledTimes(2)
    expect(sample(.3, camera, forward, undefined, undefined, probe)).toBeUndefined()
    expect(sample(.4, camera, forward, hero, undefined, probe)?.actor).toBeUndefined()
    expect(sample(.7, camera, forward, hero, undefined, probe)?.actor).toEqual(hero)
    expect(sample(.71, camera, forward, { ...hero, x: 25 }, undefined, probe)?.actor).toBeUndefined()
    expect(sample(1, camera, { ...forward, z: 1 }, hero, undefined, probe)).toBeUndefined()
  })
})

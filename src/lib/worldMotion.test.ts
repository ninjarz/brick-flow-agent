import { expect, it } from 'vitest'
import { advanceGait, createGait, createMotionBlend, impactPulse, recentBlocks } from './worldMotion'

it.each([30, 60, 120])('spreads ten simulation updates evenly at %i fps', fps => {
  const blend = createMotionBlend()
  const pose = { x: 0, y: 0, z: 0, rotationRadians: 0 }
  let displayed = 0
  blend(pose, 0, 1/fps, false, .1)
  for (let frame = 1; frame <= fps; frame++) {
    const tick = Math.ceil(frame * 10 / fps)
    pose.x = tick
    displayed += (tick - displayed) * blend(pose, tick / 10, 1/fps, true, .1)
    expect(displayed).toBeCloseTo(frame * 10 / fps, 6)
  }
})

it('spreads batched worker steps over two ticks', () => {
  const blend = createMotionBlend()
  const pose = { x: 0, y: 0, z: 0, rotationRadians: 0 }
  blend(pose, 0, .02, false, .1)
  pose.x = 2
  expect(blend(pose, .2, .02, true, .1)).toBeCloseTo(.1)
})

it.each([30, 60, 120])('banks while running and eases out of a stop at %i fps', fps => {
  const gait = createGait()
  const dt = 1 / fps
  advanceGait(gait, dt, 4 * dt, true, true, .5)
  expect(gait.run).toBeGreaterThan(0)
  expect(gait.run).toBeLessThan(.5)
  for (let i = 1; i < fps; i++) advanceGait(gait, dt, 4 * dt, true, true, .5)
  expect(gait.turn).toBeCloseTo(.825, 3)
  expect(gait.run).toBeCloseTo(1, 3)
  const phase = gait.phase
  advanceGait(gait, dt, 0, true, true, .5)
  expect(gait.brake).toBe(0)
  advanceGait(gait, dt, 0, false, false, 0)
  expect(gait.brake).toBeGreaterThan(0)
  const paused = { ...gait }
  advanceGait(gait, 0, 1, true, true, -.4)
  expect(gait).toEqual(paused)
  for (let i = 0; i < fps; i++) advanceGait(gait, dt, 0, false, false, 0)
  expect(gait.phase).toBe(phase)
  expect(gait.brake).toBeCloseTo(0, 3)
  expect(gait.turn).toBeCloseTo(0, 3)
})

it('recovers from a block before a normal hit and a heavy hit last', () => {
  expect(impactPulse(-.01, 30, false)).toBe(0)
  expect(impactPulse(.08, 30, false)).toBeCloseTo(1)
  expect(impactPulse(.11, 30, false)).toBeCloseTo(1)
  expect(impactPulse(.2, 10, true)).toBe(0)
  expect(impactPulse(.2, 10, false)).toBeGreaterThan(0)
  expect(impactPulse(.25, 30, false)).toBeGreaterThan(0)
  expect(impactPulse(.32, 30, false)).toBe(0)
})

it('uses the last confirmed damage per target, even on a shared tick', () => {
  const hit = { id: 'hit', timeSeconds: 2, type: 'damage' as const, actorId: 'a', targetId: 'b', blocked: true }
  expect(recentBlocks([hit], 2.1).get('b')).toBe(2)
  expect(recentBlocks([hit, { ...hit, id: 'pierce', blocked: false }], 2.1).size).toBe(0)
  expect(recentBlocks([hit], 2.5).size).toBe(0)
  expect(recentBlocks([hit], 1).size).toBe(0)
})

it('blends from backward steps to strafing without reversing the phase clock', () => {
  const gait = createGait()
  advanceGait(gait, .3, .5, true, false, 0, Math.PI)
  expect(gait.forward).toBeLessThan(-.9)
  const phase = gait.phase
  advanceGait(gait, .3, .5, true, false, 0, Math.PI / 2)
  expect(gait.side).toBeGreaterThan(.9)
  expect(gait.phase).toBeGreaterThan(phase)
})

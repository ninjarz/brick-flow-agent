import { expect, it } from 'vitest'
import { createMotionBlend } from './worldMotion'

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

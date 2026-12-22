import { PerspectiveCamera } from 'three'
import { expect, it, vi } from 'vitest'
import type { WorldEntity } from '../types/world'
import { createActorAudio, locateSound, voicePitch } from './worldActorAudio'

const camera = new PerspectiveCamera()
const actor = (x: number, id = 'a') => ({
  id, kind: 'actor', health: 10, transform: { x, y: 0, z: -8 },
  behaviorState: 'moving', autonomy: { decisionKey: 'xy-bajie' },
} as WorldEntity)

it('limits simultaneous footsteps and ignores repeat frames, direct control and rewinds', () => {
  const play = vi.fn()
  const audio = createActorAudio(play)
  const crowd = (x: number) => Array.from({ length: 200 }, (_, i) => actor(x, String(i)))
  audio.update(camera, 0, crowd(0), [])
  audio.update(camera, .1, crowd(1.2), [])
  audio.update(camera, .1, crowd(1.2), [])
  expect(play).toHaveBeenCalledTimes(2)
  audio.update(camera, 0, [actor(0)], [])
  audio.update(camera, .1, [actor(1.2)], [], undefined, 'a')
  expect(play).toHaveBeenCalledTimes(2)
})

it('stops a syllable on skip and retains character pitch', () => {
  const stop = vi.fn()
  const play = vi.fn(() => stop)
  const audio = createActorAudio(play)
  const line = { speakerId: 'a', text: '去哪儿？', id: '1', durationSeconds: 2 }
  audio.update(camera, 1, [actor(0)], [], line)
  expect(play).toHaveBeenCalledWith('voice', expect.any(Number), 0, voicePitch('xy-bajie'))
  audio.update(camera, 1.1, [actor(0)], [])
  expect(stop).toHaveBeenCalledOnce()
  expect(voicePitch('xy-wukong')).toBeGreaterThan(voicePitch('xy-bajie'))
})

it('pans with camera orientation and drops distant sounds', () => {
  const view = new PerspectiveCamera()
  const p = { x: 8, y: 0, z: 0 }
  expect(locateSound(view, p).pan).toBeGreaterThan(0)
  view.rotateY(Math.PI)
  view.updateMatrixWorld()
  expect(locateSound(view, p).pan).toBeLessThan(0)
  expect(locateSound(view, p, 5).gain).toBe(0)
})

it('plays one contact per group of simultaneous hits', () => {
  const play = vi.fn()
  const audio = createActorAudio(play)
  const hits = ['1', '2'].map(id => ({ id, actorId: 'a', timeSeconds: .1, type: 'brick-hit' as const, impactPoint: actor(0).transform }))
  audio.update(camera, 0, [], [])
  audio.update(camera, .1, [], hits)
  audio.update(camera, .3, [], hits)
  expect(play).toHaveBeenCalledOnce()
  expect(play.mock.calls[0][0]).toBe('crack')
})

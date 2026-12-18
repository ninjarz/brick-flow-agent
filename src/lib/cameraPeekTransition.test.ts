import { describe, expect, it } from 'vitest'
import { createCameraPeekTransition } from './cameraPeekTransition'

const actor = { x: 0, y: 0, z: 0, height: 5 }
describe('peek visual transition', () => {
  it('starts after idle, requests demand frames until settled and releases the last actor after the exit', () => {
    const next = createCameraPeekTransition()
    expect(next(90, true, actor, true)).toMatchObject({ mix: 0, settling: true })
    expect(next(90.075, true, actor, true).mix).toBeCloseTo(.5)
    expect(next(90.16, true, actor, true)).toMatchObject({ mix: 1, actorMix: 1, settling: false })
    expect(next(93, false, undefined, false)).toMatchObject({ actor, rim: true, settling: true })
    expect(next(93.09, false, undefined, false).mix).toBeCloseTo(.5)
    expect(next(93.19, false, undefined, false)).toMatchObject({ mix: 0, actor: undefined, settling: false })
  })
  it('reverses continuous fades, never sweeps between remote actors, and respects reduced motion', () => {
    const next = createCameraPeekTransition()
    next(0, true, actor, false)
    const mid = next(.07, true, actor, false)
    expect(next(.08, false, undefined, false).mix).toBe(mid.mix)
    expect(next(.09, true, { ...actor, x: 50 }, false).actorMix).toBe(0)
    expect(next(.09, true, actor, false, true)).toMatchObject({ actorMix: 1, mix: 1, settling: false })
    expect(next(.09, false, undefined, false, true)).toMatchObject({ actor: undefined, mix: 0, settling: false })
  })
})

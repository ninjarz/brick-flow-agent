import { describe, expect, it } from 'vitest'
import { createBattleAudioMixer, type BattleSound } from './worldBattleAudio'

describe('battle audio mix', () => {
  it('picks the nearest volley cue regardless of event order and leaves no backlog', () => {
    const cues = [
      { id: 'far-arrow', kind: 'arrow' as const, gain: .11 },
      { id: 'near-arrow', kind: 'arrow' as const, gain: .46 },
      { id: 'far-sword', kind: 'sword' as const, gain: .13 },
    ]
    for (const order of [cues, [...cues].reverse()]) {
      const mix = createBattleAudioMixer()
      expect(mix(0, order)?.selected?.id).toBe('near-arrow')
      expect(mix(.22, order)).toBeUndefined()
    }
  })

  it('lets a nearby impact cut through, but suppresses the following clutter and repeated blasts', () => {
    const mix = createBattleAudioMixer()
    expect(mix(0, [{ id: 'swing', kind: 'sword', gain: .38 }])?.selected?.kind).toBe('sword')
    expect(mix(.1, [
      { id: 'arrow', kind: 'arrow', gain: .4 },
      { id: 'near-blast', kind: 'explosion', gain: .38 },
    ])?.selected?.kind).toBe('explosion')
    expect(mix(.31, [{ id: 'shield', kind: 'shield', gain: .45 }])?.selected).toBeUndefined()
    expect(mix(.68, [{ id: 'blast-2', kind: 'explosion', gain: .4 }])?.selected).toBeUndefined()
    expect(mix(.9, [{ id: 'blast-3', kind: 'explosion', gain: .4 }])?.selected?.kind).toBe('explosion')
  })

  it('limits simultaneous releases and repeat loudness under a dense 118-unit stress case', () => {
    const mix = createBattleAudioMixer()
    const types: BattleSound[] = ['arrow', 'sword', 'shield']
    const played: NonNullable<NonNullable<ReturnType<typeof mix>>['selected']>[] = []
    for (let tick = 0; tick < 50; tick += 1) {
      const time = tick * .1
      const cues = Array.from({ length: 118 }, (_, index) => ({
        id: `${tick}:${index}`, kind: types[index % types.length], gain: .4,
      }))
      const batch = mix(time, cues)
      expect(batch?.density).toBe(1)
      if (batch?.selected) {
        played.push(batch.selected)
        expect(batch.selected.gain).toBeLessThan(.27)
      }
      expect(mix(time + .01, cues)).toBeUndefined()
    }
    expect(played.length).toBeGreaterThan(0)
    expect(played.length).toBeLessThanOrEqual(13)
    expect(mix(9, [{ id: 'quiet', kind: 'arrow', gain: .4 }])?.selected?.gain).toBeCloseTo(.304)
  })
})

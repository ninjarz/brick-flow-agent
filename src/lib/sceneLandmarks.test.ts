import { describe, expect, it } from 'vitest'
import { createOdysseyScenario } from '../data/worldScenarioOdyssey'
import { createJourneyWestScenario } from '../data/worldScenarioJourneyWest'
import { startWorldScenario } from './worldScenarioImport'
import { frameSceneLandmark, getSceneLandmarks } from './sceneLandmarks'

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
})
const makeFixture = () => ({ id: 'remapped', name: 'Palace', description: '', brickIds: ['roof'] })

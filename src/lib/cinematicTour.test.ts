import { describe, expect, it } from 'vitest'
import { buildCinematicTourStops } from './cinematicTour'

describe('cinematicTour', () => {
  it('builds a curated dawn -> noon -> dusk -> night itinerary for Long Road landmarks', () => {
    const landmarks = [
      { id: 's1', canonicalId: 'struct-xy-atlas-canal-bridge', name: '济民廊桥' },
      { id: 's2', canonicalId: 'struct-xy-lotus-court', name: '放生池与十字莲桥' },
      { id: 's3', canonicalId: 'struct-flaming-mountain-north', name: '火焰山口' },
      { id: 's4', canonicalId: 'struct-xy-atlas-lantern-bridge', name: '灯林石桥' },
    ]
    const stops = buildCinematicTourStops(landmarks)
    expect(stops).toHaveLength(4)
    expect(stops.map(s => s.timeOfDay)).toEqual(['dawn', 'noon', 'dusk', 'night'])
    expect(stops[0].captionZh.length).toBeGreaterThan(4)
  })

  it('samples generic multi-landmark scenes cleanly up to 8 stops', () => {
    const landmarks = Array.from({ length: 12 }, (_, i) => ({
      id: `loc-${i}`,
      canonicalId: `canon-${i}`,
      name: `Landmark ${i + 1}`,
    }))
    const stops = buildCinematicTourStops(landmarks)
    expect(stops).toHaveLength(8)
    expect(stops[0].timeOfDay).toBe('dawn')
    expect(stops[stops.length - 1].timeOfDay).toBe('night')
  })

  it('returns empty array when no landmarks are available', () => {
    expect(buildCinematicTourStops([])).toEqual([])
  })
})

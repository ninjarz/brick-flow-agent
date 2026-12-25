import { describe, expect, it } from 'vitest'
import { makeBrick } from './planUtils'
import { extractAmbientLifeAnchors } from './sceneAmbientLife'

describe('sceneAmbientLife', () => {
  it('extracts spaced chimney smoke, clustered pond fish, and sky bird flocks deterministically', () => {
    const bricks = [
      // Tall temple roof peak
      makeBrick('brick-2x4', 'dark-gray', 0, 12, 0),
      // Distant second roof peak
      makeBrick('brick-2x4', 'dark-gray', 36, 10, 18),
      // Clustered pond of blue water tiles
      makeBrick('plate-2x4', 'blue', 10, 0, 10),
      makeBrick('plate-2x4', 'blue', 12, 0, 10),
      makeBrick('plate-2x4', 'trans-blue', 10, 0, 12),
      makeBrick('plate-2x4', 'trans-blue', 12, 0, 12),
      makeBrick('plate-2x4', 'blue', 14, 0, 10),
      makeBrick('plate-2x4', 'blue', 14, 0, 12),
    ]
    const hearthLights = [{ x: -24, y: 5, z: -12, radius: 14, haloSize: 2.4, kind: 'hearth' as const }]

    const anchors = extractAmbientLifeAnchors(bricks, hearthLights, { x: 0, z: 0, span: 80 })
    expect(anchors.smoke.length).toBeGreaterThanOrEqual(2)
    expect(anchors.fish.length).toBeGreaterThanOrEqual(1)
    expect(anchors.birds.length).toBeGreaterThanOrEqual(12)

    // Fish stay near water height
    for (const f of anchors.fish) {
      expect(f.y).toBeLessThan(1.5)
      expect(f.radius).toBeGreaterThan(0.5)
    }
    // Birds stay gracefully high above rooftops
    for (const b of anchors.birds) {
      expect(b.altitude).toBeGreaterThanOrEqual(20)
    }
  })

  it('returns empty anchors for an empty scene', () => {
    const anchors = extractAmbientLifeAnchors([])
    expect(anchors.smoke).toHaveLength(0)
    expect(anchors.fish).toHaveLength(0)
    expect(anchors.birds).toHaveLength(0)
  })
})

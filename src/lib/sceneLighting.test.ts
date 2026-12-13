import { describe, expect, it } from 'vitest'
import { getHazeRange, getLightMode, nextSceneLightingLevel, projectSunShadow, softShadowStrength, sunDirection, usesSoftModelShadows } from './sceneLighting'
import { shadowBrickThreshold } from './scenePerformance'

describe('optional scene lighting', () => {
  it('cycles through standard and soft without introducing a new rendering tier', () => {
    expect(nextSceneLightingLevel('off')).toBe('standard')
    expect(nextSceneLightingLevel('standard')).toBe('soft')
    expect(nextSceneLightingLevel('soft')).toBe('off')
    expect(softShadowStrength).toBeGreaterThan(0)
    expect(softShadowStrength).toBeLessThan(1)
  })

  it('preserves the studio default and diagnostic colors and limits realtime shadows', () => {
    for (const count of [10, shadowBrickThreshold, 7000]) {
      expect(getLightMode(false, 'border', count)).toBe('studio')
      expect(getLightMode(true, 'xray', count)).toBe('studio')
      expect(getLightMode(true, 'voxel', count)).toBe('studio')
    }
    expect(getLightMode(true, 'border', shadowBrickThreshold - 1)).toBe('sun')
    expect(getLightMode(true, 'borderless', shadowBrickThreshold)).toBe('projected')
  })

  it('only uses neutral daylight for large, actor-free models in the lit editor', () => {
    for (const view of ['border', 'borderless']) {
      const mode = getLightMode(true, view, 6025)
      expect(usesSoftModelShadows(mode, false, 0)).toBe(true)
      expect(usesSoftModelShadows(mode, true, 0)).toBe(false)
      expect(usesSoftModelShadows(mode, false, 1)).toBe(false)
    }
    for (const mode of ['studio', 'sun'] as const) expect(usesSoftModelShadows(mode, false, 0)).toBe(false)
  })

  it('projects west-facing sunlight east and away from the front, even on translated blocks', () => {
    const box = { minX: -22, maxX: -19, minY: 0, maxY: 4, minZ: 26, maxZ: 31 }
    const points = projectSunShadow(box)
    expect(points[0]).toEqual([-22, 26])
    expect(points[3][0]).toBeGreaterThan(box.maxX)
    expect(points[4][1]).toBeLessThan(box.minZ)
    const lifted = projectSunShadow({ ...box, minY: 3, maxY: 7 })
    expect(lifted[0][0]).toBeCloseTo(box.minX - 3 * sunDirection.x / sunDirection.y)
    expect(lifted[0][1]).toBeCloseTo(box.minZ - 3 * sunDirection.z / sunDirection.y)
  })

  it('keeps the player and center of a zoomed-out world readable', () => {
    expect(getHazeRange(0, 200).near).toBeGreaterThan(0)
    for (const distance of [100, 500, 5000]) {
      const { near, far } = getHazeRange(distance, 100)
      expect(near).toBeLessThan(distance)
      expect(far).toBeGreaterThan(distance + 100)
    }
  })
})

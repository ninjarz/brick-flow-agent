import { describe, expect, it } from 'vitest'
import { fitBuildingShadow, getHazeRange, getLightingPlan, getLightMode, sceneAtmospherePresets, sceneLightingLevels, sceneTimeOfDays, projectSunShadow, sunDirection, usesSoftModelShadows } from './sceneLighting'
import { brickSnapPitchScale } from './soundEffects'
import { shadowBrickThreshold } from './scenePerformance'

describe('optional scene lighting', () => {
  it('offers independent lighting levels, paused in diagnostic views', () => {
    expect(sceneLightingLevels).toEqual(['off', 'standard', 'building'])
    for (const view of ['border', 'borderless']) {
      for (const count of [50, shadowBrickThreshold, 6025]) {
        const standard = getLightingPlan('standard', view, count, false, 0)
        const mapped = getLightingPlan('building', view, count, false, 0)
        expect(standard.lightMode).toBe(count < shadowBrickThreshold ? 'sun' : 'projected')
        expect(mapped).toEqual({ activeLightingLevel: 'building', lightMode: 'surface', softModelShadows: standard.softModelShadows })
        expect(getLightingPlan('building', view, count, true, 12).lightMode).toBe('surface')
      }
    }
    for (const view of ['xray', 'voxel']) expect(getLightingPlan('building', view, 6025, true, 1)).toEqual({
      activeLightingLevel: 'off', lightMode: 'studio', softModelShadows: false,
    })
  })

  it('fits a translated tower and its ground without framing the origin or the selected brick', () => {
    const tower = { minX: 498, maxX: 503, minY: 2, maxY: 110, minZ: -34, maxZ: -27 }
    const side = { minX: 460, maxX: 463, minY: 0, maxY: 5, minZ: -80, maxZ: -70 }
    const frame = fitBuildingShadow([tower, side, undefined], box => box)!
    expect(frame.centerX).toBe(481.5)
    expect(frame.centerY).toBe(55)
    expect(frame.extent).toBeLessThan(70)
    for (const x of [460, 503]) for (const y of [0, 110]) for (const z of [-80, -27]) {
      expect(Math.hypot(x - frame.centerX, y - frame.centerY, z - frame.centerZ)).toBeLessThan(frame.extent)
    }
    expect(fitBuildingShadow([], () => undefined)).toBeUndefined()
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

  it('only softens contact probes for large, actor-free models in the lit editor', () => {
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
    // Wide corridor maps (e.g. Long Road) keep foreground architecture crisp when zoomed in
    expect(getHazeRange(40, 900).near).toBeGreaterThanOrEqual(14)
  })

  it('provides four-season atmosphere presets with progressive lantern glow and pitch-scaled brick snaps', () => {
    expect(sceneTimeOfDays).toEqual(['dawn', 'noon', 'dusk', 'night'])
    expect(sceneAtmospherePresets.noon.sunDirection).toEqual(sunDirection)
    expect(sceneAtmospherePresets.noon.lanternGlow).toBe(0)
    expect(sceneAtmospherePresets.dawn.lanternGlow).toBeGreaterThan(0)
    expect(sceneAtmospherePresets.dusk.lanternGlow).toBeGreaterThan(sceneAtmospherePresets.dawn.lanternGlow)
    expect(sceneAtmospherePresets.night.lanternGlow).toBeGreaterThan(sceneAtmospherePresets.dusk.lanternGlow)
    expect(sceneAtmospherePresets.night.sunIntensity).toBeLessThan(sceneAtmospherePresets.noon.sunIntensity)

    // Smaller bricks snap at a higher pitch than larger plates
    expect(brickSnapPitchScale(1)).toBeGreaterThan(brickSnapPitchScale(8))
    expect(brickSnapPitchScale(8)).toBeGreaterThan(brickSnapPitchScale(48))
  })
})

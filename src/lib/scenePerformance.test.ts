import { describe, expect, it } from 'vitest'
import {
  getScenePerformanceSettings,
  getSimulationPlaybackFps,
  getWorldAnimationFps,
  recordBattleRenderWindow,
  shadowBrickThreshold,
  simplifiedBrickThreshold,
  shouldInstanceVoxelGroup,
  voxelInstanceThreshold,
} from './scenePerformance'

describe('scene performance policy', () => {
  it('keeps detail for small models', () => {
    expect(getScenePerformanceSettings(shadowBrickThreshold - 1, 'border')).toEqual({
      enableRealtimeShadows: true,
      maxDevicePixelRatio: 2,
      useSimplifiedView: false,
    })
  })

  it('reduces expensive effects for large models but preserves voxel diagnostics', () => {
    expect(getScenePerformanceSettings(simplifiedBrickThreshold, 'border').useSimplifiedView).toBe(true)
    expect(getScenePerformanceSettings(simplifiedBrickThreshold, 'xray').useSimplifiedView).toBe(true)
    expect(getScenePerformanceSettings(simplifiedBrickThreshold, 'voxel').useSimplifiedView).toBe(false)
  })

  it('retains high-DPI detail for large scenes instead of blurring the canvas', () => {
    expect(getScenePerformanceSettings(6025, 'border').maxDevicePixelRatio).toBe(2)
  })

  it('caps React-driven simulation playback based on model size', () => {
    expect(getSimulationPlaybackFps(100)).toBe(30)
    expect(getSimulationPlaybackFps(shadowBrickThreshold)).toBe(20)
    expect(getSimulationPlaybackFps(simplifiedBrickThreshold)).toBe(12)
  })

  it('keeps small NPC scenes fluid and scales animation cadence for heavy worlds', () => {
    expect(getWorldAnimationFps(100, 4)).toBe(60)
    expect(getWorldAnimationFps(shadowBrickThreshold, 4)).toBe(30)
    expect(getWorldAnimationFps(100, 32)).toBe(30)
    expect(getWorldAnimationFps(simplifiedBrickThreshold, 4)).toBe(20)
    expect(getWorldAnimationFps(100, 80)).toBe(20)
    expect(getWorldAnimationFps(100, 0)).toBe(0)
  })

  it('requires sustained pressure before lowering resolution and recovers more slowly', () => {
    let state = { tier: 0, slowWindows: 0, fastWindows: 0 }
    state = recordBattleRenderWindow(state, 32)
    expect(state.tier).toBe(0)
    state = recordBattleRenderWindow(state, 16)
    expect(state.slowWindows).toBe(0)
    for (let window = 0; window < 4; window += 1) state = recordBattleRenderWindow(state, 32)
    expect(state.tier).toBe(2)
    for (let window = 0; window < 4; window += 1) state = recordBattleRenderWindow(state, 16)
    expect(state.tier).toBe(2)
    expect(recordBattleRenderWindow(state, 16).tier).toBe(1)
  })

  it('instances repeated voxel materials only when batching saves draw calls', () => {
    expect(shouldInstanceVoxelGroup(voxelInstanceThreshold - 1)).toBe(false)
    expect(shouldInstanceVoxelGroup(voxelInstanceThreshold)).toBe(true)
  })
})

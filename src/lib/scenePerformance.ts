export const crowdedBattleEntityThreshold = 80
export const shadowBrickThreshold = 800
export const simplifiedBrickThreshold = 2500
export const voxelInstanceThreshold = 8

export const shouldInstanceVoxelGroup = (instanceCount: number) =>
  instanceCount >= voxelInstanceThreshold

export const getSimulationPlaybackFps = (brickCount: number) => {
  if (brickCount >= simplifiedBrickThreshold) return 12
  if (brickCount >= shadowBrickThreshold) return 20
  return 30
}

export const getWorldAnimationFps = (brickCount: number, entityCount: number) => {
  if (entityCount <= 0) return 0
  if (brickCount >= simplifiedBrickThreshold || entityCount >= crowdedBattleEntityThreshold) return 20
  if (brickCount >= shadowBrickThreshold || entityCount >= 32) return 30
  return 60
}

export const getScenePerformanceSettings = (
  brickCount: number,
  viewMode: 'border' | 'borderless' | 'xray' | 'voxel',
) => ({
  enableRealtimeShadows: brickCount < shadowBrickThreshold,
  useSimplifiedView: viewMode !== 'voxel' && brickCount >= simplifiedBrickThreshold,
  maxDevicePixelRatio: 2,
})

export const battleRenderScales = [1, 0.88, 0.75] as const

export type BattleRenderPressure = { tier: number; slowWindows: number; fastWindows: number }

export const battleLongFrameMs = 42

export const recordBattleRenderWindow = (state: BattleRenderPressure, averageFrameMs: number, longFrameShare = 0): BattleRenderPressure => {
  // A busy renderer can alternate smooth frames and visible stalls while its
  // average still looks acceptable. Ignore isolated stalls in either direction.
  const underPressure = averageFrameMs >= 27 || longFrameShare >= .08
  const slowWindows = underPressure ? state.slowWindows + 1 : 0
  const fastWindows = averageFrameMs <= 20 && longFrameShare < .04 ? state.fastWindows + 1 : 0
  if (slowWindows >= 2 && state.tier < battleRenderScales.length - 1) {
    return { tier: state.tier + 1, slowWindows: 0, fastWindows: 0 }
  }
  if (fastWindows >= 5 && state.tier > 0) {
    return { tier: state.tier - 1, slowWindows: 0, fastWindows: 0 }
  }
  return { ...state, slowWindows, fastWindows }
}

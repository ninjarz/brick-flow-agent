import { useEffect, useState } from 'react'
import { battleLongFrameMs, battleRenderScales, recordBattleRenderWindow } from '../lib/scenePerformance'

export const useBattleRenderScale = (enabled: boolean) => {
  const [tier, setTier] = useState(0)

  useEffect(() => {
    if (!enabled) return
    let state = { tier: 0, slowWindows: 0, fastWindows: 0 }
    let previous: number | undefined
    let windowDuration = 0
    let frames = 0
    let longFrames = 0
    let frameId = 0
    const resetSample = () => {
      previous = undefined
      windowDuration = 0
      frames = 0
      longFrames = 0
      state = { ...state, slowWindows: 0, fastWindows: 0 }
    }
    const sample = (now: number) => {
      if (previous !== undefined && !document.hidden) {
        // A debugger, tab switch, or one-time asset upload should not degrade the scene.
        const duration = now - previous
        if (duration > 250) resetSample()
        else {
          windowDuration += duration
          frames += 1
          if (duration >= battleLongFrameMs) longFrames += 1
          if (windowDuration >= 850) {
            const next = recordBattleRenderWindow(state, windowDuration / frames, longFrames / frames)
            if (next.tier !== state.tier) setTier(next.tier)
            state = next
            windowDuration = 0
            frames = 0
            longFrames = 0
          }
        }
      }
      previous = now
      frameId = requestAnimationFrame(sample)
    }
    document.addEventListener('visibilitychange', resetSample)
    frameId = requestAnimationFrame(sample)
    return () => {
      cancelAnimationFrame(frameId)
      document.removeEventListener('visibilitychange', resetSample)
      setTier(0)
    }
  }, [enabled])

  return enabled ? battleRenderScales[tier] : 1
}

// Count completed main-view renders, not browser rAF ticks or geometry
// uploads. A demand-rendered view can sleep; never invalidate it to sample.
export const createSceneFrameMeter = () => {
  let frames = 0
  let calls = 0
  let triangles = 0
  let start = 0
  let hasFrame = false
  let previousDraw: number | undefined
  const intervals: number[] = []
  return {
    record(drawCalls: number, triangleCount: number, now?: number) {
      if (now !== undefined && Number.isFinite(now)) {
        if (previousDraw !== undefined && now > previousDraw) intervals.push(now - previousDraw)
        previousDraw = now
      }
      frames++
      calls = drawCalls
      triangles = triangleCount
      hasFrame = true
    },
    sample(now: number) {
      // Use the whole elapsed window, including skipped draws and slow frames.
      // Two rapid frames followed by a long stall must not report 60 FPS.
      const interval = frames && now > start ? (now - start) / frames : undefined
      intervals.sort((a, b) => a - b)
      const p95 = intervals[Math.ceil(intervals.length * 0.95) - 1]
      const max = intervals[intervals.length - 1]
      const snapshot = {
        idle: hasFrame && frames === 0,
        fps: interval ? 1000 / interval : undefined,
        interval,
        ...(p95 !== undefined && { p95, max }),
        calls: hasFrame ? calls : undefined,
        triangles: hasFrame ? triangles : undefined,
      }
      if (frames === 0) previousDraw = undefined
      intervals.length = 0
      frames = 0
      start = now
      return snapshot
    },
    reset(now: number) {
      start = now
      frames = 0
      hasFrame = false
      previousDraw = undefined
      intervals.length = 0
    },
  }
}

export type SceneFrameMeter = ReturnType<typeof createSceneFrameMeter>

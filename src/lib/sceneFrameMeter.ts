// Count completed main-view renders, not browser rAF ticks or geometry
// uploads. A demand-rendered view can sleep; never invalidate it to sample.
export const createSceneFrameMeter = () => {
  let frames = 0
  let calls = 0
  let triangles = 0
  let start = 0
  let hasFrame = false
  return {
    record(drawCalls: number, triangleCount: number) {
      frames++
      calls = drawCalls
      triangles = triangleCount
      hasFrame = true
    },
    sample(now: number) {
      // Use the whole elapsed window, including skipped draws and slow frames.
      // Two rapid frames followed by a long stall must not report 60 FPS.
      const interval = frames && now > start ? (now - start) / frames : undefined
      const snapshot = {
        idle: hasFrame && frames === 0,
        fps: interval ? 1000 / interval : undefined,
        interval,
        calls: hasFrame ? calls : undefined,
        triangles: hasFrame ? triangles : undefined,
      }
      frames = 0
      start = now
      return snapshot
    },
    reset(now: number) {
      start = now
      frames = 0
      hasFrame = false
    },
  }
}

export type SceneFrameMeter = ReturnType<typeof createSceneFrameMeter>

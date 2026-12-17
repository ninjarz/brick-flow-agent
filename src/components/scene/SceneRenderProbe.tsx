import { addAfterEffect, useFrame, useThree } from '@react-three/fiber'
import { useLayoutEffect, useRef } from 'react'
import type { SceneFrameMeter } from '../../lib/sceneFrameMeter'

export const SceneRenderProbe = ({ meter }: { meter: SceneFrameMeter }) => {
  const gl = useThree(state => state.gl)
  const drawing = useRef(false)
  // The after-effect runs globally, including for manual previews and other
  // canvases. Read counters only after this particular canvas has rendered.
  useFrame(() => { drawing.current = true })
  useLayoutEffect(() => {
    meter.reset(performance.now())
    const unsubscribe = addAfterEffect(() => {
      if (!drawing.current) return
      drawing.current = false
      if (document.hidden) return
      const { calls, triangles } = gl.info.render
      meter.record(calls, triangles, performance.now())
    })
    return () => {
      unsubscribe()
      meter.reset(performance.now())
    }
  }, [gl, meter])
  return null
}

import { useCallback, useLayoutEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Vector3, type Box3, type Camera } from 'three'
import { cameraPeekUniforms, updateCameraPeekExemptBounds, updateCameraPeekSphere, type CameraPeekActor } from '../../lib/cameraPeekShader'
import { createStoryCastSampler, type StoryPeekProps } from '../../lib/storyCameraPeek'

export const CameraPeekUpdater = ({ enabled, exemptBounds, actor, drawRim, storyActors, storyOcclusionTest }: StoryPeekProps & {
  enabled: boolean; exemptBounds?: Box3; actor?: CameraPeekActor; drawRim: boolean
}) => {
  const { camera, clock, invalidate } = useThree()
  const forward = useMemo(() => new Vector3(), [])
  const sampleStoryPeek = useMemo(createStoryCastSampler, [])

  const update = useCallback((activeCamera: Camera) => {
    activeCamera.getWorldDirection(forward)
    updateCameraPeekSphere(activeCamera.position, forward, enabled, cameraPeekUniforms, activeCamera.matrixWorld,
      actor, drawRim)
    if (sampleStoryPeek(clock.elapsedTime, activeCamera, forward, enabled ? storyActors : undefined,
      storyOcclusionTest, drawRim)) invalidate()
  }, [forward, sampleStoryPeek, clock, enabled, actor, storyActors, storyOcclusionTest, drawRim, invalidate])

  useLayoutEffect(() => {
    camera.updateMatrixWorld()
    update(camera)
    updateCameraPeekExemptBounds(exemptBounds)
    invalidate()
  }, [camera, update, exemptBounds, invalidate])

  useLayoutEffect(() => () => {
    cameraPeekUniforms.uPeekEnabled.value = 0
    cameraPeekUniforms.uPeekHasExempt.value = 0
    cameraPeekUniforms.uPeekActor.value.x = 0
    cameraPeekUniforms.uPeekExtraCount.value = 0
    cameraPeekUniforms.uPeekDrawRim.value = 0
  }, [])

  useFrame(({ camera: activeCamera }) => {
    if (!enabled) {
      cameraPeekUniforms.uPeekEnabled.value = 0
      return
    }
    update(activeCamera)
  })

  return null
}

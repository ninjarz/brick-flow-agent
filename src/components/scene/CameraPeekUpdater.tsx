import { useCallback, useLayoutEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Vector3, type Box3, type Camera } from 'three'
import { cameraPeekUniforms, updateCameraPeekExemptBounds, updateCameraPeekSphere, type CameraPeekActor } from '../../lib/cameraPeekShader'
import { createStoryCastSampler, type StoryPeekProps } from '../../lib/storyCameraPeek'

import { createCameraPeekTransition } from '../../lib/cameraPeekTransition'

export const CameraPeekUpdater = ({ enabled, exemptBounds, actor, drawRim, storyActors, storyOcclusionTest }: StoryPeekProps & {
  enabled: boolean; exemptBounds?: Box3; actor?: CameraPeekActor; drawRim: boolean
}) => {
  const { camera, clock, invalidate } = useThree()
  const forward = useMemo(() => new Vector3(), [])
  const sampleStoryPeek = useMemo(createStoryCastSampler, [])

  const transition = useMemo(createCameraPeekTransition, [])
  const reduced = useMemo(() => typeof window !== 'undefined' ? window.matchMedia?.('(prefers-reduced-motion: reduce)') : undefined, [])
  const update = useCallback((activeCamera: Camera) => {
    const frame = transition(clock.elapsedTime, enabled, actor, drawRim, reduced?.matches)
    cameraPeekUniforms.uPeekVisualMix.value = frame.mix
    if (!frame.mix && !frame.settling) {
      cameraPeekUniforms.uPeekEnabled.value = 0
      cameraPeekUniforms.uPeekActor.value.x = 0
      cameraPeekUniforms.uPeekExtraCount.value = 0
      return
    }
    activeCamera.getWorldDirection(forward)
    updateCameraPeekSphere(activeCamera.position, forward, frame.mix > 0, cameraPeekUniforms, activeCamera.matrixWorld,
      frame.actor, frame.rim)
    cameraPeekUniforms.uPeekActorMix.value = frame.actor ? frame.actorMix : 1
    if (sampleStoryPeek(clock.elapsedTime, activeCamera, forward, frame.mix > 0 ? storyActors : undefined,
      storyOcclusionTest, drawRim) || frame.settling) invalidate()
  }, [transition, reduced, forward, sampleStoryPeek, clock, enabled, actor, storyActors, storyOcclusionTest, drawRim, invalidate])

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
    update(activeCamera)
  })

  return null
}

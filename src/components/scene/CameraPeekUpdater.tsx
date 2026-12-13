import { useLayoutEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Vector3, type Box3 } from 'three'
import { cameraPeekUniforms, updateCameraPeekExemptBounds, updateCameraPeekSphere, type CameraPeekActor } from '../../lib/cameraPeekShader'

export const CameraPeekUpdater = ({ enabled, exemptBounds, actor, drawRim }: {
  enabled: boolean; exemptBounds?: Box3; actor?: CameraPeekActor; drawRim: boolean
}) => {
  const { camera, invalidate } = useThree()
  const forward = useMemo(() => new Vector3(), [])

  useLayoutEffect(() => {
    camera.updateMatrixWorld()
    camera.getWorldDirection(forward)
    updateCameraPeekSphere(camera.position, forward, enabled, cameraPeekUniforms, camera.matrixWorld, actor, drawRim)
    updateCameraPeekExemptBounds(exemptBounds)
    invalidate()
  }, [camera, enabled, exemptBounds, forward, invalidate, actor, drawRim])

  useLayoutEffect(() => () => {
    cameraPeekUniforms.uPeekEnabled.value = 0
    cameraPeekUniforms.uPeekHasExempt.value = 0
    cameraPeekUniforms.uPeekActor.value.x = 0
    cameraPeekUniforms.uPeekDrawRim.value = 0
  }, [])

  useFrame(({ camera: activeCamera }) => {
    if (!enabled) {
      cameraPeekUniforms.uPeekEnabled.value = 0
      return
    }
    activeCamera.getWorldDirection(forward)
    updateCameraPeekSphere(activeCamera.position, forward, true, cameraPeekUniforms, activeCamera.matrixWorld, actor, drawRim)
  })

  return null
}

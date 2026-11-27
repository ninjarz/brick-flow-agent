import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Vector3, type Box3 } from 'three'
import { cameraPeekUniforms, updateCameraPeekExemptBounds, updateCameraPeekSphere } from '../../lib/cameraPeekShader'

export const CameraPeekUpdater = ({ enabled, exemptBounds }: { enabled: boolean; exemptBounds?: Box3 }) => {
  const { camera, invalidate } = useThree()
  const forward = useMemo(() => new Vector3(), [])

  useEffect(() => {
    camera.updateMatrixWorld()
    camera.getWorldDirection(forward)
    updateCameraPeekSphere(camera.position, forward, enabled, cameraPeekUniforms, camera.matrixWorld)
    updateCameraPeekExemptBounds(exemptBounds)
    invalidate()
  }, [camera, enabled, exemptBounds, forward, invalidate])

  useEffect(() => () => {
    cameraPeekUniforms.uPeekEnabled.value = 0
    cameraPeekUniforms.uPeekHasExempt.value = 0
  }, [])

  useFrame(({ camera: activeCamera }) => {
    if (!enabled) {
      cameraPeekUniforms.uPeekEnabled.value = 0
      return
    }
    activeCamera.getWorldDirection(forward)
    updateCameraPeekSphere(activeCamera.position, forward, true, cameraPeekUniforms, activeCamera.matrixWorld)
  })

  return null
}

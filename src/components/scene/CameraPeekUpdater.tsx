import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Vector3 } from 'three'
import { cameraPeekUniforms, updateCameraPeekSphere } from '../../lib/cameraPeekShader'

export const CameraPeekUpdater = ({ enabled }: { enabled: boolean }) => {
  const { camera, invalidate } = useThree()
  const forward = useMemo(() => new Vector3(), [])

  useEffect(() => {
    camera.updateMatrixWorld()
    camera.getWorldDirection(forward)
    updateCameraPeekSphere(camera.position, forward, enabled, cameraPeekUniforms, camera.matrixWorld)
    invalidate()
  }, [camera, enabled, forward, invalidate])

  useEffect(() => () => {
    cameraPeekUniforms.uPeekEnabled.value = 0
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

import { useEffect } from 'react'
import { useThree } from '@react-three/fiber'
import { Color, DirectionalLight, Light, Scene, SpotLight, Vector2, Vector4, WebGLRenderTarget, type Mesh, type Object3D } from 'three'
import { LineMaterial, LineSegments2 } from 'three-stdlib'
import type { SceneUploadRequest } from './sceneUploadRequest'
import { cloneProbeLight, renderUploadProbe } from './preparedSceneProbe'
import { yieldToBrowser } from '../../lib/yieldToBrowser'

/** Upload to the owning renderer in short slices while its current scene stays visible. */
export const PreparedSceneUpload = ({ request }: { request?: SceneUploadRequest }) => {
  const { gl, scene, camera } = useThree()
  useEffect(() => {
    if (!request) return
    let stopped = false
    const canceled = () => stopped || request.canceled()
    const upload = async () => {
      if (canceled()) { request.complete(); return }
      const target = new WebGLRenderTarget(1, 1)
      const staging = new Scene()
      staging.environment = scene.environment
      staging.fog = scene.fog
      scene.traverse(object => {
        if (!(object instanceof Light)) return
        const light = cloneProbeLight(object)
        light.matrixAutoUpdate = false
        light.matrix.copy(object.matrixWorld)
        staging.add(light)
        if ((light instanceof DirectionalLight || light instanceof SpotLight)
          && (object instanceof DirectionalLight || object instanceof SpotLight)) {
          light.target.matrixAutoUpdate = false
          light.target.matrix.copy(object.target.matrixWorld)
          staging.add(light.target)
        }
      })
      const { resources } = request
      function* objects(): Generator<{ object: Object3D; probe: Mesh; dispose?: () => void }> {
        for (const object of resources.bodies.values()) yield { object, probe: object }
        for (const object of resources.prints.values()) yield { object, probe: object }
        // Let the same LOD gate stage only cells near the current view.
        const viewport = gl.getSize(new Vector2())
        for (const cell of resources.cells.values()) {
          cell.setResidencyViewport(viewport.x, viewport.y)
          if (!cell.needsInk(camera)) continue
          cell.enableIndexedInk(gl.capabilities)
          // Materialise the child before the draw so the temporary limit
          // also covers ink, without removing it from its owning LOD.
          cell.update(camera)
          if (cell.line) yield { object: cell, probe: cell.line }
        }
        for (const batch of resources.scene?.lineBatches ?? []) {
          const geometry = resources.lines.get(batch.points)
          if (!geometry) continue
          const material = new LineMaterial({ color: new Color(batch.color).getHex(), linewidth: 1 })
          const object = new LineSegments2(geometry, material)
          if (batch.transform) { object.matrix.copy(batch.transform); object.matrixAutoUpdate = false }
          yield { object, probe: object, dispose: () => material.dispose() }
        }
      }
      const total = resources.bodies.size + resources.prints.size + resources.lines.size + resources.cells.size
      let completed = 0
      let sliceStart = performance.now()
      try {
        const stagingObjects = objects()
        // Check before asking the generator for another object: advancing it
        // can allocate and pack an entire resident ink cell.
        while (!canceled()) {
          const next = stagingObjects.next()
          if (next.done) break
          const item = next.value
          const previousTarget = gl.getRenderTarget()
          const cubeFace = gl.getActiveCubeFace()
          const mipmapLevel = gl.getActiveMipmapLevel()
          const viewport = gl.getViewport(new Vector4())
          const scissor = gl.getScissor(new Vector4())
          const scissorTest = gl.getScissorTest()
          const culled = item.object.frustumCulled
          try {
            item.object.frustumCulled = false
            staging.add(item.object)
            gl.setRenderTarget(target)
            gl.setScissorTest(false)
            renderUploadProbe(item.probe, () => gl.render(staging, camera))
          } finally {
            staging.remove(item.object)
            item.object.frustumCulled = culled
            gl.setRenderTarget(previousTarget, cubeFace, mipmapLevel)
            gl.setViewport(viewport)
            gl.setScissor(scissor)
            gl.setScissorTest(scissorTest)
            item.dispose?.()
          }
          request.progress(++completed / Math.max(1, total))
          if (performance.now() - sliceStart >= 8) { await yieldToBrowser(); sliceStart = performance.now() }
        }
      } catch { /* A restored renderer can upload these resources through its regular draw path. */ }
      finally {
        target.dispose()
        for (const object of staging.children) if (object instanceof Light) object.dispose()
        staging.clear()
        request.complete()
      }
    }
    void upload()
    return () => { stopped = true }
  }, [request, gl, scene, camera])
  return null
}

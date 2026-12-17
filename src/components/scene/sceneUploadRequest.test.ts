import { expect, it, vi } from 'vitest'
import { BoxGeometry, Matrix4 } from 'three'
import { createSceneUploadRequest } from './sceneUploadRequest'
import { prepareLDrawResources, releasePreparedLDrawResources } from '../../lib/prepareLDrawResources'
import { makeBrick } from '../../lib/planUtils'

it('settles a superseded upload and disposes unclaimed storage even if the Canvas effect never ran', async () => {
  const geometry = new BoxGeometry()
  const brick = makeBrick('brick-1x1', 'red', 0, 0, 0)
  const batch = {
    key: 'body', geometry, instances: [{ brick, matrix: new Matrix4(), color: '#ff0000' }], print: false, doubleSide: false,
  }
  const scene = { meshBatches: [batch], printBatches: [], printSources: [], individualBricks: [], lineBatches: [] }
  const staged = (await prepareLDrawResources(scene, () => false))!
  const meshDispose = vi.spyOn(staged.bodies.get(batch)!, 'dispose')
  const mouldDispose = vi.spyOn(geometry, 'dispose')
  const report = vi.fn()
  const upload = createSceneUploadRequest(staged, report)
  const clear = upload.finished.then(() => releasePreparedLDrawResources(staged))
  expect(upload.request.canceled()).toBe(false)
  upload.request.progress(.5)
  upload.cancel()
  await clear
  upload.request.progress(1)
  upload.request.complete() // a late Canvas effect is harmless
  expect(report.mock.calls).toEqual([[.5]])
  expect(upload.request.canceled()).toBe(true)
  expect(meshDispose).toHaveBeenCalledOnce()
  expect(mouldDispose).not.toHaveBeenCalled()
  expect(staged.bodies.size).toBe(0)
  expect(staged.scene).toBeUndefined()
  geometry.dispose()
})

import type { PreparedLDrawResources } from '../../lib/prepareLDrawResources'

export type SceneUploadRequest = {
  resources: PreparedLDrawResources
  canceled: () => boolean
  progress: (fraction: number) => void
  complete: () => void
}

/** Canvas has its own React root. Cancellation must settle preparation even
 * if React drops the upload request before the Canvas effect ever runs. */
export function createSceneUploadRequest(resources: PreparedLDrawResources, report: (fraction: number) => void) {
  let canceled = false
  let complete!: () => void
  const finished = new Promise<void>(resolve => { complete = resolve })
  const request: SceneUploadRequest = {
    resources,
    canceled: () => canceled,
    progress: fraction => { if (!canceled) report(fraction) },
    complete,
  }
  return {
    request, finished,
    cancel() { canceled = true; complete() },
  }
}

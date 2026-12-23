import type { BuildManual, ManualLocale } from './manualSerializer'
import { prepareBuildManual } from './prepareBuildManual'
import { upgradeLegacyHogwartsConstruction } from './legacyConstructionMigration'
import { loadPrecomputedStructuralCells } from './ldrawStructuralCache'
import { getBrickStructuralCells, getStructuralCacheVersion } from './structuralGrid'
import type { HorizontalDropPoint } from './brickGroupPlacement'
import { brickById } from '../data/basicBricks'
import { loadLDrawGeneratedVisual } from './ldrawGeneratedVisualLoader'
import { getLoadedLDrawLocalBounds } from './ldrawBounds'
import type { EditorAnalysisRequest } from './editorAnalysisProtocol'
import { analyzeBuildStability, type StabilityAnalysis } from './stabilityAnalysis'
import { createBuildGraph, getConnectedBrickComponents, validateBuildPlan, type BuildPlanIssue } from './planUtils'
import { preparePlanGeometry } from './planGeometry'
import { prepareStructuralGeometry } from './prepareStructuralGeometry'
import { isVoxelPlantSupported } from './voxelBlockState'
import { finalizeGeneratedPlan } from './generatedPlanValidation'
import type { BrickDefinition, BuildPlan, PlacedBrick } from '../types/bricks'
import type { EditorAnalysisResponse, EditorAnalysisResult } from './editorAnalysisProtocol'

export const backgroundAnalysisThreshold = 800
const manualCache = new WeakMap<BuildPlan, Map<ManualLocale, Promise<BuildManual>>>()
const manualSourcePlans = new WeakMap<BuildManual, BuildPlan>()

export const getPreparedManualPlan = (manual: BuildManual, original: BuildPlan) => manualSourcePlans.get(manual) ?? original
const supportCache = new WeakMap<PlacedBrick[], Promise<Map<string, boolean>>>()
const validationCache = new WeakMap<BuildPlan, Promise<BuildPlanIssue[]>>()
const stabilityCache = new WeakMap<PlacedBrick[], Promise<StabilityAnalysis>>()
const geometryInputs = new WeakMap<PlacedBrick[], Promise<EditorAnalysisRequest['geometry']>>()
const revisions = new WeakMap<PlacedBrick[], number>()
let nextRevision = 0
let nextRequest = 0
type AnalysisChannel = {
  retireWhenIdle?: boolean
  worker?: Worker
  sentRevisions: Map<number, number | undefined>
  pending: Map<number, { revision: number; resolve: (result: EditorAnalysisResult) => void; reject: (error: Error) => void }>
}
const backgroundChannel: AnalysisChannel = { sentRevisions: new Map(), pending: new Map() }
const interactionChannel: AnalysisChannel = { sentRevisions: new Map(), pending: new Map() }

const fail = (channel: AnalysisChannel) => {
  channel.worker?.terminate()
  channel.worker = undefined
  channel.sentRevisions.clear()
  for (const request of channel.pending.values()) request.reject(new Error('EDITOR_ANALYSIS_WORKER_FAILED'))
  channel.pending.clear()
}

/** Empty/small workspaces release large worker caches after authorized jobs finish. */
export const setEditorAnalysisActive = (active: boolean) => {
  for (const channel of [backgroundChannel, interactionChannel]) {
    channel.retireWhenIdle = !active
    if (!active && channel.pending.size === 0) fail(channel)
  }
}

export const getAnalysisGeometry = (bricks: PlacedBrick[]) => {
  const cached = geometryInputs.get(bricks)
  if (cached) return cached
  const definitions = [...new Set(bricks.map(brick => brick.brickId))]
    .map(id => brickById.get(id)).filter((definition): definition is BrickDefinition => definition?.pack === 'lego')
  const loading = (async () => {
    const cells = await Promise.all(definitions.map(loadPrecomputedStructuralCells))
    const missing = definitions.filter((_, index) => !cells[index])
    if (missing.length) await loadLDrawGeneratedVisual(missing.map(definition => definition.partNumber))
    return definitions.map((definition, index) => {
      const cached = cells[index]
      return {
        brickId: definition.id,
        partNumber: definition.partNumber,
        bounds: getLoadedLDrawLocalBounds(definition.partNumber),
        // New or changed moulds retain the original exact sampler. Known
        // moulds use the compact cache independently in each thread.
        cells: cached ? undefined : getBrickStructuralCells(definition),
      }
    })
  })()
  geometryInputs.set(bricks, loading)
  void loading.catch(() => geometryInputs.delete(bricks))
  return loading
}

type DropInput = Omit<NonNullable<EditorAnalysisRequest['drop']>, 'source'> & { source: PlacedBrick[] }
const request = async (bricks: PlacedBrick[], plan?: BuildPlan, stability = false, drop?: DropInput, transform?: EditorAnalysisRequest['transform'], manualLocale?: ManualLocale, generation?: { channel: AnalysisChannel; signal: AbortSignal }): Promise<EditorAnalysisResult> => {
  const geometry = await getAnalysisGeometry(bricks)
  generation?.signal.throwIfAborted()
  const channel = generation?.channel ?? (transform || drop ? interactionChannel : backgroundChannel)
  const { sentRevisions, pending } = channel
  if (!channel.worker) {
    channel.worker = new Worker(new URL('../workers/editorAnalysisWorker.ts', import.meta.url), { type: 'module' })
    channel.worker.onmessage = ({ data }: MessageEvent<EditorAnalysisResponse>) => {
      const job = pending.get(data.requestId)
      if (!job) return
      pending.delete(data.requestId)
      if (data.type === 'result') job.resolve(data.result)
      else { channel.sentRevisions.delete(job.revision); job.reject(new Error(data.message)) }
      if (channel.retireWhenIdle && channel.pending.size === 0) fail(channel)
    }
    channel.worker.onerror = () => fail(channel)
    channel.worker.onmessageerror = () => fail(channel)
  }
  let revision = revisions.get(bricks)
  if (revision === undefined) {
    revision = ++nextRevision
    revisions.set(bricks, revision)
  }
  const requestId = ++nextRequest
  return new Promise((resolve, reject) => {
    pending.set(requestId, { revision, resolve, reject })
    try {
      // The canonical snapshot already carries the pieces; do not clone them
      // twice when validation also needs the plan metadata.
      const initialized = sentRevisions.has(revision)
      const dropMessage = drop && initialized && sentRevisions.get(revision) === drop.version
        ? { version: drop.version, anchorId: drop.anchorId, point: drop.point }
        : drop
      channel.worker!.postMessage({ requestId, revision, bricks: initialized ? [] : bricks, plan: plan ? { ...plan, bricks: [] } : undefined, stability, manualLocale, geometry: initialized ? [] : geometry, drop: dropMessage, transform, finalizeGeneration: Boolean(generation) })
      if (!initialized) {
        if (sentRevisions.size >= 2) sentRevisions.delete(sentRevisions.keys().next().value!)
        sentRevisions.set(revision, drop?.version)
      } else if (drop) {
        sentRevisions.set(revision, drop.version)
      }
    } catch (error) {
      pending.delete(requestId)
      reject(error)
    }
  })
}

export const getEditorGenerationValidation = async (plan: BuildPlan, signal: AbortSignal) => {
  signal.throwIfAborted()
  if (plan.bricks.length < backgroundAnalysisThreshold || typeof Worker === 'undefined') return finalizeGeneratedPlan(plan)

  // Cancellation can terminate this job without interrupting the editor's
  // support, preview and placement workers.
  const channel: AnalysisChannel = { sentRevisions: new Map(), pending: new Map() }
  let onAbort: () => void = () => undefined
  try {
    const aborted = new Promise<never>((_, reject) => {
      onAbort = () => reject(signal.reason)
      signal.addEventListener('abort', onAbort, { once: true })
    })
    const result = await Promise.race([request(plan.bricks, plan, false, undefined, undefined, undefined, { channel, signal }), aborted])
    if (!result.finalizedGeneration) throw new Error('EDITOR_ANALYSIS_GENERATION_RESULT_MISSING')
    const finalized = result.finalizedGeneration
    return finalized.repairedLocally ? finalized : { ...finalized, plan }
  } finally {
    signal.removeEventListener('abort', onAbort)
    fail(channel)
  }
}

const connectedSelectionCache = new WeakMap<PlacedBrick[], Map<string, string[]>>()

export const getEditorConnectedSelection = (bricks: PlacedBrick[], id: string): string[] | Promise<string[]> => {
  const calculate = () => getConnectedBrickComponents(bricks)
    .find(component => component.some(brick => brick.id === id))
    ?.map(brick => brick.id) ?? [id]
  if (bricks.length < backgroundAnalysisThreshold || typeof Worker === 'undefined') {
    return calculate()
  }

  const index = connectedSelectionCache.get(bricks)
  if (index) return index.get(id) ?? [id]
  return getEditorSupport(bricks).then(() => connectedSelectionCache.get(bricks)?.get(id) ?? [id], calculate)
}

export const getEditorSupport = (bricks: PlacedBrick[]) => {
  const cached = supportCache.get(bricks)
  if (cached) return cached
  const result = bricks.length >= backgroundAnalysisThreshold && typeof Worker !== 'undefined'
    ? request(bricks).then(result => {
      const index = new Map<string, string[]>()
      for (const component of result.connectedComponents ?? []) {
        for (const id of component) index.set(id, component)
      }
      connectedSelectionCache.set(bricks, index)
      return result.supported
    })
    : Promise.resolve().then(() => {
      const graph = createBuildGraph(bricks)
      return new Map(bricks.map(brick => [brick.id, graph.groundedIds.has(brick.id) && isVoxelPlantSupported(brick, bricks)]))
    })
  supportCache.set(bricks, result)
  void result.catch(() => supportCache.delete(bricks))
  return result
}

export const getEditorValidation = (plan: BuildPlan) => {
  const cached = validationCache.get(plan)
  if (cached) return cached
  const result = plan.bricks.length >= backgroundAnalysisThreshold && typeof Worker !== 'undefined'
    ? request(plan.bricks, plan).then(result => result.issues!)
    : preparePlanGeometry(plan).then(() => validateBuildPlan(plan))
  validationCache.set(plan, result)
  void result.catch(() => validationCache.delete(plan))
  return result
}

export const getEditorStability = (bricks: PlacedBrick[]) => {
  const cached = stabilityCache.get(bricks)
  if (cached) return cached
  const result = bricks.length >= backgroundAnalysisThreshold && typeof Worker !== 'undefined'
    ? request(bricks, undefined, true).then(result => result.stability!)
    : Promise.resolve().then(() => analyzeBuildStability(bricks))
  stabilityCache.set(bricks, result)
  void result.catch(() => stabilityCache.delete(bricks))
  return result
}

if (import.meta.hot) import.meta.hot.dispose(() => { fail(backgroundChannel); fail(interactionChannel) })

/** One in-flight drop plus the newest pointer position: never queue a trail of
 * obsolete collision jobs behind a fast pointer. */
type DropJob = {
  key: string
  run: () => Promise<PlacedBrick[] | undefined>
  resolve: (value: PlacedBrick[] | undefined) => void
  reject: (error: unknown) => void
  promise: Promise<PlacedBrick[] | undefined>
}
let dropSourceVersion = 0
type DropQueue = {
  version: number
  sourceGeometry?: Promise<EditorAnalysisRequest['geometry']>
  completed?: Pick<DropJob, 'key' | 'promise'>
  active?: DropJob
  next?: DropJob
}
const dropQueues = new WeakMap<PlacedBrick[], Map<PlacedBrick[], DropQueue>>()
const planMoulds = new WeakMap<PlacedBrick[], Set<string>>()
const getDropSourceGeometry = (bricks: PlacedBrick[], source: PlacedBrick[]) => {
  let known = planMoulds.get(bricks)
  if (!known) {
    known = new Set(bricks.map(brick => brick.brickId))
    planMoulds.set(bricks, known)
  }
  // A pasted mould may not occur in the stationary plan at all. Prepare
  // its exact structural data once for this source version.
  const extra = source.filter(brick => !known.has(brick.brickId))
  return extra.length ? getAnalysisGeometry(extra) : Promise.resolve([])
}
export const canBackgroundDrop = (bricks: PlacedBrick[], sceneSize: number) =>
  typeof Worker !== 'undefined' && bricks.length > 1 &&
  sceneSize >= backgroundAnalysisThreshold && bricks.every(brick => brickById.get(brick.brickId)?.pack === 'lego')

export const getEditorDrop = (bricks: PlacedBrick[], source: PlacedBrick[], anchorId: string, point: HorizontalDropPoint) => {
  let bySource = dropQueues.get(bricks)
  if (!bySource) { bySource = new Map(); dropQueues.set(bricks, bySource) }
  let queue = bySource.get(source)
  if (!queue) {
    if (bySource.size >= 4) bySource.delete(bySource.keys().next().value!)
    queue = { version: ++dropSourceVersion }; bySource.set(source, queue)
  }
  const key = `${getStructuralCacheVersion()}:${anchorId}:${point.x}:${point.z}:${point.surfaceY ?? ''}`
  if (queue.next?.key === key) return queue.next.promise
  // A → B → A while A is still running must not schedule a second A.
  // A click confirming an already-painted ghost can use the exact result:
  // queue identity includes both immutable plan and immutable moving source.
  const reusable = queue.active?.key === key ? queue.active : queue.completed?.key === key ? queue.completed : undefined
  if (reusable) {
    queue.next?.resolve(undefined)
    queue.next = undefined
    return reusable.promise
  }
  const state = queue
  const job = { key, run: async () => {
    state.sourceGeometry ??= getDropSourceGeometry(bricks, source).catch(error => {
      state.sourceGeometry = undefined
      throw error
    })
    const geometry = await state.sourceGeometry
    return (await request(bricks, undefined, false, { source, version: state.version, anchorId, point, geometry })).dropBricks
  } } as DropJob
  job.promise = new Promise((resolve, reject) => { job.resolve = resolve; job.reject = reject })
  const start = (current: DropJob) => {
    state.active = current
    void current.run().then(value => {
      // Only a completed collision calculation is reusable; never cache
      // an exception or the synthetic "superseded" queued response.
      state.completed = { key: current.key, promise: current.promise }
      current.resolve(value)
    }, current.reject).finally(() => {
      state.active = undefined
      const next = state.next
      state.next = undefined
      if (next) start(next)
    })
  }
  if (state.active) { state.next?.resolve(undefined); state.next = job }
  else start(job)
  return job.promise
}

export const getEditorTransform = (bricks: PlacedBrick[], next: PlacedBrick[], reposition: boolean) =>
  request(bricks, undefined, false, undefined, { sourceIds: next.map(brick => brick.id), next, reposition }).then(result => result.transformedBricks)

export const getEditorKeyboardMove = (bricks: PlacedBrick[], from: PlacedBrick[], steps: NonNullable<EditorAnalysisRequest['transform']>['steps']) =>
  request(bricks, undefined, false, undefined, { sourceIds: from.map(brick => brick.id), next: from, reposition: false, steps }).then(result => result.transformedBricks)

/** The immutable plan and locale identify the exact manual, including metadata. */
export const getEditorManual = (plan: BuildPlan, locale: ManualLocale): Promise<BuildManual> => {
  let locales = manualCache.get(plan)
  if (!locales) { locales = new Map(); manualCache.set(plan, locales) }
  const cached = locales.get(locale)
  if (cached) return cached
  const result = plan.bricks.length >= backgroundAnalysisThreshold && typeof Worker !== 'undefined'
    ? request(plan.bricks, plan, false, undefined, undefined, locale).then(result => {
      manualSourcePlans.set(result.manual!, result.manualPlan ?? plan)
      return result.manual!
    })
    : prepareStructuralGeometry([...new Set(plan.bricks.map(brick => brick.brickId))]
      .map(id => brickById.get(id)).filter((definition): definition is BrickDefinition => Boolean(definition))).then(async () => {
      const source = await upgradeLegacyHogwartsConstruction(plan)
      const manual = await prepareBuildManual(source, locale)
      manualSourcePlans.set(manual, source)
      return manual
    })
  locales.set(locale, result)
  void result.catch(() => locales.delete(locale))
  return result
}

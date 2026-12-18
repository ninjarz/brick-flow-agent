/// <reference lib="webworker" />
import { expandLDrawBinary } from '../lib/ldrawBinaryFormat'
import { maxLDrawPackedVisualBytes } from '../lib/ldrawBinaryLimits'

const transientStatus = new Set([408, 425, 429, 500, 502, 503, 504])
const idleTimeoutMs = 30_000
const transferBudgetMs = 120_000

const readBounded = (
  body: ReadableStream<Uint8Array>, signal?: AbortSignal, onProgress?: () => void,
) => {
  let bytes = 0
  const bounded = body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, stream) {
      bytes += chunk.byteLength
      if (bytes > maxLDrawPackedVisualBytes) throw new Error('LDRAW_BINARY_SIZE_LIMIT')
      if (chunk.byteLength) onProgress?.()
      stream.enqueue(chunk)
    },
  }), { signal })
  return new Response(bounded).arrayBuffer()
}

// Allow a slow but advancing response. A stalled response still has 30s
// before its one retry; the hard budget covers both attempts and backoff.
const download = async (
  url: string, retrying = false, deadline = performance.now() + transferBudgetMs,
): Promise<ArrayBuffer> => {
  const remaining = deadline - performance.now()
  if (remaining <= 0) throw new Error('LDRAW_BINARY_DOWNLOAD_LIMIT')
  const controller = new AbortController()
  let hitBudget = false
  const budget = setTimeout(() => { hitBudget = true; controller.abort() }, remaining)
  let inactivity: ReturnType<typeof setTimeout> | undefined
  const markProgress = () => {
    clearTimeout(inactivity)
    inactivity = setTimeout(() => controller.abort(), idleTimeoutMs)
  }
  markProgress()
  let delay = 250
  try {
    const response = await fetch(url, { signal: controller.signal, cache: retrying ? 'reload' : 'default' })
    if (response.ok) {
      markProgress() // Headers arrived; now start measuring body inactivity.
      return await (response.body ? readBounded(response.body, controller.signal, markProgress) : response.arrayBuffer())
    }
    void response.body?.cancel().catch(() => {})
    const after = response.headers.get('Retry-After')
    if (after) {
      const wait = /^\d+$/.test(after) ? Number(after) * 1000 : Date.parse(after) - Date.now()
      if (wait > delay) delay = wait
    }
    // Don't hammer a throttled host or stall the whole scene on a long wait.
    if (retrying || !transientStatus.has(response.status) || delay > 3000) {
      throw new Error(`LDRAW_BINARY_HTTP_${response.status}`)
    }
  } catch (error) {
    if (hitBudget) throw new Error('LDRAW_BINARY_DOWNLOAD_LIMIT')
    const transportFailure = controller.signal.aborted || error instanceof TypeError
      || (error instanceof DOMException && ['NetworkError', 'AbortError', 'TimeoutError'].includes(error.name))
    if (retrying || !transportFailure) throw error
  } finally {
    clearTimeout(inactivity)
    clearTimeout(budget)
  }
  if (delay >= deadline - performance.now()) throw new Error('LDRAW_BINARY_DOWNLOAD_LIMIT')
  await new Promise(resolve => setTimeout(resolve, delay))
  return download(url, true, deadline)
}

const scope = self as unknown as DedicatedWorkerGlobalScope
scope.onmessage = async ({ data }: MessageEvent<{ requestId: number; url: string }>) => {
  try {
    let buffer = await download(data.url)
    // Some static servers set Content-Encoding and Fetch decompresses the
    // resource already. Other hosts serve the same gzip file as raw bytes.
    const signature = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength))
    if (signature[0] === 0x1f && signature[1] === 0x8b) {
      const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'))
      buffer = await readBounded(stream)
    }
    buffer = expandLDrawBinary(buffer)
    scope.postMessage({ requestId: data.requestId, buffer }, [buffer])
  } catch (error) {
    scope.postMessage({ requestId: data.requestId, error: error instanceof Error ? error.message : 'LDRAW_BINARY_LOAD' })
  }
}
export {}

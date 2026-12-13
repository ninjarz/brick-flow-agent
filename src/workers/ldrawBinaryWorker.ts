/// <reference lib="webworker" />
import { expandLDrawBinary } from '../lib/ldrawBinaryFormat'

const transientStatus = new Set([408, 425, 429, 500, 502, 503, 504])

// Retry just the failed transfer once, inside the original loader's queue
// slot. Other parts sharing the chunk still await the same worker request.
const download = async (url: string, retrying = false): Promise<ArrayBuffer> => {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 30_000)
  let delay = 250
  try {
    const response = await fetch(url, { signal: controller.signal, cache: retrying ? 'reload' : 'default' })
    // Keep the timeout active until the entire payload has arrived.
    if (response.ok) return await response.arrayBuffer()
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
    const transportFailure = controller.signal.aborted || error instanceof TypeError
      || (error instanceof DOMException && ['NetworkError', 'AbortError', 'TimeoutError'].includes(error.name))
    if (retrying || !transportFailure) throw error
  } finally {
    clearTimeout(timeout)
  }
  await new Promise(resolve => setTimeout(resolve, delay))
  return download(url, true)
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
      buffer = await new Response(stream).arrayBuffer()
    }
    buffer = expandLDrawBinary(buffer)
    scope.postMessage({ requestId: data.requestId, buffer }, [buffer])
  } catch (error) {
    scope.postMessage({ requestId: data.requestId, error: error instanceof Error ? error.message : 'LDRAW_BINARY_LOAD' })
  }
}
export {}

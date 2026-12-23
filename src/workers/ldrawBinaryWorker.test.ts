import { gzipSync } from 'node:zlib'
import { afterEach, expect, it, vi } from 'vitest'
import { decodeLDrawBinary, encodeLDrawBinary, packLDrawBinary } from '../lib/ldrawBinaryFormat'

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.resetModules() })

const startWorker = async (fetcher: typeof fetch) => {
  const scope = { postMessage: vi.fn(), onmessage: undefined as ((event: { data: { requestId: number; url: string } }) => Promise<void>) | undefined }
  vi.stubGlobal('self', scope)
  vi.stubGlobal('fetch', fetcher)
  await import('./ldrawBinaryWorker')
  return {
    send: (requestId: number, url = 'https://example.test/chunk-134.bin.gz') => scope.onmessage!({ data: { requestId, url } }),
    post: scope.postMessage,
  }
}

it.each([[false, false], [true, false], [false, true], [true, true]])('handles HTTP decompression and dictionary resources, compressed=%s packed=%s', async (compressed, packed) => {
  const coordinates = Array.from({ length: 90 }, (_, i) => [0, -0, Number('1.2345678912345678')][i % 3])
  const raw = encodeLDrawBinary({ part: coordinates }, {})
  const binary = packed ? packLDrawBinary(raw) : raw
  const bytes = compressed ? new Uint8Array(gzipSync(new Uint8Array(binary))) : new Uint8Array(binary)
  const fetcher = vi.fn().mockResolvedValue(new Response(bytes))
  const { send, post } = await startWorker(fetcher)
  await send(1)
  expect(fetcher).toHaveBeenCalledOnce()
  const result = post.mock.calls[0][0]
  expect(result.requestId).toBe(1)
  expect(Array.from(decodeLDrawBinary(result.buffer).getLDrawGeneratedVisualValues!('part')!)).toEqual(coordinates)
  expect(post.mock.calls[0][1]).toEqual([result.buffer])
})

it.each([403, 404, 501])('does not retry a permanent HTTP %i error', async status => {
  const fetcher = vi.fn().mockResolvedValue(new Response('', { status }))
  const { send, post } = await startWorker(fetcher)
  await send(2)
  expect(fetcher).toHaveBeenCalledOnce()
  expect(post).toHaveBeenCalledWith({ requestId: 2, error: `LDRAW_BINARY_HTTP_${status}` })
})

it('retries a body stalled for 30s with a fresh signal, preserving its request ID', async () => {
  vi.useFakeTimers()
  const binary = encodeLDrawBinary({ part: [0, 0, 0, 1, 0, 0, 0, 1, 0] }, {})
  const fetcher = vi.fn<typeof fetch>()
    .mockImplementationOnce(async (_, options) => new Response(new ReadableStream({
      start(controller) {
        const signal = options!.signal!
        signal.addEventListener('abort', () => controller.error(signal.reason))
      },
    })))
    .mockResolvedValueOnce(new Response(binary))
  const { send, post } = await startWorker(fetcher)
  const pending = send(134)
  await vi.advanceTimersByTimeAsync(30_000)
  expect(fetcher).toHaveBeenCalledOnce()
  expect(fetcher.mock.calls[0][1]!.signal!.aborted).toBe(true)
  expect(post).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(250)
  await pending
  expect(fetcher).toHaveBeenCalledTimes(2)
  expect(fetcher.mock.calls[1][0]).toBe(fetcher.mock.calls[0][0])
  expect(fetcher.mock.calls[1][1]).toMatchObject({ cache: 'reload', signal: { aborted: false } })
  expect(post).toHaveBeenCalledExactlyOnceWith({ requestId: 134, buffer: binary }, [binary])
  expect(vi.getTimerCount()).toBe(0)
})

it.each([408, 429, 502, 503, 504])('backs off on HTTP %i and stops after one retry', async status => {
  vi.useFakeTimers()
  const fetcher = vi.fn()
    .mockResolvedValueOnce(new Response('', { status, headers: { 'Retry-After': '1' } }))
    .mockResolvedValue(new Response('', { status: 500 }))
  const { send, post } = await startWorker(fetcher)
  const pending = send(3)
  await vi.advanceTimersByTimeAsync(999)
  expect(fetcher).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(100_000)
  await pending
  expect(fetcher).toHaveBeenCalledTimes(2)
  expect(post).toHaveBeenCalledExactlyOnceWith({ requestId: 3, error: 'LDRAW_BINARY_HTTP_500' })
  expect(vi.getTimerCount()).toBe(0)
})

it('does not retry before a long server cooldown or block other chunks waiting for it', async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response('', { status: 429, headers: { 'Retry-After': '120' } }))
  const { send, post } = await startWorker(fetcher)
  await send(4)
  expect(fetcher).toHaveBeenCalledOnce()
  expect(post).toHaveBeenCalledExactlyOnceWith({ requestId: 4, error: 'LDRAW_BINARY_HTTP_429' })
})

it('recovers from a lost connection while fetching response headers', async () => {
  vi.useFakeTimers()
  const binary = encodeLDrawBinary({}, {})
  const fetcher = vi.fn()
    .mockRejectedValueOnce(new TypeError('Failed to fetch'))
    .mockResolvedValueOnce(new Response(binary))
  const { send, post } = await startWorker(fetcher)
  const pending = send(5)
  await vi.advanceTimersByTimeAsync(250)
  await pending
  expect(fetcher).toHaveBeenCalledTimes(2)
  expect(post).toHaveBeenCalledExactlyOnceWith({ requestId: 5, buffer: binary }, [binary])
})

it('does not redownload a complete but invalid gzip payload', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(new Response(new Uint8Array([0x1f, 0x8b, 1, 2])))
  const { send, post } = await startWorker(fetcher)
  await send(6)
  expect(fetcher).toHaveBeenCalledOnce()
  expect(post).toHaveBeenCalledExactlyOnceWith({ requestId: 6, error: expect.any(String) })
})

const timedBody = (intervalMs: number, chunks: Array<Uint8Array | undefined>, keepOpen = false) => {
  let timer: ReturnType<typeof setInterval>
  let index = 0
  const cancel = vi.fn(() => clearInterval(timer))
  return {
    response: new Response(new ReadableStream<Uint8Array>({
      start(stream) {
        timer = setInterval(() => {
          const chunk = chunks[index++]
          if (chunk) stream.enqueue(chunk)
          if (index >= chunks.length && !keepOpen) {
            clearInterval(timer)
            stream.close()
          }
        }, intervalMs)
      },
      cancel,
    })),
    cancel,
  }
}

it('finishes a continuously advancing transfer even if its body needs more than 30s', async () => {
  vi.useFakeTimers()
  const binary = encodeLDrawBinary({ part: [0, -0, Math.PI, 1, 0, 0, 0, 1, 0] }, {})
  const bytes = new Uint8Array(binary)
  const size = Math.ceil(bytes.length / 4)
  const stream = timedBody(12_000, Array.from({ length: 4 }, (_, i) => bytes.slice(i * size, (i + 1) * size)))
  const fetcher = vi.fn().mockResolvedValueOnce(stream.response)
  const { send, post } = await startWorker(fetcher)
  const pending = send(11)
  await vi.advanceTimersByTimeAsync(30_001)
  expect(fetcher).toHaveBeenCalledOnce()
  expect(fetcher.mock.calls[0][1].signal.aborted).toBe(false)
  expect(post).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(18_000)
  await pending
  expect(post).toHaveBeenCalledExactlyOnceWith({ requestId: 11, buffer: binary }, [binary])
  expect(stream.cancel).not.toHaveBeenCalled()
  expect(vi.getTimerCount()).toBe(0)
})

it('cancels a stalled partial body, counting only nonempty chunks as progress', async () => {
  vi.useFakeTimers()
  const binary = encodeLDrawBinary({ part: [0, 0, 0, 1, 0, 0, 0, 1, 0] }, {})
  const stream = timedBody(10_000, [new Uint8Array(binary).slice(0, 8), new Uint8Array(0)], true)
  const fetcher = vi.fn().mockResolvedValueOnce(stream.response).mockResolvedValueOnce(new Response(binary))
  const { send, post } = await startWorker(fetcher)
  const pending = send(12)
  await vi.advanceTimersByTimeAsync(39_999)
  expect(stream.cancel).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(stream.cancel).toHaveBeenCalledOnce()
  expect(fetcher).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(250)
  await pending
  expect(fetcher).toHaveBeenCalledTimes(2)
  expect(fetcher.mock.calls[1][1]).toMatchObject({ cache: 'reload', signal: { aborted: false } })
  expect(post).toHaveBeenCalledExactlyOnceWith({ requestId: 12, buffer: binary }, [binary])
  expect(vi.getTimerCount()).toBe(0)
})

it('cancels a progressing second attempt at the original total deadline', async () => {
  vi.useFakeTimers()
  const small = new Uint8Array([1])
  const first = timedBody(10_000, Array.from({ length: 7 }, () => small), true)
  const fetcher = vi.fn().mockResolvedValueOnce(first.response).mockImplementationOnce(async () => second.response)
  const { send, post } = await startWorker(fetcher)
  const pending = send(13)
  await vi.advanceTimersByTimeAsync(100_000)
  expect(first.cancel).toHaveBeenCalledOnce()
  const second = timedBody(5_000, Array.from({ length: 10 }, () => small), true)
  await vi.advanceTimersByTimeAsync(19_999)
  expect(fetcher).toHaveBeenCalledTimes(2)
  expect(second.cancel).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  await pending
  expect(second.cancel).toHaveBeenCalledOnce()
  expect(post).toHaveBeenCalledExactlyOnceWith({ requestId: 13, error: 'LDRAW_BINARY_DOWNLOAD_LIMIT' })
  expect(vi.getTimerCount()).toBe(0)
})

it('stops an oversized body instead of filling a queue slot with an ever-growing buffer', async () => {
  const block = new Uint8Array(1024 * 1024)
  const cancel = vi.fn()
  const fetcher = vi.fn().mockResolvedValue(new Response(new ReadableStream<Uint8Array>({
    pull(stream) { stream.enqueue(block) },
    cancel,
  })))
  const { send, post } = await startWorker(fetcher)
  await send(14)
  expect(fetcher).toHaveBeenCalledOnce()
  expect(cancel).toHaveBeenCalledOnce()
  expect(post).toHaveBeenCalledExactlyOnceWith({ requestId: 14, error: 'LDRAW_BINARY_SIZE_LIMIT' })
})

it('can fetch the real mould pack again after a terminal 503 without restarting the worker', async () => {
  const { getLDrawGeneratedVisualValues } = await import('../lib/ldrawGeneratedVisualChunks/chunk-00')
  // Build this small fixture from checked-in mould coordinates, even on a fresh checkout.
  const values = getLDrawGeneratedVisualValues('11477')
  const bytes = gzipSync(new Uint8Array(packLDrawBinary(encodeLDrawBinary({ '11477': values }, {}))))
  const fetcher = vi.fn().mockResolvedValueOnce(new Response('', { status: 503, headers: { 'Retry-After': '120' } }))
    .mockResolvedValueOnce(new Response(new Uint8Array(bytes)))
  const { send, post } = await startWorker(fetcher)
  const url = 'https://example.test/chunk-00.bin.gz'
  await send(1, url)
  expect(post.mock.calls[0][0]).toEqual({ requestId: 1, error: 'LDRAW_BINARY_HTTP_503' })
  await send(2, url)
  const { buffer } = post.mock.calls[1][0]
  expect(Array.from(decodeLDrawBinary(buffer).getLDrawGeneratedVisualValues!('11477')!)).toEqual(values)
  expect(fetcher.mock.calls.map(([resource]) => resource)).toEqual([url, url])
})

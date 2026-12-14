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

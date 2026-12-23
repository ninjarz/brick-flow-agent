import { expect, it, vi } from 'vitest'

const batches = vi.hoisted(() => {
  const detail = { getLDrawGeneratedVisualTriangles: () => [[{ x: 0, y: 0, z: 0 }]] }
  return {
    ok: vi.fn().mockResolvedValue(detail),
    missing: vi.fn().mockRejectedValueOnce(new Error('LDRAW_BINARY_HTTP_503')).mockResolvedValue(detail),
  }
})

vi.mock('./ldrawGeneratedVisual', () => ({
  ldrawGeneratedVisualPartNumbers: ['3001', '11477'],
  ldrawGeneratedVisualChunkLoaders: { '3001': batches.ok, '11477': batches.missing },
}))

it('retrying a partially loaded scene reuses its ready moulds and only retries the missing pack', async () => {
  const { loadLDrawGeneratedVisual, getLoadedLDrawGeneratedVisualTriangles } = await import('./ldrawGeneratedVisualLoader')
  await expect(loadLDrawGeneratedVisual()).rejects.toThrow('503')
  const ready = getLoadedLDrawGeneratedVisualTriangles('3001')
  expect(ready).toBeDefined()
  expect(getLoadedLDrawGeneratedVisualTriangles('11477')).toBeUndefined()
  await loadLDrawGeneratedVisual()
  expect(batches.ok).toHaveBeenCalledTimes(1)
  expect(batches.missing).toHaveBeenCalledTimes(2)
  expect(getLoadedLDrawGeneratedVisualTriangles('11477')).toBeDefined()
})

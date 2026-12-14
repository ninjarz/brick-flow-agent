import { expect, test } from '@playwright/test'

test('a failed visual chunk retries without duplicating good chunks or importing legacy meshes', async ({ page, context, baseURL }) => {
  // Exercise the real manifest and decoder worker without mounting the 3D editor.
  await page.route('**/geometry-fixture', route => route.fulfill({ contentType: 'text/html', body: '<html></html>' }))
  await page.goto('./geometry-fixture')
  let good = 0
  let interrupted = 0
  const legacy: string[] = []
  context.on('request', request => {
    if (request.url().includes('/ldrawGeneratedVisualChunks/')) legacy.push(request.url())
  })
  await context.route(/\/brick-flow-visuals\/chunk-(01|134)\.bin\.gz(\?.*)?$/, route => {
    if (route.request().url().includes('chunk-134.')) {
      if (++interrupted === 1) return route.abort('connectionreset')
    } else good++
    return route.continue()
  })
  const loaded = await page.evaluate(async root => {
    const loader: typeof import('../../src/lib/ldrawGeneratedVisualLoader') = await import(root + 'src/lib/ldrawGeneratedVisualLoader.ts')
    await Promise.all([
      loader.loadLDrawGeneratedVisual(['3001', '93549pat0002']),
      loader.loadLDrawGeneratedVisual(['3005', '93549pat0002.dat']),
    ])
    const parts = ['3001', '3005', '93549pat0002']
    await loader.loadLDrawGeneratedVisual(parts)
    return parts.every(part => loader.getLoadedLDrawGeneratedVisualValues(part)?.length)
  }, baseURL)
  expect(loaded).toBe(true)
  expect(interrupted).toBe(2)
  expect(good).toBe(1)
  expect(legacy).toEqual([])
})

import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { decodeLDrawBinary, encodeLDrawBinary, expandLDrawBinary, packLDrawBinary } from '../src/lib/ldrawBinaryFormat'
import { maxLDrawPackedVisualBytes } from '../src/lib/ldrawBinaryLimits'
import { prepareLDrawBinaryAssets, stripLegacyLDrawChunkFallbacks } from './ldrawBinaryAssets'

const withVisualSource = async (test: (root: string, source: string) => Promise<void>) => {
  const root = await mkdtemp(join(tmpdir(), 'brick-binary-assets-'))
  try {
    const source = join(root, 'src/lib/ldrawGeneratedVisualChunks')
    await mkdir(source, { recursive: true })
    await writeFile(join(root, 'src/lib/ldrawBinaryFormat.ts'), 'codec-version-one')
    await writeFile(join(root, 'src/lib/ldrawEdgePoints.ts'), 'edges-version-one')
    await writeFile(join(root, 'src/lib/ldrawVisualGeometry.ts'), 'geometry-version-one')
    await test(root, source)
  } finally { await rm(root, { recursive: true, force: true }) }
}

const sourceFor = (part: number[]) =>
  `const ldrawGeneratedVisualTriangleValues = JSON.parse(${JSON.stringify(JSON.stringify({ part }))})\nconst printLayers = JSON.parse("{}")\n`

it('builds exact assets, reuses unchanged inputs and repairs missing cache files', async () => {
  await withVisualSource(async (root, source) => {
    const values = [0, 0, .12345678912345678, 1, 0, 0, 0, 1, 0]
    await writeFile(join(source, 'chunk-00.ts'), sourceFor(values))
    await prepareLDrawBinaryAssets(root)
    const output = join(root, 'node_modules/.cache/brick-flow-visuals/chunk-00.bin.gz')
    const encoded = await readFile(output)
    const raw = gunzipSync(encoded)
    const decoded = decodeLDrawBinary(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength))
    expect(Array.from(decoded.getLDrawGeneratedVisualValues!('part')!)).toEqual(values)
    const inode = (await stat(output)).ino
    await prepareLDrawBinaryAssets(root)
    expect((await stat(output)).ino).toBe(inode)
    await rm(output)
    await prepareLDrawBinaryAssets(root)
    expect(await readFile(output)).toEqual(encoded)
    const hash = await readFile(`${output}.sha256`, 'utf8')
    await writeFile(join(root, 'src/lib/ldrawBinaryFormat.ts'), 'codec-version-two')
    await prepareLDrawBinaryAssets(root)
    expect(await readFile(`${output}.sha256`, 'utf8')).not.toBe(hash)
  })
})

it('reduces a tiled surface by at least 20% and never enlarges a tiny mould after gzip', async () => {
  await withVisualSource(async (root, source) => {
    const wall = Array.from({ length: 512 }, (_, x) => [
      x, 0, 0, x + 1, 0, 0, x + 1, 0, 1, x, 0, 0, x + 1, 0, 1, x, 0, 1,
    ]).flat()
    const fixtures = { wall, tiny: [0, 2, 1, 0, 3, 5, 2, 3, 1] }
    for (const [name, part] of Object.entries(fixtures)) {
      await writeFile(join(source, `chunk-${name}.ts`), sourceFor(part))
    }
    await prepareLDrawBinaryAssets(root)
    for (const [name, part] of Object.entries(fixtures)) {
      const wire = await readFile(join(root, `node_modules/.cache/brick-flow-visuals/chunk-${name}.bin.gz`))
      const original = encodeLDrawBinary({ part }, {})
      const legacy = gzipSync(new Uint8Array(packLDrawBinary(original, 'legacy')))
      const planar = gzipSync(new Uint8Array(packLDrawBinary(original)))
      expect(wire.length).toBe(Math.min(legacy.length, planar.length))
      if (name === 'wall') expect(wire.length).toBeLessThan(legacy.length * 0.8)
      const raw = gunzipSync(wire)
      const expanded = expandLDrawBinary(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength))
      expect(Buffer.from(expanded).equals(Buffer.from(original))).toBe(true)
    }
  })
})

it('strips legacy JS visual chunk fallbacks for production browser builds', () => {
  const source = "const loadVisualChunk0 = () => loadBinaryLDrawVisualChunk(new URL('../../node_modules/.cache/brick-flow-visuals/chunk-00.bin.gz', import.meta.url).href, () => import('./ldrawGeneratedVisualChunks/chunk-00'))"
  const transformed = stripLegacyLDrawChunkFallbacks(source)
  expect(transformed).toContain('chunk-00.bin.gz')
  expect(transformed).not.toContain('./ldrawGeneratedVisualChunks/chunk-00')
  expect(transformed).toContain("Promise.reject(new Error('LDRAW_BINARY_REQUIRED'))")
})

it('rejects a cache entry outside the worker budget instead of publishing a pack that cannot load', async () => {
  await withVisualSource(async (root, source) => {
    await writeFile(join(source, 'chunk-00.ts'), sourceFor([0, 0, 0, 1, 0, 0, 0, 1, 0]))
    await prepareLDrawBinaryAssets(root)
    const output = join(root, 'node_modules/.cache/brick-flow-visuals/chunk-00.bin.gz')
    const cached = await readFile(output)
    cached.writeUInt32LE(maxLDrawPackedVisualBytes + 1, cached.length - 4)
    await writeFile(output, cached)
    await expect(prepareLDrawBinaryAssets(root)).rejects.toThrow(/chunk-00.*exceeds the worker size limit/)
  })
})

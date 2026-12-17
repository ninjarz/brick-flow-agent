import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { decodeLDrawBinary, encodeLDrawBinary } from '../src/lib/ldrawBinaryFormat'
import { packSceneVisuals } from './sceneVisualPacking'

it('co-locates scene moulds without changing catalogue order, edges, prints or unrelated loaders', async () => {
  const root = await mkdtemp(join(tmpdir(), 'brick-scene-packs-'))
  try {
    const dir = join(root, 'node_modules/.cache/brick-flow-visuals')
    await mkdir(dir, { recursive: true })
    const tri = [0, -0, .123456789123456, 1, 0, 0, 0, 1, 0]
    const footprint = { widthStuds: 1, depthStuds: 2, heightStuds: 1.2 }
    const points = tri.slice(0, 6)
    const prints = [{ color: 4, hex: '#112233', opacity: .5, triangleIndices: [0] }]
    await writeFile(join(dir, 'chunk-00.bin.gz'), gzipSync(new Uint8Array(encodeLDrawBinary(
      { '3001': tri, rare: tri }, { rare: prints }, { '3001': { points, footprint } },
    ))))
    await writeFile(join(dir, 'chunk-01.bin.gz'), gzipSync(new Uint8Array(encodeLDrawBinary({ '3003': tri }, {}))))
    const input = [
      'const loadVisualChunk0 = old0',
      'const loadVisualChunk1 = old1',
      'const loadVisualChunk2 = untouched',
      '"3001": loadVisualChunk0,',
      '"rare": loadVisualChunk0,',
      '"3003": loadVisualChunk1,',
      '"other": loadVisualChunk2,',
    ].join('\n')
    const emitted = new Map<number, ReturnType<typeof decodeLDrawBinary>>()
    const output = await packSceneVisuals(input, root, new Map([['3001', footprint]]), async (id, raw) => {
      emitted.set(id, decodeLDrawBinary(raw))
      return JSON.stringify('url-' + id)
    })
    expect(output).toContain('const loadVisualChunk2 = untouched')
    expect(output).not.toContain('old')
    expect(output.split('\n').slice(-4)).toEqual([
      '"3001": loadVisualChunk3,', '"rare": loadVisualChunk0,', '"3003": loadVisualChunk3,', '"other": loadVisualChunk2,',
    ])
    expect(emitted.size).toBe(2)
    const common = emitted.get(3)!
    expect(Array.from(common.getLDrawGeneratedEdgePoints!('3001', footprint)!)).toEqual(points)
    for (const id of ['3001', '3003']) expect(Array.from(common.getLDrawGeneratedVisualValues!(id)!)).toEqual(tri)
    expect(common.getLDrawGeneratedVisualValues!('rare')).toBeUndefined()
    expect(emitted.get(0)!.getLDrawGeneratedPrintLayers('rare')).toEqual(prints)
  } finally { await rm(root, { recursive: true, force: true }) }
})

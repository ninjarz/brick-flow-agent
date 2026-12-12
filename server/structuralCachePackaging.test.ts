import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import type { ResolvedConfig } from 'vite'
import { describe, expect, it, vi } from 'vitest'
import { createJourneyWestScenario } from '../src/data/worldScenarioJourneyWest'
import { createOdysseyScenario } from '../src/data/worldScenarioOdyssey'
import { createStructuralCachePlugin, packStructuralCache } from './structuralCachePackaging'
import { structuralHotGroups } from './structuralCacheProfile'

const lib = resolve('src/lib')
const manifestPath = resolve(lib, 'ldrawStructuralCacheManifest.ts')
const manifest = readFileSync(manifestPath, 'utf8')
const chunks = Array.from({ length: 16 }, (_, i) =>
  readFileSync(resolve(lib, 'ldrawStructuralCacheChunks/chunk-' + i + '.ts'), 'utf8'))
const records = (s: string): Record<string, unknown> => JSON.parse(s.split('export const snapshots = ')[1])
const rows = (s: string) => new Map(Array.from(s.matchAll(/^ {2}"([^"]+)": load(\d+),/gm), m => [m[1], Number(m[2])]))
const packed = packStructuralCache(manifest, chunks)

describe('production structural cache packaging', () => {
  it('preserves every snapshot, the revision, original ID order and all 16 import paths', () => {
    const original = rows(manifest)
    const target = rows(packed.manifest)
    expect(original.size).toBe(493)
    expect([...target.keys()]).toEqual([...original.keys()])
    expect(packed.manifest.replace(/: load\d+,/g, ': load,')).toBe(manifest.replace(/: load\d+,/g, ': load,'))
    const source = chunks.map(records)
    const result = packed.chunks.map(records)
    expect(result).toHaveLength(16)
    expect(result.flatMap(c => Object.keys(c))).toHaveLength(original.size)
    for (const [id, bucket] of original) {
      const snapshot = source[bucket][id]
      expect(snapshot, id).toBeDefined()
      expect(result[target.get(id)!][id], id).toStrictEqual(snapshot)
    }
    expect(packed.chunks[0]).toBe(chunks[0])
    expect(packStructuralCache(manifest, chunks)).toEqual(packed)
  })

  it.each([1, 2])('keeps route profile %i at three requests and cuts cold transfer by over half', route => {
    const ids = [...Object.keys(records(chunks[0])), ...structuralHotGroups[0], ...structuralHotGroups[route]]
    const budget = (source: string, payloads: string[]) => {
      const loaders = rows(source)
      const indices = new Set(ids.map(id => loaders.get(id)!))
      return {
        count: indices.size,
        gzip: [...indices].reduce((n, i) => n + gzipSync(payloads[i]).length, 0),
      }
    }
    const before = budget(manifest, chunks)
    const after = budget(packed.manifest, packed.chunks)
    expect(after.count).toBe(3)
    expect(after.gzip).toBeLessThan(before.gzip / 2)
  })

  it.each([createJourneyWestScenario, createOdysseyScenario])('covers each expanded scene’s initial visible moulds with three chunks', make => {
    const { plan, world } = make('zh-CN', 'expanded')
    const structures = new Set(world.hiddenTargets.filter(target => target.kind === 'structure').map(target => target.id))
    const hidden = new Set(world.hiddenTargets.filter(target => target.kind === 'brick').map(target => target.id))
    for (const structure of plan.structures ?? []) {
      if (structures.has(structure.id)) for (const id of structure.brickIds) hidden.add(id)
    }
    const loaders = rows(packed.manifest)
    const loaded = new Set(plan.bricks.filter(brick => !hidden.has(brick.id)).map(brick => loaders.get(brick.brickId)))
    loaded.delete(undefined)
    expect(loaded.size).toBe(3)
  })

  it('keeps unprofiled records addressable and rejects mismatched or noncanonical inputs', () => {
    const next = 'new-unprofiled-shape'
    const renamed = (s: string) => s.replace('"wheel-18x8":', '"' + next + '":')
    const updated = packStructuralCache(renamed(manifest), chunks.map(renamed))
    const index = rows(updated.manifest).get(next)!
    expect(index).toBeGreaterThan(structuralHotGroups.length)
    expect(records(updated.chunks[index])[next]).toEqual(records(chunks.at(-1)!)['wheel-18x8'])
    expect(() => packStructuralCache(renamed(manifest), chunks)).toThrow()
    expect(() => packStructuralCache(manifest, chunks.slice().reverse())).toThrow()
    expect(() => packStructuralCache(manifest, ['export default {}', ...chunks.slice(1)])).toThrow()
  })

  it('serves the same packed modules in app and worker builds and falls back once per affected root', () => {
    const plugin = createStructuralCachePlugin()
    const warn = vi.fn()
    const resolvePlugin = (root: string, watch = false) => {
      const graph = plugin()
      graph.configResolved({ root, build: { watch }, logger: { warn } } as unknown as ResolvedConfig)
      return graph
    }
    for (const graph of [resolvePlugin(process.cwd()), resolvePlugin(process.cwd())]) {
      expect(graph.apply).toBe('build')
      expect(graph.load(manifestPath)).toBe(packed.manifest)
      expect(graph.load(resolve(lib, 'ldrawStructuralCacheChunks/chunk-2.ts'))).toBe(packed.chunks[2])
      expect(graph.load(manifestPath + '?raw')).toBeNull()
    }
    expect(resolvePlugin(process.cwd(), true).load(manifestPath)).toBeNull()
    expect(warn).not.toHaveBeenCalled()
    for (const graph of [resolvePlugin('missing-cache'), resolvePlugin('missing-cache')]) {
      expect(graph.load(manifestPath)).toBeNull()
    }
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('keeping all original modules'))
  })
})

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'
import { structuralHotGroups } from './structuralCacheProfile'

const manifestName = 'ldrawStructuralCacheManifest.ts'
const chunkPath = (n: number) => 'ldrawStructuralCacheChunks/chunk-' + n
const prefix = '// Exact sampler output; no geometry simplification.\nexport const snapshots = '
const hotGroup = new Map(structuralHotGroups.flatMap((ids, i) => ids.map(id => [id, i + 1] as const)))

type Snapshot = { signature: string; gzip: string; contactHull?: number[] }
type RecordEntry = [string, Snapshot]

/**
 * Repackage the generated JSON as-is. Require a one-to-one match between
 * manifest rows and ordered records, before changing any module. Never run
 * generated TypeScript here or change the sampler/physics cache inputs.
 */
export function packStructuralCache(manifest: string, chunks: string[]) {
  const lines = manifest.trimEnd().split(/\r?\n/)
  const coldStart = 1 + structuralHotGroups.length
  const fail = (): never => { throw new Error('Unexpected structural cache format') }
  if (chunks.length <= coldStart || !/^export const structuralCacheRevision: string = "[a-f0-9]{64}"$/.test(lines[1])) fail()
  if (!/^export const structuralCacheLoaders: .* = \{$/.test(lines[2 + chunks.length])) fail()
  const groups = chunks.map((): RecordEntry[] => [])
  const cold: RecordEntry[] = []
  const rows = new Map<string, number>()
  let row = 3 + chunks.length
  chunks.forEach((text, i) => {
    if (lines[2 + i] !== "const load" + i + " = () => import('./" + chunkPath(i) + "')") fail()
    const source = text.replaceAll('\r\n', '\n').trimEnd()
    if (!source.startsWith(prefix)) fail()
    const json = source.slice(prefix.length)
    const records: Record<string, Snapshot> = JSON.parse(json)
    // A noncanonical round-trip (including duplicate JSON keys) is unsafe.
    if (JSON.stringify(records) !== json) fail()
    for (const entry of Object.entries(records)) {
      const [id, value] = entry
      if (typeof value?.signature !== 'string' || typeof value.gzip !== 'string') fail()
      if (rows.has(id) || lines[row] !== '  ' + JSON.stringify(id) + ': load' + i + ',') fail()
      rows.set(id, row++)
      const group = i === 0 ? 0 : hotGroup.get(id)
      if (group === undefined) cold.push(entry)
      else groups[group].push(entry)
    }
  })
  if (lines[row] !== '}' || row !== lines.length - 1) fail()
  // Preserve manifest order within each group; never drop unprofiled records.
  cold.forEach((entry, i) => groups[coldStart + Math.floor(i * (chunks.length - coldStart) / cold.length)].push(entry))
  const packed = groups.map((entries, i) => {
    for (const [id] of entries) lines[rows.get(id)!] = '  ' + JSON.stringify(id) + ': load' + i + ','
    return prefix + JSON.stringify(Object.fromEntries(entries)) + '\n'
  })
  return { manifest: lines.join('\n') + '\n', chunks: packed }
}

function readBundle(root: string) {
  const manifestPath = resolve(root, manifestName)
  const source = readFileSync(manifestPath, 'utf8')
  const paths = Array.from(source.matchAll(/^const load\d+ =/gm), (_, i) => resolve(root, chunkPath(i) + '.ts'))
  const { manifest, chunks } = packStructuralCache(source, paths.map(path => readFileSync(path, 'utf8')))
  const modules = new Map([[manifestPath, manifest]])
  paths.forEach((path, i) => modules.set(path, chunks[i]))
  return modules
}

/** One atomic snapshot per project per build, shared by independent Rollup
 * graphs. Source files and watch/dev builds keep the original packaging. */
export function createStructuralCachePlugin() {
  const byRoot = new Map<string, Map<string, string>>()
  return () => {
    let modules: Map<string, string> | undefined
    return {
      name: 'structural-cache-packaging',
      apply: 'build',
      enforce: 'pre',
      configResolved(config) {
        if (config.build.watch) return
        const root = resolve(config.root, 'src/lib')
        if (!byRoot.has(root)) {
          try {
            byRoot.set(root, readBundle(root))
          } catch {
            byRoot.set(root, new Map())
            config.logger.warn('[structural-cache] Unrecognized cache format; keeping all original modules.')
          }
        }
        modules = byRoot.get(root)
      },
      load: (id: string) => {
        if (!id.includes('ldrawStructuralCache')) return null
        return modules?.get(resolve(id)) ?? null
      },
    } satisfies Plugin
  }
}

import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { minifigureMouldGroups } from '../src/data/minifigureMouldParts'
import type { BrickFootprint } from '../src/types/bricks'
import type { LDrawFixedColorLayer } from '../src/lib/ldrawGeneratedVisual'
import { decodeLDrawBinary, encodeLDrawBinary } from '../src/lib/ldrawBinaryFormat'

// Co-used moulds in the built-in scene plans. Hints only: unknown parts keep
// their source loader. Keep very large plates in their original solo packs.
// This table controls transport locality, never part availability or detail.
const scenePacks = [
  '3001 3003 3004 3005 3039 4073',
  '3010 3020 3002 3007 3023',
  '3032 3069',
  '3022 3034 3062 3710 3942',
  '3009 3021 3024 3031 3832',
  '3795 38317 60808 6082 92950',
  '2343 3030 54200',
  '2445 30136 3040 3684 3941 6143',
  '2877 3062b 3678b 43898',
  '3037 59900',
  '3068 4742 2456 47543 90398',
  '3623 4032 92947 3622 3659 3666',
  '11213 3245c 6141',
  '13965 6259 6636',
  '18838 22886 23996 2453b 2454b 3008 30165 3023b 3068b',
  '3460 4282 4477 59349 6111 6112 2431 3070',
  ...minifigureMouldGroups.map(parts => parts.join(' ')),
]
const byPart = new Map(scenePacks.flatMap((pack, i) => pack.split(' ').map(part => [part, i] as const)))
const entry = /"([^"\n]+)": loadVisualChunk(\d+),/g
const declaration = /^const loadVisualChunk(\d+) = .*$/gm

/** Production-only repartition. Each original key remains in exactly one pack.
 * Reuse precomputed edges instead of regenerating them from rounded vertices. */
export async function packSceneVisuals(
  source: string, root: string, footprints: ReadonlyMap<string, BrickFootprint | null>,
  emit: (id: number, raw: ArrayBuffer) => Promise<string>,
) {
  const entries = [...source.matchAll(entry)]
  const changed = new Set(entries.filter(m => byPart.has(m[1])).map(m => m[2]))
  if (!changed.size) return source
  const original = new Map<string, ReturnType<typeof decodeLDrawBinary>>()
  for (const id of changed) {
    const file = join(root, 'node_modules/.cache/brick-flow-visuals', 'chunk-' + id.padStart(2, '0') + '.bin.gz')
    const raw = gunzipSync(await readFile(file))
    original.set(id, decodeLDrawBinary(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)))
  }

  const nextId = 1 + Math.max(...entries.map(m => Number(m[2])))
  const packs = new Map<number, string[]>()
  const registry = source.replace(entry, (line, part: string, id: string) => {
    if (!changed.has(id)) return line
    const group = byPart.get(part)
    const output = group === undefined ? Number(id) : nextId + group
    const parts = packs.get(output) ?? []
    parts.push(part)
    packs.set(output, parts)
    return `"${part}": loadVisualChunk${output},`
  })
  const loaders: string[] = []
  const sourceId = new Map(entries.map(m => [m[1], m[2]]))
  for (const [id, parts] of packs) {
    const values: Record<string, number[]> = {}
    const prints: Record<string, LDrawFixedColorLayer[]> = {}
    const edges: Record<string, { footprint: BrickFootprint; points: number[] }> = {}
    for (const part of parts) {
      const chunk = original.get(sourceId.get(part)!)!
      const coordinates = chunk.getLDrawGeneratedVisualValues?.(part)
      if (!coordinates) throw new Error(`Missing scene visual ${part}`)
      values[part] = Array.from(coordinates)
      const artwork = chunk.getLDrawGeneratedPrintLayers(part)
      if (artwork) prints[part] = artwork
      const footprint = footprints.get(part)
      const points = footprint && chunk.getLDrawGeneratedEdgePoints?.(part, footprint)
      if (footprint && points) edges[part] = { footprint, points: Array.from(points) }
    }
    const url = await emit(id, encodeLDrawBinary(values, prints, edges))
    loaders.push(`const loadVisualChunk${id} = () => loadBinaryLDrawVisualChunk(${url}, () => Promise.reject(new Error('LDRAW_BINARY_REQUIRED')))`)
  }
  const rest = registry.replace(declaration, (line, id: string) => changed.has(id) ? '' : line)
  return loaders.join('\n') + '\n' + rest
}

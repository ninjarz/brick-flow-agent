import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { gzip } from 'node:zlib'
import { BufferAttribute, BufferGeometry } from 'three'
import { brickDefinitions } from '../src/data/basicBricks'
import type { BrickFootprint } from '../src/types/bricks'
import { getLDrawEdgePoints } from '../src/lib/ldrawEdgePoints'
import { normalizeLDrawPartNumber } from '../src/lib/ldrawPartNumbers'
import type { LDrawFixedColorLayer } from '../src/lib/ldrawGeneratedVisual'
import type { Plugin } from 'vite'
import { packSceneVisuals } from './sceneVisualPacking'
import { encodeLDrawBinary, packLDrawBinary } from '../src/lib/ldrawBinaryFormat'
import { maxLDrawPackedVisualBytes } from '../src/lib/ldrawBinaryLimits'

const compress = promisify(gzip)
const formatVersion = 'BFL1-v4'

const checkVisualPackSize = (label: string, gzip: Buffer, packedBytes: number) => {
  if (Math.max(gzip.length, packedBytes) > maxLDrawPackedVisualBytes) {
    throw new Error(`LDraw visual pack ${label} exceeds the worker size limit (${gzip.length} gzip / ${packedBytes} packed bytes). Repartition it before shipping.`)
  }
  return gzip
}

// Compare on the wire, not just before gzip: interleaving still wins for
// some moulds. Only the chosen asset is emitted and requested at runtime.
const compressVisual = async (label: string, raw: ArrayBuffer) => {
  const planar = packLDrawBinary(raw)
  if (planar === raw) return checkVisualPackSize(label, await compress(new Uint8Array(raw)), raw.byteLength)
  const legacy = packLDrawBinary(raw, 'legacy')
  const [planarGzip, legacyGzip] = await Promise.all([
    compress(new Uint8Array(planar)),
    compress(new Uint8Array(legacy)),
  ])
  return planarGzip.length < legacyGzip.length
    ? checkVisualPackSize(label, planarGzip, planar.byteLength)
    : checkVisualPackSize(label, legacyGzip, legacy.byteLength)
}

const footprints = new Map<string, BrickFootprint | null>()
for (const definition of brickDefinitions.filter(definition => definition.pack === 'lego')) {
  const part = normalizeLDrawPartNumber(definition.partNumber)
  const previous = footprints.get(part)
  if (!footprints.has(part)) footprints.set(part, definition.footprint)
  else if (previous && JSON.stringify(previous) !== JSON.stringify(definition.footprint)) footprints.set(part, null)
}
const footprintSignature = JSON.stringify([...footprints])

const prepareEdges = (values: Record<string, number[]>, prints: Record<string, LDrawFixedColorLayer[]>) => {
  const edges: Record<string, { footprint: BrickFootprint; points: number[] }> = {}
  for (const [part, coordinates] of Object.entries(values)) {
    const footprint = footprints.get(part)
    if (!footprint) continue
    const layers = prints[part] ?? []
    const colored = new Set(layers.every(layer => layer.triangleIndices) ? layers.flatMap(layer => layer.triangleIndices) : [])
    const triangles = Array.from({ length: coordinates.length / 9 }, (_, index) => index).filter(index => !colored.has(index))
    const position = new Float32Array(triangles.length * 9)
    const origin = [footprint.widthStuds / 2, footprint.heightStuds / 2, footprint.depthStuds / 2]
    let offset = 0
    for (const index of triangles) for (let i = 0; i < 9; i++) position[offset++] = coordinates[index * 9 + i] - origin[i % 3]
    const geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(position, 3))
    edges[part] = { footprint, points: getLDrawEdgePoints(geometry) }
    geometry.dispose()
  }
  return edges
}

/** Derived assets live in node_modules cache, leaving reviewed source data authoritative. */
export const prepareLDrawBinaryAssets = async (root: string) => {
  const source = join(root, 'src/lib/ldrawGeneratedVisualChunks')
  const target = join(root, 'node_modules/.cache/brick-flow-visuals')
  await mkdir(target, { recursive: true })
  const codec = await readFile(join(root, 'src/lib/ldrawBinaryFormat.ts'))
  const edgeAlgorithm = await readFile(join(root, 'src/lib/ldrawEdgePoints.ts'))
  const geometryAlgorithm = await readFile(join(root, 'src/lib/ldrawVisualGeometry.ts'))
  for (const name of (await readdir(source)).filter(name => /^chunk-.*\.ts$/.test(name))) {
    const text = await readFile(join(source, name), 'utf8')
    const hash = createHash('sha256').update(formatVersion).update(codec).update(edgeAlgorithm).update(geometryAlgorithm).update(footprintSignature).update(text).digest('hex')
    const output = join(target, name.replace('.ts', '.bin.gz'))
    let current = ''
    try { current = await readFile(`${output}.sha256`, 'utf8') } catch { /* First build or cleared cache. */ }
    if (current === hash) {
      const cached = await readFile(output).catch(() => undefined)
      if (cached && cached.length >= 18 && cached[0] === 0x1f && cached[1] === 0x8b) {
        // Single-member gzip generated here: its footer gives the packed
        // byte length without another decompression on cached builds.
        checkVisualPackSize(name, cached, cached.readUInt32LE(cached.length - 4))
        continue
      }
    }
    const coordinates = text.match(/const ldrawGeneratedVisualTriangleValues[^\n]*?JSON\.parse\((.*)\)/)
    const prints = text.match(/const printLayers[^\n]*?JSON\.parse\((.*)\)/)
    if (!coordinates || !prints) throw new Error(`Missing visual data in ${name}`)
    const values = JSON.parse(JSON.parse(coordinates[1])) as Record<string, number[]>
    const artwork = JSON.parse(JSON.parse(prints[1])) as Record<string, LDrawFixedColorLayer[]>
    const buffer = encodeLDrawBinary(values, artwork, prepareEdges(values, artwork))
    const temporary = `${output}.${randomUUID()}.tmp`
    await writeFile(temporary, await compressVisual(name, buffer))
    await rename(temporary, output)
    await writeFile(`${output}.sha256`, hash)
  }
}

const legacyVisualChunkImportPattern = /,\s*\(\)\s*=>\s*import\((['"])\.\/ldrawGeneratedVisualChunks\/chunk-[^'"]+\1\)/g

/**
 * Production browser builds load the compressed `.bin.gz` visual chunks directly
 * via `ldrawBinaryWorker`. Stripping the legacy JS module fallbacks during
 * `vite build` avoids emitting ~160 MB of duplicate JS chunks while keeping
 * Node scripts and Vitest fallback loading intact.
 */
export const stripLegacyLDrawChunkFallbacks = (code: string) =>
  code.replace(legacyVisualChunkImportPattern, ", () => Promise.reject(new Error('LDRAW_BINARY_REQUIRED'))")

export const ldrawBinaryAssetsPlugin = (): Plugin => {
  let root = ''
  let isBuild = false
  return {
    name: 'ldraw-binary-assets',
    configResolved(config) {
      root = config.root
      isBuild = config.command === 'build'
    },
    async buildStart() { await prepareLDrawBinaryAssets(root) },
    enforce: 'pre',
    async transform(code, id) {
      if (!isBuild) return null
      const normalized = id.split('?')[0].replace(/\\/g, '/')
      if (!normalized.endsWith('/src/lib/ldrawGeneratedVisual.ts')) return null
      const next = await packSceneVisuals(stripLegacyLDrawChunkFallbacks(code), root, footprints, async (index, raw) => {
        const name = `chunk-${index}.bin.gz`
        const ref = this.emitFile({ type: 'asset', name, source: await compressVisual(name, raw) })
        return `import.meta.ROLLUP_FILE_URL_${ref}`
      })
      return next === code ? null : { code: next, map: null }
    },
  }
}

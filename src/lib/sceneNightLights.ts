import { brickById } from '../data/basicBricks'
import type { BrickLightTone, PlacedBrick } from '../types/bricks'
import { isWarmLamp } from './brickLightField'
import { getBrickWorldFrame } from './brickUnits'

export type NightLightKind = 'lantern' | 'hearth' | 'window'

export type NightLightSource = {
  x: number
  y: number
  z: number
  /** World-space illumination radius in studs. */
  radius: number
  /** Halo billboard scale in studs. */
  haloSize: number
  kind: NightLightKind
  /** Warm lantern/candle amber (default) or cool moonlight silver-cyan. */
  tone?: BrickLightTone
}

export const MAX_NIGHT_LAMPS = 1024
export const NIGHT_LIGHT_TILE_SIZE = 12
export const MAX_LIGHTS_PER_TILE = 8
const MAX_GRID_DIM = 256

export type NightLightGrid = {
  /** RGBA float texels (width = max(1, lampCount), height = 1): [x, y, z, radius]. */
  lampData: Float32Array
  lampCount: number
  /**
   * RGBA float texels (width = gridWidth * 2, height = gridHeight):
   * 2 consecutive RGBA pixels per cell holding up to 8 1-based lamp indices (0 = empty).
   */
  gridData: Float32Array
  gridWidth: number
  gridHeight: number
  originX: number
  originZ: number
  cellSize: number
  maxPerTile: number
  saturatedTiles: number
}

const classifyAutoNightLight = (brick: PlacedBrick): { radius: number; haloSize: number; kind: NightLightKind; tone: BrickLightTone } | undefined => {
  if (isWarmLamp(brick)) {
    return { radius: 17, haloSize: 5.8, kind: 'hearth', tone: 'warm' }
  }
  const { brickId, color, pose } = brick
  if ((color === 'yellow' || color === 'orange') && brickId === 'brick-round-1x1' && pose.yStud >= 1.2) {
    return { radius: 13.5, haloSize: 4.4, kind: 'lantern', tone: 'warm' }
  }
  if ((color === 'yellow' || color === 'orange') && brickId === 'brick-2x2' && pose.yStud >= 3.2) {
    return { radius: 18, haloSize: 6.4, kind: 'lantern', tone: 'warm' }
  }
  if ((color === 'trans-yellow' || color === 'trans-orange')
    && (brickId === 'brick-1x2' || brickId === 'brick-1x4' || brickId === 'brick-2x2')
    && pose.yStud >= 2.0) {
    return { radius: 13.5, haloSize: 4.6, kind: 'window', tone: 'warm' }
  }
  return undefined
}

export const isAutoNightLight = (brick: PlacedBrick): boolean => Boolean(classifyAutoNightLight(brick))

const classifyNightLight = (brick: PlacedBrick): { radius: number; haloSize: number; kind: NightLightKind; tone: BrickLightTone } | undefined => {
  if (brick.emissiveLight) {
    if (!brick.emissiveLight.enabled) return undefined
    const radius = Math.max(8, Math.min(28, brick.emissiveLight.radius ?? 16))
    return {
      radius,
      haloSize: Math.max(3.6, radius * 0.34),
      kind: 'lantern',
      tone: brick.emissiveLight.tone ?? 'warm',
    }
  }
  return classifyAutoNightLight(brick)
}

/**
 * Extracts world-space nocturnal light sources from a brick plan and merges
 * adjacent parts belonging to the same lantern or brazier into one emitter.
 */
export function extractNightLights(bricks: readonly PlacedBrick[]): NightLightSource[] {
  const clusters: (NightLightSource & { count: number })[] = []
  // Spatial bucket (4-stud cells) for O(N) clustering on 40,000+ brick maps.
  const buckets = new Map<string, number[]>()
  const cellKey = (x: number, z: number) => `${Math.floor(x / 4)},${Math.floor(z / 4)}`

  for (const brick of bricks) {
    const info = classifyNightLight(brick)
    if (!info) continue
    const def = brickById.get(brick.brickId)
    if (!def) continue
    const frame = getBrickWorldFrame(def, brick.pose)
    const cx = Math.floor(frame.x / 4)
    const cz = Math.floor(frame.z / 4)

    let mergedIndex = -1
    for (let dx = -1; dx <= 1 && mergedIndex < 0; dx += 1) {
      for (let dz = -1; dz <= 1 && mergedIndex < 0; dz += 1) {
        const list = buckets.get(`${cx + dx},${cz + dz}`)
        if (!list) continue
        for (const idx of list) {
          const c = clusters[idx]
          if ((c.tone ?? 'warm') === info.tone && Math.abs(c.x - frame.x) <= 2.4 && Math.abs(c.z - frame.z) <= 2.4 && Math.abs(c.y - frame.y) <= 2.8) {
            mergedIndex = idx
            break
          }
        }
      }
    }

    if (mergedIndex >= 0) {
      const c = clusters[mergedIndex]
      const n = c.count + 1
      c.x = (c.x * c.count + frame.x) / n
      c.y = (c.y * c.count + frame.y) / n
      c.z = (c.z * c.count + frame.z) / n
      c.radius = Math.max(c.radius, info.radius)
      c.haloSize = Math.max(c.haloSize, info.haloSize)
      c.count = n
    } else {
      const idx = clusters.length
      clusters.push({ x: frame.x, y: frame.y, z: frame.z, ...info, count: 1 })
      const key = cellKey(frame.x, frame.z)
      const list = buckets.get(key)
      if (list) list.push(idx)
      else buckets.set(key, [idx])
    }
  }

  return clusters.map(({ x, y, z, radius, haloSize, kind, tone }) => ({ x, y, z, radius, haloSize, kind, tone }))
}

/**
 * Builds a compact 2D XZ spatial light grid so every lamp across the entire
 * map stays simultaneously lit while each fragment evaluates only 0–8 nearby lamps.
 */
export function buildNightLightGrid(
  lamps: readonly NightLightSource[],
  baseCellSize = NIGHT_LIGHT_TILE_SIZE,
): NightLightGrid {
  const lampCount = Math.min(lamps.length, MAX_NIGHT_LAMPS)
  if (lampCount === 0) {
    return {
      lampData: new Float32Array(4),
      lampCount: 0,
      gridData: new Float32Array(8),
      gridWidth: 1,
      gridHeight: 1,
      originX: 0,
      originZ: 0,
      cellSize: baseCellSize,
      maxPerTile: 0,
      saturatedTiles: 0,
    }
  }

  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  const lampData = new Float32Array(lampCount * 4)
  for (let i = 0; i < lampCount; i += 1) {
    const l = lamps[i]
    const r = Math.max(0.5, l.radius)
    lampData[i * 4] = l.x
    lampData[i * 4 + 1] = l.y
    lampData[i * 4 + 2] = l.z
    // Positive w = warm candle/lantern amber; negative w = cool moonlight cyan-white.
    lampData[i * 4 + 3] = l.tone === 'moon' ? -r : r
    if (l.x - r < minX) minX = l.x - r
    if (l.x + r > maxX) maxX = l.x + r
    if (l.z - r < minZ) minZ = l.z - r
    if (l.z + r > maxZ) maxZ = l.z + r
  }

  const spanX = Math.max(baseCellSize, maxX - minX)
  const spanZ = Math.max(baseCellSize, maxZ - minZ)
  const cellSize = Math.max(baseCellSize, Math.ceil(Math.max(spanX, spanZ) / MAX_GRID_DIM))
  const originX = minX
  const originZ = minZ
  const gridWidth = Math.max(1, Math.min(MAX_GRID_DIM, Math.ceil(spanX / cellSize)))
  const gridHeight = Math.max(1, Math.min(MAX_GRID_DIM, Math.ceil(spanZ / cellSize)))

  const cellLists: number[][] = Array.from({ length: gridWidth * gridHeight }, () => [])
  for (let i = 0; i < lampCount; i += 1) {
    const lx = lampData[i * 4]
    const lz = lampData[i * 4 + 2]
    const lr = lampData[i * 4 + 3]
    const lrSq = lr * lr
    const minGx = Math.max(0, Math.floor((lx - lr - originX) / cellSize))
    const maxGx = Math.min(gridWidth - 1, Math.floor((lx + lr - originX) / cellSize))
    const minGz = Math.max(0, Math.floor((lz - lr - originZ) / cellSize))
    const maxGz = Math.min(gridHeight - 1, Math.floor((lz + lr - originZ) / cellSize))
    for (let gz = minGz; gz <= maxGz; gz += 1) {
      const cz0 = originZ + gz * cellSize
      const cz1 = cz0 + cellSize
      const dz = lz < cz0 ? cz0 - lz : lz > cz1 ? lz - cz1 : 0
      const dzSq = dz * dz
      const rowOffset = gz * gridWidth
      for (let gx = minGx; gx <= maxGx; gx += 1) {
        const cx0 = originX + gx * cellSize
        const cx1 = cx0 + cellSize
        const dx = lx < cx0 ? cx0 - lx : lx > cx1 ? lx - cx1 : 0
        if (dx * dx + dzSq < lrSq) {
          cellLists[rowOffset + gx].push(i)
        }
      }
    }
  }

  const gridData = new Float32Array(gridWidth * gridHeight * MAX_LIGHTS_PER_TILE)
  let maxPerTile = 0
  let saturatedTiles = 0
  for (let gz = 0; gz < gridHeight; gz += 1) {
    const midZ = originZ + (gz + 0.5) * cellSize
    const rowOffset = gz * gridWidth
    for (let gx = 0; gx < gridWidth; gx += 1) {
      const cellIdx = rowOffset + gx
      const list = cellLists[cellIdx]
      if (list.length === 0) continue
      if (list.length > maxPerTile) maxPerTile = list.length
      if (list.length > MAX_LIGHTS_PER_TILE) {
        saturatedTiles += 1
        const midX = originX + (gx + 0.5) * cellSize
        list.sort((a, b) => {
          const da = Math.hypot(lampData[a * 4] - midX, lampData[a * 4 + 2] - midZ) / lampData[a * 4 + 3]
          const db = Math.hypot(lampData[b * 4] - midX, lampData[b * 4 + 2] - midZ) / lampData[b * 4 + 3]
          return da - db
        })
      }
      const limit = Math.min(list.length, MAX_LIGHTS_PER_TILE)
      const base = cellIdx * MAX_LIGHTS_PER_TILE
      for (let slot = 0; slot < limit; slot += 1) {
        // Store 1-based lamp index so 0.0 unambiguously means empty slot.
        gridData[base + slot] = list[slot] + 1
      }
    }
  }

  return {
    lampData,
    lampCount,
    gridData,
    gridWidth,
    gridHeight,
    originX,
    originZ,
    cellSize,
    maxPerTile,
    saturatedTiles,
  }
}

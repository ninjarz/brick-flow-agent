import { getBrickBounds } from './planUtils'
import { isAutoNightLight } from './sceneNightLights'
import type { BrickStructure, PlacedBrick } from '../types/bricks'

export type NearbyInteractiveProp =
  | {
      kind: 'lantern'
      brickId: string
      currentlyLit: boolean
      x: number
      y: number
      z: number
      distance: number
    }
  | {
      kind: 'bell'
      label: string
      x: number
      y: number
      z: number
      distance: number
    }

const BELL_KEYWORD = /(钟|鼓|bell|belfry|drum)/i
const LANTERN_MAX_XZ = 6.2
const LANTERN_MAX_Y = 7.5
const BELL_MAX_XZ = 10.5

export function createPropLookup(
  bricks: readonly PlacedBrick[],
  structures: readonly BrickStructure[] = [],
) {
  const cells = new Map<string, NearbyInteractiveProp[]>()
  const cell = (value: number) => Math.floor(value / BELL_MAX_XZ)
  const add = (prop: NearbyInteractiveProp) => {
    const key = `${cell(prop.x)},${cell(prop.z)}`
    const bucket = cells.get(key) ?? []
    bucket.push(prop)
    cells.set(key, bucket)
  }

  for (let i = 0; i < bricks.length; i += 1) {
    const brick = bricks[i]
    const isLamp = brick.emissiveLight !== undefined || isAutoNightLight(brick)
    if (!isLamp) continue
    const b = getBrickBounds(brick)
    if (!b) continue
    const cx = (b.minX + b.maxX) * 0.5
    const cy = (b.minY + b.maxY) * 0.5
    const cz = (b.minZ + b.maxZ) * 0.5
    add({ kind: 'lantern', brickId: brick.id, currentlyLit: brick.emissiveLight?.enabled ?? true, x: cx, y: cy, z: cz, distance: 0 })
  }

  // 2. Check nearby bell / drum towers by structure metadata.
  if (structures.some(s => BELL_KEYWORD.test(s.name + " " + s.description))) {
    const brickMap = new Map<string, PlacedBrick>()
    for (const brick of bricks) brickMap.set(brick.id, brick)
    for (const structure of structures) {
      if (!BELL_KEYWORD.test(`${structure.name} ${structure.description}`)) continue
      let sumX = 0
      let sumZ = 0
      let maxY = 0
      let count = 0
      for (const id of structure.brickIds) {
        const brick = brickMap.get(id)
        if (!brick) continue
        const b = getBrickBounds(brick)
        if (!b) continue
        sumX += (b.minX + b.maxX) * 0.5
        sumZ += (b.minZ + b.maxZ) * 0.5
        if (b.maxY > maxY) maxY = b.maxY
        count += 1
      }
      if (count === 0) continue
      const cx = sumX / count
      const cz = sumZ / count
      add({ kind: 'bell', label: structure.name, x: cx, y: Math.max(2, maxY * 0.45), z: cz, distance: 0 })
    }
  }

  return (pos: { x: number; y: number; z: number }) => {
    let best: NearbyInteractiveProp | undefined
    let score = Infinity
    const x = cell(pos.x)
    const z = cell(pos.z)
    for (let i = x - 1; i <= x + 1; i++) {
      for (let j = z - 1; j <= z + 1; j++) {
        const bucket = cells.get(`${i},${j}`)
        if (!bucket) continue
        for (const prop of bucket) {
          const bell = prop.kind === 'bell'
          if (!bell && Math.abs(prop.y - pos.y - 1.4) > LANTERN_MAX_Y) continue
          const distance = Math.hypot(prop.x - pos.x, prop.z - pos.z)
          if (distance > (bell ? BELL_MAX_XZ : LANTERN_MAX_XZ)) continue
          const priority = distance - (bell ? 2 : 0)
          if (priority >= score) continue
          best = { ...prop, distance }
          score = priority
        }
      }
    }
    return best
  }
}

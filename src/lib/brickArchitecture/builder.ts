import { brickById } from '../../data/basicBricks'
import type { BrickColor, BrickRotationQuarterTurns, PlacedBrick } from '../../types/bricks'
import { normalizeHorizontalStud, normalizeQuarterTurns, normalizeYStud } from '../brickUnits'
import { resolvePartColor } from '../colorIds'

const COLOR_FALLBACKS: Partial<Record<BrickColor, BrickColor[]>> = {
  'dark-gray': ['lego-72', 'gray', 'black'],
  'light-gray': ['lego-71', 'gray', 'white'],
  'dark-green': ['green', 'black'],
  'dark-blue': ['blue', 'black'],
  'reddish-brown': ['lego-70', 'brown', 'tan', 'black'],
  brown: ['reddish-brown', 'lego-70', 'tan', 'black'],
  'pearl-gold': ['lego-297', 'yellow', 'tan'],
  'trans-yellow': ['yellow', 'orange', 'white'],
  'trans-orange': ['orange', 'yellow', 'red'],
  'trans-blue': ['blue', 'cyan', 'white'],
  'trans-cyan': ['cyan', 'blue', 'white'],
  'trans-red': ['red', 'orange'],
  'trans-green': ['green', 'lime'],
  'trans-clear': ['white', 'gray'],
}

export const resolveValidPartColor = (partColors: readonly BrickColor[], requested: BrickColor): BrickColor => {
  const direct = resolvePartColor(partColors, requested)
  if (direct) return direct
  for (const candidate of COLOR_FALLBACKS[requested] ?? []) {
    const matched = resolvePartColor(partColors, candidate)
    if (matched) return matched
  }
  return partColors[0] ?? requested
}

export const ARCH_PLATE_H = 0.4
export const ARCH_BRICK_H = 1.2

export type ArchitectureTag = 'floor' | 'wall' | 'pillar' | 'stairs' | 'roof' | 'interior' | 'decor'

export type ArchitecturePlaceOptions = {
  tag?: ArchitectureTag
  /** 'error' (default) throws on occupancy overlap; 'skip' silently skips occupied cells. */
  onConflict?: 'error' | 'skip'
}

export type WallOpening = {
  /** Inclusive start along the wall axis (X for X-wall, Z for Z-wall). */
  from: number
  /** Exclusive end along the wall axis. */
  to: number
  /** Inclusive start Y (in studs) of the opening. */
  yStart: number
  /** Exclusive end Y (in studs) of the opening. */
  yEnd: number
  /** Optional translucent window color to fill the opening instead of leaving it open. */
  glazeColor?: BrickColor
}

export type WallSegmentSpec = {
  axis: 'x' | 'z'
  /** Fixed coordinate of the wall's minimum edge (z0 for X-wall, x0 for Z-wall). */
  fixed: number
  /** Inclusive start along the wall's length axis. */
  from: number
  /** Exclusive end along the wall's length axis. */
  to: number
  y0: number
  /** Number of standard brick courses (each 1.2 studs tall). */
  courses: number
  thickness?: 1 | 2
  color: BrickColor | ((pos: number, layer: number, length: number) => BrickColor)
  openings?: WallOpening[]
  tag?: ArchitectureTag
}

export type PillarSpec = {
  x: number
  z: number
  y0: number
  courses: number
  color: BrickColor
  baseColor?: BrickColor
  capitalColor?: BrickColor
  /** Use 2x2 round brick (hogwarts-ldraw-6143) instead of standard brick-2x2. */
  round?: boolean
  tag?: ArchitectureTag
}

export type StairsSpec = {
  /** Minimum X of the stair footprint. */
  x0: number
  /** Minimum Z of the stair footprint. */
  z0: number
  /** Width perpendicular to climb direction (in studs). */
  width: number
  /** Number of steps; each step rises 0.4 studs (1 plate) and advances 1 stud. */
  steps: number
  /** Direction the character walks while climbing UP the stairs. */
  climbDirection: '+x' | '-x' | '+z' | '-z'
  y0?: number
  color: BrickColor
  stepTrimColor?: BrickColor
  tag?: ArchitectureTag
}

type CellKey = string

const plateUnit = (yStud: number) => Math.round(yStud / ARCH_PLATE_H)

const resolveColor = (
  color: BrickColor | ((pos: number, layer: number, length: number) => BrickColor),
  pos: number,
  layer: number,
  length: number,
): BrickColor => (typeof color === 'function' ? color(pos, layer, length) : color)

/**
 * Occupancy-aware LEGO architecture builder.
 * Tracks every placed brick on a (1 stud X, 0.4 stud Y, 1 stud Z) integer grid
 * so overlapping parts are caught immediately during construction, and records
 * semantic tags (such as `roof`) for top-down cutaway views.
 */
export class ArchitectureBuilder {
  readonly prefix: string
  readonly bricks: PlacedBrick[] = []
  private readonly occupied = new Map<CellKey, string>()
  private readonly taggedIds = new Map<ArchitectureTag, string[]>()
  private seq = 1

  constructor(prefix: string) {
    this.prefix = prefix
  }

  getRoofBrickIds(): string[] {
    return [...(this.taggedIds.get('roof') ?? [])]
  }

  getBrickIdsByTag(tag: ArchitectureTag): string[] {
    return [...(this.taggedIds.get(tag) ?? [])]
  }

  private footprintCells(
    brickId: string,
    x: number,
    y: number,
    z: number,
    rot: BrickRotationQuarterTurns,
  ): CellKey[] {
    const def = brickById.get(brickId)
    if (!def) throw new Error(`ArchitectureBuilder: unknown brickId "${brickId}"`)
    const w = rot % 2 === 0 ? def.footprint.widthStuds : def.footprint.depthStuds
    const d = rot % 2 === 0 ? def.footprint.depthStuds : def.footprint.widthStuds
    const pStart = plateUnit(y)
    const pCount = Math.max(1, plateUnit(def.footprint.heightStuds))
    const keys: CellKey[] = []
    for (let dx = 0; dx < w; dx += 1) {
      for (let dz = 0; dz < d; dz += 1) {
        for (let dp = 0; dp < pCount; dp += 1) {
          keys.push(`${x + dx},${pStart + dp},${z + dz}`)
        }
      }
    }
    return keys
  }

  place(
    brickId: string,
    color: BrickColor,
    x: number,
    y: number,
    z: number,
    rot: BrickRotationQuarterTurns = 0,
    options: ArchitecturePlaceOptions = {},
  ): PlacedBrick | undefined {
    const nx = normalizeHorizontalStud(x)
    const ny = normalizeYStud(y)
    const nz = normalizeHorizontalStud(z)
    const nrot = normalizeQuarterTurns(rot)
    const cells = this.footprintCells(brickId, nx, ny, nz, nrot)

    for (const cell of cells) {
      const existing = this.occupied.get(cell)
      if (existing) {
        if (options.onConflict === 'skip') return undefined
        throw new Error(
          `ArchitectureBuilder("${this.prefix}"): overlap placing ${brickId} at (${nx}, ${ny}, ${nz}) rot=${nrot} — cell [${cell}] already occupied by ${existing}`,
        )
      }
    }

    const def = brickById.get(brickId)
    if (!def) throw new Error(`ArchitectureBuilder: unknown brickId "${brickId}"`)
    const validColor = resolveValidPartColor(def.colors, color)

    const id = `${this.prefix}-${this.seq++}`
    const brick: PlacedBrick = {
      id,
      brickId,
      color: validColor,
      pose: { xStud: nx, yStud: ny, zStud: nz, rotationQuarterTurns: nrot },
    }
    this.bricks.push(brick)
    for (const cell of cells) this.occupied.set(cell, id)
    if (options.tag) {
      const list = this.taggedIds.get(options.tag)
      if (list) list.push(id)
      else this.taggedIds.set(options.tag, [id])
    }
    return brick
  }

  /** Tiles any integer rectangle [x0, x1) x [z0, z1) with interlocking studded plates (0.4H). */
  plateFloor(
    x0: number,
    x1: number,
    z0: number,
    z1: number,
    y: number,
    color: BrickColor | ((x: number, z: number) => BrickColor),
    options: ArchitecturePlaceOptions = {},
  ): void {
    const tag = options.tag ?? 'floor'
    let z = z0
    let rowIdx = 0
    while (z < z1) {
      const remZ = z1 - z
      const use4 = remZ >= 4 && rowIdx % 2 === 0
      const stepZ = use4 ? 4 : remZ >= 2 ? 2 : 1
      let x = x0
      while (x < x1) {
        const remX = x1 - x
        const c = typeof color === 'function' ? color(x, z) : color
        if (stepZ === 4 && remX >= 6) {
          this.place('plate-4x6', c, x, y, z, 0, { ...options, tag })
          x += 6
        } else if (stepZ === 4) {
          // Fill remaining width with two 2-deep strips
          for (const dz of [0, 2]) {
            const c2 = typeof color === 'function' ? color(x, z + dz) : color
            if (remX >= 4) this.place('plate-2x4', c2, x, y, z + dz, 0, { ...options, tag })
            else if (remX >= 2) this.place('plate-2x2', c2, x, y, z + dz, 0, { ...options, tag })
            else this.place('plate-1x2', c2, x, y, z + dz, 1, { ...options, tag })
          }
          x += remX >= 4 ? 4 : remX >= 2 ? 2 : 1
        } else if (stepZ === 2) {
          if (remX >= 8) { this.place('plate-2x8', c, x, y, z, 0, { ...options, tag }); x += 8 }
          else if (remX >= 6) { this.place('plate-2x6', c, x, y, z, 0, { ...options, tag }); x += 6 }
          else if (remX >= 4) { this.place('plate-2x4', c, x, y, z, 0, { ...options, tag }); x += 4 }
          else if (remX >= 2) { this.place('plate-2x2', c, x, y, z, 0, { ...options, tag }); x += 2 }
          else { this.place('plate-1x2', c, x, y, z, 1, { ...options, tag }); x += 1 }
        } else {
          if (remX >= 4) { this.place('plate-1x4', c, x, y, z, 0, { ...options, tag }); x += 4 }
          else if (remX >= 2) { this.place('plate-1x2', c, x, y, z, 0, { ...options, tag }); x += 2 }
          else { this.place('plate-1x1', c, x, y, z, 0, { ...options, tag }); x += 1 }
        }
      }
      z += stepZ
      rowIdx += 1
    }
  }

  /**
   * Builds a 2-plate-thick (0.8 stud) cross-interlocked spanning ceiling/floor slab
   * over [x0, x1) x [z0, z1). Layer 1 runs along X with staggered seams; Layer 2 runs
   * along Z with staggered seams. Every piece bonds into one single rigid LEGO component
   * with 0 unsupported bricks over arbitrarily wide open interiors.
   */
  spanningDeck(
    x0: number,
    x1: number,
    z0: number,
    z1: number,
    yBase: number,
    color: BrickColor,
    options: ArchitecturePlaceOptions = {},
  ): void {
    const tag = options.tag ?? 'roof'
    // Layer 1 (yBase): strips along X (rot = 0), odd rows staggered by 4 studs in X
    let z = z0
    let row = 0
    while (z < z1) {
      const remZ = z1 - z
      const stepZ = remZ >= 2 ? 2 : 1
      let x = x0
      if (row % 2 === 1 && x1 - x >= 6) {
        this.place(stepZ === 2 ? 'plate-2x4' : 'plate-1x4', color, x, yBase, z, 0, { ...options, tag })
        x += 4
      }
      while (x < x1) {
        const remX = x1 - x
        if (stepZ === 2) {
          if (remX >= 8) { this.place('plate-2x8', color, x, yBase, z, 0, { ...options, tag }); x += 8 }
          else if (remX >= 6) { this.place('plate-2x6', color, x, yBase, z, 0, { ...options, tag }); x += 6 }
          else if (remX >= 4) { this.place('plate-2x4', color, x, yBase, z, 0, { ...options, tag }); x += 4 }
          else if (remX >= 2) { this.place('plate-2x2', color, x, yBase, z, 0, { ...options, tag }); x += 2 }
          else { this.place('plate-1x2', color, x, yBase, z, 1, { ...options, tag }); x += 1 }
        } else {
          if (remX >= 4) { this.place('plate-1x4', color, x, yBase, z, 0, { ...options, tag }); x += 4 }
          else if (remX >= 2) { this.place('plate-1x2', color, x, yBase, z, 0, { ...options, tag }); x += 2 }
          else { this.place('plate-1x1', color, x, yBase, z, 0, { ...options, tag }); x += 1 }
        }
      }
      z += stepZ
      row += 1
    }

    // Layer 2 (yBase + 0.4): strips along Z (rot = 1), odd columns staggered by 4 studs in Z
    const yTop = normalizeYStud(yBase + ARCH_PLATE_H)
    let x = x0
    let col = 0
    while (x < x1) {
      const remX = x1 - x
      const stepX = remX >= 2 ? 2 : 1
      let cz = z0
      if (col % 2 === 1 && z1 - cz >= 6) {
        this.place(stepX === 2 ? 'plate-2x4' : 'plate-1x4', color, x, yTop, cz, 1, { ...options, tag })
        cz += 4
      }
      while (cz < z1) {
        const remZ = z1 - cz
        if (stepX === 2) {
          if (remZ >= 8) { this.place('plate-2x8', color, x, yTop, cz, 1, { ...options, tag }); cz += 8 }
          else if (remZ >= 6) { this.place('plate-2x6', color, x, yTop, cz, 1, { ...options, tag }); cz += 6 }
          else if (remZ >= 4) { this.place('plate-2x4', color, x, yTop, cz, 1, { ...options, tag }); cz += 4 }
          else if (remZ >= 2) { this.place('plate-2x2', color, x, yTop, cz, 0, { ...options, tag }); cz += 2 }
          else { this.place('plate-1x2', color, x, yTop, cz, 0, { ...options, tag }); cz += 1 }
        } else {
          if (remZ >= 4) { this.place('plate-1x4', color, x, yTop, cz, 1, { ...options, tag }); cz += 4 }
          else if (remZ >= 2) { this.place('plate-1x2', color, x, yTop, cz, 1, { ...options, tag }); cz += 2 }
          else { this.place('plate-1x1', color, x, yTop, cz, 0, { ...options, tag }); cz += 1 }
        }
      }
      x += stepX
      col += 1
    }
  }

  /**
   * Builds a staggered 1-stud or 2-stud thick wall with optional doorways and glazed high windows.
   * Automatically bridges over openings when courses continue above `opening.yEnd`.
   */
  wallSegment(spec: WallSegmentSpec): void {
    const thickness = spec.thickness ?? 2
    const tag = spec.tag ?? 'wall'
    const openings = spec.openings ?? []
    const isX = spec.axis === 'x'
    const rot: BrickRotationQuarterTurns = isX ? 0 : 1

    const placeRun = (start: number, end: number, y: number, layer: number, glazeColor?: BrickColor) => {
      if (end <= start) return
      let pos = start
      if (!glazeColor && layer % 2 === 1 && end - start >= (thickness === 2 ? 4 : 2)) {
        const lead = thickness === 2 ? 2 : 1
        const id = thickness === 2 ? 'brick-2x2' : 'brick-1x1'
        const c = resolveColor(spec.color, pos, layer, lead)
        this.place(id, c, isX ? pos : spec.fixed, y, isX ? spec.fixed : pos, 0, { tag })
        pos += lead
      }
      while (pos < end) {
        const rem = end - pos
        const c = glazeColor ?? resolveColor(spec.color, pos, layer, Math.min(rem, 4))
        if (thickness === 2) {
          if (glazeColor) {
            // Glazed window pane recessed cleanly inside the 2-stud wall thickness (centered on outer/inner stud)
            const len = rem >= 4 ? 4 : rem >= 2 ? 2 : 1
            const id = len === 4 ? 'brick-1x4' : len === 2 ? 'brick-1x2' : 'brick-1x1'
            this.place(id, c, isX ? pos : spec.fixed, y, isX ? spec.fixed : pos, len === 1 ? 0 : rot, { tag })
            this.place(id, c, isX ? pos : spec.fixed + 1, y, isX ? spec.fixed + 1 : pos, len === 1 ? 0 : rot, { tag })
            pos += len
          } else if (rem >= 4) {
            this.place('brick-2x4', c, isX ? pos : spec.fixed, y, isX ? spec.fixed : pos, rot, { tag })
            pos += 4
          } else if (rem >= 2) {
            this.place('brick-2x2', c, isX ? pos : spec.fixed, y, isX ? spec.fixed : pos, 0, { tag })
            pos += 2
          } else {
            this.place('brick-1x2', c, isX ? pos : spec.fixed, y, isX ? spec.fixed : pos, isX ? 1 : 0, { tag })
            pos += 1
          }
        } else {
          if (rem >= 4) {
            this.place('brick-1x4', c, isX ? pos : spec.fixed, y, isX ? spec.fixed : pos, rot, { tag })
            pos += 4
          } else if (rem >= 2) {
            this.place('brick-1x2', c, isX ? pos : spec.fixed, y, isX ? spec.fixed : pos, rot, { tag })
            pos += 2
          } else {
            this.place('brick-1x1', c, isX ? pos : spec.fixed, y, isX ? spec.fixed : pos, 0, { tag })
            pos += 1
          }
        }
      }
    }

    for (let layer = 0; layer < spec.courses; layer += 1) {
      const y = normalizeYStud(spec.y0 + layer * ARCH_BRICK_H)
      const activeOpenings = openings
        .filter((o) => y >= o.yStart - 1e-4 && y < o.yEnd - 1e-4)
        .sort((a, b) => a.from - b.from)

      if (activeOpenings.length === 0) {
        placeRun(spec.from, spec.to, y, layer)
        continue
      }

      let cursor = spec.from
      for (const opening of activeOpenings) {
        const oFrom = Math.max(spec.from, opening.from)
        const oTo = Math.min(spec.to, opening.to)
        if (oFrom > cursor) placeRun(cursor, oFrom, y, layer)
        if (opening.glazeColor && oTo > oFrom) {
          placeRun(oFrom, oTo, y, layer, opening.glazeColor)
        }
        cursor = Math.max(cursor, oTo)
      }
      if (cursor < spec.to) placeRun(cursor, spec.to, y, layer)
    }
  }

  /** Builds a 2x2 architectural column with optional contrasting plinth base and capital. */
  pillar(spec: PillarSpec): void {
    const tag = spec.tag ?? 'pillar'
    const brickId = spec.round ? 'hogwarts-ldraw-6143' : 'brick-2x2'
    for (let layer = 0; layer < spec.courses; layer += 1) {
      const y = normalizeYStud(spec.y0 + layer * ARCH_BRICK_H)
      const isBase = layer === 0 && spec.baseColor !== undefined
      const isCap = layer === spec.courses - 1 && spec.capitalColor !== undefined
      const c = isBase ? spec.baseColor! : isCap ? spec.capitalColor! : spec.color
      this.place(isBase || isCap ? 'brick-2x2' : brickId, c, spec.x, y, spec.z, 0, { tag })
    }
  }

  /**
   * Builds a solid, walkable staircase where every step rises 1 plate (0.4 studs),
   * staying well below the 0.85-stud character step-up limit with 0 floating bricks.
   */
  stairs(spec: StairsSpec): void {
    const tag = spec.tag ?? 'stairs'
    const y0 = spec.y0 ?? 0
    for (let step = 0; step < spec.steps; step += 1) {
      const layerY = normalizeYStud(y0 + step * ARCH_PLATE_H)
      const c = step === spec.steps - 1 && spec.stepTrimColor ? spec.stepTrimColor : spec.color
      if (spec.climbDirection === '+z') {
        this.plateFloor(spec.x0, spec.x0 + spec.width, spec.z0 + step, spec.z0 + spec.steps, layerY, c, { tag })
      } else if (spec.climbDirection === '-z') {
        this.plateFloor(spec.x0, spec.x0 + spec.width, spec.z0, spec.z0 + spec.steps - step, layerY, c, { tag })
      } else if (spec.climbDirection === '+x') {
        this.plateFloor(spec.x0 + step, spec.x0 + spec.steps, spec.z0, spec.z0 + spec.width, layerY, c, { tag })
      } else {
        this.plateFloor(spec.x0, spec.x0 + spec.steps - step, spec.z0, spec.z0 + spec.width, layerY, c, { tag })
      }
    }
  }
}

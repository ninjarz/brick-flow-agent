import type { BrickColor, BrickRotationQuarterTurns } from '../../types/bricks'
import { ARCH_BRICK_H, ARCH_PLATE_H, type ArchitectureBuilder, type WallOpening } from './builder'

const roundY = (y: number) => Math.round(y * 10) / 10

export type ScreenWallSpec = {
  axis: 'x' | 'z'
  fixed: number
  from: number
  to: number
  y0: number
  courses?: number
  baseColor?: BrickColor
  wallColor?: BrickColor
  copingColor?: BrickColor
  window?: { from: number; to: number; yOffset?: number; heightCourses?: number; frameColor?: BrickColor }
}

/**
 * Builds an oriental garden screen wall (照壁 / 漏窗景墙) with a stone plinth,
 * plaster body, optional framed viewing aperture (借景漏窗), and pitched tile coping.
 */
export function buildScreenWall(b: ArchitectureBuilder, spec: ScreenWallSpec): void {
  const courses = Math.max(3, spec.courses ?? 4)
  const baseColor = spec.baseColor ?? 'gray'
  const wallColor = spec.wallColor ?? 'tan'
  const copingColor = spec.copingColor ?? 'lego-72'
  const isX = spec.axis === 'x'

  // Plinth base (1 plate wider in appearance via contrasting stone foot)
  if (isX) b.plateFloor(spec.from, spec.to, spec.fixed, spec.fixed + 2, spec.y0, baseColor, { tag: 'wall' })
  else b.plateFloor(spec.fixed, spec.fixed + 2, spec.from, spec.to, spec.y0, baseColor, { tag: 'wall' })

  const wallY0 = roundY(spec.y0 + ARCH_PLATE_H)
  const openings: WallOpening[] = []
  if (spec.window && spec.window.to > spec.window.from) {
    const wy0 = roundY(wallY0 + (spec.window.yOffset ?? 1) * ARCH_BRICK_H)
    const wy1 = roundY(wy0 + (spec.window.heightCourses ?? 2) * ARCH_BRICK_H)
    openings.push({ from: spec.window.from, to: spec.window.to, yStart: wy0, yEnd: wy1 })
  }

  b.wallSegment({
    axis: spec.axis,
    fixed: spec.fixed,
    from: spec.from,
    to: spec.to,
    y0: wallY0,
    courses,
    thickness: 2,
    color: (_, layer) => (layer === 0 ? baseColor : wallColor),
    openings,
    tag: 'wall',
  })

  // Optional dark timber frame mullions inside the aperture (leaving clear sightline)
  const topY = roundY(wallY0 + courses * ARCH_BRICK_H)
  // Pitched tile coping along the top of the screen wall
  if (isX) {
    b.plateFloor(spec.from, spec.to, spec.fixed, spec.fixed + 2, topY, 'brown', { tag: 'wall' })
    const capY = roundY(topY + ARCH_PLATE_H)
    for (let x = spec.from; x < spec.to; ) {
      const rem = spec.to - x
      if (rem >= 2) {
        b.place('slope-2x2', copingColor, x, capY, spec.fixed, 0, { tag: 'wall', onConflict: 'skip' })
        x += 2
      } else {
        b.place('brick-1x2', copingColor, x, capY, spec.fixed, 1, { tag: 'wall', onConflict: 'skip' })
        x += 1
      }
    }
  } else {
    b.plateFloor(spec.fixed, spec.fixed + 2, spec.from, spec.to, topY, 'brown', { tag: 'wall' })
    const capY = roundY(topY + ARCH_PLATE_H)
    for (let z = spec.from; z < spec.to; ) {
      const rem = spec.to - z
      if (rem >= 2) {
        b.place('slope-2x2', copingColor, spec.fixed, capY, z, 1, { tag: 'wall', onConflict: 'skip' })
        z += 2
      } else {
        b.place('brick-1x2', copingColor, spec.fixed, capY, z, 0, { tag: 'wall', onConflict: 'skip' })
        z += 1
      }
    }
  }
}

export type ClerestoryTransomSpec = {
  axis: 'x' | 'z'
  fixed: number
  bays: readonly (readonly [number, number])[]
  y0: number
  courses?: number
  beamColor?: BrickColor
  latticeColor?: BrickColor
  tag?: 'wall' | 'roof'
}

/**
 * Builds rhythmic clerestory transom screens (高侧窗屏 / 朱漆格栅眉) between upper columns,
 * creating light-and-shadow rhythm while keeping lower aisles completely open.
 */
export function buildClerestoryTransom(b: ArchitectureBuilder, spec: ClerestoryTransomSpec): void {
  const courses = Math.max(3, spec.courses ?? 4)
  const beamColor = spec.beamColor ?? 'brown'
  const latticeColor = spec.latticeColor ?? 'red'
  const tag = spec.tag ?? 'wall'

  for (const [from, to] of spec.bays) {
    if (to - from < 2) continue
    const openings: WallOpening[] = []
    if (to - from >= 4) {
      openings.push({
        from: from + 1,
        to: to - 1,
        yStart: roundY(spec.y0 + ARCH_BRICK_H),
        yEnd: roundY(spec.y0 + (courses - 1) * ARCH_BRICK_H),
      })
    }
    b.wallSegment({
      axis: spec.axis,
      fixed: spec.fixed,
      from,
      to,
      y0: spec.y0,
      courses,
      thickness: 1,
      color: (_, layer) => (layer === 0 || layer === courses - 1 ? beamColor : latticeColor),
      openings,
      tag,
    })
  }
}

export type LanternPostSpec = {
  x: number
  z: number
  y0: number
  style: 'stone' | 'timber'
  heightCourses?: number
  glowColor?: BrickColor
  capColor?: BrickColor
}

/**
 * Builds a grounded oriental stone garden lantern (石灯笼) or timber quay lantern post (木灯柱).
 * All parts stack coaxially on a 2x2 plinth so zero parts ever float.
 */
export function buildLanternPost(b: ArchitectureBuilder, spec: LanternPostSpec): void {
  const glow = spec.glowColor ?? 'yellow'
  const cap = spec.capColor ?? 'lego-72'
  const courses = Math.max(2, spec.heightCourses ?? (spec.style === 'stone' ? 2 : 3))

  if (spec.style === 'stone') {
    b.place('plate-2x2', 'gray', spec.x, spec.y0, spec.z, 0, { tag: 'decor' })
    let y = roundY(spec.y0 + ARCH_PLATE_H)
    for (let i = 0; i < courses - 1; i += 1) {
      b.place('brick-round-2x2-axle', 'gray', spec.x, y, spec.z, 0, { tag: 'decor' })
      y = roundY(y + ARCH_BRICK_H)
    }
    b.place('brick-round-1x1', glow, spec.x, y, spec.z, 0, { tag: 'decor' })
    b.place('cone-2x2', cap, spec.x, roundY(y + ARCH_BRICK_H), spec.z, 0, { tag: 'decor' })
    return
  }

  // Timber lantern post: stone foot + timber shaft + warm lantern crown + eaves cap
  b.place('plate-2x2', 'gray', spec.x, spec.y0, spec.z, 0, { tag: 'decor' })
  let y = roundY(spec.y0 + ARCH_PLATE_H)
  for (let i = 0; i < courses; i += 1) {
    b.place(i === 0 ? 'brick-2x2' : 'brick-round-2x2-axle', i === 0 ? 'lego-72' : 'brown', spec.x, y, spec.z, 0, { tag: 'decor' })
    y = roundY(y + ARCH_BRICK_H)
  }
  b.place('brick-2x2', glow, spec.x, y, spec.z, 0, { tag: 'decor' })
  b.place('plate-2x2', 'red', spec.x, roundY(y + ARCH_BRICK_H), spec.z, 0, { tag: 'decor' })
  b.place('cone-2x2', cap, spec.x, roundY(y + ARCH_BRICK_H + ARCH_PLATE_H), spec.z, 0, { tag: 'decor' })
}

export type WatersideQuaySpec = {
  x0: number
  x1: number
  z0: number
  z1: number
  y0: number
  /** Side that steps down toward the water; bollards sit on the opposite flank or corners. */
  stepSide?: '+x' | '-x' | '+z' | '-z'
  stoneColor?: BrickColor
  trimColor?: BrickColor
  bollards?: readonly (readonly [number, number])[]
}

/**
 * Builds a waterside masonry quay (临水石埠) with walkable 0.4-stud steps and mooring bollards (拴船桩).
 */
export function buildWatersideQuay(b: ArchitectureBuilder, spec: WatersideQuaySpec): void {
  const stone = spec.stoneColor ?? 'gray'
  const trim = spec.trimColor ?? 'tan'
  b.plateFloor(spec.x0, spec.x1, spec.z0, spec.z1, spec.y0, stone, { tag: 'floor', onConflict: 'skip' })
  const upperY = roundY(spec.y0 + ARCH_PLATE_H)
  if (spec.stepSide === '+z' && spec.z1 - spec.z0 >= 4) {
    b.plateFloor(spec.x0, spec.x1, spec.z0, spec.z1 - 2, upperY, trim, { tag: 'floor', onConflict: 'skip' })
  } else if (spec.stepSide === '-z' && spec.z1 - spec.z0 >= 4) {
    b.plateFloor(spec.x0, spec.x1, spec.z0 + 2, spec.z1, upperY, trim, { tag: 'floor', onConflict: 'skip' })
  } else if (spec.stepSide === '+x' && spec.x1 - spec.x0 >= 4) {
    b.plateFloor(spec.x0, spec.x1 - 2, spec.z0, spec.z1, upperY, trim, { tag: 'floor', onConflict: 'skip' })
  } else if (spec.stepSide === '-x' && spec.x1 - spec.x0 >= 4) {
    b.plateFloor(spec.x0 + 2, spec.x1, spec.z0, spec.z1, upperY, trim, { tag: 'floor', onConflict: 'skip' })
  }
  const bollardY = spec.stepSide ? roundY(upperY + ARCH_PLATE_H) : upperY
  for (const [bx, bz] of spec.bollards ?? []) {
    const post = b.place('brick-round-2x2-axle', 'brown', bx, bollardY, bz, 0, { tag: 'decor', onConflict: 'skip' })
    if (post) {
      b.place('plate-2x2', 'lego-72', bx, roundY(bollardY + ARCH_BRICK_H), bz, 0, { tag: 'decor', onConflict: 'skip' })
    }
  }
}

export type PitchedRoofDeckSpec = {
  x0: number
  x1: number
  z0: number
  z1: number
  yBase: number
  ridgeAxis: 'x' | 'z'
  deckColor?: BrickColor
  tileColor?: BrickColor
  ridgeColor?: BrickColor
  singleSlopeFacing?: BrickRotationQuarterTurns
}

/**
 * Builds an interlocking roof slab with pitched slopes and optional ridge cap.
 * Every piece is tagged `roof` so auto-cutaway hides it cleanly when inspecting interiors.
 */
export function buildPitchedRoofDeck(b: ArchitectureBuilder, spec: PitchedRoofDeckSpec): void {
  const deckColor = spec.deckColor ?? 'brown'
  const tileColor = spec.tileColor ?? 'lego-72'
  const ridgeColor = spec.ridgeColor ?? 'gray'
  const roof = { tag: 'roof' as const }

  b.spanningDeck(spec.x0, spec.x1, spec.z0, spec.z1, spec.yBase, deckColor, roof)
  const slopeY = roundY(spec.yBase + 2 * ARCH_PLATE_H)

  if (spec.singleSlopeFacing !== undefined) {
    for (let x = spec.x0; x < spec.x1; x += 2) {
      for (let z = spec.z0; z < spec.z1; z += 2) {
        if (x + 2 <= spec.x1 && z + 2 <= spec.z1) {
          b.place('slope-2x2', tileColor, x, slopeY, z, spec.singleSlopeFacing, { ...roof, onConflict: 'skip' })
        }
      }
    }
    return
  }

  if (spec.ridgeAxis === 'x') {
    const midZ = (spec.z0 + spec.z1) / 2
    for (let x = spec.x0; x < spec.x1; x += 2) {
      for (let z = spec.z0; z < spec.z1; z += 2) {
        if (x + 2 > spec.x1 || z + 2 > spec.z1) continue
        const rot: BrickRotationQuarterTurns = z + 1 < midZ ? 0 : 2
        b.place('slope-2x2', tileColor, x, slopeY, z, rot, { ...roof, onConflict: 'skip' })
      }
    }
    const ridgeZ = Math.floor(midZ) - 1
    if (ridgeZ >= spec.z0 && ridgeZ + 2 <= spec.z1) {
      for (let x = spec.x0; x < spec.x1; x += 2) {
        if (x + 2 <= spec.x1) {
          b.place('plate-2x2', ridgeColor, x, roundY(slopeY + ARCH_BRICK_H), ridgeZ, 0, { ...roof, onConflict: 'skip' })
        }
      }
    }
  } else {
    const midX = (spec.x0 + spec.x1) / 2
    for (let x = spec.x0; x < spec.x1; x += 2) {
      for (let z = spec.z0; z < spec.z1; z += 2) {
        if (x + 2 > spec.x1 || z + 2 > spec.z1) continue
        const rot: BrickRotationQuarterTurns = x + 1 < midX ? 3 : 1
        b.place('slope-2x2', tileColor, x, slopeY, z, rot, { ...roof, onConflict: 'skip' })
      }
    }
    const ridgeX = Math.floor(midX) - 1
    if (ridgeX >= spec.x0 && ridgeX + 2 <= spec.x1) {
      for (let z = spec.z0; z < spec.z1; z += 2) {
        if (z + 2 <= spec.z1) {
          b.place('plate-2x2', ridgeColor, ridgeX, roundY(slopeY + ARCH_BRICK_H), z, 0, { ...roof, onConflict: 'skip' })
        }
      }
    }
  }
}

export type StiltPavilionSpec = {
  x0: number
  z0: number
  width: number
  depth: number
  y0: number
  pillarCourses?: number
  deckColor?: BrickColor
  pillarColor?: BrickColor
  tileColor?: BrickColor
  /** Optional single-side back railing so the pavilion stays open toward the view. */
  backRailSide?: 'north' | 'south' | 'east' | 'west'
  singleSlopeFacing?: BrickRotationQuarterTurns
}

/**
 * Builds a light-footprint waterside or wetland pavilion (轻建筑·临水亭/候渡亭)
 * with slender timber columns, open sightlines, optional single-side bench/rail,
 * and auto-tagged pitched roof.
 */
export function buildStiltPavilion(b: ArchitectureBuilder, spec: StiltPavilionSpec): void {
  const x1 = spec.x0 + spec.width
  const z1 = spec.z0 + spec.depth
  const pillarCourses = Math.max(5, spec.pillarCourses ?? 6)
  const deckColor = spec.deckColor ?? 'tan'
  const pillarColor = spec.pillarColor ?? 'brown'
  const tileColor = spec.tileColor ?? 'lego-72'

  b.plateFloor(spec.x0, x1, spec.z0, z1, spec.y0, deckColor, { tag: 'floor' })
  const floorTop = roundY(spec.y0 + ARCH_PLATE_H)

  const xs = [spec.x0, x1 - 2]
  const zs = [spec.z0, z1 - 2]
  for (const x of xs) {
    for (const z of zs) {
      b.pillar({ x, z, y0: floorTop, courses: pillarCourses, color: pillarColor, baseColor: 'gray', capitalColor: 'red', round: true })
    }
  }

  // Optional low back railing (1 course tall) so three sides remain completely open
  if (spec.backRailSide === 'north' && spec.width > 4) {
    b.wallSegment({ axis: 'x', fixed: spec.z0, from: spec.x0 + 2, to: x1 - 2, y0: floorTop, courses: 1, thickness: 1, color: pillarColor, tag: 'decor' })
  } else if (spec.backRailSide === 'south' && spec.width > 4) {
    b.wallSegment({ axis: 'x', fixed: z1 - 1, from: spec.x0 + 2, to: x1 - 2, y0: floorTop, courses: 1, thickness: 1, color: pillarColor, tag: 'decor' })
  } else if (spec.backRailSide === 'west' && spec.depth > 4) {
    b.wallSegment({ axis: 'z', fixed: spec.x0, from: spec.z0 + 2, to: z1 - 2, y0: floorTop, courses: 1, thickness: 1, color: pillarColor, tag: 'decor' })
  } else if (spec.backRailSide === 'east' && spec.depth > 4) {
    b.wallSegment({ axis: 'z', fixed: x1 - 1, from: spec.z0 + 2, to: z1 - 2, y0: floorTop, courses: 1, thickness: 1, color: pillarColor, tag: 'decor' })
  }

  const roofBase = roundY(floorTop + pillarCourses * ARCH_BRICK_H)
  buildPitchedRoofDeck(b, {
    x0: spec.x0,
    x1,
    z0: spec.z0,
    z1,
    yBase: roofBase,
    ridgeAxis: spec.width >= spec.depth ? 'x' : 'z',
    deckColor: pillarColor,
    tileColor,
    singleSlopeFacing: spec.singleSlopeFacing,
  })
}

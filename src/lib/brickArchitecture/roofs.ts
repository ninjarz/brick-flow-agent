import type { BrickColor, BrickRotationQuarterTurns } from '../../types/bricks'
import { normalizeYStud } from '../brickUnits'
import { ARCH_BRICK_H, ARCH_PLATE_H, type ArchitectureBuilder } from './builder'

export type ChineseGableRoofSpec = {
  /** Outer roof footprint [x0, x1) x [z0, z1) resting on the wall/pillar top at `yBase`. */
  x0: number
  x1: number
  z0: number
  z1: number
  /** Elevation of the top of the supporting perimeter walls/columns. */
  yBase: number
  /** Ridge orientation: 'x' runs along X (gable ends at x0/x1); 'z' runs along Z. */
  ridgeAxis: 'x' | 'z'
  roofColor: BrickColor
  trimColor?: BrickColor
  gableColor?: BrickColor
  beamColor?: BrickColor
  /** Enable a grand double-eaved Chinese palace roof (重檐歇山顶) when footprint is large enough (default true). */
  doubleEave?: boolean
  /** Optional clerestory window color on the upper drum of a double-eaved roof. */
  drumGlazeColor?: BrickColor
  /** Maximum number of upper pitched slope tiers (defaults to full convergence to a sharp 2-stud ridge). */
  maxTiers?: number
  /** Optional hanging interior lanterns suspended cleanly from the ceiling plate deck. */
  lanternPositions?: Array<{ x: number; z: number; dropCourses?: number; glowColor?: BrickColor; frameColor?: BrickColor }>
}

const placePitchedRoofBlock = (
  builder: ArchitectureBuilder,
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  yStart: number,
  ridgeAxis: 'x' | 'z',
  roofColor: BrickColor,
  trimColor: BrickColor,
  gableColor: BrickColor,
  maxTiers?: number,
): number => {
  const span = ridgeAxis === 'x' ? z1 - z0 : x1 - x0
  // Converge all the way until the two opposing 2-stud slopes meet back-to-back (remaining === 4 -> 2-stud ridge on top)
  const fullConvergeSteps = Math.max(1, Math.floor((span - 2) / 2))
  const steps = Math.min(maxTiers ?? fullConvergeSteps, fullConvergeSteps)

  let currentY = yStart
  for (let tier = 0; tier < steps; tier += 1) {
    const inset = tier
    const remaining = span - inset * 2
    if (remaining < 4) break

    if (ridgeAxis === 'x') {
      const zNorth = z0 + inset
      const zSouth = z1 - inset - 2
      for (let x = x0; x + 2 <= x1; x += 2) {
        const isEdge = x === x0 || x + 2 >= x1
        const c = isEdge && tier === 0 ? trimColor : roofColor
        builder.place('slope-2x2', c, x, currentY, zNorth, 0, { tag: 'roof', onConflict: 'skip' })
        builder.place('slope-2x2', c, x, currentY, zSouth, 2, { tag: 'roof', onConflict: 'skip' })
      }
      if (remaining > 4) {
        const innerZ0 = zNorth + 2
        const innerZ1 = zSouth
        builder.wallSegment({
          axis: 'z',
          fixed: x0,
          from: innerZ0,
          to: innerZ1,
          y0: currentY,
          courses: 1,
          thickness: 2,
          color: gableColor,
          tag: 'roof',
        })
        builder.wallSegment({
          axis: 'z',
          fixed: x1 - 2,
          from: innerZ0,
          to: innerZ1,
          y0: currentY,
          courses: 1,
          thickness: 2,
          color: gableColor,
          tag: 'roof',
        })
      }
    } else {
      const xWest = x0 + inset
      const xEast = x1 - inset - 2
      for (let z = z0; z + 2 <= z1; z += 2) {
        const isEdge = z === z0 || z + 2 >= z1
        const c = isEdge && tier === 0 ? trimColor : roofColor
        builder.place('slope-2x2', c, xWest, currentY, z, 3, { tag: 'roof', onConflict: 'skip' })
        builder.place('slope-2x2', c, xEast, currentY, z, 1, { tag: 'roof', onConflict: 'skip' })
      }
      if (remaining > 4) {
        const innerX0 = xWest + 2
        const innerX1 = xEast
        builder.wallSegment({
          axis: 'x',
          fixed: z0,
          from: innerX0,
          to: innerX1,
          y0: currentY,
          courses: 1,
          thickness: 2,
          color: gableColor,
          tag: 'roof',
        })
        builder.wallSegment({
          axis: 'x',
          fixed: z1 - 2,
          from: innerX0,
          to: innerX1,
          y0: currentY,
          courses: 1,
          thickness: 2,
          color: gableColor,
          tag: 'roof',
        })
      }
    }
    currentY = normalizeYStud(currentY + ARCH_BRICK_H)
  }

  // Cap the sharp ridge crest (2 studs wide when fully converged) with golden ridge beam, chiwen finials & central pagoda spire
  const finalInset = steps
  const ridgeZ0 = ridgeAxis === 'x' ? z0 + finalInset : z0
  const ridgeZ1 = ridgeAxis === 'x' ? z1 - finalInset : z1
  const ridgeX0 = ridgeAxis === 'x' ? x0 : x0 + finalInset
  const ridgeX1 = ridgeAxis === 'x' ? x1 : x1 - finalInset

  if (ridgeX1 > ridgeX0 && ridgeZ1 > ridgeZ0) {
    const ridgeSpan = ridgeAxis === 'x' ? ridgeZ1 - ridgeZ0 : ridgeX1 - ridgeX0
    if (ridgeSpan <= 2) {
      builder.plateFloor(ridgeX0, ridgeX1, ridgeZ0, ridgeZ1, currentY, trimColor, { tag: 'roof', onConflict: 'skip' })
      const crestY = normalizeYStud(currentY + ARCH_PLATE_H)
      if (ridgeAxis === 'x' && ridgeZ1 - ridgeZ0 === 2) {
        // Golden ridge crest with upturned end chiwen finials and central pagoda spire
        builder.place('cone-2x2', trimColor, ridgeX0, crestY, ridgeZ0, 0, { tag: 'roof', onConflict: 'skip' })
        builder.place('cone-2x2', trimColor, ridgeX1 - 2, crestY, ridgeZ0, 0, { tag: 'roof', onConflict: 'skip' })
        const midX = Math.floor((ridgeX0 + ridgeX1) / 2) - 1
        if (midX >= ridgeX0 + 4 && midX + 2 <= ridgeX1 - 4) {
          builder.place('brick-2x2', roofColor, midX, crestY, ridgeZ0, 0, { tag: 'roof', onConflict: 'skip' })
          builder.place('cone-2x2', trimColor, midX, normalizeYStud(crestY + ARCH_BRICK_H), ridgeZ0, 0, { tag: 'roof', onConflict: 'skip' })
        }
        // Decorative ridge spine tiles between finials
        for (let x = ridgeX0 + 2; x + 2 <= ridgeX1 - 2; x += 2) {
          builder.place('tile-1x2', trimColor, x, crestY, ridgeZ0, 0, { tag: 'roof', onConflict: 'skip' })
          builder.place('tile-1x2', trimColor, x, crestY, ridgeZ0 + 1, 0, { tag: 'roof', onConflict: 'skip' })
        }
      } else if (ridgeAxis === 'z' && ridgeX1 - ridgeX0 === 2) {
        builder.place('cone-2x2', trimColor, ridgeX0, crestY, ridgeZ0, 0, { tag: 'roof', onConflict: 'skip' })
        builder.place('cone-2x2', trimColor, ridgeX0, crestY, ridgeZ1 - 2, 0, { tag: 'roof', onConflict: 'skip' })
        const midZ = Math.floor((ridgeZ0 + ridgeZ1) / 2) - 1
        if (midZ >= ridgeZ0 + 4 && midZ + 2 <= ridgeZ1 - 4) {
          builder.place('brick-2x2', roofColor, ridgeX0, crestY, midZ, 0, { tag: 'roof', onConflict: 'skip' })
          builder.place('cone-2x2', trimColor, ridgeX0, normalizeYStud(crestY + ARCH_BRICK_H), midZ, 0, { tag: 'roof', onConflict: 'skip' })
        }
        for (let z = ridgeZ0 + 2; z + 2 <= ridgeZ1 - 2; z += 2) {
          builder.place('tile-1x2', trimColor, ridgeX0, crestY, z, 1, { tag: 'roof', onConflict: 'skip' })
          builder.place('tile-1x2', trimColor, ridgeX0 + 1, crestY, z, 1, { tag: 'roof', onConflict: 'skip' })
        }
      }
      return normalizeYStud(crestY + ARCH_BRICK_H * 3)
    }

    builder.spanningDeck(ridgeX0, ridgeX1, ridgeZ0, ridgeZ1, currentY, trimColor, { tag: 'roof', onConflict: 'skip' })
    return normalizeYStud(currentY + ARCH_PLATE_H * 2)
  }

  return currentY
}

/**
 * Builds an architectural Chinese palace roof (double-eaved 重檐歇山顶 on large halls,
 * or sharp-ridged single-eave gable roof on smaller structures):
 * 1. 2-plate cross-interlocked ceiling deck at `yBase` + optional suspended interior lanterns.
 * 2. When `doubleEave` is active: 4-sided lower hipped eaves with upturned golden corner tips,
 *    recessed vermilion clerestory drum with translucent golden windows, and an upper pitched
 *    roof converging cleanly all the way to a narrow 2-stud golden ridge with central spire & finials.
 * Every roof & ceiling piece is tagged `'roof'` for seamless top-down cutaway.
 */
export const buildChineseGableRoof = (builder: ArchitectureBuilder, spec: ChineseGableRoofSpec): { ridgeTopY: number } => {
  const beamColor = spec.beamColor ?? 'brown'
  const trimColor = spec.trimColor ?? 'yellow'
  const gableColor = spec.gableColor ?? 'tan'
  const drumGlaze = spec.drumGlazeColor ?? 'trans-yellow'

  // 1. 2-plate cross-interlocked ceiling deck at yBase (height 0.8) — guarantees 0 floating roof pieces!
  builder.spanningDeck(spec.x0, spec.x1, spec.z0, spec.z1, spec.yBase, beamColor, { tag: 'roof' })

  // Optional hanging lanterns suspended downward from the ceiling deck underside
  for (const lantern of spec.lanternPositions ?? []) {
    const drop = Math.max(1, lantern.dropCourses ?? 2)
    const frameColor = lantern.frameColor ?? 'red'
    const glowColor = lantern.glowColor ?? 'trans-orange'
    for (let i = 0; i < drop; i += 1) {
      const ly = normalizeYStud(spec.yBase - (i + 1) * ARCH_BRICK_H)
      const isGlow = i === drop - 1
      builder.place('brick-1x1', isGlow ? glowColor : frameColor, lantern.x, ly, lantern.z, 0, {
        tag: 'roof',
        onConflict: 'skip',
      })
    }
    const capY = normalizeYStud(spec.yBase - drop * ARCH_BRICK_H - ARCH_PLATE_H)
    builder.place('round-1x1-plate', trimColor, lantern.x, capY, lantern.z, 0, {
      tag: 'roof',
      onConflict: 'skip',
    })
  }

  const deckTopY = normalizeYStud(spec.yBase + ARCH_PLATE_H * 2)
  const width = spec.x1 - spec.x0
  const depth = spec.z1 - spec.z0
  const useDoubleEave = (spec.doubleEave ?? true) && width >= 18 && depth >= 16

  if (!useDoubleEave) {
    const ridgeTopY = placePitchedRoofBlock(
      builder,
      spec.x0,
      spec.x1,
      spec.z0,
      spec.z1,
      deckTopY,
      spec.ridgeAxis,
      spec.roofColor,
      trimColor,
      gableColor,
      spec.maxTiers,
    )
    return { ridgeTopY }
  }

  // 2. Lower 4-sided hipped eaves (2 courses) with upturned golden corner tips (飞檐翘角)
  for (let tier = 0; tier < 2; tier += 1) {
    const y = normalizeYStud(deckTopY + tier * ARCH_BRICK_H)
    const lx0 = spec.x0 + tier
    const lx1 = spec.x1 - tier
    const lz0 = spec.z0 + tier
    const lz1 = spec.z1 - tier

    // Four corner blocks anchoring the hipped eaves
    for (const [cx, cz] of [[lx0, lz0], [lx1 - 2, lz0], [lx0, lz1 - 2], [lx1 - 2, lz1 - 2]] as const) {
      builder.place('brick-2x2', tier === 0 ? spec.roofColor : trimColor, cx, y, cz, 0, { tag: 'roof', onConflict: 'skip' })
    }
    // Upturned golden corner tips on the outer tier-0 corners
    if (tier === 0) {
      const tipY = normalizeYStud(y + ARCH_BRICK_H)
      builder.place('slope-cheese-1x1', trimColor, lx0, tipY, lz0, 0, { tag: 'roof', onConflict: 'skip' })
      builder.place('slope-cheese-1x1', trimColor, lx1 - 1, tipY, lz0, 1, { tag: 'roof', onConflict: 'skip' })
      builder.place('slope-cheese-1x1', trimColor, lx0, tipY, lz1 - 1, 3, { tag: 'roof', onConflict: 'skip' })
      builder.place('slope-cheese-1x1', trimColor, lx1 - 1, tipY, lz1 - 1, 2, { tag: 'roof', onConflict: 'skip' })
    }
    // North & South lower eaves
    for (let x = lx0 + 2; x + 2 <= lx1 - 2; x += 2) {
      builder.place('slope-2x2', spec.roofColor, x, y, lz0, 0, { tag: 'roof', onConflict: 'skip' })
      builder.place('slope-2x2', spec.roofColor, x, y, lz1 - 2, 2, { tag: 'roof', onConflict: 'skip' })
    }
    // West & East lower eaves
    for (let z = lz0 + 2; z + 2 <= lz1 - 2; z += 2) {
      builder.place('slope-2x2', spec.roofColor, lx0, y, z, 3, { tag: 'roof', onConflict: 'skip' })
      builder.place('slope-2x2', spec.roofColor, lx1 - 2, y, z, 1, { tag: 'roof', onConflict: 'skip' })
    }
  }

  // 3. Recessed upper clerestory drum (inset 4 studs from all 4 sides, grounded directly on deckTopY!)
  const drumInset = 4
  const ux0 = spec.x0 + drumInset
  const ux1 = spec.x1 - drumInset
  const uz0 = spec.z0 + drumInset
  const uz1 = spec.z1 - drumInset
  const drumCourses = 4 // 2 courses behind lower eaves + 2 visible clerestory courses above
  const drumWallColor = (_pos: number, layer: number): BrickColor => (
    layer === 2 ? trimColor : spec.roofColor
  )
  const drumWinY0 = normalizeYStud(deckTopY + 2 * ARCH_BRICK_H)
  const drumWinY1 = normalizeYStud(deckTopY + 3 * ARCH_BRICK_H)

  const makeClerestoryOpenings = (from: number, to: number) => {
    const openings: Array<{ from: number; to: number; yStart: number; yEnd: number; glazeColor: BrickColor }> = []
    for (let p = from + 4; p + 2 <= to - 4; p += 6) {
      openings.push({ from: p, to: p + 2, yStart: drumWinY0, yEnd: drumWinY1, glazeColor: drumGlaze })
    }
    return openings
  }

  builder.wallSegment({ axis: 'x', fixed: uz0, from: ux0, to: ux1, y0: deckTopY, courses: drumCourses, thickness: 2, color: drumWallColor, openings: makeClerestoryOpenings(ux0, ux1), tag: 'roof' })
  builder.wallSegment({ axis: 'x', fixed: uz1 - 2, from: ux0, to: ux1, y0: deckTopY, courses: drumCourses, thickness: 2, color: drumWallColor, openings: makeClerestoryOpenings(ux0, ux1), tag: 'roof' })
  builder.wallSegment({ axis: 'z', fixed: ux0, from: uz0 + 2, to: uz1 - 2, y0: deckTopY, courses: drumCourses, thickness: 2, color: drumWallColor, openings: makeClerestoryOpenings(uz0 + 2, uz1 - 2), tag: 'roof' })
  builder.wallSegment({ axis: 'z', fixed: ux1 - 2, from: uz0 + 2, to: uz1 - 2, y0: deckTopY, courses: drumCourses, thickness: 2, color: drumWallColor, openings: makeClerestoryOpenings(uz0 + 2, uz1 - 2), tag: 'roof' })

  // 4. Upper spanning deck (overhanging the drum by 1 stud all around like a real eave cornice!)
  const upperDeckY = normalizeYStud(deckTopY + drumCourses * ARCH_BRICK_H)
  const rx0 = ux0 - 1
  const rx1 = ux1 + 1
  const rz0 = uz0 - 1
  const rz1 = uz1 + 1
  builder.spanningDeck(rx0, rx1, rz0, rz1, upperDeckY, beamColor, { tag: 'roof' })

  // 5. Upper pitched roof converging cleanly to a sharp 2-stud golden ridge with spire & finials
  const upperRoofY0 = normalizeYStud(upperDeckY + ARCH_PLATE_H * 2)
  const ridgeTopY = placePitchedRoofBlock(
    builder,
    rx0,
    rx1,
    rz0,
    rz1,
    upperRoofY0,
    spec.ridgeAxis,
    spec.roofColor,
    trimColor,
    gableColor,
    spec.maxTiers,
  )
  return { ridgeTopY }
}

export type VaultedCaveRoofSpec = {
  x0: number
  x1: number
  z0: number
  z1: number
  yBase: number
  rockColor: BrickColor
  accentColor?: BrickColor
  /** Optional lush foliage/moss color (e.g. 'green' for Cuiyun Mountain) sculpted across rock terraces. */
  foliageColor?: BrickColor
  tiers?: number
  /** Optional hanging stalactite coordinates inside the cave interior. */
  stalactites?: Array<{ x: number; z: number; lengthCourses?: number }>
}

const buildRockyCragPeak = (
  builder: ArchitectureBuilder,
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  y0: number,
  rockColor: BrickColor,
  accentColor: BrickColor,
  foliageColor?: BrickColor,
): number => {
  let y = y0
  let cx0 = x0
  let cx1 = x1
  let cz0 = z0
  let cz1 = z1
  let tier = 0

  while (cx1 - cx0 >= 4 && cz1 - cz0 >= 4) {
    const c = tier % 2 === 0 ? rockColor : accentColor
    const edgeColor = foliageColor && tier === 1 ? foliageColor : c
    // Perimeter slopes wrapping this rocky tier
    for (let x = cx0 + 2; x + 2 <= cx1 - 2; x += 2) {
      builder.place('slope-2x2', edgeColor, x, y, cz0, 0, { tag: 'roof', onConflict: 'skip' })
      builder.place('slope-2x2', edgeColor, x, y, cz1 - 2, 2, { tag: 'roof', onConflict: 'skip' })
    }
    for (let z = cz0 + 2; z + 2 <= cz1 - 2; z += 2) {
      builder.place('slope-2x2', edgeColor, cx0, y, z, 3, { tag: 'roof', onConflict: 'skip' })
      builder.place('slope-2x2', edgeColor, cx1 - 2, y, z, 1, { tag: 'roof', onConflict: 'skip' })
    }
    // Corner rocks
    for (const [rx, rz] of [[cx0, cz0], [cx1 - 2, cz0], [cx0, cz1 - 2], [cx1 - 2, cz1 - 2]] as const) {
      builder.place('brick-2x2', c, rx, y, rz, 0, { tag: 'roof', onConflict: 'skip' })
    }
    // Solid interior brick core so the next narrower tier always has 100% stud support
    if (cx1 - cx0 > 4 && cz1 - cz0 > 4) {
      for (let z = cz0 + 2; z + 2 <= cz1 - 2; z += 2) {
        builder.wallSegment({
          axis: 'x',
          fixed: z,
          from: cx0 + 2,
          to: cx1 - 2,
          y0: y,
          courses: 1,
          thickness: 2,
          color: c,
          tag: 'roof',
        })
      }
    }
    y = normalizeYStud(y + ARCH_BRICK_H)
    cx0 += 1
    cx1 -= 1
    cz0 += 1
    cz1 -= 1
    tier += 1
  }

  // Crown the summit with a pointed rocky crag cone
  if (cx1 - cx0 >= 2 && cz1 - cz0 >= 2) {
    const px = Math.floor((cx0 + cx1) / 2) - 1
    const pz = Math.floor((cz0 + cz1) / 2) - 1
    builder.place('cone-2x2', accentColor, px, y, pz, 0, { tag: 'roof', onConflict: 'skip' })
    y = normalizeYStud(y + ARCH_BRICK_H * 2)
  }
  return y
}

/**
 * Builds a sculpted rocky mountain massif sealing a 2-stud-thick cave perimeter:
 * 1. 2-plate cross-interlocked vault ceiling at `yBase` + hanging interior stalactites.
 * 2. Outward-sloping rocky perimeter cliffs with optional moss/foliage terraces.
 * 3. Twin asymmetric mountain peaks converging to pointed crags (no flat box top!).
 * Every roof & stalactite piece is tagged `'roof'` for seamless top-down cutaway.
 */
export const buildVaultedCaveRoof = (builder: ArchitectureBuilder, spec: VaultedCaveRoofSpec): { topY: number } => {
  const accent = spec.accentColor ?? 'black'
  // 1. 2-plate cross-interlocked vault ceiling bridging the cave walls cleanly
  builder.spanningDeck(spec.x0, spec.x1, spec.z0, spec.z1, spec.yBase, spec.rockColor, { tag: 'roof' })

  // Hanging stalactites anchored beneath the vault ceiling
  for (const s of spec.stalactites ?? []) {
    const len = Math.max(1, s.lengthCourses ?? 2)
    for (let i = 0; i < len; i += 1) {
      const sy = normalizeYStud(spec.yBase - (i + 1) * ARCH_BRICK_H)
      builder.place(i === 0 ? 'brick-2x2' : 'brick-1x1', i % 2 === 0 ? spec.rockColor : accent, s.x, sy, s.z, 0, {
        tag: 'roof',
        onConflict: 'skip',
      })
    }
  }

  // 2. Sculpted rocky skirt & lush terraces around the vault rim
  const rimY = normalizeYStud(spec.yBase + ARCH_PLATE_H * 2)
  for (let x = spec.x0 + 2; x + 2 <= spec.x1 - 2; x += 2) {
    const c = spec.foliageColor && x % 4 === 0 ? spec.foliageColor : spec.rockColor
    builder.place('slope-2x2', c, x, rimY, spec.z0, 0, { tag: 'roof', onConflict: 'skip' })
    builder.place('slope-2x2', c, x, rimY, spec.z1 - 2, 2, { tag: 'roof', onConflict: 'skip' })
  }
  for (let z = spec.z0 + 2; z + 2 <= spec.z1 - 2; z += 2) {
    const c = spec.foliageColor && z % 4 === 0 ? spec.foliageColor : accent
    builder.place('slope-2x2', c, spec.x0, rimY, z, 3, { tag: 'roof', onConflict: 'skip' })
    builder.place('slope-2x2', c, spec.x1 - 2, rimY, z, 1, { tag: 'roof', onConflict: 'skip' })
  }
  for (const [rx, rz] of [[spec.x0, spec.z0], [spec.x1 - 2, spec.z0], [spec.x0, spec.z1 - 2], [spec.x1 - 2, spec.z1 - 2]] as const) {
    builder.place('brick-2x2', accent, rx, rimY, rz, 0, { tag: 'roof', onConflict: 'skip' })
    if (spec.foliageColor) {
      builder.place('slope-2x2', spec.foliageColor, rx, normalizeYStud(rimY + ARCH_BRICK_H), rz, 0, { tag: 'roof', onConflict: 'skip' })
    }
  }

  // 3. Sculpted twin asymmetric mountain peaks rising from the vault deck
  const innerX0 = spec.x0 + 2
  const innerX1 = spec.x1 - 2
  const innerZ0 = spec.z0 + 2
  const innerZ1 = spec.z1 - 2
  const innerW = innerX1 - innerX0
  const innerD = innerZ1 - innerZ0

  if (innerW >= 16 && innerD >= 12) {
    const splitX = innerX0 + Math.floor(innerW / 2)
    // Primary taller peak on the West/South side
    const westTop = buildRockyCragPeak(
      builder,
      innerX0,
      splitX,
      innerZ0 + 2,
      innerZ1,
      rimY,
      spec.rockColor,
      accent,
      spec.foliageColor,
    )
    // Secondary offset peak on the East/North side
    const eastTop = buildRockyCragPeak(
      builder,
      splitX,
      innerX1,
      innerZ0,
      innerZ1 - 2,
      rimY,
      accent,
      spec.rockColor,
      spec.foliageColor,
    )
    return { topY: Math.max(westTop, eastTop) }
  }

  const singleTop = buildRockyCragPeak(
    builder,
    innerX0,
    innerX1,
    innerZ0,
    innerZ1,
    rimY,
    spec.rockColor,
    accent,
    spec.foliageColor,
  )
  return { topY: singleTop }
}

export const slopeFacingRotation: Record<'-z' | '+x' | '+z' | '-x', BrickRotationQuarterTurns> = {
  '-z': 0,
  '+x': 1,
  '+z': 2,
  '-x': 3,
}

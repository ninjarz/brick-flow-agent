import { ARCH_BRICK_H as H, ARCH_PLATE_H as P, ArchitectureBuilder } from '../lib/brickArchitecture'
import type { BrickColor, PlacedBrick } from '../types/bricks'

/** The short return to the shrine fork is intentional. The landing stays to
 * the east of the fire-front trigger; pilgrims can preview a still-locked pass. */
export const JOURNEY_WEST_FIRE_ROUTE = [
  { id: 'earth-shrine', x: 10, y: P, z: 0, nameZh: '土地庙', nameEn: 'Earth-God Shrine' },
  { id: 'shrine-arch', x: 4, y: P, z: 0, nameZh: '庙西石拱', nameEn: 'West arch' },
  { id: 'lookout-fork', x: 3, y: P, z: 0, nameZh: '望火台岔口', nameEn: 'Lookout fork' },
  { id: 'lookout-stair', x: 3, y: 4, z: -11, nameZh: '望火台石阶', nameEn: 'Lookout stair' },
  { id: 'fan-lookout', x: 0, y: 4, z: -11, nameZh: '望火台', nameEn: 'Ember lookout' },
  { id: 'lookout-turn', x: 3, y: 4, z: -11, nameZh: '下山石阶', nameEn: 'Descent' },
  { id: 'return-track', x: 3, y: P, z: 0, nameZh: '回到官道', nameEn: 'Return to the road' },
  { id: 'fire-front', x: -2, y: P, z: 0, nameZh: '试扇处', nameEn: 'Fan trial' },
  { id: 'fire-wall', x: -8, y: 0, z: 0, nameZh: '火焰山口', nameEn: 'Flaming Mountain Pass' },
  { id: 'basalt-cut', x: -12, y: P, z: 0, nameZh: '玄岩夹道', nameEn: 'Basalt cutting' },
  { id: 'first-rain', x: -18, y: P, z: 0, nameZh: '甘霖泉', nameEn: 'First Rain Spring' },
  { id: 'west-verge', x: -22, y: P, z: 0, nameZh: '青荫道口', nameEn: 'Green verge' },
  { id: 'west-road', x: -34, y: P, z: 0, nameZh: '西去大道', nameEn: 'Great Road West' },
] as const

/** Keep every existing core brick, collision and ID. Cool the old striped
 * spine to basalt, exposing a single descending seam on each inner face.
 * The frontmost heat belongs to the removable fire wall, not these cliffs. */
function rockColour({ brickId, color, pose }: PlacedBrick): BrickColor {
  if (brickId !== 'brick-2x2' && brickId !== 'brick-2x4') return color
  const { xStud: x, yStud: y, zStud: z } = pose
  const distance = Math.abs(z + (brickId === 'brick-2x4' ? 2 : 1))
  const layer = Math.round(y / H)
  const fissure = z < 0 ? (x < -8 ? 5 : 4) : (x < -8 ? 2 : 3)
  if (distance < 12 && layer === fissure) return distance < 9 ? 'trans-orange' : 'red'
  if (layer === 7 && (distance < 15 || (distance > 28 && distance < 35))) return 'brown'
  if (layer < 2 || layer === 6 || layer === 8) return 'black'
  return layer === 3 ? 'lego-28' : 'gray'
}

/** Inboard sheets carry the overhanging lips. The far shoulder rises to a
 * split black tooth; its lower east rim exposes the molten interior. */
function northVent(b: ArchitectureBuilder) {
  b.place('plate-6x8', 'black', -11, 10.8, -16, 1)
  b.place('plate-2x4', 'red', -9, 11.2, -14, 1)
  b.place('plate-2x2', 'trans-orange', -9, 11.6, -13)
  b.place('round-1x1-plate', 'trans-yellow', -9, 12, -12)
  b.place('cone-1x1-stop', 'trans-orange', -8, 12, -13)
  for (const y of [11.2, 12.4, 13.6, 14.8]) {
    b.place('brick-2x8', y === 13.6 ? 'lego-72' : 'black', -11, y, -16, 1)
  }
  b.place('slope-2x2', 'lego-72', -11, 16, -16)
  b.place('brick-2x2', 'gray', -11, 16, -14)
  b.place('brick-2x2', 'black', -11, 17.2, -14)
  b.place('slope-2x2x3', 'black', -11, 18.4, -14, 3)
  b.place('slope-2x2x3', 'gray', -11, 16, -12, 1)
  b.place('slope-2x2', 'black', -11, 16, -10, 2)

  for (const y of [11.2, 12.4]) b.place('brick-2x4', 'gray', -9, y, -16)
  b.place('slope-2x4', 'lego-72', -9, 13.6, -16)
  b.place('brick-2x4', 'black', -9, 11.2, -10)
  b.place('slope-2x2', 'lego-72', -9, 12.4, -10, 2)
  b.place('slope-2x2x3', 'black', -7, 12.4, -10, 1)
  b.place('brick-2x4', 'black', -7, 11.2, -14, 1)
  b.place('slope-2x2', 'lego-72', -7, 12.4, -14, 1)
  b.place('plate-2x2', 'red', -7, 12.4, -12)
  b.place('slope-cheese-1x1', 'trans-orange', -7, 12.8, -11, 1)

  // Broken outriders on the low 7.2 shelf, stepping down to the road.
  for (const y of [7.2, 8.4]) b.place('brick-2x4', 'black', -14, y, -10)
  b.place('slope-2x2x3', 'gray', -14, 9.6, -10, 3)
  b.place('slope-2x2', 'lego-72', -12, 9.6, -10, 2)
  b.place('slope-2x4', 'lego-72', -14, 7.2, -8, 2)
  b.place('brick-2x4', 'black', -6, 7.2, -12)
  b.place('brick-2x4', 'gray', -6, 7.2, -10)
  b.place('slope-2x4', 'lego-72', -6, 8.4, -10, 2)
  b.place('slope-2x2', 'black', -6, 8.4, -12)
  b.place('slope-2x2x3', 'gray', -4, 8.4, -12, 1)
  b.place('plate-2x4', 'black', -10, 7.2, -8)
  b.place('tile-1x2', 'trans-orange', -9, 7.6, -7)
}

/** Unlike the crater, the south wall is a single folded lava flow. Its
 * exposed glass vein falls in two offsets between receding grey fins. */
function southFin(b: ArchitectureBuilder) {
  b.place('plate-6x8', 'black', -12, 10.8, 8)
  for (const y of [11.2, 12.4]) {
    b.place('brick-2x8', y === 11.2 ? 'lego-72' : 'black', -12, y, 12)
    b.place('brick-2x4', 'gray', -10, y, 10)
  }
  b.place('slope-2x2', 'lego-72', -12, 13.6, 12, 3)
  b.place('brick-2x4', 'black', -10, 13.6, 12)
  b.place('slope-2x2', 'lego-72', -10, 14.8, 12, 3)
  b.place('brick-2x2', 'gray', -8, 14.8, 12)
  b.place('slope-2x2x3', 'black', -8, 16, 12, 1)
  b.place('slope-2x2x3', 'gray', -6, 13.6, 12, 1)
  b.place('slope-2x2x3', 'black', -10, 13.6, 10, 3)
  b.place('slope-2x2', 'lego-72', -8, 13.6, 10)
  b.place('slope-2x4', 'black', -12, 11.2, 8)
  b.place('slope-2x2', 'lego-72', -12, 11.2, 10, 3)
  b.place('slope-2x2x3', 'gray', -6, 11.2, 8, 1)
  b.place('plate-2x2', 'red', -8, 11.2, 8)
  b.place('tile-1x2', 'trans-orange', -8, 11.6, 9)
  b.place('brick-2x2', 'red', -6, 11.2, 10)
  b.place('slope-2x2', 'trans-orange', -6, 12.4, 10, 1)

  for (const x of [-14, -6]) {
    b.place('brick-2x4', 'black', x, 7.2, 6)
    b.place('slope-2x4', 'lego-72', x, 8.4, 6)
  }
  b.place('brick-2x4', 'gray', -6, 7.2, 8)
  b.place('brick-2x4', 'black', -6, 8.4, 8)
  b.place('slope-2x4', 'lego-72', -6, 9.6, 8)
  b.place('slope-2x4', 'black', -10, 7.2, 6)
}

/** The outer range runs to both map edges. Separate the higher outcrops
 * with broad saddles, rather than repeating a cone every four studs. */
function distantCrests(b: ArchitectureBuilder, north: boolean) {
  // Use solid ribs: the large curved quarter shell otherwise reads as
  // an open tunnel when viewed from the shrine or the western overlook.
  const crags = north ? [[-58, -8, 1], [-40, -10, 3], [-26, -8, 2]] : [[18, -10, 1], [34, -8, 3]]
  for (const [z, crestX, courses] of crags) {
    b.place('slope-2x4', 'black', -10, 10.8, z - 2)
    b.place('brick-2x8', 'lego-72', -10, 10.8, z, 1)
    b.place('brick-2x8', 'black', -8, 10.8, z, 1)
    b.place('slope-2x4', 'lego-72', -10, 10.8, z + 8, 2)
    b.place('slope-2x4', 'lego-72', -10, 12, z)
    b.place('slope-2x4', 'black', -10, 12, z + 6, 2)
    b.place('slope-2x4', 'lego-72', crestX === -10 ? -8 : -10, 12, z + 2, crestX === -10 ? 1 : 3)
    for (let i = 0; i < courses; i++) b.place('brick-2x4', i === 1 ? 'gray' : 'black', crestX, 12 + i * H, z + 2, 1)
    const top = 12 + courses * H
    b.place('slope-2x2x3', 'black', crestX, top, z + 2)
    b.place('slope-2x2', 'lego-72', crestX, top, z + 4, 2)
  }
}

export function buildVolcanicRidge(core: PlacedBrick[], north: boolean) {
  const b = new ArchitectureBuilder(north ? 'xy-crater' : 'xy-lava-fin')
  if (north) northVent(b)
  else southFin(b)
  distantCrests(b, north)
  return [...core.map(brick => ({ ...brick, color: rockColour(brick) })), ...b.bricks]
}

/** The western side of the lookout is flat and open so there is an
 * uninterrupted view of the caldera. Never lift the quest target at −2,0. */
function lookout(b: ArchitectureBuilder) {
  b.place('plate-4x8', 'gray', 0, 0, -10, 1)
  b.place('plate-2x6', 'gray', -2, 0, -15, 1)
  b.place('plate-4x4', 'gray', 0, 0, -14)
  b.place('plate-1x4', 'gray', 0, 0, -15)
  for (let level = 0; level < 3; level++) {
    const y = P + level * H
    const color = level === 2 ? 'gray' : 'black'
    for (const offset of [0, 2, 4]) {
      if (level === 1) {
        b.place('brick-2x4', color, -2 + offset, y, -13, 1)
        b.place('brick-2x2', color, -2 + offset, y, -15)
      } else {
        b.place('brick-2x4', color, -2, y, -15 + offset)
        b.place('brick-2x2', color, 2, y, -15 + offset)
      }
    }
  }
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j <= i; j++) {
      b.place('brick-2x4', i === j ? 'gray' : 'black', 0, P + j * H, -5 - i * 2)
    }
  }
  b.place('brick-1x6', 'lego-72', -2, 4, -15)
  b.place('brick-1x6', 'gray', -2, 5.2, -15)
  // The stone waymark carries a jade tablet and the golden wind pearl.
  b.place('brick-2x2', 'black', 1, 4, -14)
  b.place('brick-2x2', 'tan', 1, 5.2, -14)
  b.place('brick-2x2', 'trans-cyan', 1, 6.4, -14)
  b.place('plate-2x4', 'black', 0, 7.6, -14)
  b.place('slope-1x2', 'green', 0, 8, -14, 3)
  b.place('brick-2x2', 'green', 1, 8, -14)
  b.place('slope-1x2', 'green', 3, 8, -14, 1)
  b.place('round-1x1-plate', 'pearl-gold', 1, 9.2, -13)
}

/** Shadowed ribs make a four-stud throat. All ends finish next to, never
 * on, the removable mechanism. A clear strip remains even with followers. */
function jaws(b: ArchitectureBuilder) {
  for (const y of [0, 1.2, 2.4, 3.6]) b.place('brick-2x4', y === 2.4 ? 'brown' : 'black', -6, y, -6)
  b.place('brick-2x2', 'red', -6, 4.8, -6)
  b.place('slope-2x2x3', 'black', -6, 6, -6, 3)
  b.place('slope-2x2', 'lego-72', -4, 4.8, -6, 1)
  b.place('brick-2x2', 'black', -6, 0, -4)
  b.place('plate-2x2', 'trans-orange', -6, 1.2, -4)
  b.place('slope-2x2', 'lego-72', -6, 1.6, -4, 2)
  for (const z of [3, 5]) {
    b.place('brick-1x4', 'black', -6, 0, z)
    b.place('slope-1x2', 'lego-72', -4, 1.2, z)
    b.place('brick-1x2', 'gray', -6, 1.2, z)
  }
  b.place('brick-1x4', 'gray', -6, 0, 4)
  b.place('brick-1x2', 'black', -6, 1.2, 4)
  b.place('plate-2x3', 'red', -6, 2.4, 3, 1)
  b.place('slope-2x2x3', 'gray', -6, 2.8, 4)
  for (const z of [-6, 2]) {
    b.place('brick-2x4', 'black', -12, 0, z, 1)
    b.place('brick-2x4', 'gray', -12, 1.2, z, 1)
    b.place('slope-2x4', 'lego-72', -12, 2.4, z, 3)
  }
  b.place('slope-2x4', 'lego-72', -14, 0, -6, 3)
  b.place('slope-2x2x3', 'black', -14, 0, 4, 3)
}

/** A cool spring, foam and one wind-bent pine replace black clinker as the
 * road leaves the gorge. The spring is beside the route, never a collider
 * across the scripted westward march. */
function spring(b: ArchitectureBuilder) {
  b.place('plate-6x8', 'green', -22, 0, -8)
  b.place('plate-4x8', 'green', -22, 0, 2)
  b.place('plate-4x6', 'cyan', -21, P, -6)
  b.place('hogwarts-ldraw-38317', 'lego-72', -19, P, -8)
  b.place('brick-2x2', 'gray', -21, P, -8)
  b.place('slope-2x2', 'green', -21, 1.6, -8)
  b.place('plate-1x4', 'trans-cyan', -20, .8, -6)
  for (const x of [-20, -18, -17]) b.place('round-1x1-plate', 'white', x, .8, -5)
  for (const x of [-21, -16]) b.place('slope-cheese-1x1', 'green', x, .8, -3)
  b.place('brick-2x2', 'brown', -20, P, 3)
  b.place('brick-2x2', 'brown', -20, 1.6, 3)
  b.place('plate-2x6', 'green', -21, 2.8, 3)
  b.place('slope-2x2', 'green', -17, 3.2, 3, 1)
  b.place('brick-2x2', 'brown', -20, 3.2, 3)
  b.place('plate-2x4', 'lego-330', -21, 4.4, 3)
  b.place('slope-2x2', 'green', -21, 4.8, 3, 3)
  b.place('slope-2x2', 'green', -19, 4.8, 3, 1)
}

export function buildFirePassVerge() {
  const b = new ArchitectureBuilder('xy-pass')
  lookout(b)
  jaws(b)
  spring(b)
  return b.bricks
}

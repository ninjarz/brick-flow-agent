import { ArchitectureBuilder, slopeFacingRotation } from '../lib/brickArchitecture'
import type { BrickColor, PlacedBrick } from '../types/bricks'

// Shore tiles and the dark, recessed-looking ritual surface are all passable.
// The glyph marks the existing (-15, -1) trigger; no new physics are needed.
const ritualFloor = [
  '...ggg...',
  '..gdddg..',
  '.gdddddg.',
  '.gdddddg.',
  '.gdddddg.',
  '..gdddg..',
  '...g.g...',
] as const
const river = [
  '.b...',
  '.bbb.',
  '..bbc',
  '..bbc',
  '.bbcb',
  '.bb..',
  'bb...',
  'bcc..',
  '.bbb.',
  '..bb.',
  '...b.',
  '...bb',
  '....b',
] as const
const floorTones: Record<string, BrickColor> = { g: 'gray', d: 'black', b: 'blue', c: 'cyan' }
const placeFloor = (b: ArchitectureBuilder, x0: number, z0: number, pattern: readonly string[]) => {
  pattern.forEach((row, dz) => {
    for (let dx = 0; dx < row.length;) {
      const tone = floorTones[row[dx]]
      if (!tone) { dx++; continue }
      const pair = row[dx] === row[dx + 1]
      b.place(pair ? 'tile-1x2' : 'tile-1x1', tone, x0 + dx, 0, z0 + dz)
      dx += pair ? 2 : 1
    }
  })
}

export function shapeOdysseyUnderworld(original: PlacedBrick[]) {
  const b = new ArchitectureBuilder('od-underworld-shore')
  // Keep both travel bounds and the classic shrine. Behind it, exposed
  // basalt ledges step up unevenly; nothing hangs over a playable tile.
  for (const [x, color] of [[-25, 'lego-72'], [-21, 'black'], [-16, 'lego-72'], [-12, 'black'], [-8, 'lego-72']] as const) {
    b.place('brick-1x4', color, x, 6, -10)
  }
  for (const x of [-24, -19, -16, -12, -7]) {
    b.place('brick-1x2', x === -16 ? 'black' : 'lego-72', x, 7.2, -10)
  }
  for (const [x, y] of [[-25, 7.2], [-24, 8.4], [-20, 7.2], [-18, 8.4], [-16, 8.4], [-13, 7.2], [-12, 8.4], [-7, 8.4], [-5, 7.2]]) {
    b.place('slope-cheese-1x1', 'gray', x, y, -10, slopeFacingRotation['+z'])
  }

  // Flat entrance slabs point across to the ritual ring without obstructing
  // the party's landing or the three shades' standing positions.
  b.place('tile-1x2', 'gray', -20, 0, -7)
  b.place('tile-1x2', 'gray', -21, 0, -5)
  b.place('tile-1x2', 'gray', -20, 0, -4)
  b.place('tile-1x1', 'gray', -19, 0, -3)
  placeFloor(b, -19, -4, ritualFloor)
  placeFloor(b, -10, -7, river)

  // Leave a low, continuous perimeter on the south and sides to preserve
  // movement isolation while removing the prison-like wall at camera height.
  return [
    ...original.filter(({brickId, pose: {xStud: x, yStud: y, zStud: z}}) => {
      if (brickId === 'tile-2x2') return false
      const outerSide = z === 7 || ((x === -26 || x === -5) && z > -10)
      return !outerSide || y < 3.6
    }),
    ...b.bricks,
  ]
}

import { ArchitectureBuilder, slopeFacingRotation } from '../lib/brickArchitecture'
import type { BrickColor, PlacedBrick } from '../types/bricks'

/** One continuous water surface with an asymmetric curl. All symbols
 * are the same plate height: no new navigational barriers in either lane. */
const whirlpool = [
  '......aaaw.....a........',
  '....aa....aaa...aa......',
  '...aw...ddd..aa...a.....',
  '....aww..dd.a..a........',
  '......aaa.adaaa.........',
  '.........www............',
] as const

const waterTone: Record<string, BrickColor> = {
  '.': 'blue',
  a: 'cyan',
  w: 'white',
  d: 'lego-272',
}
const strip = (b: ArchitectureBuilder, x: number, z: number, row: string) => {
  for (let i = 0; i < row.length;) {
    const tone = row[i]
    let end = i + 1
    while (row[end] === tone) end++
    while (i < end) {
      const w = tone === 'd' ? 1 : [8, 6, 4, 3, 2, 1].find(size => size <= end - i)!
      b.place(`plate-1x${w}`, waterTone[tone], x + i, 0, z)
      i += w
    }
  }
}

/** Preserve the route footprints and all of the lower safety barrier.
 * The dark north alcove and ledge are above the navigation envelope.
 * Local relief, not another full-height wall, signals the mid-channel reef. */
export function sculptOdysseyStrait(original: PlacedBrick[]) {
  const b = new ArchitectureBuilder('od-strait-relief')
  // North shore: lower headlands taper out into the entrances, accenting
  // a darker cliff immediately behind Scylla instead of adding a second actor.
  for (const x of [36, 40, 48, 52]) b.place('brick-1x4', 'gray', x, 3.6, -12)
  b.place('brick-1x4', 'black', 44, 3.6, -12)
  for (const x of [38, 48, 52]) b.place('brick-1x4', 'lego-72', x, 4.8, -12)
  for (const x of [42, 44, 46]) b.place('brick-1x2', 'black', x, 4.8, -12)
  for (const x of [42, 44, 46]) b.place('brick-1x2', 'black', x, 6, -12)
  for (const x of [40, 48]) b.place('brick-1x2', 'gray', x, 6, -12)
  b.place('brick-1x4', 'lego-72', 50, 6, -12)
  b.place('plate-2x8', 'gray', 41, 7.2, -12)
  b.place('hogwarts-ldraw-38317', 'lego-72', 43, 7.6, -12)
  for (const [x, y] of [[37, 4.8], [39, 6], [41, 7.6], [48, 7.6], [51, 7.2], [53, 7.2], [55, 6]]) {
    b.place('slope-cheese-1x1', x === 41 || x === 53 ? 'green' : 'gray', x, y, -12, slopeFacingRotation['+z'])
  }

  // Central reef remains sealed at foot level, but three uneven ledges now
  // break up its silhouette and reveal more of both routes from the west.
  for (const [x, color] of [[39, 'gray'], [45, 'gray'], [50, 'gray']] as const) {
    b.place('brick-2x4', color, x, 3.6, -4)
  }
  b.place('slope-2x2', 'gray', 39, 4.8, -4, slopeFacingRotation['-x'])
  b.place('slope-2x2x3', 'gray', 41, 4.8, -4, slopeFacingRotation['+x'])
  b.place('slope-2x2', 'gray', 45, 4.8, -4, slopeFacingRotation['-z'])
  b.place('slope-2x2', 'gray', 51, 4.8, -4, slopeFacingRotation['+x'])
  b.place('brick-1x2', 'gray', 47, 4.8, -4)
  b.place('slope-cheese-1x1', 'gray', 48, 6, -4, slopeFacingRotation['+z'])

  // Low foam-bitten south ledge, below sightlines into the moving-water side.
  for (const x of [33, 37, 51, 55]) b.place('slope-cheese-1x1', 'gray', x, 3.6, 5, slopeFacingRotation['-z'])
  for (const [x, z] of [[32, -10], [32, 3], [57, -9], [57, 2]]) {
    b.place('slope-cheese-1x1', 'gray', x, 3.6, z, slopeFacingRotation[x === 32 ? '+x' : '-x'])
  }
  whirlpool.forEach((row, i) => strip(b, 33, i - 1, row))

  const retained = original.filter(({ brickId, pose: { xStud: x, yStud: y, zStud: z } }) => {
    if (y >= 3.6 || brickId === 'dish-3x3') return false
    return !(y === 0 && x > 32 && x < 57 && z >= -1 && z < 5 && brickId.startsWith('plate-'))
  })
  return [...retained, ...b.bricks]
}

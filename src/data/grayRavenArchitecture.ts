import { ArchitectureBuilder, slopeFacingRotation } from '../lib/brickArchitecture'

// Keep all four scripted target centres and the gathering line at Z=-3.
export const buildGrayRavenTavern = () => {
  const b = new ArchitectureBuilder('gr-inn')
  b.place('plate-4x10', 'tan', -2, 0, -1)
  b.place('plate-2x10', 'brown', -2, 0, 3)

  // Recessed bar door, oak uprights and two deep, lit window seats.
  for (const x of [-2, 1, 4, 7]) {
    for (let i = 0; i < 5; i++) {
      b.place('brick-1x2', i ? 'brown' : 'gray', x, 0.4 + i * 1.2, -1, 1)
    }
  }
  for (const x of [-1, 5]) {
    b.place('brick-2x2', 'tan', x, 0.4, -1)
    b.place('plate-2x2', 'brown', x, 1.6, -1)
    for (const y of [2, 3.2]) b.place('brick-1x2', 'trans-yellow', x, y, 0)
    b.place('plate-2x2', 'brown', x, 4.4, -1)
    b.place('brick-1x2', 'tan', x, 4.8, 0)
    b.place('plate-1x2', 'brown', x, 6, 0)
    b.place('plate-1x2', 'green', x, 2, -1)
    b.place('round-1x1-plate', 'red', x, 2.4, -1)
    b.place('round-1x1-plate', 'yellow', x + 1, 2.4, -1)
    b.place('round-1x1-plate', 'black', x, 4.8, -1)
    b.place('brick-round-1x1', 'trans-orange', x, 5.2, -1)
    b.place('brick-1x3', 'tan', x === -1 ? -2 : 5, 6.4, 0)
  }
  b.place('arch-1x4', 'brown', 1, 6.4, 0)
  b.place('arch-1x4', 'brown', 1, 6.4, -1)

  // Tied-in side walls and the taproom's mullioned back windows.
  for (let i = 0; i < 6; i++) {
    const y = 0.4 + i * 1.2
    const beam = i === 5 || i === 1
    // Open the west wall to Mara’s ledger gallery, leaving the corner
    // pier and a high lintel. The gallery ties into this pier from outside.
    b.place('brick-1x4', i === 0 ? 'gray' : beam ? 'brown' : 'tan', 7, y, 1, 1)
    if (i === 5) b.place('brick-1x3', 'brown', -2, y, 1, 1)
    else b.place('brick-1x1', i === 0 ? 'gray' : 'brown', -2, y, 4)
    for (const x of [-1, 2, 5]) {
      b.place('brick-1x2', beam ? 'brown' : i === 2 || i === 3 ? 'trans-yellow' : 'tan', x, y, 4)
    }
    for (const x of [1, 4]) b.place('brick-1x1', 'brown', x, y, 4)
  }

  // A half-finished round for two, a green bottle and a banded cask.
  for (const x of [-1, 1, 4]) b.place('brick-1x1', 'brown', x, 0.4, 3)
  b.place('plate-1x6', 'brown', -1, 1.6, 3)
  b.place('brick-round-1x1', 'trans-green', -1, 2, 3)
  b.place('cone-1x1-stop', 'trans-green', -1, 3.2, 3)
  for (const x of [1, 4]) {
    b.place('hogwarts-ldraw-2343', 'pearl-gold', x, 2, 3)
    if (x === 4) {
      b.place('brick-round-1x1', 'brown', x, 0.4, 2)
      b.place('round-1x1-plate', 'red', x, 1.6, 2)
    }
  }
  b.place('plate-round-2x2-axle', 'black', 5, 0.4, 1)
  b.place('brick-round-2x2-axle-grille', 'brown', 5, 0.8, 1)
  b.place('plate-round-2x2-axle', 'black', 5, 2, 1)

  // Deep eaves carried on through-rafters. The pitched roof lifts in one
  // piece in the overhead view, including the flue and the perched raven.
  const roof = { tag: 'roof' } as const
  for (let x = -2; x < 8; x += 2) b.place('plate-2x8', 'brown', x, 7.6, -2, 1, roof)
  for (const z of [-2, 2]) b.place('plate-4x10', 'brown', -2, 8, z, 0, roof)
  for (let tier = 0; tier < 3; tier++) {
    const y = 8.4 + tier * 1.2
    for (const x of [-2, 2, 6]) {
      const slope = x === 6 ? 'slope-2x2' : 'slope-2x4'
      b.place(slope, 'red', x, y, tier - 2, slopeFacingRotation['-z'], roof)
      b.place(slope, 'red', x, y, 4 - tier, slopeFacingRotation['+z'], roof)
    }
    if (tier < 2) {
      for (const x of [-2, 7]) b.place(tier ? 'brick-1x2' : 'brick-1x4', tier ? 'brown' : 'tan', x, y, tier, 1, roof)
    }
  }
  b.place('plate-2x10', 'brown', -2, 12, 1, 0, roof)
  b.place('brick-2x2', 'gray', -1, 12.4, 1, 0, roof)
  b.place('plate-2x2', 'dark-gray', -1, 13.6, 1, 0, roof)
  for (const z of [1, 2]) b.place('brick-round-1x1', 'dark-gray', -1, 14, z, 0, roof)
  b.place('round-1x1-plate', 'pearl-gold', 4, 12.4, 2, 0, roof)
  b.place('plate-1x4', 'black', 2, 12.8, 2, 0, roof)
  b.place('slope-cheese-1x1', 'black', 2, 13.2, 2, slopeFacingRotation['+x'], roof)
  b.place('brick-1x2', 'black', 3, 13.2, 2, 0, roof)
  b.place('brick-round-1x1', 'black', 5, 13.2, 2, 0, roof)
  b.place('plate-1x2', 'black', 4, 14.4, 2, 0, roof)
  b.place('plate-1x2', 'yellow', 5, 14.8, 2, 0, roof)
  b.place('round-1x1-plate', 'black', 5, 15.2, 2, 0, roof)
  return { bricks: b.bricks, roofBrickIds: b.getRoofBrickIds() }
}

/** An independent west porch with a low, crosswise tiled roof. The
 * passage at Z=2 keeps the taproom, writing table and road in one loop. */
export const buildGrayRavenGallery = () => {
  const b = new ArchitectureBuilder('gr-gallery')
  for (const x of [-10, -6]) b.place('plate-4x6', 'brown', x, 0, -1, 1)
  for (let i = 0; i < 5; i++) {
    const y = .4 + 1.2 * i
    const timber = i === 0 ? 'gray' : 'brown'
    for (const x of [-10, -3]) b.place('brick-1x1', timber, x, y, -1)
    if (i < 4) b.place('brick-1x2', timber, -7, y, -1)
    else {
      b.place('plate-1x2', 'brown', -7, 5.2, -1)
      b.place('plate-1x2', 'brown', -7, 5.6, -1)
    }
    b.place('brick-1x4', timber, -10, y, 4)
    b.place('brick-1x4', i === 2 || i === 3 ? 'trans-yellow' : timber, -6, y, 4)
  }
  // This crossbeam bonds the separately selectable gallery to the inn.
  b.place('brick-1x2', 'brown', -3, 6.4, 4)
  for (const x of [-10, -6]) b.place('arch-1x4', 'brown', x, 6.4, -1)
  b.place('brick-1x4', 'brown', -10, 6.4, 4)
  b.place('brick-1x3', 'brown', -6, 6.4, 4)

  // An open ledger and a green inkwell sit behind a pulled-out bar stool.
  for (const x of [-9, -6]) b.place('brick-1x1', 'brown', x, .4, 3)
  b.place('plate-1x4', 'tan', -9, 1.6, 3)
  b.place('tile-1x2', 'white', -8, 2, 3)
  b.place('round-1x1-plate', 'green', -6, 2, 3)
  b.place('brick-round-1x1', 'brown', -10, .4, 2)
  b.place('round-1x1-plate', 'red', -10, 1.6, 2)
  // Amber sign set into the middle pier.
  b.place('plate-2x2', 'gray', -7, 0, -3)
  b.place('brick-1x2', 'gray', -7, .4, -2)
  for (const y of [1.6, 2.8]) b.place('brick-1x2', 'brown', -7, y, -2)
  b.place('plate-1x2', 'black', -7, 4, -2)
  b.place('brick-1x2', 'trans-yellow', -7, 4.4, -2)
  b.place('plate-1x2', 'black', -7, 5.6, -2)
  b.place('plate-2x2', 'brown', -7, 6, -2)
  const roof = { tag: 'roof' } as const
  for (const x of [-10, -8, -6, -4]) b.place('plate-2x8', 'brown', x, 7.6, -2, 1, roof)
  for (let tier = 0; tier < 2; tier++) {
    const y = 8 + tier * 1.2
    for (const z of [-2, 2]) {
      b.place('slope-2x4', 'red', -10 + tier, y, z, slopeFacingRotation['-x'], roof)
      b.place('slope-2x4', 'red', -4 - tier, y, z, slopeFacingRotation['+x'], roof)
    }
    if (tier === 0) {
      for (const z of [-2, 5]) b.place('brick-1x4', 'tan', -8, y, z, 0, roof)
    }
  }
  for (const z of [-2, 5]) b.place('brick-1x2', 'brown', -7, 9.2, z, 0, roof)
  for (const x of [-8, -6]) b.place('plate-2x8', 'dark-gray', x, 10.4, -2, 1, roof)
  b.place('plate-2x8', 'brown', -7, 10.8, -2, 1, roof)
  return { bricks: b.bricks, roofBrickIds: b.getRoofBrickIds() }
}

/** The yard is the fallback destination. Keep the two-stud lane down X=11
 * open from the gathering line all the way to the alley behind the inn. */
export const buildGrayRavenYard = () => {
  const b = new ArchitectureBuilder('gr-yard')
  // A full plate across the threshold looks walkable in third person, but
  // the unescorted story actor plans at ground level. Tie the two sides
  // together overhead instead of making a continuous raised plinth.
  for (const x of [8, 12]) {
    b.place('plate-2x4', 'green', x, 0, 1, 1)
    b.place('plate-1x2', 'tan', x, 0, 0)
  }

  // Open-fronted stall against the inn: hitching rail, manger and straw.
  b.place('brick-1x2', 'gray', 8, .4, 0, 1)
  b.place('round-1x1-plate', 'black', 8, 1.6, 0)
  b.place('round-1x1-plate', 'pearl-gold', 8, 2, 0)
  b.place('brick-1x1', 'gray', 8, .4, 4)
  for (const z of [1, 4]) {
    for (const y of [1.6, 2.8, 4, 5.2]) b.place('brick-1x1', 'brown', 8, y, z)
    b.place('brick-1x1', 'brown', 9, .4, z)
  }
  b.place('plate-1x4', 'brown', 9, 1.6, 1, 1)
  for (const y of [.4, 1.6]) b.place('brick-1x2', 'tan', 8, y, 2, 1)
  for (const z of [2, 3]) b.place('slope-cheese-1x1', 'yellow', 8, 2.8, z, slopeFacingRotation['+x'])
  const roof = { tag: 'roof' } as const
  b.place('brick-1x2', 'gray', 13, .4, 0, 1)
  for (const y of [1.6, 2.8, 4, 5.2]) b.place('brick-1x1', 'brown', 13, y, 1)
  b.place('plate-1x6', 'brown', 8, 6.4, 1, 0, roof)
  b.place('plate-1x3', 'brown', 8, 6.4, 4, 0, roof)
  b.place('plate-2x4', 'brown', 8, 6.8, 1, 1, roof)
  b.place('plate-1x4', 'brown', 10, 6.8, 1, 1, roof)
  b.place('brick-1x4', 'brown', 8, 7.2, 1, 1, roof)
  for (const z of [1, 3]) b.place('slope-2x2', 'red', 9, 7.2, z, slopeFacingRotation['+x'], roof)
  b.place('plate-1x4', 'dark-gray', 8, 8.4, 1, 1, roof)
  b.place('plate-1x3', 'dark-gray', 11, 6.8, 1, 0, roof)
  b.place('round-1x1-plate', 'pearl-gold', 13, 7.2, 1, 0, roof)

  // A trestle table and amber post lantern mark the road to the quarry.
  for (const z of [2, 4]) b.place('brick-1x2', 'brown', 12, .4, z)
  b.place('plate-2x3', 'tan', 12, 1.6, 2, 1)
  b.place('round-1x1-plate', 'white', 12, 2, 2)
  b.place('brick-round-1x1', 'trans-green', 13, 2, 4)
  b.place('cone-1x1-stop', 'trans-green', 13, 3.2, 4)
  for (const y of [1.6, 2.8]) b.place('brick-round-1x1', 'brown', 13, y, 0)
  b.place('round-1x1-plate', 'black', 13, 4, 0)
  b.place('brick-round-1x1', 'trans-orange', 13, 4.4, 0)
  b.place('round-1x1-plate', 'black', 13, 5.6, 0)
  b.place('cone-1x1-stop', 'black', 13, 6, 0)
  return { bricks: b.bricks, roofBrickIds: b.getRoofBrickIds() }
}

/** One hidden assembly, including its lamp and stone cap. The north and west
 * entrances meet the old paths; the inner hatch holds Gareth behind the hall. */
export const buildOldQuarryDoor = () => {
  const b = new ArchitectureBuilder('gr-quarry')
  // Separate footings leave both approach lanes at ground level. A solid
  // slab here lets an unescorted actor finish the clue outside the arches.
  for (const x of [17, 21]) b.place('plate-1x2', 'gray', x, 0, 5)
  b.place('plate-1x2', 'gray', 22, 0, 6, 1)
  b.place('plate-1x6', 'gray', 17, 0, 8)
  b.place('plate-1x6', 'dark-gray', 17, 0, 9)
  for (let i = 0; i < 5; i++) {
    const y = .4 + i * 1.2
    for (const x of [17, 21]) b.place('brick-1x2', i === 1 || i === 4 ? 'dark-gray' : 'gray', x, y, 5)
    for (const x of [18, 21]) b.place('brick-1x2', i === 0 ? 'dark-gray' : 'brown', x, y, 8, 1)
    b.place('brick-1x4', i % 2 ? 'gray' : 'dark-gray', 22, y, 6, 1)
  }
  // Only the timber leaf and its braces open; the threshold, lintel,
  // arches, and rock cap remain tied into the structure.
  const hatch = { tag: 'decor' } as const
  for (const x of [19, 20]) {
    for (const y of [.4, 1.6, 3.2, 4.8]) b.place('brick-1x1', x === 19 ? 'brown' : 'black', x, y, 9, 0, hatch)
  }
  for (const y of [2.8, 4.4, 6]) b.place('plate-1x2', 'dark-gray', 19, y, 9, 0, hatch)
  for (const y of [.4, 1.6, 2.8]) b.place('brick-1x2', 'gray', 17, y, 8, 1)
  for (const y of [4, 5.2]) b.place('brick-1x1', 'dark-gray', 17, y, 9)
  b.place('round-1x1-plate', 'black', 17, 4, 8)
  b.place('brick-round-1x1', 'trans-orange', 17, 4.4, 8)
  b.place('round-1x1-plate', 'black', 17, 5.6, 8)
  b.place('plate-1x1', 'gray', 17, 6, 8)

  // The arches stay visible in cutaway. Interlocked rock shelves lift off
  // together, so a player inside can still see the recessed door and lamp.
  b.place('arch-1x4', 'brown', 17, 6.4, 5, 1)
  b.place('arch-1x4', 'dark-gray', 18, 6.4, 5)
  b.place('brick-1x4', 'gray', 22, 6.4, 5, 1)
  b.place('brick-1x4', 'brown', 18, 6.4, 8)
  b.place('brick-1x6', 'dark-gray', 17, 6.4, 9)
  const roof = { tag: 'roof' } as const
  b.place('plate-4x6', 'dark-gray', 17, 7.6, 5, 0, roof)
  b.place('plate-1x6', 'gray', 17, 7.6, 9, 0, roof)
  for (const x of [17, 19, 21]) b.place('slope-2x2', x === 19 ? 'dark-gray' : 'gray', x, 8, 5, 0, roof)
  b.place('slope-2x2', 'gray', 17, 8, 8, slopeFacingRotation['-x'], roof)
  b.place('slope-cheese-1x1', 'gray', 17, 8, 7, slopeFacingRotation['-x'], roof)
  b.place('plate-1x1', 'green', 18, 8, 7, 0, roof)
  b.place('round-1x1-plate', 'white', 18, 8.4, 7, 0, roof)
  b.place('brick-2x4', 'dark-gray', 19, 8, 7, 0, roof)
  b.place('brick-1x4', 'gray', 19, 8, 9, 0, roof)
  b.place('slope-2x2', 'gray', 19, 9.2, 7, slopeFacingRotation['-x'], roof)
  b.place('brick-2x2', 'gray', 21, 9.2, 7, 0, roof)
  b.place('slope-2x2', 'dark-gray', 21, 10.4, 7, 0, roof)
  b.place('plate-1x4', 'dark-gray', 19, 9.2, 9, 0, roof)
  b.place('slope-cheese-1x1', 'gray', 20, 9.6, 9, slopeFacingRotation['-x'], roof)
  b.place('plate-1x2', 'green', 21, 9.6, 9, 0, roof)
  return { bricks: b.bricks, roofBrickIds: b.getRoofBrickIds(), hatchBrickIds: b.getBrickIdsByTag('decor') }
}

export const buildBlackrockOutpost = () => {
  const b = new ArchitectureBuilder('gr-watch')
  // Leave the ruined supply bay at grade for the approach to the beacon.
  b.place('plate-2x4', 'dark-gray', 1, 0, 8)
  b.place('plate-2x8', 'dark-gray', 1, 0, 10)
  b.place('plate-1x2', 'dark-gray', 8, 0, 8, 1)

  // A blind stone base rising into an open lookout. The broken east wing
  // faces the sentry; leave the ground to the south clear for the raid.
  for (let i = 0; i < 3; i++) {
    const y = 0.4 + i * 1.2
    for (const z of [8, 11]) {
      b.place('brick-1x3', 'dark-gray', 1, y, z)
      b.place('brick-1x1', i === 1 ? 'gray' : 'dark-gray', 4, y, z)
    }
    for (const x of [1, 4]) b.place('brick-1x2', 'dark-gray', x, y, 9, 1)
  }
  b.place('plate-4x4', 'black', 1, 4, 8)
  for (const x of [1, 4]) {
    for (const z of [8, 11]) {
      b.place('brick-1x1', 'gray', x, 4.4, z)
      for (const y of [5.6, 6.8]) b.place('brick-1x1', 'brown', x, y, z)
    }
    b.place('brick-1x2', 'dark-gray', x, 4.4, 9, 1)
  }
  for (const z of [8, 11]) b.place('brick-1x2', 'dark-gray', 2, 4.4, z)
  b.place('plate-4x4', 'black', 1, 8, 8)
  for (const z of [8, 10]) b.place('plate-2x4', 'gray', 1, 8.4, z)
  for (const z of [8, 11]) {
    b.place('brick-1x1', 'dark-gray', 1, 8.8, z)
    b.place('brick-1x1', 'dark-gray', 4, 8.8, z)
    b.place('plate-1x2', 'dark-gray', 2, 8.8, z)
  }
  b.place('plate-round-2x2-axle', 'black', 2, 8.8, 9)
  b.place('brick-round-2x2-axle-grille', 'black', 2, 9.2, 9)
  // A capped chimney, not a permanently burning signal ten studs overhead.
  b.place('brick-2x2', 'dark-gray', 2, 10.4, 9)
  b.place('plate-round-2x2-axle', 'black', 2, 11.6, 9)
  b.place('cone-2x2', 'dark-gray', 2, 12, 9)

  // One corner of the storehouse is gone. Remaining coping, splintered
  // timbers and two strapped stores step down to an open approach bay.
  b.place('brick-1x4', 'dark-gray', 5, 0.4, 11)
  b.place('brick-1x3', 'gray', 5, 1.6, 11)
  b.place('brick-1x2', 'dark-gray', 5, 2.8, 11)
  b.place('slope-cheese-1x1', 'gray', 7, 2.8, 11, slopeFacingRotation['+x'])
  b.place('brick-1x1', 'brown', 5, 4, 11)
  b.place('slope-cheese-1x1', 'dark-gray', 6, 4, 11, slopeFacingRotation['+x'])
  for (const x of [5, 7]) {
    b.place(x === 5 ? 'brick-1x2' : 'brick-1x1', 'brown', x, 0.4, 10)
    b.place('plate-1x2', 'black', x, 1.6, 10)
    b.place(x === 5 ? 'tile-1x2' : 'plate-1x2', 'tan', x, 2, 10)
  }
  b.place('brick-1x1', 'gray', 8, 0.4, 8)
  b.place('brick-1x2', 'gray', 8, 0.4, 9, 1)
  b.place('brick-1x1', 'brown', 8, 1.6, 8)
  b.place('slope-cheese-1x1', 'dark-gray', 8, 2.8, 8, slopeFacingRotation['+x'])
  // Place the signal only after the original pieces, preserving their IDs.
  // Its fire basket is reachable from the open bay at (6,9). Only flame
  // pieces disappear; the rim and fuel bed remain supported and recognizable.
  b.place('plate-1x2', 'black', 7, 2.4, 10)
  b.place('brick-round-1x1', 'trans-red', 7, 2.8, 10, 0, { tag: 'decor' })
  b.place('cone-1x1-stop', 'trans-orange', 7, 4, 10, 0, { tag: 'decor' })
  b.place('slope-cheese-1x1', 'trans-red', 8, 2.8, 10, 0, { tag: 'decor' })
  return { bricks: b.bricks, flameBrickIds: b.getBrickIdsByTag('decor') }
}

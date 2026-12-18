import { ARCH_PLATE_H as P, ArchitectureBuilder, slopeFacingRotation } from '../lib/brickArchitecture'

export const TROY_SLIPWAY = {
  id: 'struct-troy-shore',
  nameZh: '特洛伊海岸', nameEn: 'Shore of Troy',
  descriptionZh: '红色旧旗标出残城门，门内是断柱庭院，门外的石缘小路通往整军海滩。西侧红瓦货栈后是值夜人的寝屋和海图桌，绕过点货台可沿蓝白篷廊返回，沿码头灯可登上白帆黑船。',
  descriptionEn: 'A faded red banner marks the ruined gate and its broken-column court. A watchkeeper’s bunk and chart recess lie behind the red-tiled stores. From the tally bench, return beneath the striped arcade to the quay lights and black galley.',
  bounds: { minX: -76, maxX: -36, minZ: -47, maxZ: -13 },
} as const

/** An optional walk before the first conversation. Keep the original crew
 * together on the sand and the later, separate Black Ship stage untouched. */
export const ODYSSEY_TROY_ROUTE = [
  { id: 'muster', x: -46, y: P, z: -32, nameZh: '整军海滩', nameEn: 'Mustering beach' },
  { id: 'ruins', x: -46, y: P, z: -38, nameZh: '残垣', nameEn: 'Ruined wall' },
  { id: 'troy-gate', x: -52, y: P, z: -38, nameZh: '特洛伊城门', nameEn: 'Gate of Troy' },
  { id: 'slipway', x: -52, y: P, z: -32, nameZh: '船坞小径', nameEn: 'Slipway path' },
  { id: 'quay', x: -52, y: P, z: -26, nameZh: '登船栈桥', nameEn: 'Gangway' },
  { id: 'board', x: -52, y: 2, z: -20, nameZh: '白帆下', nameEn: 'Under the sail' },
  { id: 'prow', x: -42, y: 2, z: -20, nameZh: '金色船首', nameEn: 'Gilded prow' },
] as const

/** The shoreline turns down both sides of two four-stud gangways.
 * The gunwales finish the walk boundary, not a blue wall around the water. */
function beach(b: ArchitectureBuilder) {
  for (const x of [-60, -52, -44]) b.place('plate-8x16', 'tan', x, 0, -45, 1)
  for (const x of [-60, -48]) b.place('plate-4x4', 'tan', x, 0, -29)
  for (const x of [-56, -49]) b.place('plate-1x4', 'tan', x, 0, -29, 1)
  b.place('plate-4x8', 'tan', -44, 0, -29)
  for (const z of [-29, -27]) b.place('plate-2x6', 'brown', -55, 0, z)
  for (const x of [-55, -50]) {
    b.place('tile-1x2', 'gray', x, P, -35, 1)
    b.place('tile-1x2', 'gray', x, P, -33, 1)
    b.place('tile-1x4', 'gray', x, P, -30, 1)
  }
  for (const x of [-60, -48]) {
    b.place('plate-6x12', 'cyan', x, 0, -25)
    b.place('plate-6x12', 'blue', x, 0, -19)
  }
  for (const y of [P, 1.6]) {
    const stone = y === P ? 'lego-72' : 'lego-19'
    for (const x of [-60, -37]) {
      b.place(x === -60 ? 'hogwarts-ldraw-3008' : 'hogwarts-ldraw-6112', y === P ? 'lego-72' : 'lego-70', x, y, -45, 1)
      if (x === -60) {
        for (const z of [-37, -32, -28]) b.place('brick-1x2', stone, x, y, z, 1)
      } else b.place('hogwarts-ldraw-3008', stone, x, y, -33, 1)
    }
    b.place('hogwarts-ldraw-6112', 'lego-72', -59, y, -45)
    b.place('hogwarts-ldraw-6111', 'lego-19', -47, y, -45)
    b.place('brick-1x4', stone, -59, y, -26)
    b.place('brick-1x2', stone, -49, y, -26)
    b.place('brick-1x4', stone, -41, y, -26)
  }
  for (const x of [-55, -50, -47, -42]) {
    for (const y of [P, 1.6, 2.8]) b.place('brick-1x3', 'brown', x, y, -26, 1)
    if (x < -47) {
      b.place('brick-round-1x1', 'black', x, 4, -26)
      b.place('round-1x1-plate', 'pearl-gold', x, 5.2, -26)
    }
  }
  // A separate east return gives a direct line back to the waiting crew.
  for (const x of [-54, -46]) {
    b.place('plate-2x4', 'brown', x, P, -25)
    b.place('plate-1x4', 'brown', x, P, -23)
    b.place('plate-2x4', 'brown', x, .8, -24)
  }
  for (const [x, z] of [[-59, -24], [-39, -24], [-60, -14]]) {
    b.place('plate-1x3', z < -19 ? 'blue' : 'cyan', x, P, z)
    b.place('tile-1x2', 'white', x, .8, z)
  }
}

/** A pair of twelve-stud arches on the surviving piers. The western watch
 * tower still has its slit windows; the eastern return has fallen away. */
function ramparts(b: ArchitectureBuilder) {
  for (const y of [P, 1.6, 2.8, 4, 5.2]) {
    const stone = y === P ? 'gray' : 'tan'
    // Repairs break up the horizontal courses; the gray footing reads as one plinth.
    b.place('brick-2x3', y === 4 ? 'lego-19' : stone, -59, y, -39)
    b.place('brick-2x2', y === 2.8 ? 'gray' : stone, -56, y, -39)
    b.place('brick-2x4', y === 5.2 ? 'lego-71' : stone, -44, y, -39)
  }
  for (const x of [-59, -56, -41]) b.place('hogwarts-ldraw-60808', 'lego-19', x, P, -43, 1)
  b.place('hogwarts-ldraw-60808', 'lego-19', -59, P, -44)
  for (const y of [6.4, 7.6, 8.8]) {
    const stone = y === 8.8 ? 'gray' : 'tan'
    b.place('brick-2x4', stone, -59, y, -39)
    b.place('brick-2x3', stone, -43, y, -39)
    b.place('brick-1x4', stone, -59, y, -44)
    for (const x of [-59, -56]) b.place('brick-1x4', stone, x, y, -43, 1)
  }
  for (const z of [-39, -38]) b.place('hogwarts-ldraw-18838', 'lego-71', -55, 6.4, z)
  b.place('hogwarts-ldraw-2445', 'lego-72', -55, 10, -39)
  b.place('plate-4x8', 'lego-72', -59, 10, -44, 1)
  b.place('plate-2x3', 'lego-72', -43, 10, -39)

  // Broken coping diminishes from left to right instead of a symmetrical roofline.
  b.place('brick-2x8', 'tan', -59, 10.4, -39)
  b.place('brick-2x4', 'tan', -59, 10.4, -44)
  for (const x of [-59, -56]) b.place('brick-1x3', 'tan', x, 10.4, -42, 1)
  for (const x of [-59, -56]) b.place('hogwarts-ldraw-22886', 'lego-19', x, 11.6, -41, 1)
  for (const z of [-42, -39]) {
    for (const y of [11.6, 12.8, 14]) b.place('brick-1x4', 'tan', -59, y, z)
  }
  b.place('plate-4x4', 'gray', -59, 15.2, -42)
  b.place('brick-2x2', 'tan', -59, 15.6, -42)
  b.place('slope-2x2', 'tan', -57, 15.6, -40, slopeFacingRotation['+x'])
  b.place('brick-2x2', 'tan', -55, 11.6, -39)
  b.place('slope-2x2', 'tan', -53, 11.6, -39, slopeFacingRotation['+x'])
  b.place('slope-2x2', 'tan', -51, 10.4, -39, slopeFacingRotation['+x'])
  b.place('slope-2x2', 'gray', -44, 10.4, -39, slopeFacingRotation['-x'])
  b.place('brick-2x2', 'tan', -42, 10.4, -39)
  for (const y of [P, 1.6, 2.8]) b.place('brick-2x3', y === P ? 'gray' : 'tan', -40, y, -43)
  b.place('slope-2x2', 'gray', -40, 4, -43, slopeFacingRotation['+x'])
  b.place('brick-2x2', 'gray', -57, P, -35)
  b.place('brick-2x2', 'black', -57, 1.6, -35)
  b.place('brick-round-1x1', 'trans-orange', -57, 2.8, -34)
  b.place('cone-1x1-stop', 'trans-yellow', -57, 4, -34)
  b.place('round-1x1-plate', 'pearl-gold', -56, 2.8, -35)
}

/** Open deck faces east. A rising stern and a long bronze-tipped beak
 * face east, as on the later full-size Black Ship gameplay stage. */
function galley(b: ArchitectureBuilder) {
  for (const x of [-56, -48]) {
    for (const z of [-22, -20]) b.place('brick-2x8', 'black', x, P, z)
    for (const z of [-22, -20]) b.place('plate-2x8', 'brown', x, 1.6, z)
  }
  for (const y of [P, 1.6, 2.8]) {
    const timber = y === 1.6 ? 'brown' : 'black'
    for (const x of [-57, -40]) b.place('brick-1x4', timber, x, y, -22, 1)
    b.place('brick-1x2', timber, -56, y, -23)
    b.place('brick-1x4', timber, -50, y, -23)
    b.place('brick-1x2', timber, -42, y, -23)
    if (y > P) {
      for (const x of [-56, -50]) b.place('brick-1x6', timber, x, y, -18)
      b.place('brick-1x4', timber, -44, y, -18)
    }
  }
  // The boarding planks stay aboard, bridging the last stud at either port.
  for (const x of [-54, -46]) b.place('plate-1x4', 'tan', x, 1.2, -23)
  // Oars are captured between the two black strakes at the waterline.
  for (const y of [P, 1.2]) {
    for (const x of [-56, -48]) b.place('plate-1x8', 'black', x, y, -18)
  }
  b.place('plate-1x1', 'black', -56, .8, -18)
  for (const x of [-55, -52, -49, -46, -43]) {
    b.place('plate-1x3', 'tan', x, .8, -18, 1)
    b.place('tile-1x2', 'lego-70', x, 1.2, -17, 1)
    b.place('plate-1x2', 'black', x + 1, .8, -18)
  }
  for (const x of [-58, -40]) b.place('brick-2x4', 'black', x, 4, -22, 1)
  b.place('brick-2x3', 'brown', -59, 5.2, -21)
  b.place('brick-2x2', 'black', -59, 6.4, -21)
  b.place('brick-2x3', 'black', -59, 7.6, -21)
  b.place('slope-2x2', 'tan', -58, 8.8, -21, slopeFacingRotation['+x'])
  for (const z of [-22, -19]) {
    b.place('slope-1x2', 'black', -58, 5.2, z)
    b.place('brick-1x2', 'tan', -40, 5.2, z)
  }
  b.place('brick-2x3', 'black', -40, 5.2, -21)
  b.place('plate-2x4', 'tan', -40, 6.4, -21)
  b.place('slope-2x2', 'black', -40, 6.8, -21, slopeFacingRotation['+x'])
  b.place('slope-2x2', 'yellow', -38, 6.8, -21, slopeFacingRotation['+x'])
}

/** The mast is offset to the seaward rail and west of the assembly.
 * A blue lozenge around a gold sun is visible from the opening camera. */
function sail(b: ArchitectureBuilder) {
  for (const y of [4, 5.2, 6.4, 7.6, 8.8]) b.place('brick-round-1x1', 'brown', -52, y, -18)
  b.place('plate-1x10', 'brown', -56, 10, -18)
  for (const y of [10.4, 16.4]) {
    for (const x of [-55, -51]) b.place('brick-2x4', 'white', x, y, -18)
  }
  for (const y of [11.6, 15.2]) {
    for (const x of [-55, -50]) b.place('brick-1x3', 'white', x, y, -17)
    b.place('brick-1x2', 'blue', -52, y, -17)
  }
  for (const y of [12.8, 14]) {
    for (const x of [-55, -49]) b.place('brick-1x2', 'white', x, y, -17)
    for (const x of [-53, -50]) b.place('brick-1x1', 'blue', x, y, -17)
    b.place('brick-1x2', 'yellow', -52, y, -17)
  }
  b.place('plate-1x10', 'brown', -56, 17.6, -18)
  b.place('brick-round-1x1', 'brown', -52, 18, -18)
  b.place('plate-1x4', 'red', -55, 19.2, -18)
  b.place('round-1x1-plate', 'pearl-gold', -52, 19.6, -18)
}

/** Legible on foot as well as in overview: a banner above the threshold,
 * broken columns behind it, and low curbs heading back towards the quay.
 * Keep every piece off the centerlines and the original nine spawn points. */
function gateCourt(b: ArchitectureBuilder) {
  // Broken column drums on two stone pads. One still holds its capital.
  for (const [x, courses] of [[-55, 2], [-45, 1]]) {
    b.place('plate-2x2', 'lego-72', x, P, -43)
    for (let i = 0; i < courses; i++) {
      b.place('hogwarts-ldraw-6143', 'lego-19', x, .8 + i * 1.2, -43)
    }
  }
  b.place('plate-2x2', 'tan', -55, 3.2, -43)
  b.place('plate-1x2', 'lego-71', -53, P, -44)
  b.place('slope-2x2', 'lego-71', -48, P, -44, slopeFacingRotation['+x'])

  // Stepped scar on the low eastern wall. Short courses, not another tower.
  b.place('brick-1x2', 'lego-72', -38, 4, -43, 1)
  b.place('plate-1x2', 'lego-19', -38, 5.2, -43, 1)

  // A faded red pennon hangs on the western pier, matching the galley flag.
  // Keep the opening (X −55..−44) clear below the arch.
  b.place('plate-1x4', 'lego-70', -59, P, -37)
  for (const y of [.8, 2, 3.2, 4.4]) {
    b.place('brick-1x2', 'tan', -59, y, -37)
    b.place('brick-1x2', y === .8 ? 'tan' : 'red', -57, y, -37)
  }
  b.place('plate-1x4', 'lego-70', -59, 5.6, -37)
  b.place('tile-1x2', 'pearl-gold', -57, 6, -37)

  // Eroded stone curbs frame the transition from gate to working waterfront.
  for (const [x, z] of [[-54, -36], [-49, -36], [-54, -32], [-49, -32]]) {
    b.place('tile-1x2', 'lego-71', x, P, z, 1)
  }
  // Cargo and mooring gear sit aside, leaving both gangways unobstructed.
  b.place('plate-2x2', 'lego-70', -59, P, -36)
  b.place('brick-2x2', 'brown', -59, .8, -36)
  b.place('tile-1x2', 'tan', -59, 2, -36)
  b.place('brick-round-1x1', 'brown', -57, 2.8, -26)
  b.place('round-1x1-plate', 'tan', -57, 4, -26)
}

/** A working quay in the lee of the surviving tower. The cargo hall uses
 * the existing seawall as a foundation: no land bridge to Cyclops, and
 * no posts on the crew's approach. Both side bays open to the slipway. */
function quayStores(b: ArchitectureBuilder) {
  for (const z of [-36, -31, -27]) {
    b.place('hogwarts-ldraw-2453b', 'lego-19', -56, P, z)
    b.place('hogwarts-ldraw-22886', 'white', -60, 2.8, z - 1, 1)
    for (const x of [-60, -56]) b.place('plate-1x2', 'tan', x, 6.4, z)
  }
  for (const x of [-60, -56]) b.place('hogwarts-ldraw-3008', 'lego-70', x, 6.8, -37, 1)

  // Tiled gable under the watchtower, with a lighter, lower canvas lean-to
  // on the seaward side. Only this canopy and roof peel away, never the sail.
  const roof = { tag: 'roof' } as const
  b.place('plate-6x8', 'tan', -60, 8, -37, 1, roof)
  for (const z of [-37, -33]) {
    b.place('slope-2x4', 'red', -60, 8.4, z, slopeFacingRotation['-x'], roof)
    b.place('brick-2x4', 'brown', -58, 8.4, z, 1, roof)
    b.place('slope-2x4', 'red', -56, 8.4, z, slopeFacingRotation['+x'], roof)
  }
  b.place('plate-2x8', 'red', -58, 9.6, -37, 1, roof)
  b.place('tile-1x2', 'tan', -57, 10, -36, 1, roof)
  b.place('tile-1x4', 'tan', -57, 10, -33, 1, roof)
  // A short, sooty flue over the amber hearth.
  b.place('brick-1x2', 'gray', -58, 10, -35, 1, roof)
  b.place('brick-1x2', 'gray', -58, 11.2, -35, 1, roof)
  b.place('plate-1x2', 'black', -58, 12.4, -35, 1, roof)
  b.place('plate-4x6', 'brown', -60, 6.8, -29, 0, roof)
  for (const x of [-60, -58, -56]) {
    const stripe = x === -58 ? 'white' : 'blue'
    b.place('brick-2x2', stripe, x, 7.2, -29, 0, roof)
    b.place('slope-2x2', stripe, x, 7.2, -27, slopeFacingRotation['+z'], roof)
  }

  // Casks and a packing bench mark the opposite end of the two gangways.
  for (const x of [-41, -39]) {
    b.place('brick-round-2x2-axle-grille', 'brown', x, P, -28)
    b.place('plate-round-2x2-axle', 'tan', x, 1.6, -28)
  }
  b.place('plate-2x4', 'brown', -41, 2, -28)
  b.place('tile-1x4', 'tan', -41, 2.4, -27)
  b.place('brick-1x2', 'brown', -39, 2.4, -28)
  b.place('tile-1x2', 'tan', -39, 3.6, -28)
  b.place('brick-round-1x1', 'black', -38, 2.8, -26)
  b.place('brick-round-1x1', 'trans-orange', -38, 4, -26)
  b.place('cone-1x1-stop', 'trans-yellow', -38, 5.2, -26)
}

/** The former outer wall is now a two-door arcade. The west return runs
 * behind the tally counter and loops back to the original boarding lane. */
function bondedHall(b: ArchitectureBuilder) {
  const roof = { tag: 'roof' } as const
  for (const x of [-76, -68]) {
    b.place('plate-8x16', 'tan', x, 0, -41, 1)
    b.place('plate-6x8', 'cyan', x, 0, -25)
    for (const y of [P, 1.6]) {
      b.place('hogwarts-ldraw-3008', 'lego-72', x, y, -26)
    }
    b.place('plate-1x2', 'gray', x + 2, 2.8, -26, 1)
    b.place('brick-1x1', 'brown', x + 2, P, -25)
    b.place('brick-1x1', 'brown', x + 2, 1.6, -25)
  }
  // The old wall becomes the lodging's frontage, with an open four-stud door.
  for (const y of [P, 1.6]) {
    const stone = y === P ? 'gray' : 'lego-19'
    b.place('brick-1x4', stone, -76, y, -41)
    b.place('brick-1x1', stone, -72, y, -41)
    b.place('brick-1x6', stone, -67, y, -41)
    b.place('brick-1x1', stone, -61, y, -41)
  }
  b.place('plate-1x2', 'tan', -61, P, -35)
  b.place('plate-1x2', 'tan', -61, P, -29)
  b.place('plate-1x4', 'tan', -70, P, -38)
  // Three frames, with a high central ridge and a lower striped loading apron.
  for (const x of [-76, -71, -62]) {
    for (const z of [-37, -31, -27]) {
      b.place('hogwarts-ldraw-2453b', 'tan', x, P, z)
      b.place('plate-1x2', 'lego-70', x, 6.4, z)
    }
    b.place('hogwarts-ldraw-3008', 'brown', x, 6.8, -37, 1)
    b.place('plate-1x4', 'brown', x + 1, 6.8, -30, 1)
  }
  for (const x of [-76, -68]) {
    b.place('plate-4x8', 'tan', x, 8, -37, 0, roof)
    b.place('plate-4x8', 'tan', x, 8, -33, 0, roof)
    b.place('plate-4x8', 'brown', x, 7.2, -29, 0, roof)
    b.place('brick-2x8', 'brown', x, 8.4, -35, 0, roof)
    b.place('brick-2x8', 'brown', x, 8.4, -33, 0, roof)
    b.place('plate-1x8', 'tan', x, 10.8, -34, 0, roof)
  }
  for (const x of [-76, -72, -68, -64]) {
    for (const [z, y, direction] of [[-37, 8.4, '-z'], [-35, 9.6, '-z'], [-33, 9.6, '+z'], [-31, 8.4, '+z']] as const) {
      b.place('slope-2x4', 'red', x, y, z, slopeFacingRotation[direction], roof)
    }
    b.place('brick-2x4', 'tan', x, 7.6, -29, 0, roof)
    b.place('slope-2x2', 'blue', x, 7.6, -27, slopeFacingRotation['+z'], roof)
    b.place('slope-2x2', 'white', x + 2, 7.6, -27, slopeFacingRotation['+z'], roof)
  }
  // A low tally bench with a wax tablet, stacked amphorae and a cargo scale.
  for (const x of [-69, -67]) b.place('brick-round-2x2-axle-grille', 'brown', x, P, -34)
  b.place('plate-2x4', 'brown', -69, 1.6, -34)
  b.place('tile-1x2', 'white', -69, 2, -33)
  b.place('round-1x1-plate', 'pearl-gold', -66, 2, -34)
  for (const x of [-75, -73, -65]) {
    b.place('brick-round-2x2-axle-grille', 'lego-70', x, P, -40)
    b.place('plate-round-2x2-axle', 'tan', x, 1.6, -40)
    b.place('brick-round-1x1', 'brown', x, 2, -40)
  }
  for (const x of [-75, -62]) {
    b.place('brick-round-1x1', 'black', x, 2.8, -26)
    b.place('brick-round-1x1', 'trans-orange', x, 4, -26)
    b.place('cone-1x1-stop', 'trans-yellow', x, 5.2, -26)
  }
}

// Occupied harbor frontage behind the taller red cargo gable.
function watchkeepersLodging(b: ArchitectureBuilder) {
  const roof = { tag: 'roof' } as const
  b.place('plate-6x12', 'tan', -75, 0, -47)
  for (const y of [P, 1.6, 2.8, 4, 5.2, 6.4]) {
    const stone = y <= 1.6
    const beam = y === 6.4
    const fill = beam ? 'brown' : stone ? 'lego-72' : 'tan'
    for (const x of [-75, -64]) {
      b.place('brick-1x4', fill, x, y, -46, 1)
      b.place('brick-1x1', beam || !stone ? 'brown' : 'gray', x, y, -42)
    }
    b.place('brick-1x4', fill, -75, y, -47)
    b.place('brick-1x1', beam || !stone ? 'brown' : 'gray', -71, y, -47)
    b.place('brick-1x3', fill, -70, y, -47)
    b.place('brick-1x1', beam || !stone ? 'brown' : 'gray', -67, y, -47)
    b.place('brick-1x3', fill, -66, y, -47)
    if (y > 1.6) {
      b.place(y === 6.4 ? 'brick-1x3' : 'brick-1x4', fill, -75, y, -41)
      b.place(y === 6.4 ? 'brick-1x3' : 'brick-1x4', fill, y === 6.4 ? -66 : -67, y, -41)
    }
  }
  // Six studs clear below the lintel, spanning the two sets of masonry.
  b.place('brick-2x4', 'brown', -72, 6.4, -42)
  b.place('brick-2x2', 'brown', -68, 6.4, -42)
  b.place('plate-1x8', 'brown', -73, 7.6, -41, 0, roof)
  b.place('plate-6x12', 'brown', -75, 7.6, -47, 0, roof)
  for (const x of [-75, -71, -67]) {
    b.place('slope-2x4', 'gray', x, 8, -47, slopeFacingRotation['-z'], roof)
    b.place('brick-2x4', 'gray', x, 8, -45, 0, roof)
    b.place('slope-2x4', 'gray', x, 8, -43, slopeFacingRotation['+z'], roof)
    b.place('plate-1x4', 'brown', x, 9.2, -45, 0, roof)
  }
  // A working bunk and folded linen in the west; chart desk and lamp in the east.
  b.place('brick-2x3', 'lego-70', -74, P, -46)
  b.place('plate-2x2', 'blue', -73, 1.6, -46)
  b.place('tile-1x2', 'white', -74, 1.6, -46, 1)
  b.place('brick-2x2', 'brown', -66, P, -46)
  b.place('plate-2x2', 'tan', -66, 1.6, -46)
  b.place('tile-1x2', 'white', -66, 2, -46)
  b.place('round-1x1-plate', 'pearl-gold', -65, 2, -45)
}

export const TROY_GALLEY = 'od-troy-galley'

export function buildTroySlipway() {
  const b = new ArchitectureBuilder('od-troy-slip')
  beach(b)
  ramparts(b)
  gateCourt(b)
  quayStores(b)
  bondedHall(b)
  watchkeepersLodging(b)
  // Keep the hull, rigging and oars separate from the fixed quay and water.
  const ship = new ArchitectureBuilder(TROY_GALLEY)
  galley(ship)
  sail(ship)
  return { bricks: [...b.bricks, ...ship.bricks], roofBrickIds: b.getRoofBrickIds() }
}

import { ARCH_BRICK_H as H, ARCH_PLATE_H as P, ArchitectureBuilder } from '../lib/brickArchitecture'

/** Leave both occupied story anchors free. Circle behind the Bull King
 * instead of routing through him or through Jade by the western post. */
export const JOURNEY_WEST_MOYUN_ROUTE = [
  { id: 'black-pine', x: 22, y: P, z: 0, nameZh: '黑松林', nameEn: 'Black Pine Grove' },
  { id: 'pine-fork', x: 20, y: P, z: 0, nameZh: '北行岔路', nameEn: 'North fork' },
  { id: 'lamp-road', x: 20, y: P, z: -6, nameZh: '铜灯引道', nameEn: 'Bronze lantern walk' },
  { id: 'horn-gate', x: 20, y: P, z: -10, nameZh: '双角门', nameEn: 'Horn gate' },
  { id: 'audience', x: 20, y: P, z: -12, nameZh: '叙旧席', nameEn: 'Audience rug' },
  { id: 'east-cups', x: 22, y: P, z: -12, nameZh: '迎客酒案', nameEn: 'Guest cups' },
  { id: 'cloud-hearth', x: 22, y: P, z: -17, nameZh: '聚云火塘', nameEn: 'Cloud hearth' },
  { id: 'west-turn', x: 16, y: P, z: -17, nameZh: '西壁', nameEn: 'West ledge' },
  { id: 'jade-alcove', x: 16, y: P, z: -14, nameZh: '玉面妆台', nameEn: 'Jade’s alcove' },
] as const

/** The approach belongs to the road step so neither the cave area trigger
 * nor roof cutaway can creep south as far as the Black Pine crossroads. */
export function buildMoyunApproach() {
  const b = new ArchitectureBuilder('xy-cloud-path')
  b.place('plate-1x4', 'lego-70', 18, 0, -3)
  for (const x of [16, 22]) {
    b.place('brick-2x2', 'black', x, 0, -9)
    b.place('plate-2x2', 'lego-72', x, 1.2, -9)
    b.place('brick-round-2x2-axle', 'lego-70', x, 1.6, -9)
    b.place('plate-2x2', 'tan', x, 2.8, -9)
    b.place('brick-round-2x2-axle', 'trans-orange', x, 3.2, -9)
    b.place('plate-2x2', 'black', x, 4.4, -9)
    b.place('slope-2x2', 'lego-72', x, 4.8, -9, 2)
  }
  return b.bricks
}

function audienceFloor(b: ArchitectureBuilder) {
  // A flush woven border and a red diamond around a jade inlay. Nothing stacked on
  // the carpet: both original NPCs and the area centre stay at one plate.
  for (const x of [14, 22]) b.place('plate-2x8', 'gray', x, 0, -19, 1)
  b.place('plate-2x6', 'lego-72', 16, 0, -19)
  for (const z of [-17, -12]) {
    b.place('plate-1x4', 'lego-70', 17, 0, z)
    for (const x of [16, 21]) b.place('plate-1x1', 'lego-297', x, 0, z)
  }
  for (const x of [16, 21]) b.place('plate-1x4', 'lego-70', x, 0, -16, 1)
  for (const z of [-16, -13]) {
    b.place('tile-1x2', 'lego-320', 18, 0, z)
    for (const x of [17, 20]) b.place('plate-1x1', 'tan', x, 0, z)
  }
  for (const x of [17, 20]) b.place('tile-1x2', 'lego-320', x, 0, -15, 1)
  b.place('tile-2x2', 'lego-288', 18, 0, -15)
  b.place('plate-2x4', 'lego-72', 18, 0, -11)
  for (const x of [17, 22]) b.place('tile-1x2', 'lego-297', x, 0, -11, 1)
}

function basaltChamber(b: ArchitectureBuilder) {
  b.wallSegment({ axis: 'x', from: 12, to: 26, fixed: -21, y0: 0, courses: 6,
    color: (x, layer) => layer === 0 || layer === 5 || x === 12 ? 'black' : 'gray',
    openings: [{ from: 16, to: 22, yStart: 1.2, yEnd: 6 }],
  })
  // Recess a jade lozenge into the wall behind the hearth. Solid stone on
  // the reverse avoids a false opening in the mountain's north face.
  for (let row = 1; row <= 4; row++) {
    const y = row * H
    b.place('brick-1x6', 'lego-72', 16, y, -21)
    const middle = row === 2 || row === 3
    for (const x of [16, 21]) b.place('brick-1x1', 'brown', x, y, -20)
    for (const x of [17, 20]) b.place('brick-1x1', middle ? 'trans-green' : 'black', x, y, -20)
    b.place('brick-1x2', middle ? 'trans-cyan' : 'trans-green', 18, y, -20)
  }
  for (const x of [12, 24]) {
    // The split seam glows cool over Jade's dresser and warm over the cups.
    b.wallSegment({ axis: 'z', from: -19, to: -11, fixed: x, y0: 0, courses: 6,
      color: (_, layer) => layer < 2 || layer === 5 ? 'black' : 'gray',
      openings: [{ from: -17, to: -13, yStart: 3.6, yEnd: 4.8, glazeColor: x === 12 ? 'trans-green' : 'trans-orange' }],
    })
  }

  // Recessed paired wooden piers on bronze collars. The full six-stud
  // portal admits the king without forcing him to slide through the posts.
  for (const x of [15, 23]) {
    b.place('brick-2x2', 'black', x, 0, -11)
    b.place('brick-2x2', 'tan', x, 1.2, -11)
    for (const y of [2.4, 3.6]) b.place('brick-round-2x2-axle', 'lego-70', x, y, -11)
    b.place('plate-2x2', 'lego-70', x, 4.8, -11)
    b.place('plate-2x2', 'trans-cyan', x, 5.2, -11)
    b.place('plate-2x2', 'tan', x, 5.6, -11)
    b.place('brick-2x2', 'black', x, 6, -11)
  }
  for (let layer = 0; layer < 6; layer++) {
    const y = layer * H
    b.place('brick-1x2', 'black', 12, y, -11, 1)
    b.place('brick-1x2', 'lego-72', 13, y, -11)
    if (layer === 2 || layer === 3) b.place('brick-1x2', 'trans-green', 13, y, -10)
    else b.place('hogwarts-ldraw-2877', 'lego-70', 13, y, -10)
    b.place('brick-1x2', layer < 2 || layer === 5 ? 'black' : 'lego-72', 25, y, -11, 1)
  }
}

function furnishings(b: ArchitectureBuilder) {
  // A bed of hot coals directly below the roof vent. The setback is
  // deliberate: the rear aisle still has room for a standing player.
  b.place('brick-1x6', 'lego-72', 16, P, -19)
  b.place('plate-1x4', 'black', 17, 1.6, -19)
  b.place('plate-1x4', 'trans-orange', 17, 2, -19)
  for (const x of [16, 21]) {
    b.place('brick-1x1', 'black', x, 1.6, -19)
    b.place('round-1x1-plate', 'pearl-gold', x, 2.8, -19)
  }
  for (const x of [17, 18, 19, 20]) {
    b.place('cone-1x1-stop', x === 18 || x === 19 ? 'trans-orange' : 'red', x, 2.4, -19)
  }

  // A jade screen with two bright hinges and a low stool at the west wall.
  for (const z of [-16, -13]) {
    b.place('brick-1x1', 'brown', 14, P, z)
    b.place('brick-1x1', 'black', 14, 2, z)
    b.place('brick-1x1', 'brown', 14, 3.2, z)
    b.place('round-1x1-plate', 'pearl-gold', 14, 4.4, z)
  }
  b.place('plate-1x4', 'lego-70', 14, 1.6, -16, 1)
  b.place('brick-1x2', 'trans-green', 14, 2, -15, 1)
  b.place('brick-1x2', 'trans-cyan', 14, 3.2, -15, 1)
  b.place('tile-1x2', 'lego-297', 14, 4.4, -15, 1)
  b.place('brick-1x2', 'brown', 15, P, -12)
  b.place('tile-1x2', 'lego-320', 15, 1.6, -12)

  // Leave a clear central duel floor; hospitality lives against the east wall.
  for (const z of [-16, -13]) b.place('brick-1x1', 'brown', 23, P, z)
  b.place('plate-1x4', 'lego-70', 23, 1.6, -16, 1)
  for (const z of [-16, -13]) b.place('hogwarts-ldraw-2343', 'lego-297', 23, 2, z)
  b.place('brick-round-1x1', 'trans-green', 23, 2, -14)
  b.place('round-1x1-plate', 'pearl-gold', 23, 3.2, -14)
}

/** Bond each of the long stone ceiling leaves into a single lift-off cap.
 * The narrow slit at the rear is real daylight, not a painted skylight. */
function smokeRoof(b: ArchitectureBuilder) {
  b.place('plate-2x8', 'black', 12, 7.2, -21)
  b.place('plate-2x6', 'lego-72', 20, 7.2, -21)
  b.place('plate-2x6', 'lego-72', 12, 7.2, -19)
  b.place('plate-2x4', 'black', 22, 7.2, -19)
  for (const z of [-17, -15, -13]) {
    b.place('hogwarts-ldraw-2445', 'lego-72', 13, 7.2, z)
    for (const x of [12, 25]) b.place('plate-1x2', 'black', x, 7.2, z, 1)
  }
  b.place('plate-2x2', 'black', 12, 7.2, -11)
  b.place('hogwarts-ldraw-2445', 'lego-72', 14, 7.2, -11)

  // Tall, broken western spur and a much lower weathered eastern shoulder.
  for (const x of [12, 14, 24]) {
    b.place('hogwarts-ldraw-2456', 'lego-72', x, 7.6, -21, 1)
    b.place('hogwarts-ldraw-2456', 'lego-72', x, 7.6, -15, 1)
  }
  for (const x of [12, 24]) {
    const toward = x === 12 ? 3 : 1
    b.place('slope-2x4', 'lego-72', x, 8.8, -21, toward)
    b.place('slope-2x2x3', 'black', x, 8.8, -17, toward)
    b.place('slope-2x2', 'lego-72', x, 8.8, -15, toward)
    b.place('slope-2x2', 'black', x, 8.8, -13, 2)
  }
  for (const y of [8.8, 10]) b.place('brick-2x8', y === 10 ? 'black' : 'lego-72', 14, y, -21, 1)
  b.place('slope-2x2x3', 'gray', 14, 11.2, -21)
  b.place('brick-2x4', 'black', 14, 11.2, -19, 1)
  b.place('slope-2x2x3', 'black', 14, 12.4, -19, 3)
  b.place('slope-2x2', 'lego-72', 14, 12.4, -17, 2)
  b.place('slope-2x2x3', 'gray', 14, 11.2, -15, 2)
  b.place('slope-2x2', 'lego-72', 14, 8.8, -13, 2)

  // Four-sided smoke well: amber translucent clinker appears between the
  // courses from outside and the hearth remains visible from directly above.
  for (const y of [7.6, 8.8]) {
    b.place('brick-2x8', 'black', 16, y, -21)
    for (const x of [16, 22]) b.place('brick-2x4', y === 7.6 ? 'gray' : 'black', x, y, -19, 1)
    b.place('brick-2x4', y === 7.6 ? 'black' : 'trans-orange', 18, y, -17)
  }
  b.place('slope-2x2', 'lego-72', 16, 10, -21)
  b.place('slope-2x2', 'black', 22, 10, -21)
  b.place('brick-2x4', 'black', 18, 10, -21)
  b.place('plate-2x4', 'lego-72', 18, 11.2, -21)
  for (const x of [18, 21]) b.place('tile-1x2', 'lego-297', x, 11.6, -21, 1)
  // A plume of transparent studs trails east over the open shaft. Its
  // first plate straddles the rim, supporting all the higher smoke pieces.
  b.place('plate-2x2', 'trans-clear', 19, 11.6, -20)
  b.place('brick-round-1x1', 'trans-clear', 19, 12, -19)
  b.place('plate-1x2', 'trans-clear', 19, 13.2, -19)
  b.place('round-1x1-plate', 'trans-clear', 20, 13.6, -19)
  b.place('plate-1x2', 'trans-clear', 20, 14, -19)
  b.place('round-1x1-plate', 'trans-clear', 21, 14.4, -19)
  b.place('slope-2x4', 'lego-72', 16, 10, -19, 3)
  b.place('slope-2x4', 'lego-72', 22, 10, -19, 1)
  b.place('slope-2x4', 'black', 18, 10, -17, 2)
  b.place('brick-2x8', 'lego-72', 16, 7.6, -15)
  b.place('slope-2x4', 'black', 16, 8.8, -15, 2)
  b.place('slope-2x4', 'lego-72', 20, 8.8, -15, 2)
  b.place('slope-2x4', 'lego-72', 16, 7.6, -13, 2)
  b.place('slope-2x4', 'black', 20, 7.6, -13, 2)
}

function hornLintel(b: ArchitectureBuilder) {
  // A compact ox-mask silhouette: two sweeping ivory horns, glints of
  // jade under the brow and a single golden nose bar over the entrance.
  b.place('brick-2x8', 'black', 16, 7.6, -11)
  b.place('plate-2x10', 'lego-72', 15, 8.8, -11)
  for (const x of [15, 22]) {
    const left = x === 15
    b.place('brick-2x3', 'tan', x, 9.2, -11)
    b.place('slope-2x2x3', 'tan', left ? x : x + 1, 10.4, -11, left ? 1 : 3)
    b.place('slope-1x2', 'tan', left ? x + 2 : x, 10.4, -11, left ? 1 : 3)
    b.place('brick-1x2', 'trans-green', left ? 18 : 21, 9.2, -11, 1)
  }
  b.place('brick-2x2', 'black', 19, 9.2, -11)
  b.place('tile-1x2', 'lego-297', 19, 10.4, -10)
  b.place('brick-1x4', 'black', 18, 10.4, -11)
  b.place('slope-1x2', 'lego-72', 18, 11.6, -11)
  b.place('slope-1x2', 'lego-72', 20, 11.6, -11)
}

export function buildMoyunChamber() {
  const b = new ArchitectureBuilder('xy-moyun')
  audienceFloor(b)
  basaltChamber(b)
  furnishings(b)
  const roofStart = b.bricks.length
  smokeRoof(b)
  hornLintel(b)
  return { bricks: b.bricks, roofBrickIds: b.bricks.slice(roofStart).map(part => part.id) }
}

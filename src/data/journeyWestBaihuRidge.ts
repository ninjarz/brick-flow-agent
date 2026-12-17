import { ArchitectureBuilder, ARCH_BRICK_H as H, ARCH_PLATE_H as P } from '../lib/brickArchitecture'

/** The inn is a shortcut, not a dead end. Leave by its east door and look
 * back across the pilgrims' lane to see the two pale teeth over the niche. */
export const JOURNEY_WEST_BAIHU_ROUTE = [
  { id: 'black-pine', x: 22, y: P, z: 0, nameZh: '黑松林', nameEn: 'Black Pine Grove' },
  { id: 'inn-turn', x: 34, y: P, z: 0, nameZh: '驿前岔路', nameEn: 'Wayside turn' },
  { id: 'timber-porch', x: 34, y: H, z: -5, nameZh: '灯笼廊', nameEn: 'Lantern porch' },
  { id: 'tea-room', x: 34, y: H, z: -8, nameZh: '驿舍茶案', nameEn: 'Inn tea table' },
  { id: 'side-door', x: 37, y: H, z: -8, nameZh: '驿舍侧门', nameEn: 'Side door' },
  { id: 'temple-lane', x: 42, y: P, z: -8, nameZh: '古寺下山道', nameEn: 'Temple path' },
  { id: 'ridge-fork', x: 42, y: P, z: 0, nameZh: '白虎岭路口', nameEn: 'Ridge crossing' },
  { id: 'thread-turn', x: 48, y: P, z: 0, nameZh: '红绳石阶', nameEn: 'Red thread steps' },
  { id: 'east-recess', x: 48, y: 1.6, z: -8, nameZh: '东崖石龛', nameEn: 'East cliff niche' },
] as const

/** Retain the six-stud crossroads and all four actors' level ground.
 * The continuous tan lane turns west. Grey flagstones lead to the niche
 * or south to the entirely separate Moon-Wave Cave. */
function crossroads(b: ArchitectureBuilder) {
  for (const x of [38, 40, 42]) {
    b.place('plate-2x8', x === 38 ? 'gray' : 'tan', x, 0, -12, 1)
    b.place('plate-2x8', 'tan', x, 0, -4, 1)
    b.place('plate-2x8', x === 42 ? 'tan' : 'gray', x, 0, 4, 1)
  }
  b.place('plate-4x10', 'tan', 28, 0, -2)
  for (const z of [-3, 2]) {
    b.place('plate-1x4', 'gray', 28, 0, z)
    b.place('plate-1x4', z < 0 ? 'tan' : 'gray', 32, 0, z)
    b.place('plate-1x2', 'gray', 36, 0, z)
  }
  for (const z of [-3, -1, 1, 3]) {
    b.place('plate-2x4', z === 3 ? 'tan' : 'gray', 44, 0, z)
    b.place('plate-2x4', z === -1 || z === 1 ? 'tan' : 'gray', 48, 0, z)
  }
}

function innPlinth(b: ArchitectureBuilder) {
  // Interleaved fieldstone, then four floorboards. The first tread is
  // only a plate above the highway, including the short east exit.
  for (const z of [-12, -8]) b.place('plate-4x10', 'gray', 28, 0, z)
  for (let x = 28; x < 38; x += 2) b.place('plate-2x8', x === 32 ? 'tan' : 'gray', x, P, -12, 1)
  for (const z of [-12, -10, -8, -6]) {
    b.place('plate-2x4', 'lego-72', 28, 0.8, z)
    b.place('plate-2x6', z === -6 ? 'lego-70' : 'tan', 32, 0.8, z)
  }
  for (const x of [28, 32]) b.place('plate-1x4', 'lego-72', x, 0, -4)
  b.place('plate-1x2', 'gray', 36, 0, -4)
  for (const x of [28, 30, 36]) b.place('plate-1x2', x === 30 ? 'tan' : 'gray', x, P, -4)
  b.place('plate-1x4', 'lego-71', 32, P, -4)
  b.place('plate-1x4', 'lego-71', 38, P, -10, 1)
}

function timberFrame(b: ArchitectureBuilder) {
  // Framed paper lights above the tea bench. The east bay is open all
  // the way from sill to lintel; the near panel folds back against a post.
  for (let course = 1; course <= 5; course++) {
    const y = course * H
    const rail = course === 1 || course === 5
    for (const x of [31, 37]) b.place('brick-1x1', 'brown', x, y, -11)
    for (const x of [32, 35]) {
      b.place('brick-1x2', rail ? 'brown' : course === 2 ? 'tan' : 'trans-yellow', x, y, -11)
    }
    b.place('brick-1x1', 'brown', 34, y, -11)
    b.place('brick-1x4', rail ? 'brown' : 'tan', 31, y, -10, 1)
    for (const x of [31, 36]) {
      b.place('hogwarts-ldraw-2877', 'lego-70', x, y, -6)
      b.place(course === 1 ? 'brick-1x1' : 'brick-round-1x1', course === 1 ? 'gray' : 'lego-70', x === 31 ? 31 : 37, y, -5)
    }
  }
  // Projecting knees tie both lamp posts back into the roof.
  for (const x of [31, 37]) {
    b.place('brick-1x6', 'lego-70', x, 7.2, -11, 1)
  }
  b.place('brick-1x6', 'lego-70', 31, 7.2, -5)
  b.place('brick-1x1', 'brown', 37, 7.2, -5)
  b.place('brick-1x4', 'tan', 32, 7.2, -11)
  b.place('brick-1x1', 'brown', 36, 7.2, -11)
}

function kitchen(b: ArchitectureBuilder) {
  // The shed steps down two courses. Firewood fits between the stacked
  // rear timbers and a butcher's block with a round harvest basket.
  for (let course = 1; course <= 4; course++) {
    const y = course * H
    b.place('hogwarts-ldraw-30136', 'lego-70', 28, y, -11)
    b.place('brick-1x1', 'tan', 30, y, -11)
    b.place('brick-1x1', course === 1 ? 'gray' : 'brown', 28, y, -5)
  }
  for (const z of [-10, -9]) {
    for (const y of [1.2, 2.4]) b.place('hogwarts-ldraw-30136', 'lego-70', 28, y, z)
  }
  b.place('plate-2x3', 'tan', 28, 3.6, -10)
  b.place('hogwarts-ldraw-30136', 'lego-70', 29, 4, -10)
  b.place('brick-round-2x2-axle', 'tan', 29, H, -6)
  b.place('plate-2x2', 'brown', 29, 2.4, -6)
  for (const x of [29, 30]) {
    b.place('round-1x1-plate', 'orange', x, 2.8, -5)
    b.place('slope-cheese-1x1', 'lego-288', x, 2.8, -6, 2)
  }
  b.place('brick-1x2', 'brown', 28, H, -7)
  b.place('tile-1x2', 'tan', 28, 2.4, -7)

  // A single long bench under the rear windows, with the kettle and cup
  // beyond the walkable band of the side door.
  for (const x of [32, 35]) b.place('brick-1x1', 'brown', x, H, -10)
  b.place('plate-1x4', 'lego-70', 32, 2.4, -10)
  b.place('brick-round-1x1', 'black', 32, 2.8, -10)
  b.place('round-1x1-plate', 'gray', 32, 4, -10)
  b.place('round-1x1-plate', 'white', 35, 2.8, -10)
}

/** The main eave ties into the lower lean-to at x=30. Four rising courses
 * use actual slopes with a one-stud lap. Keep the ridge austere: these are
 * weathered tiles with a pair of raised ends, not a second palace. */
function slateRoofs(b: ArchitectureBuilder) {
  b.place('plate-2x8', 'brown', 28, 6, -11, 1)
  for (const z of [-11, -7]) {
    b.place('plate-1x4', 'brown', 30, 6, z, 1)
    b.place('slope-2x4', 'lego-72', 28, 6.4, z, 3)
    b.place('brick-1x4', 'tan', 30, 6.4, z, 1)
    b.place('slope-2x4', z === -11 ? 'gray' : 'lego-72', 29, 7.6, z, 3)
  }
  for (const x of [31, 33, 35, 37]) b.place('plate-2x10', 'brown', x, 8.4, -12, 1)
  for (const z of [-12, -10, -8, -6, -4]) b.place('plate-2x10', 'lego-72', 30, 8.8, z)
  for (const x of [31, 37]) {
    b.place('round-1x1-plate', 'red', x, 8, -3)
    b.place('brick-round-1x1', 'trans-orange', x, 6.8, -3)
    b.place('round-1x1-plate', 'red', x, 6.4, -3)
    b.place('round-1x1-plate', 'yellow', x, 6, -3)
  }

  for (let course = 0; course < 4; course++) {
    const y = 9.2 + course * H
    for (const side of [0, 2] as const) {
      const z = side === 0 ? -12 + course : -4 - course
      b.place('slope-2x2', 'black', 30, y, z, side)
      b.place('slope-2x4', 'lego-72', 32, y, z, side)
      b.place('slope-2x2', course === 1 ? 'gray' : 'lego-72', 36, y, z, side)
      b.place('slope-2x2', 'black', 38, y, z, side)
    }
  }
  for (const x of [31, 38]) {
    b.place('brick-1x6', 'lego-70', x, 9.2, -10, 1)
    b.place('brick-1x4', 'tan', x, 10.4, -9, 1)
    b.place('brick-1x2', 'brown', x, 11.6, -8, 1)
  }
  b.place('plate-2x10', 'black', 30, 14, -8)
  for (const x of [32, 34, 36]) b.place('tile-2x2', 'lego-72', x, 14.4, -8)
  b.place('slope-2x2', 'black', 30, 14.4, -8, 1)
  b.place('slope-2x2', 'black', 38, 14.4, -8, 3)
}

/** Behind the third disguise, a line of red cloth catches in a pale cleft.
 * The undercut is only two studs deep at the back; leave the stair and the
 * front of the landing open to top-down view, separate from the inn roof. */
function eastCliff(b: ArchitectureBuilder) {
  b.place('plate-4x8', 'lego-72', 44, 0, -12)
  b.place('plate-4x8', 'gray', 44, 0, -8)
  for (const x of [44, 48]) b.place('plate-1x4', 'gray', x, 0, -4)
  b.place('plate-4x4', 'gray', 46, P, -10)
  b.place('plate-2x4', 'lego-72', 46, P, -6)
  b.place('plate-1x4', 'lego-71', 46, P, -4)
  b.place('plate-4x6', 'lego-72', 46, 0.8, -10, 1)
  b.place('plate-4x4', 'gray', 46, 1.2, -10)
  b.place('plate-1x4', 'lego-71', 46, 1.2, -6)

  // Stagger the two shoulders. A four-stud passage stays clear all the
  // way back to the stone seat. The continuous ledge spans the rear wall.
  for (let row = 0; row < 6; row++) {
    const y = P + row * H
    b.place('brick-2x8', row === 1 ? 'gray' : 'lego-72', 44, y, -12)
    for (const x of [44, 50]) {
      b.place('brick-2x4', row === 3 ? 'gray' : 'black', x, y, -10, 1)
      if (row < (x === 44 ? 2 : 4)) b.place('brick-2x2', row === 0 ? 'tan' : 'gray', x, y, -6)
    }
  }
  b.place('slope-2x2', 'gray', 44, 2.8, -6, 2)
  b.place('slope-2x2x3', 'gray', 50, 5.2, -6, 2)
  // A short strip of ordinary red cloth on the near curb marks the
  // climbing lane from the road; the clue itself remains in the recess.
  for (const x of [44, 50]) {
    b.place('brick-1x2', x === 44 ? 'red' : 'lego-72', x, P, -4)
    b.place('tile-1x2', x === 44 ? 'lego-28' : 'lego-320', x, 1.6, -4)
  }
  b.place('brick-1x4', 'lego-72', 46, 1.6, -10)
  b.place('brick-1x1', 'white', 47, 2.8, -10)
  b.place('plate-1x2', 'red', 47, 4, -10)
  b.place('brick-1x1', 'white', 47, 4.4, -10)
  b.place('slope-cheese-1x1', 'white', 47, 5.6, -10)
  b.place('brick-round-1x1', 'red', 48, 2.8, -10)
  b.place('round-1x1-plate', 'red', 49, 2.8, -10)

  b.place('plate-4x8', 'lego-72', 44, 7.6, -12)
  for (const x of [44, 50]) b.place('plate-2x2', 'gray', x, 7.6, -8)
  b.place('brick-2x8', 'gray', 44, 8, -12)
  b.place('brick-2x4', 'gray', 44, 8, -10)
  b.place('brick-2x4', 'black', 48, 8, -10)
  b.place('slope-2x2', 'green', 44, 8, -8, 2)
  b.place('slope-2x2x3', 'gray', 44, 9.2, -10, 3)
  b.place('slope-2x2', 'tan', 44, 9.2, -12)
  b.place('slope-2x4', 'lego-72', 46, 9.2, -12)
  b.place('slope-2x2', 'gray', 46, 9.2, -10, 2)
  for (const y of [9.2, 10.4, 11.6]) b.place('brick-2x4', 'gray', 48, y, -10)
  // An off-centre chalk spine and a wind-pruned pine mark the fork from
  // the orchard. Keep the taller silhouette on the far side of the lane.
  for (const y of [12.8, 14, 15.2]) {
    b.place('brick-2x2', y === 14 ? 'white' : 'gray', 48, y, -10)
  }
  b.place('slope-2x2x3', 'white', 48, 16.4, -10, 3)
  b.place('plate-2x2', 'lego-28', 50, 12.8, -10)
  b.place('brick-round-1x1', 'brown', 50, 13.2, -10)
  b.place('plate-1x2', 'brown', 50, 14.4, -10)
  b.place('brick-round-1x1', 'brown', 51, 14.8, -10)
  b.place('plate-2x2', 'green', 50, 16, -11)
  b.place('slope-2x2', 'green', 50, 16.4, -11, 1)
  b.place('slope-cheese-1x1', 'green', 51, 13.2, -9, 2)
  b.place('slope-2x2x3', 'gray', 50, 9.2, -12, 1)
  b.place('brick-2x2', 'gray', 50, 8, -8)
  b.place('slope-2x2x3', 'white', 50, 9.2, -8, 2)
}

/** Keep the near banks below a standing traveller. The crooked pine off
 * the west shoulder echoes Black Pine; no high cliffs obstruct the inn. */
function lowerBanks(b: ArchitectureBuilder) {
  for (const z of [3, 7]) b.place('plate-4x10', 'green', 28, 0, z)
  b.place('plate-1x4', 'lego-28', 28, 0, 11)
  b.place('plate-1x4', 'gray', 32, 0, 11)
  b.place('plate-1x2', 'tan', 36, 0, 11)
  b.place('brick-2x8', 'lego-72', 28, P, 6)
  b.place('brick-2x8', 'gray', 28, P, 8)
  b.place('brick-2x4', 'gray', 28, P, 10)
  b.place('slope-2x4', 'lego-72', 28, P, 4)
  b.place('slope-2x2', 'tan', 32, P, 4)
  b.place('plate-4x6', 'lego-28', 28, 1.6, 6)
  b.place('slope-2x2', 'gray', 34, 1.6, 6, 1)
  b.place('slope-2x2', 'green', 34, 1.6, 8, 1)
  b.place('slope-2x4', 'gray', 28, 1.6, 10, 2)
  b.place('slope-2x2', 'gray', 32, 2, 7, 1)
  b.place('brick-round-2x2-axle', 'brown', 29, 2, 7)
  b.place('brick-round-2x2-axle', 'brown', 29, 3.2, 7)
  b.place('plate-2x4', 'brown', 28, 4.4, 7)
  b.place('brick-2x2', 'brown', 28, 4.8, 7)
  b.place('slope-2x2', 'green', 30, 4.8, 7, 1)
  b.place('plate-2x4', 'green', 28, 6, 6, 1)
  b.place('slope-2x2', 'green', 28, 6.4, 6)
  b.place('slope-2x2', 'green', 28, 6.4, 8, 2)

  b.place('plate-4x8', 'lego-28', 44, 0, 5)
  b.place('plate-2x8', 'gray', 44, 0, 9)
  for (const x of [44, 48]) b.place('plate-1x4', 'lego-28', x, 0, 11)
}

/** A corner of the bank, not a second building: the south-bound walker
 * can stop beside the porter's panniers and descend onto the cave path.
 * The three risers are interlocked across the base plates. Keep the front
 * rail low and the signal cloth over the outer edge, clear of the walk. */
function packersTurn(b: ArchitectureBuilder) {
  // Retain the rock bank's original outer collision line (z=7). The
  // orchard fight and the escort's turning space occupy the open apron.
  b.place('slope-2x2', 'green', 50, P, 5)
  for (const z of [7, 9]) b.place('plate-2x8', 'gray', 44, P, z)
  for (const z of [8, 9, 10]) {
    b.place('plate-1x4', 'tan', 45, .8, z)
    b.place('plate-1x2', 'gray', 49, .8, z)
  }
  b.place('plate-1x2', 'gray', 51, .8, 9, 1)
  for (const z of [9, 10]) {
    b.place('plate-1x4', z === 9 ? 'lego-70' : 'brown', 46, H, z)
    b.place('plate-1x2', 'brown', 50, H, z)
  }
  for (const x of [47, 50]) b.place('brick-round-1x1', 'brown', x, 1.6, 10)
  b.place('plate-1x4', 'brown', 47, 2.8, 10)
  for (const x of [47, 50]) b.place('round-1x1-plate', 'tan', x, 3.2, 10)

  // Two baskets of fruit lashed to the same pole. The empty studs
  // alongside the baskets are a resting place, not another quest trigger.
  b.place('plate-1x2', 'green', 50, .8, 7)
  b.place('plate-1x2', 'brown', 50, H, 7)
  for (const z of [7, 9]) {
    b.place('brick-round-1x1', 'tan', 50, 1.6, z)
    b.place('round-1x1-plate', z === 7 ? 'orange' : 'pink', 50, 2.8, z)
  }
  b.place('plate-1x4', 'brown', 50, 3.2, 6, 1)
  b.place('slope-cheese-1x1', 'lego-288', 44, .8, 7, 3)

  // A split cloth pennant points down the southern trail. Its pole stays
  // on the rim so it cannot mask the four travellers from the inn.
  b.place('round-1x1-plate', 'gray', 51, 1.6, 10)
  b.place('round-1x1-plate', 'tan', 51, 2, 10)
  for (let row = 0; row < 5; row++) b.place('brick-round-1x1', 'brown', 51, 2.4 + row * H, 10)
  b.place('plate-1x4', 'brown', 48, 8.4, 10)
  b.place('round-1x1-plate', 'yellow', 51, 8.8, 10)
  b.place('brick-1x2', 'red', 48, 7.2, 10)
  b.place('plate-1x2', 'yellow', 48, 6.8, 10)
  b.place('brick-1x1', 'red', 49, 5.6, 10)
  b.place('round-1x1-plate', 'red', 48, 6.4, 10)
}

export function buildBaihuPass() {
  const b = new ArchitectureBuilder('xy-baihu')
  crossroads(b)
  innPlinth(b)
  timberFrame(b)
  kitchen(b)
  eastCliff(b)
  lowerBanks(b)
  packersTurn(b)
  const roofStart = b.bricks.length
  slateRoofs(b)
  return { bricks: b.bricks, roofBrickIds: b.bricks.slice(roofStart).map(p => p.id) }
}

import { ArchitectureBuilder, ARCH_BRICK_H as H, ARCH_PLATE_H as P } from '../lib/brickArchitecture'
import type { BrickColor, BrickStructure, BuildStep, PlacedBrick } from '../types/bricks'
import type { SceneCheckpoint } from '../lib/sceneArchitectureRoutes'

type Builder = ArchitectureBuilder
const roof = { tag: 'roof' } as const

/** West of the refuge. The weigh beam and the inn register tell opposite
 * halves of one story. Neither clue needs a teleport or a camera-only prop. */
function stonePaths() {
  const point = (key: string, x: number, z: number, nameZh: string, nameEn: string, y = P) =>
    ({ id: 'xy-stone-' + key, x, y, z, nameZh, nameEn })
  const entry = point('entry', 0, 0, '泉路东口', 'Spring road')
  const east = point('east-bank', -14, 0, '东埠', 'East quay')
  const bridge = point('bridge', -36, 0, '双眼桥', 'Twin Arch Bridge', 4)
  const west = point('west-bank', -55, 0, '西埠', 'West quay')
  const square = point('square', -66, 0, '赶集坪', 'Market square')
  const gate = point('gate', -79, 0, '过街楼下', 'West gate')
  const exit = point('exit', -88, 0, '西去驿道', 'West post road')
  const weights = point('weights', -14, -19, '公秤', 'Public scales')
  const ledger = point('ledger', -66, 19, '客栈账台', 'Inn register')
  const stair = point('stairs', -79, -32, '登楼石阶', 'Watch stair')
  const bell = point('bell', -79, 2, '望桥鼓楼', 'Drum gallery', 8.4)
  const stone = point('mason', -56, -20, '碑石铺', 'Stonecutters')
  const yard = point('dyer', -14, 22, '染坊', 'Dye yard')
  const quay = point('wash', -23, 22, '漂洗台', 'Washing platform')
  const routes = [
    [entry, east, bridge, west, square, gate, exit],
    [east, weights], [square, ledger], [east, yard, quay],
    [square, point('stone-turn', -66, -20, '石铺口', 'Market turn'), stone],
    [square, point('alley', -66, -32, '鼓楼巷', 'Drum lane'), stair,
      point('landing', -79, -6, '楼梯口', 'Upper landing', 8.4), bell],
  ] satisfies SceneCheckpoint[][]
  return { anchors: [entry, east, bridge, west, square, gate, exit, weights, ledger, stair, bell, stone, yard, quay], routes }
}

// Three masonry piers, with two corbelled arches. The water continues between
// the footings; the paving actually climbs nine plates rather than changing Y.
function river(b: Builder) {
  for (const z of [-41, 5]) {
    for (let row = 0; row < 6; row++) {
      for (const x of [-44, -36]) b.place('plate-6x8', 'blue', x, 0, z + row * 6)
      for (const x of [-46, -28]) b.place('plate-2x6', 'gray', x, 0, z + row * 6, 1)
    }
  }
  for (const x of [-42, -35]) b.plateFloor(x, x + 5, -5, 5, 0, 'blue')
  for (let z = -5; z < 5; z += 2) {
    for (const x of [-44, -37, -30]) b.place('brick-2x2', 'gray', x, 0, z)
    for (const x of [-44, -31]) b.place('brick-2x3', 'lego-72', x, H, z)
    b.place('brick-2x4', 'lego-71', -38, H, z)
    for (const x of [-44, -39, -36, -31]) b.place('brick-2x3', 'lego-71', x, 2 * H, z)
    for (const x of [-44, -36]) b.place('plate-2x8', 'gray', x, 3 * H, z)
  }
  for (const z of [-5, 4]) {
    for (const x of [-44, -37, -30]) {
      b.place('brick-1x2', 'lego-72', x, 4, z)
      b.place('plate-1x2', 'tan', x, 5.2, z)
      b.place('cone-1x1-stop', 'lego-297', x, 5.6, z)
    }
    for (const x of [-42, -35]) {
      b.place('brick-1x4', 'gray', x, 4, z)
      b.place('brick-1x1', 'gray', x + 4, 4, z)
    }
  }
  for (const x of [-53, -28]) {
    b.plateFloor(x, x + 9, -4, 4, 0, 'gray')
    b.stairs({ x0: x, z0: -4, width: 8, steps: 9, y0: P, color: 'gray', climbDirection: x === -53 ? '+x' : '-x' })
  }
  b.plateFloor(-19, 0, -3, 3, 0, 'tan')
  b.plateFloor(-74, -53, -3, 3, 0, 'tan')
  b.plateFloor(-88, -84, -3, 3, 0, 'tan')
}

// Tile skirts fold inward over the roof beams. Hipped ends stop short of the
// long eave, exposing the red rafters and a pair of upturned ridge ornaments.
function hipped(b: Builder, x: number, z: number, y: number, length: number, color: BrickColor) {
  b.spanningDeck(x, x + length, z, z + 12, y, 'brown', roof)
  for (let tier = 0; tier < 3; tier++) {
    const left = x + 2 * tier, right = x + length - 2 * tier
    const front = z + 2 * tier, back = z + 10 - 2 * tier
    const base = y + .8 + tier * H
    for (let i = left; i < right; i += 4) {
      b.place('slope-2x4', color, i, base, front, 0, roof)
      b.place('slope-2x4', color, i, base, back, 2, roof)
    }
    for (let j = front + 2; j < back; j += 2) {
      b.place('slope-2x2', color, left, base, j, 3, roof)
      b.place('slope-2x2', color, right - 2, base, j, 1, roof)
      for (let i = left + 2; i < right - 2; i += 4) b.place('brick-2x4', 'tan', i, base, j, 0, roof)
    }
  }
  b.plateFloor(x + 4, x + length - 4, z + 5, z + 7, y + 4.4, 'tan', roof)
  for (const i of [x + 4, x + length - 6]) b.place('cone-2x2', 'yellow', i, y + 4.8, z + 5, 0, roof)
}

function gatehouse(b: Builder) {
  b.plateFloor(-84, -74, -35, 9, 0, 'gray')
  b.plateFloor(-74, -60, -35, -3, 0, 'tan')
  // Six-wide stair to the upper walk. Full courses under
  // the risers avoid a stack of twenty solid, hidden plate layers.
  for (let i = 1; i <= 20; i++) {
    const z = -30 + i
    const courses = Math.floor(i / 3)
    for (let j = 0; j < courses; j++) b.place('brick-1x6', j === courses - 1 ? 'gray' : 'lego-72', -82, P + H * j, z)
    for (let j = 0; j < i % 3; j++) b.plateFloor(-82, -76, z, z + 1, P + courses * H + j * P, 'gray')
  }
  for (const x of [-84, -76]) {
    for (const z of [-9, -5, 3, 7]) {
      b.pillar({ x, z, y0: P, courses: 6, color: 'brown', baseColor: 'gray', capitalColor: 'red' })
    }
    for (const z of [-7, 5]) {
      b.pillar({ x, z, y0: P, courses: 4, color: 'tan', baseColor: 'gray' })
    }
  }
  b.spanningDeck(-85, -73, -9, 9, 7.6, 'brown', { tag: 'floor' })
  for (const x of [-84, -76]) {
    for (const z of [-5, 5]) b.pillar({ x, z, y0: 8.4, courses: 6, color: 'red', capitalColor: 'brown' })
    for (const z of [-3, 1]) b.place('brick-1x4', 'brown', x, 8.4, z, 1)
    for (const z of [-8, 7]) {
      b.place('brick-2x2', 'red', x, 8.4, z)
      b.place('cone-2x2', 'yellow', x, 9.6, z)
    }
  }
  for (const x of [-83, -76]) {
    for (let step = 2; step <= 20; step += 3) {
      const z = step - 30
      const rise = (step + 1) / 3
      for (let i = 0; i <= rise; i++) b.place('brick-1x1', i < rise ? 'gray' : 'red', x, P + H * i, z)
      b.place('plate-1x2', 'brown', x, P + H * (rise + 1), z, 1)
    }
  }
  b.place('brick-2x4', 'brown', -81, 8.4, 5)
  b.place('brick-round-2x2-axle', 'red', -80, 9.6, 5)
  b.place('plate-2x2', 'tan', -80, 10.8, 5)
  hipped(b, -87, -5, 15.6, 16, 'lego-72')
}

function weighHouse(b: Builder) {
  b.plateFloor(-18, -10, -13, -3, 0, 'tan')
  b.plateFloor(-24, -4, -27, -13, 0, 'gray')
  for (const x of [-23, -19, -11, -7]) {
    for (const z of [-26, -16]) b.pillar({ x, z, y0: P, courses: 5, color: 'brown', baseColor: 'gray', capitalColor: 'red' })
  }
  // A beam scale with a pair of hanging pans above the inspection bench.
  b.place('brick-2x8', 'brown', -18, P, -24)
  b.place('plate-2x8', 'tan', -18, 1.6, -24)
  b.pillar({ x: -15, z: -24, y0: 2, courses: 2, color: 'red' })
  b.place('plate-2x8', 'brown', -18, 4.4, -24)
  for (const x of [-17, -12]) {
    b.place('brick-round-1x1', 'black', x, 3.2, -23)
    b.place('plate-2x2', 'yellow', x, 2.8, -24)
    b.place('round-1x1-plate', 'black', x + 1, 3.2, -24)
    if (x === -17) b.place('round-1x1-plate', 'black', x + 1, 3.6, -24)
  }
  for (const x of [-23, -9]) {
    b.place('brick-2x4', 'brown', x, P, -20)
    b.place('plate-2x4', 'tan', x, 1.6, -20)
    for (let i = 0; i < 3; i++) b.place('cone-1x1-stop', i === 2 ? 'gray' : 'black', x + i, 2, -19)
  }
  hipped(b, -24, -26, 6.4, 20, 'green')
}

function inn(b: Builder) {
  b.plateFloor(-74, -54, 3, 13, 0, 'tan')
  b.plateFloor(-78, -54, 13, 27, 0, 'tan')
  for (const x of [-77, -57]) {
    b.wallSegment({ axis: 'z', fixed: x, from: 15, to: 25, y0: P, courses: 6,
      color: (_, i) => i === 0 ? 'gray' : i === 5 ? 'brown' : 'tan',
      openings: [{ from: 17, to: 23, yStart: 2.8, yEnd: 6.4 }] })
  }
  b.wallSegment({ axis: 'x', fixed: 25, from: -77, to: -55, y0: P, courses: 6,
    color: (_, i) => i === 0 ? 'gray' : i === 5 ? 'brown' : 'tan' })
  for (const x of [-77, -71, -63, -57]) {
    b.pillar({ x, z: 13, y0: P, courses: 6, color: 'brown', baseColor: 'gray', capitalColor: 'red' })
  }
  b.place('brick-2x8', 'brown', -70, P, 22)
  b.place('plate-2x8', 'gray', -70, 1.6, 22)
  b.place('tile-2x2', 'white', -67, 2, 22)
  b.place('brick-round-1x1', 'black', -64, 2, 22)
  for (const x of [-74, -62]) {
    b.place('brick-2x4', 'brown', x, P, 18)
    b.place('plate-2x4', 'tan', x, 1.6, 18)
    b.place('brick-round-1x1', 'white', x + 1, 2, 18)
    for (const z of [16, 21]) b.place('brick-1x4', 'brown', x, P, z)
  }
  for (const x of [-77, -56]) {
    for (const z of [18, 21]) {
      for (let i = 0; i < 3; i++) b.place('brick-1x1', 'brown', x, 2.8 + H * i, z)
    }
  }
  // A railed veranda and lantern brackets carry the red of the ridge down
  // to eye level. Keep the six-stud opening opposite the book unobstructed.
  for (const x of [-75, -61]) {
    b.place('brick-1x4', 'brown', x, P, 13)
    for (const i of [0, 3]) b.place('brick-1x1', 'red', x + i, 1.6, 13)
    b.place('plate-1x4', 'tan', x, 2.8, 13)
  }
  for (const x of [-77, -71, -63, -57]) {
    b.place('plate-2x4', 'brown', x, 7.6, 10, 1)
    b.place('plate-2x2', 'black', x, 7.2, 10)
    b.place('brick-round-2x2-axle', 'red', x, 6, 10)
    b.place('plate-2x2', 'yellow', x, 5.6, 10)
  }
  for (const x of [-60, -58]) {
    b.place('brick-2x4', 'brown', x, P, 5, 1)
    b.place('plate-2x4', 'tan', x, 1.6, 5, 1)
    for (const z of [5, 7]) {
      b.place('brick-round-2x2-axle', 'brown', x, 2, z)
      b.place('tile-2x2', x === -60 ? 'green' : 'orange', x, 3.2, z)
    }
  }
  hipped(b, -78, 14, 7.6, 24, 'red')
}

// Three work bays face west, onto the lane around the drum gate. Customers
// can walk the entire shaded arcade without threading between the counters.
function masons(b: Builder) {
  b.plateFloor(-60, -46, -33, -7, 0, 'gray')
  b.plateFloor(-60, -53, -7, -3, 0, 'tan')
  for (const z of [-32, -24, -16, -10]) {
    for (const x of [-60, -50]) b.pillar({
      x, z, y0: P, courses: 5, color: 'brown', capitalColor: 'tan', baseColor: 'gray',
    })
  }
  for (const z of [-30, -22, -14]) {
    b.place('brick-2x4', 'lego-71', -54, P, z, 1)
    b.place('plate-2x4', 'brown', -54, 1.6, z, 1)
    if (z === -30) {
      b.place('brick-round-2x2-axle', 'gray', -54, 2, z)
      b.place('plate-2x2', 'tan', -54, 3.2, z)
      b.place('cone-2x2', 'lego-72', -54, 3.6, z)
    } else if (z === -22) {
      for (const i of [0, 2]) {
        b.place('plate-2x2', 'gray', -54, 2, z + i)
        b.place('tile-2x2', i ? 'lego-72' : 'white', -54, 2.4, z + i)
      }
    } else {
      b.place('slope-2x2', 'gray', -54, 2, z, 3)
      b.place('slope-2x2', 'lego-72', -54, 2, z + 2, 1)
    }
    for (const x of [-50, -48]) {
      b.place('brick-2x4', 'lego-71', x, P, z, 1)
      b.place('brick-2x2', 'gray', x, 1.6, z)
    }
  }
  // Crosspieces under the short ends hold both long purlins together.
  for (const z of [-32, -24, -16, -10]) b.place('plate-2x10', 'brown', -59, 6.4, z, 0, roof)
  for (const z of [-32, -12]) b.place('plate-2x4', 'brown', -55, 6.8, z, 1, roof)
  for (const z of [-28, -20]) b.place('plate-2x8', 'brown', -55, 6.8, z, 1, roof)
  for (const x of [-59, -51]) {
    for (const z of [-32, -24, -16]) b.place('plate-2x8', 'brown', x, 6.8, z, 1, roof)
  }
  for (let z = -32; z < -8; z += 2) {
    const fabric = (z + 32) % 8 === 0 ? 'tan' : 'red'
    b.place('plate-2x10', fabric, -59, 7.2, z, 0, roof)
    b.place('slope-2x2', fabric, -59, 7.6, z, 3, roof)
    b.place('brick-2x8', fabric, -57, 7.6, z, 0, roof)
    b.place('slope-2x2', fabric, -57, 8.8, z, 3, roof)
    b.place('plate-2x6', fabric, -55, 8.8, z, 0, roof)
  }
}

function willow(b: Builder, x: number, z: number, height: number) {
  b.pillar({ x, z, y0: P, courses: height, color: 'brown', round: true })
  const crown = height * H + P
  b.place('plate-4x8', 'lego-28', x - 3, crown, z - 1)
  for (const k of [-3, 3]) {
    b.place('slope-2x2', 'green', x + k, crown + P, z, k === -3 ? 3 : 1)
    for (let i = 1; i <= (k === -3 ? 3 : 2); i++) {
      b.place('brick-1x2', 'lego-28', x + k, crown - i * H, z + 1)
    }
  }
  b.place('plate-4x6', 'green', x - 1, crown + P, z - 2, 1)
  b.place('slope-2x4', 'green', x - 1, crown + .8, z - 2)
  b.place('brick-2x4', 'lego-28', x - 1, crown + .8, z)
  b.place('slope-2x4', 'green', x - 1, crown + .8, z + 2, 2)
  b.place('slope-2x2', 'green', x - 1, crown + 2, z, 3)
  b.place('slope-2x2', 'green', x + 1, crown + 2, z, 1)
}

function dyeYard(b: Builder) {
  b.plateFloor(-18, -10, 3, 11, 0, 'tan')
  b.plateFloor(-26, -2, 11, 35, 0, 'tan')
  // Three open vats: stone rims leave a recessed two-stud pool of dye.
  for (const [i, z] of [12, 18, 24].entries()) {
    for (const dz of [0, 3]) b.place('brick-1x4', 'brown', -8, P, z + dz)
    for (const x of [-8, -5]) b.place('brick-1x2', 'brown', x, P, z + 1, 1)
    b.place('plate-2x2', 'gray', -7, P, z + 1)
    b.place('tile-2x2', i === 0 ? 'lego-272' : i === 1 ? 'lego-320' : 'lego-288', -7, .8, z + 1)
  }
  for (const z of [13, 26]) willow(b, -23, z, z === 13 ? 5 : 4)
  // Three uprights carry the drying rack with six differently hemmed lengths
  // of hanging cloth. The walk to the river runs in front of the loom.
  for (const x of [-20, -14, -8]) b.pillar({ x, z: 31, y0: P, courses: 6, color: 'brown', baseColor: 'gray' })
  for (const x of [-21, -13]) b.place('plate-2x8', 'brown', x, 7.6, 31)
  for (const [i, x] of [-21, -18, -15, -12, -9, -6].entries()) {
    const dye = i < 2 ? 'blue' : i < 4 ? 'red' : 'green'
    b.place('plate-2x2', dye, x, 8, 30)
    for (let j = 1; j <= 4; j++) {
      b.place('brick-1x2', j === 3 && i % 2 ? 'tan' : dye, x, 8 - j * H, 30)
    }
    b.place('plate-1x2', 'yellow', x, 2.8, 30)
  }
  for (const z of [18, 24]) {
    b.place('brick-2x8', 'brown', -26, P, z)
    b.place('plate-2x8', 'tan', -26, 1.6, z)
    for (const x of [-25, -20]) b.place('brick-round-1x1', 'brown', x, 2, z)
  }
}

function riverBanks(b: Builder) {
  for (const [x, z, h] of [[-21, -36, 4], [-8, -36, 5], [-51, 11, 5], [-51, 30, 4], [-84, 18, 6]]) {
    b.place('plate-6x8', 'green', x - 3, 0, z - 2)
    willow(b, x, z, h)
    b.place('slope-2x2', 'gray', x - 3, P, z - 2, 3)
    b.place('slope-2x2', 'green', x + 2, P, z + 2, 2)
  }
  // A line of reeds and low stone bollards marks the water, without closing
  // off the view of the openings from the washing yard or the western quay.
  for (const [x, z] of [[-46, -39], [-28, -32], [-46, -19], [-28, -13], [-46, 16], [-28, 32], [-46, 36]]) {
    b.place('brick-round-2x2-axle', 'gray', x, P, z)
    b.place('plate-2x2', 'tan', x, 1.6, z)
    for (const dz of [2, 3, 4]) {
      b.place('brick-round-1x1', 'green', x, P, z + dz)
      b.place('cone-1x1-stop', dz === 3 ? 'tan' : 'green', x, 1.6, z + dz)
    }
  }
}

export function buildStoneMarket(zh = true) {
  const bricks: PlacedBrick[] = [], structures: BrickStructure[] = [], steps: BuildStep[] = []
  function add(key: string, name: string, description: string, assemble: (b: Builder) => void) {
    const b = new ArchitectureBuilder('xy-stone-' + key)
    assemble(b)
    const id = 'struct-xy-stone-' + key
    const brickIds = b.bricks.map(p => p.id)
    const roofBrickIds = b.getRoofBrickIds()
    bricks.push(...b.bricks)
    structures.push({ id, name, description, brickIds, ...(roofBrickIds.length ? { roofBrickIds } : {}) })
    steps.push({ id: 'step-' + id, title: zh ? '搭建' + name : 'Build ' + name, description, brickIds })
  }
  add('river', zh ? '双眼桥' : 'Twin Arch Bridge',
    zh ? '过桥前先看公秤，过桥后再对账。' : 'Check the scales before crossing and the register on the far bank.', river)
  add('scales', zh ? '秤砣行' : 'Weigh house',
    zh ? '青棚下两只铜盘，左右放的砝码却不一样。' : 'Two brass pans hang under the green eaves. The weights do not match.', weighHouse)
  add('inn', zh ? '红瓦客栈' : 'Red Tile Inn',
    zh ? '沿石坪南行，账本摊在两桌茶客中间。' : 'South of the square, the open register lies between two tea tables.', inn)
  add('masons', zh ? '碑石长棚' : 'Stonecutters’ arcade',
    zh ? '西巷三铺，从北往南依次刻灯、磨碑、凿桥石。' : 'Three bays along the lane: carving lamps, polishing tablets and dressing bridge stones.', masons)
  add('dyer', zh ? '柳下染坊' : 'Willow dye yard',
    zh ? '柳荫下晾着六匹新布，向河边走能看到桥下的两道水口。' : 'Six lengths of cloth dry by the willows. Look upstream from the washboards to see both arches.', dyeYard)
  add('banks', zh ? '柳堤系舟石' : 'Willow quays',
    zh ? '系舟石旁水草又高了，过桥的人却日渐稀少。' : 'Reeds have grown around the mooring stones. Fewer travellers cross the river now.', riverBanks)
  add('gate', zh ? '望桥鼓楼' : 'West drum gate',
    zh ? '从北巷登楼击鼓，西来的客人便知道集市开了。' : 'Climb from the north alley and sound the market drum for travellers on the west road.', gatehouse)
  return { bricks, structures, steps, ...stonePaths() }
}

import { ArchitectureBuilder, ARCH_BRICK_H as H, ARCH_PLATE_H as P } from '../lib/brickArchitecture'
import type { SceneCheckpoint } from '../lib/sceneArchitectureRoutes'
import type { BrickColor, BrickStructure, BuildStep, PlacedBrick } from '../types/bricks'

type Builder = ArchitectureBuilder
const roof = { tag: 'roof' } as const
const pave = (x: number, z: number): BrickColor => (x * 5 + z * 3) % 11 === 0 ? 'tan' : 'gray'
const chalk = (x: number, z: number): BrickColor => (x * 7 + z * 3) % 8 === 0 ? 'tan' : 'white'

function thePaths() {
  const p = (key: string, x: number, z: number, nameZh: string, nameEn: string, y = P) =>
    ({ id: 'xy-cloud-' + key, x, y, z, nameZh, nameEn })
  const entry = p('entry', 0, 0, '白云东道', 'East cloud road')
  const gate = p('gate', -18, 0, '白云门', 'White Cloud Gate')
  const fork = p('fork', -24, 0, '果坡路口', 'Orchard fork')
  const orchard = p('orchard', -24, -22, '山果台', 'Orchard terrace', 4.4)
  const readingTurn = p('reading-turn', -36, -22, '经舍檐下', 'Scriptorium eaves', 4.4)
  const reading = p('reading', -36, -30, '经舍案前', 'Reading desk', 4.4)
  const restTurn = p('rest-turn', -55, -22, '暖阁前廊', 'Warming-room stoop', 4.4)
  const rest = p('rest', -55, -30, '老炉案', 'Warming room', 4.4)
  const overlook = p('overlook', -72, -22, '西坡台', 'West terrace', 4.4)
  const shrine = p('shrine', -72, -32, '果坡山龛', 'Orchard shrine', 5.2)
  const west = p('west-fork', -72, 0, '下坡合道', 'West junction')
  const yard = p('yard', -67, 0, '驿庭石道', 'Relay courtyard approach')
  const relay = p('relay', -67, 16, '白云驿簿', 'Relay register')
  const waterFork = p('water-fork', -42, 0, '廊井小路', 'Water court approach')
  const water = p('water', -42, 16, '等水处', 'Water queue')
  const exit = p('exit', -96, 0, '向西路口', 'West road')
  const routes = [
    [entry, gate, fork, waterFork, yard, west, exit],
    [fork, orchard, readingTurn, restTurn, overlook, west],
    [readingTurn, reading], [restTurn, rest], [overlook, shrine], [yard, relay], [waterFork, water],
  ] satisfies SceneCheckpoint[][]
  return { anchors: [entry, gate, fork, orchard, readingTurn, reading, restTurn, rest, overlook, shrine, west, yard, relay, waterFork, water, exit], routes }
}

// Four broad courses form a playable shelf, not just a visual base plane.
// Large catalogue bricks keep the hidden foundations economical.
function plinth(b: Builder, x0: number, x1: number, z0: number, z1: number, y = 4.4) {
  b.plateFloor(x0, x1, z0, z1, 0, 'gray')
  for (let i = 0; i < 3; i++) {
    for (let z = z0; z < z1; z += 2) {
      let x = x0
      while (x < x1) {
        const remaining = x1 - x
        const width = remaining >= 8 ? 8 : remaining >= 4 ? 4 : remaining >= 2 ? 2 : 1
        const part = width === 1 ? 'brick-1x2' : 'brick-2x' + width
        const tone = (x + z + i) % 7 < -4 ? 'tan' : 'gray'
        b.place(part, tone, x, P + i * H, z, width === 1 ? 1 : 0)
        x += width
      }
    }
  }
  for (let i = 10; i < Math.round(y / P); i++) {
    b.plateFloor(x0, x1, z0, z1, i * P, i * P + .4 > y - .01 ? chalk : pave)
  }
}

function road(b: Builder) {
  b.plateFloor(-96, 0, -3, 3, 0, pave)
  for (const [x, z, color] of [[-6, -7, 'gray'], [-32, 4, 'tan'], [-81, 4, 'gray'], [-91, -7, 'gray']] as const) {
    b.place('plate-4x4', 'green', x, 0, z)
    b.place('slope-2x2', color, x, P, z, 3)
    b.place('brick-2x2', color, x + 2, P, z + 1)
    b.place('slope-2x2', 'gray', x + 2, 1.6, z + 1)
  }
}

function risers(b: Builder, x0: number, x1: number) {
  b.plateFloor(x0, x1, -13, -3, 0, 'gray')
  for (let i = 1; i <= 10; i++) {
    const z = -3 - i
    const courses = Math.floor(i / 3)
    for (let j = 0; j < courses; j++) {
      b.wallSegment({ axis: 'x', fixed: z, from: x0, to: x1, y0: P + H * j, courses: 1,
        thickness: 1, color: j % 2 ? 'tan' : 'gray' })
    }
    for (let j = 0; j < i % 3; j++) b.plateFloor(x0, x1, z, z + 1, P + H * courses + j * P, chalk)
  }
  plinth(b, x0, x1, -19, -13)
}

function terraceWalk(b: Builder) {
  plinth(b, -76, -20, -25, -19)
  risers(b, -28, -20)
  risers(b, -76, -68)
  // Interrupted edging. Leave actual breaks at all room and garden entrances.
  for (const [x, z] of [[-76, -20], [-70, -20], [-64, -20], [-58, -20], [-49, -20],
    [-44, -20], [-40, -20], [-33, -20], [-32, -25], [-46, -25], [-63, -25], [-68, -25], [-76, -25]]) {
    b.place('brick-1x2', 'gray', x, 4.4, z)
    b.place('tile-1x2', 'tan', x, 5.6, z)
  }
}

function eaves(b: Builder, x: number, z: number, y: number, span: number, color: BrickColor) {
  // Twelve studs deep. Cross-interlocked purlins carry the three fine tile
  // skirts, with green-grey ridges and strong chalk eave tips.
  b.spanningDeck(x, x + span, z, z + 12, y, 'brown', roof)
  for (let dx = 0; dx < span; dx += 2) {
    for (let dz = 0; dz < 12; dz += 2) {
      b.place(dz === 0 || dz === 10 ? 'slope-2x2' : 'brick-2x2',
        color, x + dx, y + .8, z + dz, dz === 10 ? 2 : 0, roof)
      if (dz === 2 || dz === 8) b.place('slope-2x2', color, x + dx, y + 2, z + dz, dz === 8 ? 2 : 0, roof)
      if (dz === 4 || dz === 6) {
        b.place('brick-2x2', color, x + dx, y + 2, z + dz, 0, roof)
        b.place('slope-2x2', color, x + dx, y + 3.2, z + dz, dz === 6 ? 2 : 0, roof)
      }
    }
  }
  for (let dx = 0; dx < span; dx += 4) b.place('plate-2x4', 'gray', x + dx, y + 4.4, z + 5, 0, roof)
  for (const dx of [0, span - 2]) b.place('slope-2x2', 'white', x + dx, y + 4.8, z + 5, dx === 0 ? 3 : 1, roof)
}

function gateway(b: Builder) {
  for (const z of [-7, 4]) {
    b.plateFloor(-19, -11, z, z + 3, 0, chalk)
    for (const x of [-19, -13]) b.pillar({ x, z, y0: P, courses: 7,
      color: 'brown', baseColor: 'gray', capitalColor: 'red' })
  }
  b.plateFloor(-19, -11, -4, -3, 0, 'tan')
  b.plateFloor(-19, -11, 3, 4, 0, 'tan')
  eaves(b, -21, -7, 8.8, 12, 'lego-72')
  // A white panel in the open gateway suggests a cloud cartouche. Clear
  // height under the lanterns and panel still exceeds six studs.

  b.place('brick-2x4', 'white', -19, 7.6, -2, 1)
  b.place('plate-1x4', 'gray', -19, 7.2, -2, 1)
  for (const z of [-5, 3]) {
    b.place('plate-2x2', 'brown', -17, 8.4, z)
    b.place('brick-round-2x2-axle', 'yellow', -17, 7.2, z)
    b.place('plate-2x2', 'red', -17, 6.8, z)
  }
}

function fruitTree(b: Builder, x: number, z: number, y: number, h: number, ripe: boolean) {
  b.pillar({ x, z, y0: y, courses: h, color: 'brown', round: true })
  const limb = y + h * H
  b.place('plate-4x6', 'green', x - 2, limb, z - 1)
  for (const dx of [-2, 0, 2]) {
    b.place('brick-2x2', dx === 0 ? 'brown' : 'green', x + dx, limb + P, z)
  }
  b.place('plate-4x4', 'green', x - 1, limb + 1.6, z - 1)
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    b.place('slope-2x2', 'green', x + dx, limb + 2, z + dz, dx < 0 ? 3 : 1)
    b.place('round-1x1-plate', ripe ? 'orange' : 'white', x + dx + (dx < 0 ? 1 : 0), limb + 3.2, z + dz)
  }
}

function orchard(b: Builder) {
  plinth(b, -29, -11, -37, -25)
  plinth(b, -20, -11, -25, -17)
  for (const [x, z, h] of [[-26, -33, 4], [-20, -30, 3], [-15, -34, 5], [-16, -23, 4]]) {
    fruitTree(b, x, z, 4.4, h, h !== 3)
  }
  for (const [x, z] of [[-29, -37], [-23, -37], [-17, -37], [-14, -29], [-14, -19]]) {
    b.place('plate-2x2', 'green', x, 4.4, z)
    b.place('slope-cheese-1x1', 'gray', x + 1, 4.8, z + 1)
    b.place('brick-round-1x1', 'tan', x, 4.8, z)
    b.place('round-1x1-plate', 'white', x, 6, z)
  }
  // Orchard steps reach a shaded little roadside shrine to the west.
  plinth(b, -81, -68, -41, -27, 5.2)
  plinth(b, -76, -68, -27, -25)
  b.plateFloor(-76, -68, -27, -26, 4.4, chalk)
  b.plateFloor(-76, -68, -26, -25, 4.4, chalk)
  b.plateFloor(-76, -68, -27, -26, 4.8, chalk)
  fruitTree(b, -78, -31, 5.2, 5, true)
  fruitTree(b, -73, -38, 5.2, 3, false)
  b.place('brick-2x4', 'gray', -78, 5.2, -35)
  b.place('plate-2x4', 'tan', -78, 6.4, -35)
  b.place('brick-round-2x2-axle', 'white', -77, 6.8, -35)
  b.place('cone-2x2', 'white', -77, 8, -35)
}

function readingRoom(b: Builder) {
  plinth(b, -45, -29, -37, -25)
  const masonry = (_: number, i: number) => i === 0 ? 'gray' : i === 5 ? 'brown' : 'white'
  for (const z of [-37, -27]) {
    b.wallSegment({ axis: 'x', fixed: z, from: -45, to: -29, y0: 4.4, courses: 6, color: masonry,
      openings: z === -27 ? [{ from: -39, to: -33, yStart: 4.4, yEnd: 11.6 }] : [] })
  }
  for (const x of [-45, -31]) b.wallSegment({ axis: 'z', fixed: x, from: -35, to: -27, y0: 4.4, courses: 6, color: masonry,
    openings: [{ from: -34, to: -28, yStart: 6.8, yEnd: 10.4 }] })
  for (const x of [-42, -33]) for (const z of [-33, -31, -29]) {
    b.place('brick-2x2', 'brown', x, 4.4, z)
    b.place('plate-2x2', 'tan', x, 5.6, z)
    b.place('tile-1x2', z === -31 ? 'white' : 'red', x, 6, z)
  }
  b.place('brick-2x8', 'brown', -40, 4.4, -35)
  b.place('plate-2x8', 'tan', -40, 5.6, -35)
  b.place('tile-2x2', 'white', -38, 6, -35)
  b.place('tile-2x2', 'tan', -35, 6, -35)
  eaves(b, -45, -37, 11.6, 16, 'lego-72')
}

function warmingRoom(b: Builder) {
  plinth(b, -66, -46, -37, -25)
  const tone = (_: number, i: number) => i === 0 ? 'gray' : i === 5 ? 'brown' : 'tan'
  for (const z of [-37, -27]) b.wallSegment({ axis: 'x', fixed: z, from: -66, to: -46, y0: 4.4, courses: 6,
    color: tone, openings: z === -27 ? [{ from: -58, to: -52, yStart: 4.4, yEnd: 11.6 }] : [] })
  for (const x of [-66, -48]) b.wallSegment({ axis: 'z', fixed: x, from: -35, to: -27, y0: 4.4, courses: 6,
    color: tone, openings: [{ from: -33, to: -28, yStart: 6.8, yEnd: 10.4 }] })
  for (const x of [-64, -52]) for (const z of [-33, -30]) {
    b.place('brick-2x4', 'brown', x, 4.4, z)
    b.place('plate-2x4', 'brown', x, 5.6, z)
    b.place('tile-2x2', 'white', x + 1, 6, z)
  }
  b.place('brick-2x4', 'gray', -57, 4.4, -35)
  b.place('plate-2x4', 'black', -57, 5.6, -35)
  b.place('brick-round-2x2-axle', 'black', -56, 6, -35)
  b.place('plate-2x2', 'tan', -56, 7.2, -35)
  eaves(b, -66, -37, 11.6, 20, 'black')
  for (const y of [16.4, 17.6]) b.place('brick-2x2', 'gray', -54, y, -32, 0, roof)
  b.place('plate-2x2', 'black', -54, 18.8, -32, 0, roof)
}

function relayHall(b: Builder) {
  b.plateFloor(-76, -59, 3, 11, 0, chalk)
  b.plateFloor(-81, -53, 11, 29, 0, 'tan')
  for (const x of [-80, -74, -60, -54]) {
    for (const z of [12, 21]) b.pillar({
      x, z, y0: P, courses: 6, color: 'brown', baseColor: 'gray', capitalColor: 'red',
    })
  }
  b.wallSegment({ axis: 'x', fixed: 23, from: -81, to: -53, y0: P, courses: 6,
    color: (_, i) => i === 0 ? 'gray' : 'white', openings: [{ from: -72, to: -62, yStart: 2.8, yEnd: 6.4 }] })
  for (const x of [-80, -59]) for (const z of [15, 18]) {
    b.place('brick-2x4', 'brown', x, P, z)
    b.place('plate-2x4', 'tan', x, 1.6, z)
    b.place('brick-round-2x2-axle', 'gray', x + 1, 2, z)
  }
  b.place('brick-2x8', 'brown', -71, P, 19)
  b.place('plate-2x8', 'brown', -71, 1.6, 19)
  for (const x of [-69, -67]) b.place('tile-2x2', 'white', x, 2, 19)
  b.place('brick-round-1x1', 'black', -64, 2, 19)
  eaves(b, -81, 12, 7.6, 28, 'lego-72')

}

// Smaller than the relay hall, open on three sides. The patron can queue
// at the basin without blocking traffic on the straight east-west road.
function waterCourt(b: Builder) {
  b.plateFloor(-46, -38, 3, 11, 0, chalk)
  b.plateFloor(-52, -32, 11, 25, 0, 'tan')
  for (const x of [-51, -35]) for (const z of [17, 23]) b.pillar({
    x, z, y0: P, courses: 5, color: 'brown', baseColor: 'gray', capitalColor: 'red',
  })
  for (const x of [-47, -43, -39]) b.place('brick-2x4', 'gray', x, P, 21)
  b.plateFloor(-45, -37, 23, 24, 0.4, 'blue')
  for (const x of [-44, -40]) b.place('plate-1x2', 'cyan', x, .8, 23)
  for (const x of [-45, -41]) b.place('brick-1x4', 'gray', x, P, 24)
  for (const x of [-48, -38]) {
    b.place('brick-round-2x2-axle', 'brown', x, P, 15)
    b.place('plate-2x2', 'tan', x, 1.6, 15)
    b.place('tile-1x2', 'white', x, 2, 15)
  }
  eaves(b, -52, 13, 6.4, 20, 'green')
}

function trailMargins(b: Builder) {
  for (const [x, z, h] of [[-92, -22, 5], [-88, 19, 4], [-31, 33, 4], [-13, 25, 3], [-8, -27, 5]]) {
    b.plateFloor(x - 3, x + 4, z - 2, z + 3, 0, 'green')
    fruitTree(b, x, z, P, h, z > 0)
    b.place('slope-2x2', 'gray', x - 3, P, z - 2)
    b.place('slope-2x2', 'gray', x + 2, P, z + 1, 2)
  }
  for (const [x, z] of [[-90, -13], [-87, -7], [-58, 35], [-24, 20], [-8, 10]]) {
    b.place('plate-4x8', 'green', x, 0, z)
    b.place('brick-2x4', 'gray', x + 2, P, z + 1)
    for (const dx of [0, 6]) b.place('slope-2x2', 'gray', x + dx, P, z + 1, dx === 0 ? 3 : 1)
    b.place('slope-2x4', 'gray', x + 2, 1.6, z + 1)
    for (const dx of [1, 7]) {
      b.place('brick-round-1x1', 'green', x + dx, P, z + 3)
      b.place('round-1x1-plate', 'white', x + dx, 1.6, z + 3)
    }
  }
}

export function buildCloudPost(zh = true) {
  const bricks: PlacedBrick[] = [], structures: BrickStructure[] = [], steps: BuildStep[] = []
  function add(key: string, name: string, description: string, assemble: (b: Builder) => void) {
    const b = new ArchitectureBuilder('xy-cloud-' + key)
    assemble(b)
    const id = 'struct-xy-cloud-' + key
    const brickIds = b.bricks.map(p => p.id)
    const roofBrickIds = b.getRoofBrickIds()
    bricks.push(...b.bricks)
    structures.push({ id, name, description, brickIds, ...(roofBrickIds.length ? { roofBrickIds } : {}) })
    steps.push({ id: 'step-' + id, title: zh ? '搭建' + name : 'Build ' + name, description, brickIds })
  }
  add('road', zh ? '白云石道' : 'White Cloud road',
    zh ? '由东到西，低路直过白云门；高路在果坡上绕回驿庭。' : 'The straight low road passes beneath White Cloud Gate; the high lane loops back around the orchard.', road)
  add('gatehouse', zh ? '白云门' : 'White Cloud Gate',
    zh ? '桥外风声渐轻，挑夫可从两盏灯之间直接过门。' : 'The wind has softened beyond the gorge. Porters can pass directly between two overhead lanterns.', gateway)
  add('terrace', zh ? '两梯经舍巷' : 'Raised script road',
    zh ? '两座石梯架住高层小巷，果园和经舍都有入口。' : 'Two slopes reach the higher lane, with openings toward the orchard and reading rooms.', terraceWalk)
  add('orchard', zh ? '山果园与石龛' : 'Terraced orchard',
    zh ? '果坡上一树将熟、一树还在开花；西梢的石龛向着云霞。' : 'Ripening fruit and late blossoms meet on the terraces; the little shrine on the west faces the clouds.', orchard)
  add('reading-room', zh ? '白墙经舍' : 'Whitewall reading room',
    zh ? '经案两侧留窗，可以从巷道走进来停在案前。' : 'Windows flank the manuscript table, with enough space to walk in from the lane and read.', readingRoom)
  add('warming-room', zh ? '旧炉暖阁' : 'Old hearth room',
    zh ? '暖阁有两排长凳和一口旧炉，西墙透进最后一束光。' : 'The room has two benches and a worn hearth. The last light comes through the west wall.', warmingRoom)
  add('relay-hall', zh ? '白云驿庭' : 'White Cloud relay court',
    zh ? '进驿庭可记来路，放下挑担后还有地方让后来人过。' : 'Record where you came from and set down a load without blocking the courtyard.', relayHall)
  add('water-court', zh ? '青檐斟水庭' : 'Green-eaved water court',
    zh ? '斟水队排在庭里，低路可让载粮车先行。' : 'Queue at the water basin without blocking the supply carts on the low road.', waterCourt)
  add('trail-margins', zh ? '石道果木边' : 'Roadside fruit trees',
    zh ? '果坡之外也有零星树影，沿石道走不必穿树。' : 'Scattered fruit trees shade the verges without closing the through road.', trailMargins)
  return { bricks, structures, steps, ...thePaths() }
}

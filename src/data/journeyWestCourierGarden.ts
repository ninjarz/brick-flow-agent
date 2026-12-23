import { ArchitectureBuilder, ARCH_BRICK_H as H, ARCH_PLATE_H as P } from '../lib/brickArchitecture'
import type { BrickColor, BrickStructure, BuildStep } from '../types/bricks'
import type { SceneCheckpoint } from '../lib/sceneArchitectureRoutes'
import type { LongRoadDistrict } from './journeyWestLongRoad'

const prefix = 'xy-courier'
const roof = { tag: 'roof' } as const
const point = (key: string, x: number, z: number, nameZh: string, nameEn: string, y = P) =>
  ({ id: prefix + '-' + key, x, z, y, nameZh, nameEn })
const entry = point('entry', 0, 0, '东行道', 'Bell Market East Road')
const guestTurn = point('guest-turn', 24, 0, '客馆路口', 'Guesthouse junction')
const guest = point('guest', 24, -11, '香积客馆', 'Incense Guesthouse')
const guestCourt = point('guest-court', 24, -24, '茶炉庭', 'Tea court')
const eastWalk = point('east-walk', 42, -11, '东游廊口', 'East arcade exit')
const eastRoad = point('east-road', 42, 0, '驿道碑', 'Post road marker')
const stockTurn = point('stock-turn', 22, 0, '果园路口', 'Orchard junction')
const orchard = point('orchard', 22, 13, '驮队果园', 'Pack Orchard')
const stockyard = point('stockyard', 22, 24, '扎货场', 'Packing court')
const stables = point('stables', 22, 30, '骡厩', 'Mule stables')
const poolTurn = point('pool-turn', 63, 0, '静水院路口', 'Water court junction')
const pool = point('pool', 63, -6, '照影池', 'Reflection Pool')
const poolWest = point('pool-west', 49, -6, '西廊转角', 'West cloister bend')
const westCloister = point('west-cloister', 49, -28, '松荫廊', 'Pine Shade Cloister')
const eastCloister = point('east-cloister', 77, -28, '听水廊', 'Listening Cloister')
const poolEast = point('pool-east', 77, -6, '东廊转角', 'East cloister bend')
const rehearsalTurn = point('rehearsal-turn', 64, 0, '戏坪路口', 'Theatre junction')
const audience = point('audience', 64, 14, '听书席', 'Storytellers’ benches')
const stage = point('stage', 64, 29, '说书台', 'Narrators’ Stage', 2)
const sideStage = point('side-stage', 67, 29, '台侧', 'Stage wing', 2)
const exit = point('exit', 84, 0, '东门', 'Eastern exit')
const anchors = [entry, guestTurn, guest, guestCourt, eastWalk, eastRoad, stockTurn, orchard, stockyard, stables,
  poolTurn, pool, poolWest, westCloister, eastCloister, poolEast, rehearsalTurn, audience, stage, sideStage, exit]
const routes: readonly (readonly SceneCheckpoint[])[] = [
  [entry, stockTurn, guestTurn, eastRoad, poolTurn, rehearsalTurn, exit],
  [guestTurn, guest, guestCourt], [guest, eastWalk, eastRoad],
  [stockTurn, orchard, stockyard, stables],
  [poolTurn, pool, poolWest, westCloister, eastCloister, poolEast, pool],
  [rehearsalTurn, audience, stage, sideStage],
]

/** Low gray roofs, layered vermilion purlins and glazed endcaps. The
 * ceiling is separately tagged, so every usable room stays visible from above. */
function lowGable(b: ArchitectureBuilder, x0: number, x1: number, z0: number, z1: number, y: number, color: BrickColor, timberTrim = false) {
  b.spanningDeck(x0, x1, z0, z1, y, 'brown', roof)
  // Broad 4-stud eaves bevel into narrower terraces. Solid deck ties both
  // eaves together, even where the two slopes barely touch the crest.
  for (const z of [z0 + 1, z1 - 2]) {
    for (let x = x0 + 2; x < x1 - 2; x += 2) b.place('plate-1x2', timberTrim ? 'tan' : 'red', x, y + .8, z, 0, roof)
  }
  b.plateFloor(x0, x1, z0 + 2, z1 - 2, y + .8, 'brown', roof)
  const ridge = Math.floor((z0 + z1) / 2)
  b.spanningDeck(x0, x1, z0 + 2, z1 - 2, y + 1.2, color, roof)
  for (const z of [z0 + 2, z1 - 4]) {
    for (let x = x0; x < x1; x += 2) b.place('slope-2x2', color, x, y + 2, z, z < ridge ? 0 : 2, roof)
  }
  b.plateFloor(x0 + 2, x1 - 2, Math.max(z0 + 4, ridge - 2), Math.min(z1 - 4, ridge + 2), y + 2, 'gray', roof)
  b.plateFloor(x0 + 2, x1 - 2, ridge - 1, ridge + 1, y + 2.4, color, roof)
  for (let x = x0 + 2; x < x1 - 2; x += 2) b.place('tile-1x2', 'gray', x, y + 2.8, ridge, 0, roof)
  for (const z of [z0, z1 - 2]) for (const x of [x0, x1 - 2]) {
    b.place('cone-2x2', timberTrim ? 'brown' : 'lego-297', x, y + .8, z, 0, roof)
  }
}

function lantern(b: ArchitectureBuilder, x: number, z: number, y = P, color: BrickColor = 'yellow', cap: BrickColor = 'red') {
  b.place('brick-1x1', 'brown', x, y, z)
  b.place('round-1x1-plate', 'brown', x, y + H, z)
  b.place('brick-round-1x1', color, x, y + H + P, z)
  b.place('cone-1x1-stop', cap, x, y + 2 * H + P, z)
}

function street(b: ArchitectureBuilder) {
  for (const z of [-4, 0]) {
    for (let x = 0; x < 80; x += 10) b.place('plate-4x10', 'tan', x, 0, z)
    b.place('plate-4x4', 'tan', 80, 0, z)
  }
  for (const x of [3, 12, 31, 47, 57, 74, 81]) {
    // White-capped pairs repeat the Listening Cloister cue at the forest exit.
    for (const z of [-4, 3]) lantern(b, x, z, P, x === 81 ? 'orange' : 'yellow', x === 81 ? 'white' : 'red')
  }
}

const timberWall = (_: number, i: number): BrickColor =>
  i === 0 ? 'lego-72' : i === 1 ? 'gray' : i === 4 ? 'brown' : 'white'
const door = (from: number, to: number, y0 = P) => ({ from, to, yStart: y0, yEnd: y0 + 6 })
const highWindow = (from: number, to: number) => ({ from, to, yStart: 2.8, yEnd: 5.2 })

function guesthouse(b: ArchitectureBuilder) {
  b.plateFloor(6, 44, -29, -4, 0, (x, z) => (z >= -18 && z < -4) || x >= 20 && x < 30 ? 'tan' : 'gray')
  const sides = (axis: 'x' | 'z', from: number, to: number, fixed: number, openings: ReturnType<typeof door>[]) =>
    b.wallSegment({ axis, from, to, fixed, y0: P, courses: 12, color: timberWall, openings })
  sides('x', 10, 38, -21, [door(21, 27), highWindow(14, 18), highWindow(30, 34)])
  sides('x', 10, 38, -7, [door(21, 27), highWindow(14, 18), highWindow(30, 34)])
  sides('z', -19, -7, 10, [highWindow(-13, -9)])
  sides('z', -19, -7, 36, [door(-14, -8)])
  for (const x of [9, 14, 20, 27, 33, 38]) {
    b.pillar({ x, z: -23, y0: P, courses: 12, color: 'red', baseColor: 'gray', capitalColor: 'brown' })
    b.pillar({ x, z: -5, y0: P, courses: 12, color: 'red', baseColor: 'gray', capitalColor: 'brown' })
  }
  // Alcoves: two sleeping platforms each under a luggage wall, not blocks
  // in the public spine. Congee trays and a writing table mark the tea court.
  for (const x of [12, 16, 28, 32]) {
    b.place('brick-2x4', 'brown', x, P, -19)
    b.place('plate-2x4', 'tan', x, 1.6, -19)
    b.place('tile-1x2', 'white', x, 2, -19, 1)
    b.place('plate-1x2', x < 24 ? 'red' : 'green', x + 2, 2, -18)
  }
  for (const x of [11, 16, 30, 35]) {
    b.place('brick-2x4', 'brown', x, P, -26)
    b.place('plate-2x4', 'tan', x, 1.6, -26)
    b.place('brick-round-1x1', 'white', x, 2, -26)
    b.place('brick-round-1x1', 'gray', x + 2, 2, -25)
    lantern(b, x, -28)
  }
  b.place('brick-2x4', 'gray', 26, P, -29)
  b.place('brick-round-2x2-axle', 'black', 27, 1.6, -29)
  b.place('plate-2x2', 'tan', 27, 2.8, -29)
  lowGable(b, 8, 40, -22, -2, 14.8, 'lego-72')
}

function orchardAndStables(b: ArchitectureBuilder) {
  b.plateFloor(4, 44, 4, 36, 0, (x, z) => x >= 18 && x < 28 || z > 21 ? 'tan' : 'green')
  for (const [row, z] of [9, 16, 23].entries()) {
    for (const [col, x] of [7, 13, 29, 35].entries()) {
      if (z === 23) {
        // A bale of orchard baskets on the packing side of the yard.
        for (let dz = 0; dz < 2; dz++) {
          for (const dx of [0, 2, 4]) {
            b.place('brick-round-2x2-axle', 'brown', x + dx, P, z + dz * 2)
            b.place('plate-2x2', 'tan', x + dx, 1.6, z + dz * 2)
            b.place('round-1x1-plate', dx % 4 ? 'yellow' : 'red', x + dx, 2, z + dz * 2)
          }
        }
        continue
      }
      // Crossed leaf blocks plus exposed colored fruit in uneven branches.
      const top = P + (3 + (col + row) % 3) * H
      for (let i = 0; P + i * H < top - .1; i++) b.place('brick-2x2', 'brown', x + 1, P + i * H, z)
      b.place('plate-4x6', 'green', x - 1, top, z - 1)
      b.place('brick-2x4', 'green', x, top + P, z - 1)
      b.place('brick-2x4', 'green', x, top + P, z + 1)
      b.place('slope-2x2', col % 2 ? 'gray' : 'green', x + 1, top + 1.6, z, col % 2 ? 1 : 2)
      for (const [u, v] of [[0, -1], [3, 0], [0, 2], [3, 2]]) {
        b.place('brick-round-1x1', row % 2 ? 'orange' : 'red', x + u, top + 1.6, z + v)
      }
      b.place('slope-2x2', 'gray', x - 1, P, z - 2)
      b.place('round-1x1-plate', 'yellow', x + 3, P, z + 3)
    }
  }
  for (const x of [7, 14, 18, 25, 30, 38]) {
    for (const z of [28, 34]) b.pillar({ x, z, y0: P, courses: 10, color: 'brown', baseColor: 'gray', capitalColor: 'tan' })
  }
  b.wallSegment({ axis: 'x', fixed: 34, from: 7, to: 40, thickness: 2, y0: P, courses: 3,
    color: (x, i) => i === 0 ? 'gray' : x < 20 ? 'brown' : 'tan', openings: [
      { from: 7, to: 9, yStart: P, yEnd: 4 }, { from: 14, to: 16, yStart: P, yEnd: 4 },
      { from: 18, to: 20, yStart: P, yEnd: 4 }, { from: 25, to: 27, yStart: P, yEnd: 4 },
      { from: 30, to: 32, yStart: P, yEnd: 4 }, { from: 38, to: 40, yStart: P, yEnd: 4 },
    ] })
  for (const x of [9, 15, 26, 32]) {
    b.place('brick-2x4', 'dark-gray', x, P, 31)
    b.place('plate-2x4', 'tan', x, 1.6, 31)
    b.place('plate-1x4', 'blue', x, 2, 31)
    b.place('brick-1x4', 'brown', x, P, 30)
    b.place('plate-1x4', 'tan', x, 1.6, 30)
    for (let i = 0; i < 2; i++) b.place('brick-round-1x1', 'yellow', x + i * 3, P, 33)
  }
  lowGable(b, 6, 42, 27, 37, 12.4, 'brown')
}

function reflectionCourt(b: ArchitectureBuilder) {
  b.plateFloor(44, 84, -34, -4, 0, (x, z) => z >= -13 || x < 54 || x >= 72 ? 'gray' : 'tan')
  // Inset tiled basin with flat wave highlights, lotus heads and a stone
  // bridge-shaped lip. Walkable dry access continues outside all four walls.
  b.plateFloor(54, 72, -21, -14, P, (x, z) => (x + z) % 3 === 0 ? 'cyan' : 'blue')
  for (const z of [-22, -14]) {
    for (let x = 53; x < 73; x += 4) {
      b.place('brick-1x4', 'lego-72', x, P, z)
      b.place('plate-1x4', 'gray', x, 1.6, z)
    }
  }
  for (const x of [53, 72]) {
    b.place('brick-1x4', 'lego-72', x, P, -21, 1)
    b.place('brick-1x2', 'lego-72', x, P, -17, 1)
    b.place('brick-1x1', 'lego-72', x, P, -15)
    b.place('plate-1x4', 'gray', x, 1.6, -21, 1)
    b.place('plate-1x2', 'gray', x, 1.6, -17, 1)
    b.place('plate-1x1', 'gray', x, 1.6, -15)
  }
  for (const [x, z] of [[56, -19], [62, -16], [67, -18], [70, -20]]) {
    b.place('plate-2x2', 'green', x, .8, z)
    b.place('round-1x1-plate', 'white', x + 1, 1.2, z)
    b.place('round-1x1-plate', 'yellow', x, 1.2, z + 1)
  }
  for (const [x, z] of [[55, -11], [69, -11], [57, -24], [67, -24]]) {
    lantern(b, x, z, P, z < -20 ? 'orange' : 'yellow')
  }
}

// A raised canopy sits above the original walk-through ceiling.
// The pale lower eaves echo the posts on the road to Lantern Forest.
function listeningCanopy(b: ArchitectureBuilder, x: number) {
  const base = 7.6
  b.spanningDeck(x, x + 12, -24, -8, base, 'brown', roof)
  for (const z of [-24, -10]) {
    for (let dx = 0; dx < 12; dx += 2) {
      b.place('slope-2x2', dx === 0 || dx === 10 ? 'white' : 'gray', x + dx, base + .8, z, z === -24 ? 0 : 2, roof)
    }
  }
  b.plateFloor(x, x + 12, -22, -10, base + .8, 'gray', roof)
  b.plateFloor(x + 1, x + 11, -21, -11, base + 1.2, 'dark-gray', roof)
  for (const z of [-20, -14]) {
    for (const dx of [1, 5, 9]) {
      // Pale uprights with warm ceramics keep the blue tiles legible at a low angle.
      b.place('brick-2x2', dx === 5 ? 'yellow' : 'white', x + dx, base + 1.6, z, 0, roof)
    }
  }
  // Broad cross-lapped plates stiffen the narrower canopy without adding
  // to the old roof's part count or renumbering either neighbouring build.
  for (const z of [-21, -17]) b.place('plate-4x6', 'dark-gray', x + 1, base + 2.8, z, 0, roof)
  b.place('plate-2x6', 'dark-gray', x + 1, base + 2.8, -13, 0, roof)
  b.place('plate-4x6', 'dark-gray', x + 7, base + 2.8, -21, 1, roof)
  b.place('plate-4x4', 'dark-gray', x + 7, base + 2.8, -15, 0, roof)
  b.place('plate-4x6', 'dark-gray', x + 1, base + 3.2, -21, 1, roof)
  b.place('plate-4x4', 'dark-gray', x + 1, base + 3.2, -15, 0, roof)
  for (const z of [-21, -17]) b.place('plate-4x6', 'dark-gray', x + 5, base + 3.2, z, 0, roof)
  b.place('plate-2x6', 'dark-gray', x + 5, base + 3.2, -13, 0, roof)
  for (const z of [-21, -13]) {
    for (let dx = 1; dx < 11; dx += 2) {
      b.place('slope-2x2', dx === 1 || dx === 9 ? 'white' : 'cyan', x + dx, base + 3.6, z, z === -21 ? 0 : 2, roof)
    }
  }
  b.plateFloor(x + 1, x + 11, -19, -13, base + 3.6, 'dark-gray', roof)
  for (const dx of [1, 9]) b.place('slope-2x2', 'white', x + dx, base + 4, -17, dx === 1 ? 1 : 3, roof)
  b.place('plate-2x4', 'white', x + 4, base + 4, -17, 0, roof)
  for (const dx of [4, 7]) b.place('cone-1x1-stop', 'yellow', x + dx, base + 4.4, -16, 0, roof)
}
function gallery(b: ArchitectureBuilder, east: boolean) {
  const x = east ? 72 : 44
  // Both galleries retain the same supporting posts and 3+ stud clear aisles.
  for (const off of [1, east ? 8 : 7]) {
    for (const z of [-23, -19, -15, -10]) {
      b.pillar({ x: x + off, z, y0: P, courses: 6, color: 'brown', baseColor: 'gray', capitalColor: east ? 'blue' : 'black' })
    }
  }
  for (const j of [-20, -16, -12]) {
    const outer = east ? x + 10 : x
    b.place('brick-1x2', 'tan', outer, P, j, 1)
    b.place('brick-1x2', east ? 'yellow' : 'green', outer, 1.6, j, 1)
    b.place('plate-1x2', east ? 'white' : 'yellow', outer, 2.8, j, 1)
  }
  if (east) listeningCanopy(b, x)
  else lowGable(b, x, x + 12, -24, -8, 7.6, 'black', true)
}

function teaArcade(b: ArchitectureBuilder) {
  for (const x of [44, 53, 61, 69, 82]) {
    for (const z of [-32, -26]) {
      b.pillar({ x, z, y0: P, courses: 11, color: 'red', baseColor: 'gray', capitalColor: 'brown' })
    }
  }
  for (const x of [48, 56, 64, 72, 78]) {
    b.place('brick-2x4', 'brown', x, P, -33)
    b.place('plate-2x4', 'tan', x, 1.6, -33)
    b.place('brick-round-1x1', 'white', x + 1, 2, -32)
    b.place('brick-round-1x1', 'black', x + 3, 2, -32)
  }
  lowGable(b, 44, 84, -34, -24, 13.6, 'green')
}

function terrace(b: ArchitectureBuilder) {
  b.plateFloor(44, 84, 4, 36, 0, (_x, z) => z < 17 ? 'tan' : 'gray')
  // Broad stage and central four-riser stair; both ledges remain on the same Y.
  b.stairs({ x0: 60, z0: 17, width: 8, steps: 4, climbDirection: '+z', y0: P, color: 'gray', stepTrimColor: 'tan' })
  for (const z of [21, 23, 25, 27, 29, 31, 33]) {
    for (const x of [48, 56, 64, 72]) b.place('brick-2x8', z % 4 === 1 ? 'lego-72' : 'gray', x, P, z)
  }
  b.plateFloor(48, 80, 21, 35, 1.6, (x, z) => x === 48 || z === 21 ? 'gray' : 'tan')
  // Staggered rows leave the center aisle and an outer lane on each side.
  for (const z of [7, 11, 15]) {
    for (const x of [48, 54, 68, 74]) {
      b.place('brick-2x4', 'gray', x, P, z)
      b.place('plate-2x4', 'tan', x, 1.6, z)
      b.place('plate-1x4', 'brown', x, 2, z + 1)
      for (const dx of [0, 3]) b.place('plate-1x1', 'gray', x + dx, 2.4, z + 1)
    }
  }
  for (const x of [50, 55, 71, 76]) {
    b.pillar({ x, z: 26, y0: 2, courses: 13, color: 'red', baseColor: 'gray', capitalColor: 'brown' })
    b.pillar({ x, z: 32, y0: 2, courses: 13, color: 'red', baseColor: 'gray', capitalColor: 'brown' })
  }
  // Interleaved wood lattice across the back and two acoustical screens.
  for (const x of [52, 57, 62, 67, 72]) {
    for (let i = 0; i < 5; i++) b.place('brick-1x4', i % 2 === 0 ? 'brown' : 'tan', x, 2 + i * H, 34)
    b.place('plate-1x4', 'red', x, 8, 34)
  }
  for (const x of [50, 74]) {
    b.place('brick-2x4', 'brown', x, 2, 30)
    b.place('plate-2x4', 'tan', x, 3.2, 30)
    b.place('brick-round-2x2-axle', 'red', x + 1, 3.6, 30)
    b.place('plate-2x2', 'yellow', x + 1, 4.8, 30)
    for (const z of [22, 24]) lantern(b, x, z, 2)
  }
  lowGable(b, 48, 80, 24, 36, 17.6, 'brown')
}

/** Built contiguous with Bell Market’s east socket at x=212, z=-24 in
 * authoring space. No dependency on runtime state or its generated aliases. */
export function buildCourierGarden(zh = true): LongRoadDistrict {
  const b = new ArchitectureBuilder(prefix)
  const structures: BrickStructure[] = [], steps: BuildStep[] = []
  function add(key: string, names: [string, string], descriptions: [string, string], assemble: () => void) {
    const start = b.bricks.length, startRoof = b.getRoofBrickIds().length
    assemble()
    const newBricks = b.bricks.slice(start)
    const id = 'struct-' + prefix + '-' + key
    const brickIds = newBricks.map(p => p.id)
    const roofBrickIds = b.getRoofBrickIds().slice(startRoof)
    const name = names[zh ? 0 : 1], description = descriptions[zh ? 0 : 1]
    structures.push({ id, name, description, brickIds, ...(roofBrickIds.length ? { roofBrickIds } : {}) })
    steps.push({ id: 'step-' + id, title: zh ? '搭建' + name : 'Build ' + name, description, brickIds })
  }
  add('road', ['东行驿道', 'East post road'], ['沿低挑灯往东，客馆在左，挂满果子的驮队在右。', 'The guesthouse is north of the low road lamps; fruit branches mark the packyard to the south.'], () => street(b))
  add('guesthouse', ['香积客馆', 'Incense Guesthouse'], ['旧驿馆改作山寺客房。炉边温着粥，从后门可以看见茶炉庭。', 'The old relay hall serves as a monastery guesthouse; congee warms in the rear court.'], () => guesthouse(b))
  add('orchard', ['驮队果园', 'Pack Orchard'], ['果树间一条晒过太阳的驿路，尽头是客马的水槽和扎好的柳筐。', 'Beyond sunlit orchard rows, tied baskets line the troughs in the mule shelter.'], () => orchardAndStables(b))
  add('pool', ['静水院', 'Reflection Court'], ['沿照影池走一圈，从三面廊下都能看到水面。', 'Walk around the pool and see the lilies from each of its three shaded galleries.'], () => reflectionCourt(b))
  add('west-cloister', ['松荫廊', 'Pine Shade Cloister'], ['松荫下是低低一带深檐，等人的旅客多在这一侧。', 'A low, dark eave under the pines marks the quiet west gallery.'], () => gallery(b, false))
  add('east-cloister', ['听水廊', 'Listening Cloister'], ['高些的青瓦和白角是往东的路标，回到驿道向东，循双灯去松灯径。', 'The raised blue canopy and pale eaves mark the east side. Return to the post road and head east past the paired lamps into Lantern Forest.'], () => gallery(b, true))
  add('tea-arcade', ['待茶廊', 'Tea arcade'], ['杯盏面朝院中，走到廊头还可以看见桥路。', 'Cups face the water; the post road is visible at the end of the arcade.'], () => teaArcade(b))
  add('terrace', ['说书台', 'Narrators’ Stage'], ['从听书座之间拾四级台阶登台，台上两侧留出过场位置。', 'Climb four risers between the benches to the covered stage; wings leave room for an entrance.'], () => terrace(b))
  return { bricks: b.bricks, structures, steps, anchors, routes }
}

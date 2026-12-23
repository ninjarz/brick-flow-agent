import { ArchitectureBuilder, ARCH_BRICK_H as H, ARCH_PLATE_H as P } from '../lib/brickArchitecture'
import type { BrickColor, BuildPlan } from '../types/bricks'

/** In Long Road the opening is a threshold, not the entire temple. Keep
 * its original trigger rectangle, the pilgrims and both shortcut doors.
 * The north quadrangle occupies the empty strip west of the print court.
 * Each roof lifts separately; the open crossing never peels the hall. */
const amber = 'trans-orange'
const tile = 'lego-72'
const roof = { tag: 'roof' } as const
type Builder = ArchitectureBuilder

function lantern(b: Builder, x: number, z: number, top: number) {
  b.place('brick-round-1x1', 'red', x, top - H, z, 0, roof)
  b.place('brick-round-1x1', amber, x, top - 2 * H, z, 0, roof)
  b.place('round-1x1-plate', 'yellow', x, top - 2 * H - P, z, 0, roof)
}

// Open timber bays, a stone shoe and two projecting arms of the bracket set.
// The central spaces are deliberately free of cross-beams at eye level.
function posts(b: Builder, xs: number[], zs: number[], courses: number, color: BrickColor) {
  for (const x of xs) for (const z of zs) {
    b.place('brick-2x2', 'gray', x, P, z)
    for (let i = 1; i < courses - 2; i++) b.place('brick-round-2x2-axle', color, x, P + i * H, z)
    b.place('brick-2x4', 'brown', x - 1, P + (courses - 2) * H, z)
    b.place('brick-2x4', color === 'red' ? 'tan' : 'brown', x, P + (courses - 1) * H, z - 1, 1)
  }
}

// Broad slate courses, each bearing on the high edge of the last. The
// ochre end screens sit one stud back; dark tips rise above the ridge.
function ridge(b: Builder, x: number, z: number, width: number, depth: number, y: number, shade: BrickColor) {
  b.spanningDeck(x, x + width, z, z + depth, y, 'brown')
  const center = z + depth / 2
  const top = y + 2 * P + (depth / 2 - 1) * H
  for (let i = 0; i < depth / 2 - 1; i++) {
    const row = y + 2 * P + i * H
    const left = z + i, right = z + depth - i - 2
    for (let dx = 0; dx < width; dx += 4) {
      const c = !i ? 'black' : shade === 'red' && i > 1 ? (dx % 16 === 0 ? 'black' : tile) : shade
      b.place('slope-2x4', c, x + dx, row, left, 0, roof)
      b.place('slope-2x4', c, x + dx, row, right, 2, roof)
    }
    if (left + 2 < right) for (const fixed of [x + 1, x + width - 2]) {
      b.wallSegment({ axis: 'z', fixed, from: left + 2, to: right, y0: row,
        courses: 1, thickness: 1, color: i % 3 === 1 ? 'tan' : 'brown', tag: 'roof' })
    }
  }
  b.plateFloor(x, x + width, center - 1, center + 1, top, shade === 'red' ? 'yellow' : 'black', roof)
  for (const end of [x, x + width - 2]) {
    b.place('slope-2x2', shade === 'red' ? 'yellow' : tile, end, top + P, center - 1, end === x ? 1 : 3, roof)
  }
}

function pine(b: Builder, x: number, z: number, height: number) {
  for (let i = 0; i < height; i++) b.place('brick-round-2x2-axle', 'brown', x, P + i * H, z)
  const y = P + height * H
  b.place('plate-4x8', 'lego-28', x - 4, y, z - 1)
  b.place('plate-2x6', 'green', x - 1, y + P, z - 3, 1)
  b.place('brick-2x2', 'brown', x, y + 2 * P, z)
  b.place('slope-2x2', 'green', x - 4, y + P, z, 3)
  b.place('plate-4x6', 'green', x - 1, y + 2 * P + H, z - 1)
  b.place('slope-2x2', 'green', x, y + 3 * P + H, z)
  b.place('slope-2x2', 'green', x + 2, y + 3 * P + H, z, 2)
}

function bench(b: Builder, x: number, z: number) {
  for (const dx of [0, 5]) b.place('brick-1x2', 'brown', x + dx, P, z, 1)
  b.place('plate-2x6', 'brown', x, P + H, z)
}

function stoneLight(b: Builder, x: number, z: number) {
  b.place('brick-2x2', tile, x, P, z)
  b.place('brick-round-2x2-axle', 'gray', x, P + H, z)
  b.place('brick-round-2x2-axle', amber, x, P + 2 * H, z)
  b.place('slope-2x2', tile, x, P + 3 * H, z)
}

function gateCourt(b: Builder) {
  // A clear south sightline at x=42 turns towards the north hall at the
  // original east crossing. The cast gathers under the eave, not on a step.
  b.plateFloor(28, 38, -52, -18, 0, 'tan')
  b.plateFloor(38, 46, -52, -18, 0, 'gray')
  b.plateFloor(46, 64, -52, -18, 0, 'tan')
  posts(b, [32, 36, 46, 50], [-28, -22], 8, 'red')
  ridge(b, 30, -30, 24, 12, 10, tile)
  for (const x of [36, 47]) for (const z of [-30, -19]) lantern(b, x, z, 10)
  for (const x of [32, 46]) bench(b, x, -25)
  // Paired stone sills, cut through on the east for the lotus crossing.
  for (const fixed of [28, 62]) {
    b.wallSegment({ axis: 'z', fixed, from: -52, to: -18, y0: P, courses: 2,
      color: (_, level) => level ? 'white' : 'gray',
      openings: fixed === 62 ? [{ from: -39, to: -31, yStart: 0, yEnd: 4 }] : [] })
  }
  for (const [x, end] of [[30, 40], [52, 62]]) {
    b.wallSegment({ axis: 'x', fixed: -52, from: x, to: end, y0: P, courses: 1, color: 'gray' })
    for (const dx of [0, 8]) b.place('slope-2x2', tile, x + dx, P + H, -52)
  }
  pine(b, 34, -45, 6)
  pine(b, 57, -45, 4)
  for (const x of [38, 52]) stoneLight(b, x, -41)
  // Pilgrims wash at the sunken blue basin; the west walk stays open.
  for (const z of [-29, -25]) b.place('plate-4x6', 'blue', 55, P, z)
  for (const x of [55, 60]) b.place('brick-1x6', 'gray', x, 2 * P, -28, 1)
  for (const z of [-29, -22]) b.place('brick-1x6', 'gray', 55, 2 * P, z)
  b.place('plate-1x4', 'brown', 58, 2 * P + H, -29, 1)
  b.place('round-1x1-plate', 'tan', 58, 3 * P + H, -26)
}

function crossing(b: Builder) {
  // Existing grass tongues end at different depths. Fill only the gaps,
  // then lay one low bridge across the original bank, between its rocks.
  for (const [x, end, z] of [[40, 44, -58], [44, 50, -56], [50, 52, -60]]) {
    b.plateFloor(x, end, -62, z, 0, 'green')
  }
  for (const x of [40, 44, 48]) b.place('plate-4x10', 'tan', x, P, -62, 1)
  for (const x of [40, 51]) {
    b.place('brick-1x6', 'brown', x, 2 * P, -60, 1)
    for (const z of [-62, -54]) {
      b.place('brick-1x2', 'gray', x, 2 * P, z, 1)
      b.place('round-1x1-plate', 'yellow', x, 2 * P + H, z)
    }
  }
}

function hall(b: Builder) {
  b.plateFloor(28, 42, -96, -62, 0, 'tan')
  b.plateFloor(42, 50, -96, -62, 0, 'red')
  b.plateFloor(50, 72, -96, -62, 0, 'tan')
  // Ten open bays around the dais. The side bays and red carpet are wide
  // enough to let the procession turn into the cloister two abreast.
  posts(b, [30, 38, 54, 62], [-92, -74], 11, 'red')
  posts(b, [30, 62], [-84], 11, 'red')
  b.wallSegment({ axis: 'x', fixed: -103, from: 30, to: 64, y0: P,
    courses: 11, color: (_, i) => i < 2 ? 'gray' : i === 10 ? 'red' : 'tan',
    openings: [32, 38, 52, 58].map(from => ({
      from, to: from + 4, yStart: 4, yEnd: 10, glazeColor: 'trans-yellow',
    })) })
  for (const x of [32, 55]) bench(b, x, -89)
  // Raised altar and stepped aureole; the front ledge is reachable from
  // the central carpet. Side bays leave a level circumambulation route.
  for (const y of [P, 2 * P, 3 * P]) b.plateFloor(40, 54, -93, -86, y, 'gray')
  b.stairs({ x0: 42, z0: -86, width: 10, steps: 3, climbDirection: '-z', y0: P, color: 'tan' })
  for (const x of [43, 49]) b.place('brick-2x2', 'brown', x, 1.6, -91)
  b.place('plate-2x10', 'brown', 42, 2.8, -91)
  for (const x of [43, 50]) b.place('hogwarts-ldraw-2343', 'lego-297', x, 3.2, -90)
  b.place('hogwarts-ldraw-90398', 'lego-297', 46, 3.2, -90)
  for (let i = 0; i < 6; i++) {
    const span = [4, 6, 8, 8, 6, 4][i]
    b.wallSegment({ axis: 'x', fixed: -93, from: 47 - span / 2, to: 47 + span / 2, courses: 1, y0: 1.6 + H * i, color: i === 2 || i === 3 ? 'orange' : 'yellow' })
  }
  for (const x of [40, 52]) {
    b.place('brick-round-2x2-axle', 'gray', x, P, -79)
    b.place('cone-2x2', 'yellow', x, P + H, -79)
    for (const z of [-89, -80, -73]) lantern(b, x === 40 ? 41 : 52, z, 19.6)
  }
  // A deep lower eave carrying a recessed lantern drum and slate upper
  // ridge. The continuous black lip reads in silhouette at panorama scale.
  b.spanningDeck(28, 68, -96, -70, 19.6, 'brown')
  for (let x = 28; x < 68; x += 4) {
    b.place('slope-2x4', tile, x, 20.4, -96, 0, roof)
    b.place('slope-2x4', tile, x, 20.4, -72, 2, roof)
  }
  for (const x of [28, 66]) for (let z = -94; z < -72; z += 2) {
    b.place('slope-2x2', tile, x, 20.4, z, x === 28 ? 3 : 1, roof)
  }
  for (const x of [28, 66]) for (const z of [-96, -72]) {
    b.place('slope-2x2', 'yellow', x, 21.6, z, x === 28 ? 1 : 3, roof)
  }
  for (const z of [-92, -76]) {
    b.wallSegment({ axis: 'x', fixed: z, from: 32, to: 64, y0: 20.4, courses: 3, tag: 'roof',
      color: (_, layer) => layer === 1 ? 'tan' : 'red',
      openings: [35, 41, 47, 53, 59].map(from => ({ from, to: from + 2, yStart: 21.6, yEnd: 22.8, glazeColor: 'trans-yellow' })) })
  }
  for (const fixed of [32, 62]) b.wallSegment({ axis: 'z', fixed, from: -90, to: -76,
    y0: 20.4, courses: 3, color: 'brown', tag: 'roof' })
  ridge(b, 30, -94, 36, 22, 24, 'red')
  b.place('brick-round-2x2-axle', 'yellow', 47, 37.2, -84, 0, roof)
  b.place('cone-2x2', 'yellow', 47, 38.4, -84, 0, roof)
  for (const x of [32, 58]) stoneLight(b, x, -66)
  // Extend behind the altar, rather than stretching the doorway or moving its anchor.
  b.plateFloor(28, 72, -104, -96, 0, 'tan')
  posts(b, [30, 62], [-100], 16, 'red')
  for (const x of [30, 38, 54, 62]) for (const z of [-92, -74, ...([30, 62].includes(x) ? [-84] : [])]) {
    for (let i = 0; i < 5; i++) b.place('brick-round-2x2-axle', 'red', x, 13.6 + H*i, z)
  }
  b.spanningDeck(28, 68, -104, -96, 19.6, 'brown')
  for (let x = 28; x < 68; x += 4) b.place('slope-2x4', tile, x, 20.4, -104, 0, roof)
}

function gallery(b: Builder) {
  // A low roof backs the long north walk. Roll cases and scrolls fill the
  // rear shelf, with space at the front to read or continue east to tea.
  b.plateFloor(72, 104, -96, -86, 0, 'tan')
  posts(b, [74, 82, 92, 100], [-94, -90], 6, 'brown')
  ridge(b, 72, -96, 32, 10, 16, tile)
  for (const x of [76, 94]) {
    for (const y of [P, 2, 3.6]) {
      for (const end of [x, x + 5]) b.place('brick-1x2', 'brown', end, y, -94, 1)
      b.place('plate-2x6', 'brown', x, y + H, -94)
      for (const dx of [1, 2, 3, 4]) b.place('brick-round-1x1', dx === 3 ? 'red' : 'tan', x + dx, y, -93)
    }
  }
  for (const x of [74, 82, 92, 100]) for (const z of [-94, -90]) {
    for (let i = 0; i < 7; i++) b.place('brick-round-2x2-axle', 'brown', x, 7.6 + H*i, z)
  }
  b.plateFloor(72, 104, -104, -96, 0, 'tan')
  posts(b, [74, 100], [-102], 13, 'brown')
  b.spanningDeck(72, 104, -104, -96, 16, 'brown')
  for (let x = 72; x < 104; x += 4) b.place('slope-2x4', tile, x, 16.8, -104, 0, roof)

}

function garden(b: Builder) {
  b.plateFloor(72, 104, -86, -62, 0, 'tan')
  for (const x of [80, 88]) for (const z of [-82, -76]) b.place('plate-6x8', 'cyan', x, P, z)
  // A thin timber rail keeps the water off the walkable route.
  for (const x of [80, 88]) for (const z of [-82, -72]) b.place('brick-2x8', 'gray', x, .8, z)
  for (const x of [80, 94]) b.place('brick-2x8', 'gray', x, .8, -80, 1)
  for (const [x, z] of [[82, -79], [89, -76], [91, -80]]) {
    b.place('plate-2x2', 'green', x, .8, z)
    b.place('round-1x1-plate', 'pink', x, 1.2, z)
    b.place('round-1x1-plate', 'white', x + 1, 1.2, z)
  }
  for (const x of [74, 98]) bench(b, x, -65)
  pine(b, 87, -66, 5)
  for (const x of [74, 100]) stoneLight(b, x, -82)
}

function tea(b: Builder) {
  b.plateFloor(104, 124, -96, -62, 0, 'tan')
  posts(b, [106, 119], [-90, -78], 7, 'red')
  ridge(b, 104, -92, 20, 18, 17.2, tile)
  b.wallSegment({ axis: 'z', fixed: 122, from: -90, to: -76, y0: P,
    courses: 7, color: (_, i) => i === 0 || i === 6 ? 'brown' : 'white',
    openings: [-88, -82].map(from => ({ from, to: from + 4, yStart: 2.8, yEnd: 7.6, glazeColor: 'trans-yellow' })) })
  for (const z of [-87, -81]) bench(b, 112, z)
  for (const x of [112, 117]) b.place('brick-1x2', 'brown', x, P, -84, 1)
  b.place('plate-2x6', 'tan', 112, 1.6, -84)
  b.place('brick-round-2x2-axle', 'brown', 113, 2, -84)
  for (const x of [112, 116]) b.place('round-1x1-plate', 'white', x, 2, -83)
  for (const x of [110, 118]) lantern(b, x, -76, 17.2)
  pine(b, 116, -68, 6)
  stoneLight(b, 106, -66)
  // A second tea court opens directly onto the rear gallery; its central lane stays clear.
  for (const x of [106, 119]) for (const z of [-90, -78]) {
    for (let i = 0; i < 7; i++) b.place('brick-round-2x2-axle', 'red', x, 8.8 + H*i, z)
  }
  b.plateFloor(104, 124, -104, -96, 0, 'tan')
  posts(b, [106, 119], [-101, -95], 14, 'red')
  ridge(b, 104, -104, 20, 12, 17.2, tile)
}

/** Only installed by the complete, newly authored Long Road scenario.
 * Do not re-write the original campaign, partial district pilots or saves. */
export function installTemplePrecinct(plan: BuildPlan, zh: boolean) {
  const gateId = 'struct-ancient-temple'
  const old = plan.structures!.find(s => s.id === gateId)!
  const replaced = new Set(old.brickIds)
  const oldStep = plan.steps.find(s => s.id === 'step-' + gateId)!
  const make = (id: string, name: [string, string], description: [string, string], build: (b: Builder) => void) => {
    const b = new ArchitectureBuilder('xy-precinct-' + id)
    build(b)
    const brickIds = b.bricks.map(p => p.id)
    const roofBrickIds = b.getRoofBrickIds()
    const group = { id, name: name[zh ? 0 : 1], description: description[zh ? 0 : 1], brickIds,
      ...(roofBrickIds.length ? { roofBrickIds } : {}) }
    const step = { id: 'step-' + id, title: (zh ? '搭建' : 'Build ') + group.name, description: group.description, brickIds }
    return { bricks: b.bricks, group, step }
  }
  const gate = make(gateId, ['白虎岭下古寺', 'Ancient Temple Below White Bone Ridge'],
    ['从山门穿过松院，跨过石桥便是大雄宝殿。东面侧门通向莲池。', 'Cross the pine court and stone bridge to the main hall. The east gate opens onto Lotus Court.'], gateCourt)
  const annex = [
    make('struct-xy-temple-crossing', ['松院石桥', 'Pine Court Bridge'], ['两座石龛间的低桥。', 'A low bridge between two banks of stone.'], crossing),
    make('struct-xy-temple-hall', ['古寺大雄宝殿', 'Temple Main Hall'], ['循丹墀上三阶礼佛，东侧绕往藏经廊。', 'Climb three steps to the altar or turn east to the scroll gallery.'], hall),
    make('struct-xy-temple-gallery', ['藏经廊', 'Scroll Gallery'], ['沿莲池北岸穿廊入茶寮。', 'Follow the north side of the lily pond to the tea house.'], gallery),
    make('struct-xy-temple-garden', ['放生池', 'Lotus Basin'], ['凭栏看莲，绕南岸松下回到正殿。', 'Return to the main hall under the south pine.'], garden),
    make('struct-xy-temple-tea', ['松风茶寮', 'Pine Tea House'], ['临池歇脚，回望殿脊。', 'Rest by the water, looking back at the temple ridge.'], tea),
  ]
  plan.bricks = [...gate.bricks, ...plan.bricks.filter(p => !replaced.has(p.id)), ...annex.flatMap(g => g.bricks)]
  Object.assign(old, gate.group)
  Object.assign(oldStep, gate.step)
  plan.structures!.push(...annex.map(g => g.group))
  plan.steps.push(...annex.map(g => g.step))
}

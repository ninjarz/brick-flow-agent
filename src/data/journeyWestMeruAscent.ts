import { ArchitectureBuilder, ARCH_BRICK_H as H, ARCH_PLATE_H as P } from '../lib/brickArchitecture'
import type { BrickRotationQuarterTurns, BuildPlan } from '../types/bricks'

const panel = 'hogwarts-ldraw-6082'
const cloud = 'hogwarts-ldraw-38317'
const moss = 'lego-28'
const basalt = 'lego-72'

// The six-course rock panels carry the paths. Cap only the traversed ledges;
// projecting shoulders deliberately drop away on different courses.
function rock(b: ArchitectureBuilder, x: number, z: number, courses: number, turn: BrickRotationQuarterTurns) {
  for (let i = 0; i < courses; i++) {
    b.place(panel, moss, x, 7.2 * i, z, turn)
  }
}

function pine(b: ArchitectureBuilder, x: number, y: number, z: number) {
  b.place('brick-round-2x2-axle', 'brown', x, y, z)
  b.place('brick-round-2x2-axle', 'brown', x, y + H, z)
  b.place('plate-2x4', 'brown', x - 2, y + 2 * H, z)
  b.place('brick-2x2', 'brown', x - 1, y + 2.8, z)
  b.place('plate-2x8', moss, x - 5, y + 4, z)
  b.place('slope-2x4', 'green', x - 5, y + 4.4, z, 2)
  b.place('brick-2x2', 'brown', x - 1, y + 4.4, z)
  b.place('slope-2x2', 'green', x + 1, y + 4.4, z, 1)
  b.place('plate-2x6', moss, x - 2, y + 5.6, z)
  b.place('slope-2x2', 'green', x - 2, y + 6, z, 3)
  b.place('slope-2x4', 'green', x, y + 6, z, 2)
}

function lamp(b: ArchitectureBuilder, x: number, y: number, z: number) {
  b.place('brick-1x1', basalt, x, y, z)
  b.place('brick-round-1x1', 'yellow', x, y + H, z)
  b.place('cone-1x1-stop', 'black', x, y + 2 * H, z)
}

// Each run occupies four studs across. Broad continuous ribs support the thin
// treads; the brown-edged ochre cap echoes the stone steps below the shrine.
function flight(b: ArchitectureBuilder, x: number, z: number, base: number, steps: number) {
  for (let n = 1; n <= steps; n++) {
    const rise = 2 * n - 1
    let y = base
    for (let k = 0; k < Math.floor(rise / 3); k++, y += H) {
      b.place('brick-1x4', k === 0 ? basalt : 'gray', x, y, z - n)
    }
    for (let k = 0; k < rise % 3; k++, y += P) b.place('plate-1x4', basalt, x, y, z - n)
    b.place('plate-1x4', 'tan', x, y, z - n)
  }
}

function cloudPass(b: ArchitectureBuilder) {
  // Behind Lingji's terrace, the path climbs between real, offset rock fins.
  for (const x of [-30, -28]) {
    for (let level = 0; level < 5; level++) {
      b.place('brick-2x8', level < 2 ? basalt : 'gray', x, level * H, -46, 1)
      b.place('hogwarts-ldraw-2456', basalt, x, level * H, -52, 1)
    }
  }
  for (const z of [-52, -44]) {
    b.place(z === -52 ? 'plate-4x8' : 'plate-4x6', basalt, -30, 6, z, 1)
  }
  b.place('plate-4x4', 'tan', -30, 6.4, -42)
  b.place('plate-4x10', 'gray', -30, 6.4, -52, 1)
  flight(b, -30, -42, 6.8, 10)
  rock(b, -34, -50, 2, 3)
  rock(b, -26, -48, 1, 1)
  rock(b, -22, -52, 1, 1)
  rock(b, -38, -48, 1, 3)
  b.place('plate-4x10', 'gray', -34, 14.4, -50, 1)
  b.place(cloud, basalt, -34, 14.8, -50, 3)
  b.place('slope-2x2x3', 'gray', -32, 14.8, -48, 1)
  b.place('slope-2x2', 'green', -32, 14.8, -50, 1)
  pine(b, -33, 14.8, -44)
  b.place('slope-2x4', 'green', -34, 14.8, -42, 2)
  b.place('plate-4x10', 'gray', -26, 7.2, -48, 1)
  for (let i = 0; i < 4; i++) b.place('brick-2x8', i < 2 ? 'gray' : basalt, -26, 7.6 + i * H, -48, 1)
  b.place('slope-2x2x3', 'gray', -26, 12.4, -48, 1)
  b.place('slope-2x2', 'green', -26, 12.4, -46, 1)
  b.place(cloud, 'gray', -26, 12.4, -44, 1)
  b.place('slope-2x4', 'green', -26, 7.6, -40, 2)
  b.place('plate-2x8', moss, -21, 7.2, -51, 1)
  b.place('slope-2x2x3', 'gray', -21, 7.6, -51, 1)
  b.place(cloud, basalt, -21, 7.6, -49, 1)
  b.place('slope-2x2', 'green', -21, 7.6, -45, 1)
}

function crossing(b: ArchitectureBuilder) {
  // Only the ends are on rock. Two studs of each beam bear on the banks.
  for (const x of [-46, -30]) {
    rock(b, x, -62, 2, 1)
    rock(b, x + 4, -62, 2, 3)
  }
  for (const x of [-46, -30]) {
    b.place('plate-6x8', 'gray', x, 14.4, -62)
    b.place('plate-4x6', 'tan', x === -46 ? -46 : -28, 14.4, -56)
  }
  // The covered boards sit one plate higher than the stone landings.
  for (const z of [-56, -54]) b.place('hogwarts-ldraw-2445', 'brown', -40, 14.4, z)
  b.place('plate-4x10', 'brown', -39, 14.8, -56)
  for (const z of [-56, -53]) {
    for (const x of [-39, -35, -31]) b.place('brick-1x1', 'red', x, 15.2, z)
    for (const x of [-39, -35]) b.place('plate-1x4', 'brown', x, 16.4, z)
    b.place('round-1x1-plate', 'yellow', -31, 16.4, z)
  }
  for (const x of [-46, -23]) lamp(b, x, 14.8, -53)
  // The eastern overlook opens to the fire ridge. A stone seat and wind pine
  // mark the outer edge without closing the sightline across the valley.
  pine(b, -29, 14.8, -62)
  b.place('brick-1x4', basalt, -26, 14.8, -61)
  b.place('plate-1x4', 'brown', -26, 16, -61)
  b.place('slope-2x2', 'green', -24, 14.8, -58, 1)
}

function highTrail(b: ArchitectureBuilder) {
  // The return bend leads between the snow needle and the cut in the crag.
  rock(b, -44, -72, 2, 1)
  b.place('plate-4x10', 'gray', -44, 14.4, -72, 1)
  flight(b, -44, -62, 14.8, 9)
  rock(b, -48, -72, 3, 3)
  rock(b, -40, -72, 2, 1)
  rock(b, -36, -72, 2, 3)
  b.place('plate-4x10', 'gray', -48, 21.6, -72, 1)
  b.place('plate-4x10', 'gray', -40, 14.4, -72, 1)
  for (let i = 0; i < 5; i++) b.place('brick-2x8', i < 3 ? basalt : 'gray', -40, 14.8 + H * i, -72, 1)
  b.place('slope-2x2x3', 'gray', -40, 20.8, -72, 1)
  b.place('slope-2x2', 'green', -40, 20.8, -70, 1)
  b.place('slope-2x4', 'gray', -40, 20.8, -68, 1)
  b.place('plate-2x6', moss, -35, 14.4, -70, 1)
  b.place(cloud, basalt, -35, 14.8, -70, 1)
  b.place('slope-2x2', 'green', -35, 14.8, -66, 1)
  b.place(cloud, basalt, -48, 22, -66, 3)
  b.place('slope-2x2', 'gray', -46, 22, -66, 2)
  b.place('slope-2x2', 'white', -46, 22, -64, 1)
  // The top tread has a one-stud apron before the landing.
  for (let i = 0; i < 6; i++) b.place('brick-1x4', 'gray', -44, 14.8 + i * H, -72)
}

function summit(b: ArchitectureBuilder) {
  // Climbers can pass through the pavilion or circle either side of it.
  for (const x of [-52, -42]) for (const z of [-84, -80, -76]) {
    rock(b, x, z, 3, z === -84 ? 0 : 2)
  }
  for (const x of [-52, -42]) for (const z of [-84, -80, -76]) {
    b.place('plate-4x10', z === -84 ? 'gray' : z === -80 ? 'tan' : 'gray', x, 21.6, z)
  }
  for (const x of [-46, -39]) for (const z of [-81, -76]) {
    for (let i = 0; i < 6; i++) {
      b.place(i ? 'brick-round-1x1' : 'brick-1x1', i === 0 ? basalt : i === 5 ? 'brown' : 'red', x, 22 + H * i, z)
    }
  }
  const roof = { tag: 'roof' } as const
  for (const z of [-81, -76]) b.place('brick-2x8', 'brown', -46, 29.2, z, 0, roof)
  for (const x of [-47, -45, -43, -41, -39]) b.place('plate-2x8', 'brown', x, 30.4, -82, 1, roof)
  for (const z of [-82, -76]) {
    for (const x of [-47, -45, -43, -41, -39]) {
      b.place('slope-2x2', x === -47 || x === -39 ? 'black' : basalt, x, 30.8, z, z === -82 ? 0 : 2, roof)
    }
  }
  for (const x of [-47, -45, -41, -39]) b.place('brick-2x4', 'black', x, 30.8, -80, 1, roof)
  b.place('brick-2x4', 'black', -43, 30.8, -80, 1, roof)
  for (const z of [-80, -78]) b.place('plate-2x8', 'black', -46, 32, z, 0, roof)
  for (const x of [-46, -40]) {
    b.place('slope-2x2', basalt, x, 32.4, -80, 0, roof)
    b.place('slope-2x2', basalt, x, 32.4, -78, 2, roof)
  }
  b.place('hogwarts-ldraw-4742', basalt, -44, 32.4, -80, 0, roof)
  for (const [x,z] of [[-47,-82],[-38,-82],[-47,-75],[-38,-75]]) {
    b.place('round-1x1-plate', 'yellow', x, 30, z, 0, roof)
    b.place('brick-round-1x1', 'red', x, 28.8, z, 0, roof)
    b.place('cone-1x1-stop', 'yellow', x, 32, z === -82 ? -81 : -75, 0, roof)
  }
  for (const x of [-51, -34]) {
    lamp(b, x, 22, -74)
    b.place('brick-1x4', basalt, x === -51 ? -51 : -37, 22, -84)
  }
}

function skyline(b: ArchitectureBuilder) {
  // Two stacks emerge from staggered toes, with an exposed snow cornice to
  // the west. The lower eastern saddle leaves open sky above the pavilion.
  for (const [x, z, tiers, turn] of [
    [-58, -72, 2, 3], [-54, -72, 4, 3], [-50, -62, 2, 1],
    [-58, -62, 1, 1], [-54, -62, 1, 1], [-48, -52, 1, 2],
    [-32, -82, 2, 1], [-32, -72, 3, 1], [-28, -76, 2, 3],
    [-24, -73, 1, 3], [-48, -88, 2, 0], [-38, -88, 1, 0],
  ] as const) rock(b, x, z, tiers, turn)

  // Step the exposed faces down to scree rather than ending abruptly at
  // the vertical projection of the deck. Each rib has a different profile.
  const rib = (x: number, z: number, run: number, n: number, turn: BrickRotationQuarterTurns) => {
    const part = run === 8 ? 'brick-2x8' : run === 6 ? 'hogwarts-ldraw-2456' : 'brick-2x4'
    for (let i = 0; i < n; i++) {
      const shade = i < 2 || i % 5 === 3 ? (run === 4 ? 'gray' : basalt) : (run === 8 ? 'gray' : 'lego-71')
      b.place(part, shade, x, i * H, z, turn % 2 === 1 ? 1 : 0)
    }
    for (let offset = 0; offset < run; offset += 2) {
      const high = offset === (n % 2 ? 0 : 2)
      const tone = n > 17 ? 'white' : high ? 'gray' : offset === 0 || offset === run - 2 ? 'green' : basalt
      b.place(high ? 'slope-2x2x3' : 'slope-2x2', tone, x + (turn % 2 ? 0 : offset), n * H, z + (turn % 2 ? offset : 0), turn)
    }
  }
  rib(-60, -70, 8, 8, 3)
  rib(-62, -68, 4, 3, 3)
  rib(-58, -80, 8, 14, 3)
  rib(-56, -82, 8, 20, 3)
  rib(-54, -84, 8, 23, 3)
  rib(-52, -86, 4, 12, 0)
  rib(-48, -90, 8, 9, 0)
  rib(-40, -90, 6, 4, 0)
  rib(-28, -82, 6, 12, 1)
  rib(-26, -80, 4, 8, 1)
  rib(-24, -78, 4, 3, 1)
  rib(-20, -72, 8, 3, 1)
  rib(-22, -62, 8, 9, 1)
  rib(-20, -60, 8, 5, 1)
  rib(-18, -58, 4, 2, 1)
  rib(-22, -42, 6, 3, 1)
  rib(-44, -48, 6, 5, 2)
  rib(-44, -46, 6, 2, 2)
  rib(-56, -52, 8, 3, 2)
  rib(-52, -50, 4, 2, 2)
  for (const [x, z, y] of [[-58, -72, 14.4], [-58, -62, 7.2], [-54, -62, 7.2], [-28, -76, 14.4], [-24, -73, 7.2], [-32, -82, 14.4]]) {
    b.place('plate-4x10', 'gray', x, y, z, 1)
    b.place('slope-2x4', 'green', x, y + P, z + 8, 2)
    b.place('slope-2x4', 'gray', x, y + P, z, 0)
    for (const offset of [0, 2]) {
      b.place('brick-2x4', 'gray', x + offset, y + P, z + 2, 1)
      b.place('slope-2x2x3', offset ? 'gray' : 'green', x + offset, y + 1.6, z + 2, offset ? 1 : 3)
      b.place('slope-2x2', offset ? 'green' : 'gray', x + offset, y + 1.6, z + 4, 2)
      b.place('slope-2x2', 'gray', x + offset, y + P, z + 6, 2)
    }
  }
  for (const [x, z, y] of [[-48, -88, 14.4], [-38, -88, 7.2], [-48, -52, 7.2]]) {
    b.place('plate-4x10', 'gray', x, y, z)
    b.place('slope-2x4', 'green', x, y + P, z)
    b.place('slope-2x4', 'gray', x + 4, y + P, z)
    b.place('slope-2x2x3', 'gray', x + 8, y + P, z)
    b.place('slope-2x2', 'green', x, y + P, z + 2)
    b.place('slope-2x4', 'gray', x + 2, y + P, z + 2, 2)
    b.place('slope-2x4', 'green', x + 6, y + P, z + 2, 2)
  }
  b.place('plate-4x10', 'gray', -54, 28.8, -72, 1)
  for (let i = 0; i < 6; i++) {
    b.place('brick-2x8', i > 3 ? 'white' : 'gray', -54, 29.2 + H * i, -71, 1)
    if (i < 4) b.place('brick-2x4', 'gray', -52, 29.2 + H * i, -70, 1)
  }
  b.place('slope-2x2x3', 'white', -54, 36.4, -71)
  b.place('slope-2x2', 'white', -54, 36.4, -69, 3)
  b.place('slope-2x4', 'white', -54, 36.4, -67, 1)
  b.place('slope-2x2x3', 'white', -52, 34, -70, 1)
  b.place('slope-2x2', 'white', -52, 34, -68, 2)
  b.place('plate-4x10', 'gray', -32, 21.6, -72, 1)
  b.place(cloud, 'gray', -31, 22, -70, 1)
  b.place('slope-2x2x3', 'white', -31, 22, -66, 1)
  b.place('slope-2x2', 'white', -31, 22, -64, 2)
  b.place('plate-4x10', 'gray', -50, 14.4, -62, 1)
  pine(b, -49, 14.8, -57)
}

export function mountMeruAscent(plan: BuildPlan, zh: boolean) {
  // Re-seat the five course stones from the blind end of the pilgrim stairs
  // on the east tooth. The fan landing, old roof & quest footprint stay put.
  const notch = new Map<string, readonly [number, number, number, BrickRotationQuarterTurns]>([
    ['xy-xumi-197', [-24, 10, -36, 1]], ['xy-xumi-199', [-24, 11.2, -36, 1]],
    ['xy-xumi-201', [-24, 12.4, -36, 1]], ['xy-xumi-204', [-24, 13.6, -34, 2]],
    ['xy-xumi-205', [-24, 13.6, -36, 1]],
  ] as const)
  for (const brick of plan.bricks) {
    const shift = notch.get(brick.id)
    if (!shift) continue
    const [xStud, yStud, zStud, rotationQuarterTurns] = shift
    brick.pose = { xStud, yStud, zStud, rotationQuarterTurns }
  }
  const b = new ArchitectureBuilder('xy-meru-ascent')
  cloudPass(b)
  crossing(b)
  highTrail(b)
  summit(b)
  skyline(b)
  // Keep every original roof ID and its cutaway membership. Infill the four
  // shafts after the original assembly so saved part references stay stable.
  const pavilionRoof = new Set(b.getRoofBrickIds())
  for (const part of b.bricks) {
    if (pavilionRoof.has(part.id) && part.pose.xStud >= -47 && part.pose.xStud <= -37 &&
      part.pose.zStud >= -82 && part.pose.zStud <= -75 && part.pose.yStud >= 28.8) {
      if (part.brickId === 'plate-2x8' && part.pose.zStud === -82 && part.pose.yStud === 30.4) {
        // Lengthen the eave a stud at each end; the original five roof IDs
        // continue to support the entire tile assembly and its cutaway.
        part.brickId = 'plate-2x10'
        part.pose.zStud -= 1
      }
      part.pose.yStud = Math.round((part.pose.yStud + 4.8) * 10) / 10
    }
  }
  const ext = new ArchitectureBuilder('xy-meru-ascent-expanded')
  for (const x of [-46, -39]) for (const z of [-81, -76]) {
    for (let i = 0; i < 4; i++) ext.place('brick-round-1x1', i === 3 ? 'brown' : 'red', x, 29.2 + i * H, z)
  }
  // Serrated spine outside the traversable approach, descending to scree.
  // Each rib overlaps its neighbour in the view, not in occupied volume.
  for (const [x, z, tiers] of [[-66, -80, 5], [-70, -78, 8], [-74, -76, 11], [-78, -74, 7]]) {
    let shelf = z
    for (let i = 0; i < tiers; i++) {
      // Let alternate ribs lean into and away from the saddle; no two
      // profiles descend as a vertical sheer wall to the same toe.
      shelf = z + (x === -70 || x === -78 ? -1 : 1) * Math.floor(i / 3)
      ext.place(panel, moss, x, i * 7.2, shelf, 1)
    }
    ext.place('plate-4x10', 'gray', x, tiers * 7.2, shelf, 1)
    ext.place('slope-2x2x3', tiers > 7 ? 'white' : 'gray', x, tiers * 7.2 + P, shelf + 2, 3)
    ext.place('slope-2x4', tiers > 7 ? 'white' : 'gray', x, tiers * 7.2 + P, shelf + 4, 1)
  }
  b.bricks.push(...ext.bricks)
  const id = 'struct-xy-meru-ascent'
  const name = zh ? '小须弥山·天风亭' : 'Meru · Skywind Pavilion'
  const description = zh ? '灵吉禅院东侧的石阶穿出山隙。过松下木栈，折向雪岭，峰顶的天风亭能望见火焰山。'
    : 'Climb the cleft east of Lingji’s hall. Cross the pine bridge and turn toward the snow crest for a view of Flaming Mountain from Skywind Pavilion.'
  const brickIds = b.bricks.map(p => p.id)
  plan.bricks.push(...b.bricks)
  plan.structures = [...(plan.structures ?? []), { id, name, description, brickIds, roofBrickIds: b.getRoofBrickIds() }]
  plan.steps.push({ id: 'step-' + id, title: name, description, brickIds })
}

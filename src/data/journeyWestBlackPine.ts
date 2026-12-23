import { ArchitectureBuilder, ARCH_BRICK_H as H, ARCH_PLATE_H as P } from '../lib/brickArchitecture'
import type { SceneCheckpoint } from '../lib/sceneArchitectureRoutes'
import type { BuildPlan } from '../types/bricks'

/** A walkable southern fold of the canonical Black Pine crossroads, not
 * the Lantern Forest district. Leave the shrine road and Moyun fork open. */
export const LONG_ROAD_BLACK_PINE_PATH: readonly SceneCheckpoint[] = [
  { id: 'pine-road', x: 22, y: P, z: 0 },
  { id: 'under-pines', x: 22, y: P, z: 8 },
  { id: 'pine-clearing', x: 22, y: P, z: 12 },
  { id: 'rock-fold', x: 26, y: P, z: 12 },
  { id: 'south-bend', x: 26, y: P, z: 16 },
  { id: 'west-cave-trail', x: 31, y: P, z: 16 },
  { id: 'moon-wave-fork', x: 40, y: P, z: 16 },
]

/** Mount only in a newly built Long Road. Keep the approach's original tree
 * pieces and the quest's physical anchors; the third pine stays at the north fork. */
export function mountBlackPineGlade(plan: BuildPlan, zh: boolean) {
  const b = new ArchitectureBuilder('xy-black-pine')
  const road = plan.steps.find(step => step.id === 'step-xy-roads')!
  const roadIds = new Set(road.brickIds)
  const roadParts = new Map(plan.bricks.filter(part => roadIds.has(part.id)).map(part => [part.id, part]))
  const transplanted = new Set<string>()
  for (const { first, trunkX, trunkZ, rise, dx, dz } of [
    { first: 23, trunkX: 18, trunkZ: 11, rise: 3, dx: -2, dz: 7 },
    { first: 32, trunkX: 24, trunkZ: 8, rise: 4, dx: 0, dz: 4 },
  ]) {
    // These are the two low southern crowns. Move their complete assemblies,
    // including all trim, and put the original foliage back on solid trunks.
    for (let i = first; i < first + 9; i++) {
      const part = roadParts.get(`xy-road-${i}`)
      if (!part) throw new Error(`Missing original Black Pine piece xy-road-${i}`)
      const inCrown = part.pose.yStud >= 3.5
      part.pose = {
        ...part.pose, xStud: part.pose.xStud + dx, zStud: part.pose.zStud + dz,
        yStud: +(part.pose.yStud + (inCrown ? H * rise : 0)).toFixed(2),
      }
      if (inCrown && part.brickId === 'plate-2x4') part.color = 'lego-330'
      transplanted.add(part.id)
    }
    for (let i = 3; i < 3 + rise; i++) b.place('brick-2x2', 'brown', trunkX, +(i * H).toFixed(2), trunkZ)
  }
  // Lift the original two canopies without renumbering the path that
  // follows. The extra trunk courses are appended after all legacy IDs.
  for (const id of transplanted) {
    const p = roadParts.get(id)!
    if (p.pose.yStud > 6.7) p.pose = { ...p.pose, yStud: +(p.pose.yStud + 6).toFixed(1) }
  }
  road.brickIds = road.brickIds.filter(id => !transplanted.has(id))

  // A level, two-turn path joins the existing road at either end. The broad
  // stone apron gives a travelling party room to round the fold together.
  b.plateFloor(20, 24, 2, 14, 0, (x, z) => z < 9 ? 'tan' : x === 20 ? 'lego-28' : 'gray')
  // Carry the north road's height onto the east shoulder: without this
  // landing an escort can step down and be stranded beside the turn.
  b.plateFloor(24, 28, 2, 6, 0, () => 'tan')
  b.plateFloor(24, 28, 10, 18, 0, (_, z) => z < 14 ? 'tan' : 'gray')
  b.plateFloor(28, 38, 14, 18, 0, (x, z) => (x + z) % 4 === 0 ? 'tan' : 'gray')
  // Low, offset slate slabs rising on the side outside the walking space.
  for (const [x, z, courses] of [[16, 13, 3], [18, 14, 2], [16, 15, 1], [26, 6, 2]]) {
    for (let i = 0; i < courses; i++) b.place('brick-2x2', i === 0 ? 'lego-28' : 'dark-gray', x, +(i * H).toFixed(2), z)
    b.place('slope-2x2', courses === 1 ? 'dark-green' : 'gray', x, +(courses * H).toFixed(2), z, courses === 2 ? 1 : 2)
  }
  // A thinner tree frames the last turn towards the cave. Its whole crown
  // is carried by the trunk, and stops short of the neighbouring ridge.
  for (let i = 0; i < 6; i++) {
    b.place('brick-2x2', i === 0 ? 'dark-gray' : 'brown', 29, +(i * H).toFixed(2), 12)
  }
  b.place('plate-2x4', 'lego-330', 28, 7.2, 12)
  b.place('brick-2x2', 'dark-green', 29, 7.6, 12)
  b.place('slope-2x2', 'green', 29, 8.8, 12, 1)
  b.place('plate-2x4', 'dark-green', 31, 7.6, 13, 1)
  b.place('slope-2x2', 'lego-330', 31, 8, 14, 2)

  for (const [x, z, base] of [[18, 11, 7.2], [24, 8, 8.4]]) {
    for (let i = 0; i < 5; i++) b.place('brick-2x2', 'brown', x, base + H*i, z)
  }
  const id = 'struct-xy-black-pine'
  const name = zh ? '黑松林 · 松根石径' : 'Black Pine Forest · Rooted Path'
  const description = zh ? '白虎岭脚下，石径绕过松根斜向南，穿出岩隙便能望见波月洞。北行仍循铜灯往摩云洞，西行直达土地庙。'
    : 'Below White Bone Ridge, the stone path turns south through the pines toward Moon-Wave Cave. Follow the lamps north to Moyun, or stay on the west road to the shrine.'
  const brickIds = [...transplanted, ...b.bricks.map(part => part.id)]
  plan.bricks.push(...b.bricks)
  plan.structures!.push({ id, name, description, brickIds })
  plan.steps.push({ id: 'step-xy-black-pine', title: name, description, brickIds })
}

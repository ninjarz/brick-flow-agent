import { ArchitectureBuilder, ARCH_BRICK_H as H, ARCH_PLATE_H as P } from '../lib/brickArchitecture'
import type { BuildPlan } from '../types/bricks'

const basalt = 'lego-72'
// Dark tan stone is carried by the 2×2 piers and 2×8 plates; the basalt
// code is not, and asking for it there can produce a fallback red plate.
const weatheredStone = 'lego-28'

/** Beyond the vault's west cleft: climb a real guest terrace before turning
 * away from the Cinder Divide. Do not lift the old west exit at (0,0,-48),
 * or put the high deck beside the permanent fire ridge: neither is a shortcut. */
export function mountMoyunWindCourt(plan: BuildPlan, zh: boolean) {
  const b = new ArchitectureBuilder('xy-moyun-wind-court')
  b.plateFloor(-2, 2, -58, -50, 0, 'gray')
  b.plateFloor(-2, 2, -58, -56, P, basalt)
  for (const y of [0, P, 2 * P]) b.plateFloor(-2, 22, -64, -58, y, y === P ? weatheredStone : 'gray')
  // The low shelf is used: a bench for arriving guests, a canopy-free drying
  // rack and one amber lantern. Keep the narrow entry and both outward walks open.
  for (const x of [2, 5]) b.place('brick-1x1', 'brown', x, H, -64)
  b.place('plate-1x4', 'brown', 2, 2 * H, -64)
  for (const x of [-2, 1]) {
    b.place('brick-1x1', weatheredStone, x, H, -64)
    for (const y of [2 * H, 3 * H, 4 * H]) b.place('brick-1x1', 'brown', x, y, -64)
  }
  b.place('plate-1x4', 'brown', -2, 6, -64)
  b.place('plate-1x2', 'tan', -1, 6.4, -64)
  b.place('plate-1x2', 'brown', -1, H, -64)
  b.place('slope-1x2', 'dark-green', -1, H + P, -64)
  b.place('brick-round-1x1', 'yellow', -2, 6.4, -64)
  b.place('cone-1x1-stop', 'black', -2, 7.6, -64)

  // The upper walk is on the EAST side of the forecourt. Even a sprinting
  // jump west has to land before the permanent escarpment.
  b.plateFloor(17, 21, -73, -64, 0, 'gray')
  b.plateFloor(10, 22, -81, -73, 0, 'gray')
  for (let step = 1; step <= 9; step++) {
    const z = -64 - step
    const plates = 3 + 2 * step
    let y = 0
    for (let n = 0; n < Math.floor((plates - 1) / 3); n++, y += H) b.place('brick-1x4', basalt, 10, y, z)
    for (let n = 0; n < (plates - 1) % 3; n++, y += P) b.place('plate-1x4', basalt, 10, y, z)
    b.place('plate-1x4', 'tan', 10, y, z)
  }
  // One stone plinth course, a continuous masonry shaft, and a timber cap.
  for (const x of [10, 15, 20]) for (const z of [-81, -75]) {
    for (let n = 0; n < 6; n++) b.place('brick-2x2', n === 0 ? weatheredStone : n === 5 ? 'brown' : 'gray', x, P + n * H, z)
  }
  for (const z of [-81, -75]) {
    b.place('plate-2x8', 'brown', 10, 7.6, z)
    b.place('plate-2x4', 'brown', 18, 7.6, z)
  }
  // One open lightwell above the lower return makes the upper floor read
  // as a raised wind gallery, not a new opaque cave lid. Keep the traversable
  // deck out of roofBrickIds: the old top-down roof query tests XZ, not Y.
  for (const x of [10, 12, 14, 16, 20]) b.place('plate-2x8', x === 12 || x === 16 ? weatheredStone : 'brown', x, 8, -81, 1)
  for (const z of [-81, -75]) b.place('plate-2x2', 'brown', 18, 8, z)
  // A short leeward parapet and one higher return lantern frame the rear
  // edge, not the head-on view from the entrance or the top tread.
  b.place('brick-1x4', basalt, 10, 8.4, -81)
  b.place('plate-1x4', 'brown', 10, 9.6, -81)
  b.place('brick-1x1', 'brown', 21, 8.4, -81)
  b.place('brick-round-1x1', 'yellow', 21, 9.6, -81)
  b.place('cone-1x1-stop', 'black', 21, 10.8, -81)
  // Continue the covered walk another bay to the north. Beams span the
  // lower aisle; the upper terrace meets the old deck without a step.
  for (const p of b.bricks) if (p.pose.zStud === -81 && p.pose.yStud >= 8.4) p.pose.zStud -= 8
  b.plateFloor(10, 22, -89, -81, 0, 'gray')
  for (const x of [10, 20]) {
    for (let n = 0; n < 6; n++) b.place('brick-2x4', n === 5 ? 'brown' : 'gray', x, P + n * H, -89, 1)
  }
  for (const z of [-89, -87]) {
    b.place('plate-2x8', 'brown', 10, 7.6, z)
    b.place('plate-2x4', 'brown', 18, 7.6, z)
  }
  for (const x of [10, 12, 14, 16, 18, 20]) b.place('plate-2x8', x % 4 === 0 ? weatheredStone : 'brown', x, 8, -89, 1)
  const id = 'struct-xy-moyun-wind-court'
  const name = zh ? '摩云洞 · 听风客坪' : 'Moyun Cave · Windward Guest Court'
  const description = zh ? '从玉髓天井的西隙北折，暖灯下的木架晾着药草。石阶通风廊，透光口下还有一条回廊。'
    : 'Turn north at the Jade Skylight’s western cleft. Herbs dry by a warm lamp; take the stone stairs to the wind deck or pass below its open skylight.'
  const brickIds = b.bricks.map(brick => brick.id)
  plan.bricks.push(...b.bricks)
  plan.structures!.push({ id, name, description, brickIds })
  plan.steps.push({ id: 'step-' + id, title: name, description, brickIds })
}

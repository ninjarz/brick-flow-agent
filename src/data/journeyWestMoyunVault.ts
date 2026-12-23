import { ArchitectureBuilder, ARCH_BRICK_H as H, ARCH_PLATE_H as P } from '../lib/brickArchitecture'
import { mountMoyunWindCourt } from './journeyWestMoyunWindCourt'
import { getBrickBounds } from '../lib/planUtils'
import type { BuildPlan } from '../types/bricks'

// Re-dress only the nine rear wall pieces in a freshly built Long Road.
// Preserve IDs, step order, bounding box, the hearth and the lift-off cap.
function openPostern(plan: BuildPlan) {
  const group = plan.structures!.find(s => s.id === 'struct-moyun-cave')!
  const members = new Set(group.brickIds)
  const stones = plan.bricks.filter(part => {
    if (!members.has(part.id)) return false
    const box = getBrickBounds(part)!
    return box.minZ === -21 && box.maxZ === -19 && box.maxX > 22 && box.minY < 7.19
  })
  const b = new ArchitectureBuilder('postern')
  b.place('brick-2x2', 'black', 20, 0, -21)
  b.place('plate-2x2', 'gray', 22, 0, -21)
  b.place('plate-1x2', 'brown', 24, 0, -21, 1)
  for (let i = 0; i < 6; i++) b.place('brick-1x2', i === 3 ? 'trans-green' : 'black', 25, i * H, -21, 1)
  if (stones.length !== b.bricks.length) throw new Error('Moyun postern no longer matches rear wall')
  stones.forEach((part, i) => Object.assign(part, b.bricks[i], { id: part.id }))
}

export function extendMoyunVault(plan: BuildPlan, zh: boolean) {
  openPostern(plan)
  // Raise the carved ceiling and horned lintel intact. A double-height
  // clerestory sits on the original piers; the entrance and postern stay open.
  const chamber = plan.structures!.find(g => g.id === 'struct-moyun-cave')!
  const cap = new Set(chamber.roofBrickIds)
  for (const p of plan.bricks) if (cap.has(p.id)) p.pose.yStud = Math.round((p.pose.yStud + 9.6) * 10) / 10
  const gallery = new ArchitectureBuilder('xy-moyun-clerestory')
  for (let i = 0; i < 8; i++) {
    const y = 7.2 + i * H
    gallery.place('brick-2x8', i % 3 ? 'gray' : 'black', 12, y, -21)
    gallery.place('hogwarts-ldraw-2456', i % 3 ? 'gray' : 'black', 20, y, -21)
    for (const x of [12, 24]) for (const z of [-19, -15]) {
      if (i >= 2 && i < 6 && z === -15) gallery.place('brick-2x2', 'black', x, y, z + 2)
      else gallery.place('brick-2x4', 'gray', x, y, z, 1)
    }
    // Two courses cantilever at a time: the aperture keeps six clear
    // studs at foot level and contracts high above the player's head.
    if (i < 2) {
      for (const x of [15,23]) gallery.place('brick-2x2', 'black', x, y, -11)
    } else {
      const left = i >= 5 ? 16 : 15
      gallery.place('brick-2x4', i === 3 ? 'black' : 'gray', left, y, -11)
      gallery.place(i >= 4 ? 'brick-2x4' : 'brick-2x2', i === 6 ? 'black' : 'gray', i >= 4 ? 21 : 23, y, -11)
    }
  }
  // The escarpment breaks toward the spring, not symmetrically around
  // the door. The larger western spur tapers to a low scree field; the
  // eastern fin rises out of the side cut. Nothing touches the centre lane.
  const rock = new ArchitectureBuilder('xy-moyun-mouth')
  const fins = [
    [4,-9,2,3], [6,-9,5,3], [8,-9,8,3], [10,-9,12,3],
    [26,-19,10,1], [26,-17,13,1], [26,-15,11,1], [26,-13,7,1], [26,-11,3,1],
  ] as const
  for (const [x,z,n,facing] of fins) {
    for (let i = 0; i < n; i++) {
      rock.place(x === 10 && i >= 10 ? 'brick-2x4' : 'brick-2x2',
        i < 2 || (i + x / 2) % 8 === 0 ? 'black' : 'gray', x, i * H, z)
    }
    rock.place(n < 5 ? 'slope-2x2' : 'slope-2x2x3', n === 5 || n === 7 ? 'black' : 'gray', x, n * H, z, facing)
  }
  rock.place('slope-2x2', 'gray', 12, 12 * H, -9, 1)
  // Independent strip: a wider silhouette must not make the original
  // audience area trigger larger or cause an outdoor player to hide its roof.
  const rockIds = rock.bricks.map(p => p.id)
  const rockName = zh ? '摩云洞 · 迎客岩肩' : 'Moyun Cave · Broken Spur'
  plan.bricks.push(...rock.bricks)
  plan.structures!.push({id:'struct-xy-moyun-mouth',name:rockName,description:rockName,brickIds:rockIds})
  plan.steps.push({id:'step-xy-moyun-mouth',title:rockName,description:rockName,brickIds:rockIds})
  const addedIds = gallery.bricks.map(p => p.id)
  plan.bricks.push(...gallery.bricks)
  chamber.brickIds.push(...addedIds)
  const step = plan.steps.find(s => s.brickIds.includes(chamber.brickIds[0]))
  if (step && step.brickIds !== chamber.brickIds) step.brickIds.push(...addedIds)
  const b = new ArchitectureBuilder('xy-jade-vault')
  // A pinched gorge opens onto the bright floor of a collapsed lava tube.
  // Lanterns alternate with green seams; the south-facing seam marks home.
  b.plateFloor(22, 26, -40, -21, 0, (_, z) => z === -32 ? 'brown' : 'gray')
  for (const [z, height] of [[-40, 9], [-36, 5], [-32, 3], [-28, 8], [-24, 4]]) {
    for (let i = 0; i < height; i++) {
      b.place('brick-2x4', i === 3 ? 'gray' : i % 3 ? 'black' : 'gray', 26, H * i, z, 1)
    }
    b.place('slope-2x2x3', 'gray', 26, height * H, z, 1)
    b.place('slope-2x2', 'black', 26, height * H, z + 2, 2)
    if (height < 6) {
      b.place('brick-1x2', 'black', 25, P, z, 1)
      b.place('brick-round-1x1', z === -24 ? 'trans-green' : 'trans-orange', 25, P + H, z)
      b.place('round-1x1-plate', 'pearl-gold', 25, P + 2 * H, z)
    }
  }
  const passageBrickCount = b.bricks.length
  b.plateFloor(4, 26, -54, -42, 0, (x, z) => z === -50 && x < 22 ? 'brown' : 'gray')
  b.plateFloor(22, 26, -42, -40, 0, 'brown')

  // Broken basalt ribs. The west mouth is a second way out, not scenery.
  function rib(x: number, z: number, courses: number, vertical = false) {
    for (let i = 0; i < courses; i++) {
      const tone = i === 3 || (i + x + z) % 4 === 0 ? 'gray' : 'black'
      b.place('brick-2x4', tone, x, i * H, z, vertical ? 1 : 0)
    }
    b.place('slope-2x2x3', 'black', x, courses * H, z, vertical ? 3 : 1)
    b.place('slope-2x2', 'gray', x + (vertical ? 0 : 2), courses * H, z + (vertical ? 2 : 0), 2)
  }
  ;[6, 9, 14, 11, 7, 10].forEach((height, i) => rib(2 + i * 4, -56, height))
  ;[9, 5, 7, 4, 6].forEach((height, i) => rib(2 + i * 4, -42, height))
  ;[8, 12, 9, 6].forEach((height, i) => rib(26, -56 + i * 4, height, true))
  b.place('slope-2x2x3', 'gray', 2, 0, -54, 3)
  rib(2, -46, 5, true)

  // Paired colonnades frame two opposing stone canopies. A shaft of
  // daylight falls on the low bronze basin; paths pass on either side.
  for (const x of [8, 18]) {
    for (const z of [-54, -44]) {
      for (let i = 0; i < 7; i++) {
        b.place('brick-2x2', i === 4 ? 'brown' : i === 5 ? 'trans-cyan' : 'black', x, P + i * H, z)
      }
    }
    for (const dx of [-2, 0, 2]) {
      b.place('plate-2x10', 'gray', x + dx, 8.8, -53, 1, { tag: 'roof' })
    }
    for (const z of [-54, -44]) {
      b.place('brick-2x4', 'black', x - 1, 9.2, z, 0, { tag: 'roof' })
      b.place('slope-2x2', 'gray', x - 1, 10.4, z, 3, { tag: 'roof' })
      b.place('slope-2x2x3', 'gray', x + 1, 10.4, z, 1, { tag: 'roof' })
    }
  }
  b.place('plate-4x4', 'gray', 12, P, -50)
  b.place('plate-2x2', 'cyan', 13, 2 * P, -49)
  for (const x of [12, 15]) {
    b.place('brick-1x4', 'brown', x, 2 * P, -50, 1)
    for (const z of [-50, -47]) b.place('round-1x1-plate', 'pearl-gold', x, 2, z)
  }
  for (const z of [-50, -47]) b.place('brick-1x2', 'black', 13, 2 * P, z)
  b.place('brick-round-2x2-axle', 'trans-cyan', 13, 3 * P, -49)
  // The guest leaves a cup on the west ledge. From the opposite
  // gallery the amber beacon reads differently from the green entrance.
  for (const z of [-53, -51]) b.place('brick-1x1', 'brown', 4, P, z)
  b.place('plate-1x4', 'brown', 4, P + H, -54, 1)
  b.place('hogwarts-ldraw-2343', 'lego-297', 4, 2, -51)
  b.place('brick-round-1x1', 'trans-green', 4, 2, -53)
  b.place('round-1x1-plate', 'pearl-gold', 4, 3.2, -53)
  for (let i = 0; i < 3; i++) b.place('brick-2x2', 'black', 2, i * H, -52)
  b.place('brick-round-2x2-axle', 'trans-orange', 2, 3 * H, -52)
  b.place('slope-2x2', 'black', 2, 4 * H, -52, 3)
  const ribs = new ArchitectureBuilder('xy-jade-rib-extension')
  for (const [x, old, more] of [[6, 9, 4], [10, 14, 9], [14, 11, 7], [18, 7, 3]]) {
    for (const q of b.bricks) if (q.pose.zStud === -56 && [x, x + 2].includes(q.pose.xStud) &&
      Math.abs(q.pose.yStud - old * H) < .001 && q.brickId.startsWith('slope')) q.pose.yStud += more * H
    for (let n = 0; n < more; n++) ribs.place('brick-2x4', n % 4 === 1 ? 'gray' : 'black', x, (old + n) * H, -56)
  }
  b.bricks.push(...ribs.bricks)
  const name = zh ? '摩云洞 · 玉髓天井' : 'Moyun Cave · Jade Skylight'
  const description = zh ? '沿火塘右侧的青灯进石廊，绕过玉池，从西侧石隙出山。' : 'Follow the green lamp by the hearth, circle the jade basin and leave through the western cleft.'
  const brickIds = b.bricks.map(part => part.id)
  plan.bricks.push(...b.bricks)
  // Give the open approach its own group so the editor's rectangular
  // actor cutaway cannot treat the full L-shaped approach as an interior.
  plan.structures!.push(
    { id: 'struct-xy-jade-passage', name: zh ? '摩云洞 · 玄岩石廊' : 'Moyun Cave · Basalt Passage', description, brickIds: brickIds.slice(0, passageBrickCount) },
    { id: 'struct-xy-jade-vault', name, description, brickIds: brickIds.slice(passageBrickCount), roofBrickIds: b.getRoofBrickIds() },
  )
  plan.steps.push({ id: 'step-xy-jade-vault', title: name, description, brickIds })
  mountMoyunWindCourt(plan, zh)
}

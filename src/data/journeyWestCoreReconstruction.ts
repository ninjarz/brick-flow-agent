import { ArchitectureBuilder, ARCH_PLATE_H as P } from '../lib/brickArchitecture'
import type { BuildPlan, PlacedBrick } from '../types/bricks'

/** Long Road only. Leave the compact stories, their IDs and encounter controls alone. */
export function expandLongRoadCore(plan: BuildPlan) {
  function append(id: string, parts: PlacedBrick[]) {
    const group = plan.structures!.find(s => s.id === id)!
    const step = plan.steps.find(s => s.id === 'step-' + id)!
    const ids = parts.map(p => p.id)
    plan.bricks.push(...parts)
    group.brickIds.push(...ids)
    if (step.brickIds !== group.brickIds) step.brickIds.push(...ids)
  }

  // The three original arches remain at their exact x/z positions, four
  // masonry courses higher. Repeat their actual piers, not the whole mesh:
  // inset windows, the altar and the through road retain their human scale.
  const shrineId = 'struct-earth-god-temple'
  const shrineIds = new Set(plan.structures!.find(s => s.id === shrineId)!.brickIds)
  const shrine = plan.bricks.filter(p => shrineIds.has(p.id))
  const seat = shrine.filter(p => Math.abs(p.pose.yStud - 4.8) < .001)
  for (const p of shrine) if (p.pose.yStud >= 5.999) {
    p.pose = { ...p.pose, yStud: +(p.pose.yStud + 4.8).toFixed(1) }
  }
  append(shrineId, [0, 1, 2, 3].flatMap(i => seat.map((p): PlacedBrick => ({
    ...p, id: 'xy-shrine-raised-' + i + '-' + p.id,
    pose: { ...p.pose, yStud: +(6 + 1.2*i).toFixed(1) },
  }))))

  // A short optional ridge trail. Leave the main two bridges, teleport
  // landing and fruit interaction exactly where the plot expects them.
  const b = new ArchitectureBuilder('xy-orchard-upper-walk')
  for (let band = 0; band < 6; band++) {
    const z = -8 + 4*band
    const layers = 1 + Math.min(band, 5-band)
    for (let i = 0; i < layers; i++) {
      b.place('plate-4x4', i < layers-1 ? 'gray' : band % 2 ? 'tan' : 'lego-28', 116, P*i, z)
    }
  }
  b.place('plate-4x4', 'tan', 116, 0, 16)
  // On the outside of the bend the low slate bank stands behind the
  // walker, rather than obscuring the view back over the flowering trees.
  for (const z of [0, 4, 8]) {
    b.place('plate-2x4', 'gray', 120, 0, z, 1)
    b.place('slope-2x2', 'lego-28', 120, .4, z, 1)
  }
  b.place('plate-2x2', 'gray', 120, 0, 16)
  b.place('brick-round-2x2-axle', 'gray', 120, .4, 16)
  b.place('brick-round-1x1', 'yellow', 120, 1.6, 16)
  b.place('cone-2x2', 'lego-72', 120, 2.8, 16)
  append('struct-xy-peach-trail', b.bricks)
}

import {
  ArchitectureBuilder,
  ARCH_PLATE_H as P,
  buildLanternPost,
  buildScreenWall,
  buildStiltPavilion,
} from '../lib/brickArchitecture'
import type { BuildPlan, PlacedBrick } from '../types/bricks'

/** Long Road only. Leave the compact stories, their IDs and encounter controls alone. */
export function expandLongRoadCore(plan: BuildPlan) {
  function append(id: string, parts: PlacedBrick[], roofIds: readonly string[] = []) {
    const group = plan.structures!.find(s => s.id === id)!
    const step = plan.steps.find(s => s.id === 'step-' + id)!
    const ids = parts.map(p => p.id)
    plan.bricks.push(...parts)
    group.brickIds.push(...ids)
    if (step.brickIds !== group.brickIds) step.brickIds.push(...ids)
    if (roofIds.length) group.roofBrickIds = [...(group.roofBrickIds ?? []), ...roofIds]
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

  // Asymmetric bronze & basalt lantern markers guiding pilgrims from the
  // Earth-God Shrine toward the Flaming Mountain pass without encroaching on
  // the z=0 main road or the fan-trial trigger zone.
  const passMarkers = new ArchitectureBuilder('xy-core-pass-markers')
  passMarkers.plateFloor(16, 18, 8, 10, 0, 'gray', { tag: 'floor' })
  buildLanternPost(passMarkers, { x: 16, z: 8, y0: P, style: 'timber', heightCourses: 3, glowColor: 'yellow' })
  passMarkers.plateFloor(2, 4, 5, 7, 0, 'lego-72', { tag: 'floor' })
  buildLanternPost(passMarkers, { x: 2, z: 5, y0: P, style: 'stone', heightCourses: 2, glowColor: 'orange', capColor: 'black' })
  append(shrineId, passMarkers.bricks)

  // First Rain Rest Pavilion (甘霖亭): immediately west of the basalt cutting
  // (x=-28..-22, z=-14..-10), clear of the west-road paving and offering cool
  // slate-and-timber visual relief after extinguishing Flaming Mountain.
  const rainRest = new ArchitectureBuilder('xy-core-rain-pavilion')
  rainRest.plateFloor(-30, -22, -14, -10, 0, 'gray', { tag: 'floor' })
  buildStiltPavilion(rainRest, {
    x0: -28,
    z0: -14,
    width: 6,
    depth: 4,
    y0: P,
    pillarCourses: 5,
    deckColor: 'tan',
    pillarColor: 'brown',
    tileColor: 'lego-72',
    backRailSide: 'north',
    singleSlopeFacing: 2,
  })
  buildLanternPost(rainRest, { x: -30, z: -12, y0: P, style: 'stone', heightCourses: 2 })
  append('struct-west-road', rainRest.bricks, rainRest.getRoofBrickIds())

  // Banana Cave forecourt screen wall: frames the approach from the main road
  // to Cuiyun Mountain while staying well clear of the x=10..14 cave gate.
  const caveForecourt = new ArchitectureBuilder('xy-core-banana-forecourt')
  caveForecourt.plateFloor(2, 8, 13, 15, 0, 'gray', { tag: 'floor' })
  buildScreenWall(caveForecourt, {
    axis: 'x',
    fixed: 13,
    from: 2,
    to: 8,
    y0: P,
    courses: 3,
    baseColor: 'lego-72',
    wallColor: 'tan',
    copingColor: 'lego-72',
    window: { from: 4, to: 6, yOffset: 1, heightCourses: 1 },
  })
  append('struct-banana-cave', caveForecourt.bricks)
}

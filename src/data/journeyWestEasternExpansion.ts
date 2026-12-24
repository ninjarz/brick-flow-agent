import {
  ArchitectureBuilder,
  buildClerestoryTransom,
  buildLanternPost,
  buildScreenWall,
  buildStiltPavilion,
  buildWatersideQuay,
} from '../lib/brickArchitecture'
import type { PlacedBrick } from '../types/bricks'
import type { LongRoadDistrict } from './journeyWestLongRoad'

export type EastSlot =
  | 'canal'
  | 'scriptorium'
  | 'market'
  | 'courierGarden'
  | 'pilgrimageWetland'
  | 'reedFerry'
  | 'lanternForest'

/**
 * Long-road catalogue spatial upgrades for the eastern & southern water-town,
 * garden, wetland and forest corridor. Mirrors `expandWesternDistrict`:
 * standalone small fixtures keep their original coordinates, and every existing
 * deterministic brick ID, route clearance and story anchor survives untouched.
 */
export function expandEasternDistrict<T extends LongRoadDistrict>(slot: EastSlot, district: T): T {
  const bricks = district.bricks.map(p => ({ ...p, pose: { ...p.pose } }))
  const lookup = new Map(bricks.map(p => [p.id, p]))
  const structures = district.structures.map(s => ({
    ...s,
    brickIds: [...s.brickIds],
    roofBrickIds: s.roofBrickIds?.slice(),
  }))
  const steps = district.steps.map(s => ({ ...s, brickIds: [...s.brickIds] }))

  function remodel(
    structureId: string,
    tagPrefix: string,
    edit: (b: ArchitectureBuilder, original: PlacedBrick[], lid: Set<string>) => void,
  ) {
    const s = structures.find(item => item.id === structureId)
    if (!s) throw new Error(`expandEasternDistrict(${slot}): missing structure ${structureId}`)
    const step = steps.find(k => k.id === 'step-' + structureId) ?? steps.find(k => k.brickIds[0] === s.brickIds[0])!
    const b = new ArchitectureBuilder(tagPrefix)
    edit(b, s.brickIds.map(id => lookup.get(id)!), new Set(s.roofBrickIds))
    bricks.push(...b.bricks)
    const ids = b.bricks.map(p => p.id)
    s.brickIds.push(...ids)
    if (step.brickIds !== s.brickIds) step.brickIds.push(...ids)
    const addedRoof = b.getRoofBrickIds()
    if (addedRoof.length) s.roofBrickIds = [...(s.roofBrickIds ?? []), ...addedRoof]
  }

  if (slot === 'canal') {
    // 1. Relief Bridge: add rhythmic crimson clerestory transoms beneath the
    // high eaves (y=10..13.6) so the pedestrian arcade reads as a Song-era
    // covered bridge rather than four bare posts, while keeping 8+ studs of clearance.
    remodel('struct-xy-atlas-canal-bridge', 'xy-atlas-canal-long-bridge', (b) => {
      for (const fixed of [-4, 3]) {
        buildClerestoryTransom(b, {
          axis: 'z',
          fixed,
          bays: [[18, 20], [24, 26]],
          y0: 10,
          courses: 3,
          beamColor: 'brown',
          latticeColor: 'red',
          tag: 'roof',
        })
      }
    })

    // 2. North bank west of Relief Bridge: an asymmetrical garden screen wall
    // with a framed viewing aperture (借景漏窗) that hides the granary service
    // corner while framing the lane, paired with a single stone lantern.
    remodel('struct-xy-atlas-canal-channel', 'xy-atlas-canal-long-channel', (b) => {
      buildScreenWall(b, {
        axis: 'x',
        fixed: 1,
        from: -11,
        to: -5,
        y0: 0.4,
        courses: 4,
        baseColor: 'gray',
        wallColor: 'tan',
        copingColor: 'lego-72',
        window: { from: -9, to: -7, yOffset: 1, heightCourses: 2 },
      })
      // Asymmetric lantern markers flanking the north & south approaches,
      // set well clear of the 3-stud-wide quay roads at z=14 and z=30.
      buildLanternPost(b, { x: -4, z: 9, y0: 0.4, style: 'timber', heightCourses: 3 })
      buildLanternPost(b, { x: 5, z: 9, y0: 0.4, style: 'stone', heightCourses: 2 })
      buildLanternPost(b, { x: 5, z: 33, y0: 0.4, style: 'timber', heightCourses: 3 })
    })

    // 3. South bank west of Relief Bridge (z=32..36, between the z=30 quay road
    // and z=38 carriers' lane): a light single-slope waterside rest pavilion
    // open to the north so travellers look straight through the red bridge arcade.
    remodel('struct-xy-atlas-canal-cistern', 'xy-atlas-canal-long-pavilion', (b) => {
      buildStiltPavilion(b, {
        x0: -10,
        z0: 32,
        width: 6,
        depth: 4,
        y0: 0.4,
        pillarCourses: 5,
        deckColor: 'tan',
        pillarColor: 'brown',
        tileColor: 'lego-72',
        backRailSide: 'south',
        singleSlopeFacing: 0,
      })
    })
  }

  if (slot === 'scriptorium') {
    // 1. Sutra Archive: add dark-timber & crimson clerestory transoms high
    // between the outer columns (y=19.2..24) so the tall hall gains classical
    // bracket-set rhythm without changing its authored 39.2-stud ridge height.
    remodel('struct-xy-atlas-script-library', 'xy-atlas-script-long-library', (b) => {
      for (const fixed of [-14, 13]) {
        buildClerestoryTransom(b, {
          axis: 'z',
          fixed,
          bays: [[-38, -32]],
          y0: 18,
          courses: 3,
          beamColor: 'brown',
          latticeColor: 'red',
          tag: 'roof',
        })
      }
      buildClerestoryTransom(b, {
        axis: 'x',
        fixed: -30,
        bays: [[-12, -6], [6, 12]],
        y0: 20.4,
        courses: 3,
        beamColor: 'brown',
        latticeColor: 'red',
        tag: 'roof',
      })
    })

    // 2. Ink Court forecourt asymmetry: a framed screen wall on the west lawn
    // (framing the block press gable) balanced by a stone lantern and low
    // reading bench on the east lawn — never mirroring both sides identically.
    remodel('struct-xy-atlas-script-lanterns', 'xy-atlas-script-long-court', (b) => {
      buildScreenWall(b, {
        axis: 'x',
        fixed: -9,
        from: -20,
        to: -12,
        y0: 0.4,
        courses: 4,
        baseColor: 'gray',
        wallColor: 'tan',
        copingColor: 'lego-72',
        window: { from: -18, to: -14, yOffset: 1, heightCourses: 2 },
      })
      buildLanternPost(b, { x: 13, z: -9, y0: 0.4, style: 'stone', heightCourses: 2 })
      // Low stone reading bench beside the east lantern, facing the ink court
      b.plateFloor(16, 20, -9, -7, 0.4, 'gray', { tag: 'decor' })
      b.place('brick-2x4', 'tan', 16, 0.8, -9, 0, { tag: 'decor' })
      b.place('plate-2x4', 'brown', 16, 2.0, -9, 0, { tag: 'decor' })
    })

    // 3. Printer's Well south lawn (x=-38..-30, z=-5..-1): a light single-slope
    // shelter pavilion overlooking the well house, clear of the well lane at x=-26.
    remodel('struct-xy-atlas-script-well', 'xy-atlas-script-long-well', (b) => {
      buildStiltPavilion(b, {
        x0: -38,
        z0: -5,
        width: 8,
        depth: 4,
        y0: 0.4,
        pillarCourses: 5,
        deckColor: 'tan',
        pillarColor: 'brown',
        tileColor: 'lego-72',
        backRailSide: 'south',
        singleSlopeFacing: 0,
      })
    })
  }

  if (slot === 'market') {
    // 1. West market entry transition: a framed screen wall south of the incense
    // road (z=6..8, clear of the z=0 high street) that shields the hostel service
    // corner while framing a view toward the stable yard.
    remodel('struct-xy-atlas-market-arch', 'xy-atlas-market-long-arch', (b) => {
      buildScreenWall(b, {
        axis: 'x',
        fixed: 6,
        from: 16,
        to: 22,
        y0: 0.4,
        courses: 4,
        baseColor: 'gray',
        wallColor: 'tan',
        copingColor: 'lego-72',
        window: { from: 18, to: 20, yOffset: 1, heightCourses: 2 },
      })
      buildLanternPost(b, { x: 20, z: 4, y0: 0.4, style: 'stone', heightCourses: 2 })
    })

    // 2. South-east wayside tea pavilion (x=53..59, z=5..9): single-slope shelter
    // facing north across the high street so travellers frame the Bell Dais skyline.
    remodel('struct-xy-atlas-market-street', 'xy-atlas-market-long-east', (b) => {
      buildStiltPavilion(b, {
        x0: 53,
        z0: 5,
        width: 6,
        depth: 4,
        y0: 0.4,
        pillarCourses: 5,
        deckColor: 'tan',
        pillarColor: 'brown',
        tileColor: 'lego-72',
        backRailSide: 'south',
        singleSlopeFacing: 0,
      })
      buildLanternPost(b, { x: 35, z: -6, y0: 0.4, style: 'timber', heightCourses: 3 })
      buildLanternPost(b, { x: 55, z: 10, y0: 0.4, style: 'stone', heightCourses: 2 })
    })
  }

  if (slot === 'courierGarden') {
    // 1. Post road spatial divider (x=30..38, z=4..6): separates the bustling
    // packyard to the west from the serene Reflection Court & theatre approach
    // to the east, with an aperture framing the orchard trees.
    remodel('struct-xy-courier-road', 'xy-courier-long-road', (b) => {
      buildScreenWall(b, {
        axis: 'x',
        fixed: 5,
        from: 30,
        to: 38,
        y0: 0.4,
        courses: 4,
        baseColor: 'gray',
        wallColor: 'tan',
        copingColor: 'lego-72',
        window: { from: 32, to: 36, yOffset: 1, heightCourses: 2 },
      })
      buildLanternPost(b, { x: 40, z: 5, y0: 0.4, style: 'stone', heightCourses: 2 })
    })

    // 2. East gate farewell pavilion (x=74..80, z=5..9): an open-north half
    // pavilion marking the threshold from Courier Garden into Lantern Forest.
    remodel('struct-xy-courier-east-cloister', 'xy-courier-long-gate', (b) => {
      buildStiltPavilion(b, {
        x0: 78,
        z0: 5,
        width: 6,
        depth: 4,
        y0: 0.4,
        pillarCourses: 5,
        deckColor: 'tan',
        pillarColor: 'brown',
        tileColor: 'lego-72',
        backRailSide: 'south',
        singleSlopeFacing: 0,
      })
    })
  }

  if (slot === 'pilgrimageWetland') {
    // Light-architecture restraint: keep the marsh open and spacious.
    // 1. North bank west quay & lone timber beacon lamp overlooking the reeds.
    remodel('struct-xy-atlas-wetland-marsh', 'xy-atlas-wetland-long-quay', (b) => {
      buildWatersideQuay(b, {
        x0: -20,
        x1: -10,
        z0: 2,
        z1: 6,
        y0: 0.4,
        stepSide: '+z',
        stoneColor: 'gray',
        trimColor: 'tan',
        bollards: [[-20, 2], [-12, 2]],
      })
      buildLanternPost(b, { x: -8, z: 2, y0: 0.4, style: 'timber', heightCourses: 3 })
    })

    // 2. South bank east lotus-watching pavilion (x=10..16, z=58..62): slender
    // single-slope shelter facing north across Lotus Bend.
    remodel('struct-xy-atlas-wetland-reeds', 'xy-atlas-wetland-long-pavilion', (b) => {
      buildStiltPavilion(b, {
        x0: 10,
        z0: 58,
        width: 6,
        depth: 4,
        y0: 0.4,
        pillarCourses: 5,
        deckColor: 'tan',
        pillarColor: 'brown',
        tileColor: 'lego-72',
        backRailSide: 'south',
        singleSlopeFacing: 0,
      })
    })
  }

  if (slot === 'reedFerry') {
    // 1. North bank east waterside quay (x=6..14, z=13..17) & south bank west
    // mooring apron (x=-14..-6, z=51..55), strengthening the ferry landing rhythm.
    remodel('struct-xy-reed-levee-signs', 'xy-reed-long-quays', (b) => {
      buildWatersideQuay(b, {
        x0: 5,
        x1: 11,
        z0: 14,
        z1: 18,
        y0: 0.4,
        stepSide: '+z',
        stoneColor: 'gray',
        trimColor: 'tan',
        bollards: [[5, 14], [9, 14]],
      })
      buildWatersideQuay(b, {
        x0: -14,
        x1: -6,
        z0: 51,
        z1: 55,
        y0: 0.4,
        stepSide: '-z',
        stoneColor: 'gray',
        trimColor: 'tan',
        bollards: [[-14, 53], [-8, 53]],
      })
      // Asymmetric beacon lamps marking the north customs quay and willow island
      buildLanternPost(b, { x: 6, z: 2, y0: 0.4, style: 'timber', heightCourses: 3 })
      buildLanternPost(b, { x: -8, z: 28, y0: 0.4, style: 'stone', heightCourses: 2 })
    })
  }

  if (slot === 'lanternForest') {
    // 1. Western trailhead stone screen wall & stone lamp (x=8..14, z=-7..-5)
    // framing the transition from Courier Garden into the pine shadow.
    remodel('struct-xy-atlas-lantern-lamps', 'xy-atlas-lantern-long-entry', (b) => {
      b.plateFloor(4, 12, 4, 6, 0, 'green', { tag: 'floor' })
      buildScreenWall(b, {
        axis: 'x',
        fixed: 4,
        from: 6,
        to: 12,
        y0: 0.4,
        courses: 3,
        baseColor: 'gray',
        wallColor: 'tan',
        copingColor: 'lego-72',
        window: { from: 8, to: 10, yOffset: 1, heightCourses: 1 },
      })
      buildLanternPost(b, { x: 4, z: 4, y0: 0.4, style: 'stone', heightCourses: 2 })
    })

    // 2. Mid-glade creek-view pavilion (x=20..26, z=4..8): light single-slope
    // timber shelter overlooking the stream between Pine Fork and White Ford.
    remodel('struct-xy-atlas-lantern-shelter', 'xy-atlas-lantern-long-exit', (b) => {
      b.plateFloor(22, 26, 4, 8, 0, 'green', { tag: 'floor' })
      buildStiltPavilion(b, {
        x0: 20,
        z0: 4,
        width: 6,
        depth: 4,
        y0: 0.4,
        pillarCourses: 5,
        deckColor: 'tan',
        pillarColor: 'brown',
        tileColor: 'lego-72',
        backRailSide: 'west',
        singleSlopeFacing: 1,
      })
      b.plateFloor(22, 24, 8, 10, 0, 'green', { tag: 'floor' })
      buildLanternPost(b, { x: 22, z: 8, y0: 0.4, style: 'stone', heightCourses: 2 })
    })
  }

  return { ...district, bricks, structures, steps }
}

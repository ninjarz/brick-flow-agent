import { ArchitectureBuilder } from '../lib/brickArchitecture'
import type { PlacedBrick } from '../types/bricks'
import type { LongRoadDistrict } from './journeyWestLongRoad'

type West = 'cloud' | 'stone' | 'pass' | 'refuge' | 'sunset' | 'terminus'
const roof = { tag: 'roof' } as const
const rounded = (n: number) => Math.round(n * 10) / 10

/** Only the long-road catalogue uses this version; small standalone fixtures
 * keep their original coordinates. IDs of existing bricks and beats survive. */
export function expandWesternDistrict<T extends LongRoadDistrict>(slot: West, district: T): T {
  const bricks = district.bricks.map(p => ({ ...p, pose: { ...p.pose } }))
  const lookup = new Map(bricks.map(p => [p.id, p]))
  const structures = district.structures.map(s => ({ ...s, brickIds: [...s.brickIds], roofBrickIds: s.roofBrickIds?.slice() }))
  const steps = district.steps.map(s => ({ ...s, brickIds: [...s.brickIds] }))
  const prefix = ['sunset', 'terminus'].includes(slot) ? 'xy-atlas-' + slot : 'xy-' + slot
  function remodel(key: string, edit: (b: ArchitectureBuilder, original: PlacedBrick[], lid: Set<string>) => void) {
    const s = structures.find(s => s.id === 'struct-' + prefix + '-' + key)!
    const step = steps.find(k => k.brickIds[0] === s.brickIds[0])!
    const b = new ArchitectureBuilder(prefix + '-long-' + key)
    edit(b, s.brickIds.map(id => lookup.get(id)!), new Set(s.roofBrickIds))
    bricks.push(...b.bricks)
    const ids = b.bricks.map(p => p.id)
    s.brickIds.push(...ids); step.brickIds.push(...ids)
    const addedRoof = b.getRoofBrickIds()
    if (addedRoof.length) s.roofBrickIds = [...(s.roofBrickIds ?? []), ...addedRoof]
  }
  function lift(b: ArchitectureBuilder, parts: PlacedBrick[], lid: Set<string>, xs: number[], zs: number[], y: number, courses: number) {
    for (const p of parts) if (lid.has(p.id)) p.pose.yStud = rounded(p.pose.yStud + courses * 1.2)
    for (const x of xs) for (const z of zs)
      b.pillar({ x, z, y0: y, courses, color: 'brown', capitalColor: 'tan' })
  }
  if (slot === 'stone') {
    remodel('masons', (b, parts) => {
      for (const p of parts) p.pose.zStud -= 40
      b.plateFloor(-68, -64, -62, -35, 0, 'tan')
      b.plateFloor(-64, -60, -62, -58, 0, 'tan')
    })
    remodel('inn', (b, parts, lid) => {
      // Keep the register and its approach. Push only the rear wall back;
      // a lower parallel roof covers the new dining room behind the high nave.
      for (const p of parts) if (!lid.has(p.id) && p.pose.zStud === 25 && p.pose.yStud > 0) p.pose.zStud += 12
      // Original wall returns ended against the old back wall at z=25.
      b.plateFloor(-78, -54, 27, 39, 0, 'tan')
      for (const x of [-77, -57]) b.wallSegment({
        axis: 'z', fixed: x, from: 25, to: 37, y0: .4, courses: 6,
        color: 'tan', openings: [{ from: 29, to: 35, yStart: 2.8, yEnd: 6.4 }]
      })
      for (const x of [-77, -57]) b.pillar({ x, z: 23, y0: 7.6, courses: 8, color: 'brown' })
      // The lantern brackets hang from the raised front lintel.
      for (const p of parts) if (lid.has(p.id) || (p.pose.zStud === 10 && p.pose.yStud >= 5.6)) p.pose.yStud = rounded(p.pose.yStud + 9.6)
      for (const x of [-77, -71, -63, -57]) b.pillar({ x, z: 13, y0: 7.6, courses: 8, color: 'brown' })
      // Three short red-lacquer transoms mark the higher public dining hall.
      // The recessed rear bedroom wing keeps its own lower eave.
      for (const [from, to] of [[-75, -71], [-69, -63], [-61, -57]])
        b.wallSegment({
          axis: 'x', fixed: 14, from, to, y0: 12.4, courses: 4, thickness: 1, color: (_, row) => row === 3 ? 'brown' : 'red',
          openings: [{ from: from + 1, to: to - 1, yStart: 13.6, yEnd: 16 }]
        })
      b.spanningDeck(-78, -54, 26, 38, 7.6, 'brown', roof)
      for (let x = -78; x < -54; x += 4) for (const z of [26, 28, 30, 32, 34, 36])
        b.place('slope-2x4', 'red', x, 8.4, z, z < 32 ? 0 : 2, roof)
    })
  }
  if (slot === 'cloud') {
    for (const [key, x0, x1] of [['reading-room', -45, -29], ['warming-room', -66, -46]] as const) remodel(key, (b, parts, lid) => {
      for (const p of parts) if (!lid.has(p.id) && p.pose.zStud === -37 && p.pose.yStud >= 4.4) p.pose.zStud -= 6
      // Move the reading desk with its open ledger, leaving a clear aisle
      // between the old benches and the new rear reading bay.
      if (key === 'reading-room') for (const p of parts) {
        if (p.pose.zStud === -35 && p.pose.xStud >= -40 && p.pose.xStud <= -33 && p.pose.yStud >= 4.4 && p.pose.yStud <= 6 && !lid.has(p.id)) p.pose.zStud -= 6
      }
      b.plateFloor(x0, x1, -43, -37, 0, 'gray')
      for (const from of [x0, x0 + 8, x1 - 2]) b.wallSegment({ axis: 'z', fixed: from, from: -43, to: -37, y0: .4, courses: 3, color: 'gray' })
      b.plateFloor(x0, x1, -43, -37, 4, 'tan')
      for (const x of [x0, x1 - 2]) b.wallSegment({ axis: 'z', fixed: x, from: -41, to: -35, y0: 4.4, courses: 6, color: 'tan' })
      b.spanningDeck(x0, x1, -43, -37, 11.6, 'brown', roof)
      for (let x = x0; x < x1; x += 2) for (let z = -43; z < -37; z += 2)
        b.place('slope-2x2', key === 'warming-room' ? 'black' : 'lego-72', x, 12.4, z, 0, roof)
    })
    remodel('relay-hall', (b, parts, lid) => {
      for (const p of parts) if (!lid.has(p.id) && p.pose.zStud === 23 && p.pose.yStud >= .4) p.pose.zStud += 8
      b.plateFloor(-81, -53, 29, 33, 0, 'tan')
      lift(b, parts, lid, [-80, -74, -60, -54], [12, 21], 7.6, 9)
      // Clerestory screens above the service aisle join the original four
      // column pairs without closing the new walk behind the ledger desk.
      for (const [from, to] of [[-78, -74], [-72, -60], [-58, -54]]) {
        b.wallSegment({
          axis: 'x', fixed: 21, from, to, y0: 12.4, courses: 5, thickness: 1,
          color: (_, row) => row === 0 || row === 4 ? 'brown' : 'white',
          openings: [{ from: from + 1, to: to - 1, yStart: 13.6, yEnd: 17.2 }]
        })
      }
      b.wallSegment({ axis: 'x', fixed: 21, from: -67, to: -66, thickness: 1, y0: 13.6, courses: 3, color: 'brown' })
      b.spanningDeck(-81, -53, 24, 33, 7.6, 'brown', roof)
      for (let x = -81; x < -53; x += 4) for (const z of [25, 27, 29, 31])
        b.place('slope-2x4', 'lego-72', x, 8.4, z, 2, roof)
    })
    remodel('gatehouse', (b, parts, lid) => {
      for (const p of parts) if (!lid.has(p.id) && [-2, -5, 3].includes(p.pose.zStud) && p.pose.yStud >= 6.8) p.pose.yStud = rounded(p.pose.yStud + 9.6)
      lift(b, parts, lid, [-19, -13], [-7, 4], 8.8, 8)
    })
  }
  if (slot === 'pass') {
    // The gate straddles the existing western road: its lintel clears a six-stud lane.
    // One crenellated watchhouse and one lower signal wing, not two identical towers.
    remodel('approach', (b) => {
      for (const z of [-8, 3]) {
        b.plateFloor(-96, -88, z, z + 5, 0, 'gray')
        for (const x of [-96, -90]) for (const zz of [z, z + 3]) {
          b.pillar({ x, z: zz, y0: .4, courses: 8, color: 'gray', baseColor: 'lego-72', capitalColor: 'brown' })
        }
      }
      b.spanningDeck(-96, -88, -8, 8, 10, 'brown', roof)
      for (const z of [-8, 3]) {
        const courses = z < 0 ? 9 : 5
        for (const x of [-96, -90]) for (const zz of [z, z + 3])
          b.pillar({ x, z: zz, y0: 10.8, courses, color: 'tan', baseColor: 'brown', capitalColor: 'red', tag: 'roof' })
        const cap = 10.8 + courses * 1.2
        b.spanningDeck(-96, -88, z, z + 5, cap, 'lego-72', roof)
        for (const x of [-96, -92]) for (const zz of [z, z + 3])
          b.place('slope-2x4', 'lego-72', x, cap + .8, zz, zz === z ? 0 : 2, roof)
        b.place('brick-1x6', 'brown', -95, cap + 2, z + 1, 0, roof)
        b.place('cone-1x1-stop', 'yellow', -94, cap + 3.2, z + 1, 0, roof)
      }
    })
    remodel('shelter', (b, parts, lid) => lift(b, parts, lid, [-71, -65], [14, 21], 14, 5))
  }
  if (slot === 'stone') remodel('scales', (b, parts, lid) => lift(b, parts, lid, [-23, -19, -11, -7], [-26, -16], 6.4, 4))
  // The south guardrail moves to the edge of each widened deck; the old bay
  // remains usable rather than becoming a fenced-off decorative appendage.
  if (slot === 'sunset') remodel('bridge', (b, parts) => {
    for (const p of parts) if (p.pose.zStud === 27 && p.pose.yStud >= 5.2) p.pose.zStud += 2
    for (const x of [-58, -42]) {
      if (x === -58) b.place('plate-2x2', 'gray', x, 0, 28)
      b.place('plate-2x2', 'gray', x, .4, 28)
      b.pillar({ x, z: 28, y0: .8, courses: 3, color: 'brown' })
    }
    b.spanningDeck(-58, -40, 28, 30, 4.4, 'brown', { tag: 'floor' })
  })
  if (slot === 'terminus') remodel('rain', (b, parts) => {
    for (const p of parts) if (p.pose.zStud === 3 && p.pose.yStud >= 1.2) p.pose.zStud += 2
    for (let x = -40; x < -24; x += 4) {
      if (x === -32 || x === -28) b.place('plate-2x2', 'gray', x, .4, 4)
      b.place('plate-2x4', 'tan', x, .8, 4)
    }
  })
  if (slot === 'stone') remodel('river', (b, parts) => {
    for (const p of parts) if (p.pose.zStud === 4 && p.pose.yStud >= 4) p.pose.zStud += 4
    for (const x of [-44, -36]) {
      for (const z of [5, 7]) {
        b.place('brick-2x2', 'gray', x, .4, z)
        b.place('brick-2x2', 'gray', x, 1.6, z)
        b.place('plate-2x2', 'gray', x, 2.8, z)
        b.place('plate-2x2', 'gray', x, 3.2, z)
        b.place('plate-2x8', 'gray', x, 3.6, z)
      }
    }
  })
  if (slot === 'cloud') remodel('water-court', (b, parts, lid) => lift(b, parts, lid, [-51, -35], [17, 23], 6.4, 4))
  if (slot === 'sunset') remodel('weather', (b, parts, lid) => lift(b, parts, lid, [-27, -14], [19, 29], 8, 9))
  if (slot === 'sunset') {
    remodel('hostel', (b, parts, lid) => {
      for (const p of parts) if (lid.has(p.id)) p.pose.yStud = rounded(p.pose.yStud + 6)
      for (const x of [-82, -64]) for (const z of [-29, -18]) b.pillar({ x, z, y0: 10.4, courses: 5, color: 'gray' })
      for (const x of [-78, -68]) b.pillar({ x, z: -18, y0: 10.4, courses: 5, color: 'brown' })
    })
    remodel('tea', (b, parts, lid) => {
      for (const p of parts) if (lid.has(p.id)) p.pose.yStud = rounded(p.pose.yStud + 4.8)
      b.wallSegment({ axis: 'z', fixed: -12, from: -25, to: -21, y0: 8, courses: 4, color: 'gray' })
      for (const [x, z] of [[-31, -27], [-31, -19], [-25, -17], [-17, -17], [-12, -17], [-12, -29]])
        b.pillar({ x, z, y0: 8, courses: 4, color: 'brown', capitalColor: 'tan' })
    })
  }
  if (slot === 'terminus') remodel('hall', (b, parts, lid) => lift(b, parts, lid, [-68, -59, -52], [-28, -16], 9.6, 6))
  if (slot === 'refuge') {
    for (const [key, edge, material] of [['road', 5, 'gray'], ['pond', 26, 'brown']] as const) remodel(key, (b, parts) => {
      for (const p of parts) if (p.pose.zStud === edge - 1 && [-54, -50].includes(p.pose.xStud) && p.pose.yStud >= 1.6) p.pose.zStud += 4
      for (const z of [edge, edge + 2]) {
        for (const x of [-54, -48]) for (const y of [.4, .8]) b.place('plate-2x2', 'gray', x, y, z)
        b.place('plate-2x8', material, -54, 1.2, z)
      }
    })
    remodel('market', (b, parts, lid) => {
      lift(b, parts, lid, [-76, -66], [17, 27], 6.4, 4)
      // Open grain-delivery bay: the existing east aisle passes the granary
      // wall and joins the yard. The low south eave shades the pack loads.
      b.plateFloor(-78, -70, 33, 39, 0, 'tan')
      for (const x of [-78, -72]) for (const z of [33, 37])
        b.pillar({ x, z, y0: .4, courses: 5, color: 'brown', capitalColor: 'red' })
      b.spanningDeck(-78, -70, 33, 39, 6.4, 'brown', roof)
      for (let x = -78; x < -70; x += 4) for (const z of [33, 35, 37])
        b.place('slope-2x4', 'red', x, 7.2, z, 2, roof)
    })
  }
  if (slot === 'refuge') remodel('tea', (b, parts, lid) => lift(b, parts, lid, [-40, -30, -20], [16, 28], 7.6, 5))
  if (slot === 'pass') remodel('wayside', (b, parts, lid) => {
    lift(b, parts, lid, [-27, -7], [12, 24], 7.6, 5)
    for (const x of [-27, -7]) b.wallSegment({ axis: 'z', fixed: x, from: 16, to: 20, y0: 7.6, courses: 5, color: 'tan' })
  })
  const reposition = (p: T['anchors'][number]) => slot === 'stone' && ['xy-stone-mason', 'xy-stone-stone-turn'].includes(p.id) ? { ...p, z: p.z - 40 } : p
  // Keep the authored approach on the new cart lane, not thirty studs of bare ground.
  const routes = district.routes.map(route => route.map(reposition))
  return { ...district, bricks, structures, steps, anchors: district.anchors.map(reposition), routes }
}

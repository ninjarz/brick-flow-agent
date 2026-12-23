import { ArchitectureBuilder, ARCH_BRICK_H as H } from '../lib/brickArchitecture'
import { JOURNEY_WEST_MAP_BOUNDS } from './worldScenarioJourneyWest'

// The north annex increases the authored Z extent. Close that strip
// with real rock; do not change the sandbox's implicit floor or the removable
// fire wall. The latter belongs to M12, not to this permanent escarpment.
export function buildLongRoadRidge(zh: boolean, northernEdge = -96) {
  const b = new ArchitectureBuilder('xy-north-divide')
  const start = -96
  const end = JOURNEY_WEST_MAP_BOUNDS.minZ
  // The cold summit faces the book court. Across the saddle the broken lava
  // lip turns west, exposing a short vein towards the old double crater.
  const profile = [
    // west shoulder, west crest, east crest, east shoulder (brick courses)
    [0, 0, 0, 1], [1, 0, 2, 2], [1, 1, 4, 3], [2, 2, 6, 4],
    [3, 2, 5, 3], [2, 1, 3, 3], [2, 0, 2, 2], [1, 0, 1, 1],
    [0, 0, 0, 0], [0, 1, 0, 1], [2, 1, 0, 1], [3, 3, 1, 1],
    [4, 4, 2, 2], [3, 2, 1, 2], [2, 1, 2, 3], [2, 1, 1, 2], [3, 1, 1, 2],
  ] as const
  if (start + profile.length * 2 !== end) throw new Error('Long Road ridge no longer meets the north pass')
  // Two staggered longitudinal rows tie the transverse ribs together.
  for (const x of [-10, -8]) {
    const lead = x === -10 ? 2 : 0
    for (let z = start + lead; z < end - 2 + lead; z += 8) {
      b.place('brick-2x8', 'lego-72', x, 0, z, 1)
    }
    // A longer first foundation brick ties the old summit to its northern
    // continuation. It keeps the same ID and occupies the old socket.
    if (lead && northernEdge <= start - 2) b.place('brick-2x4', 'gray', x, 0, start - 2, 1)
    else if (lead && northernEdge === start - 1) b.place('brick-2x3', 'gray', x, 0, start - 1, 1)
    else b.place('brick-2x2', 'gray', x, 0, lead ? start : end - 2)
  }
  for (const [i, [west, westPeak, eastPeak, east]] of profile.entries()) {
    const z = start + 2 * i
    // The solid four-stud keel remains six courses high even in the saddle.
    for (let level = 1; level < 6; level++) {
      const glow = i >= 10 && i <= 13 && level === (i < 12 ? 4 : 5)
      const tone = glow ? 'red' : level < 3 ? 'black' : 'gray'
      if (level === west || level === east) {
        const both = level === west && level === east
        b.place(both ? 'brick-2x8' : 'brick-2x4', tone, level === west ? -12 : -8, level * H, z)
        if (!both) b.place('brick-2x2', tone, level === west ? -8 : -10, level * H, z)
      } else {
        b.place('brick-2x4', tone, -10, level * H, z)
      }
    }
    for (const [x, h, rot] of [[-12, west, 3], [-6, east, 1]] as const) {
      if (!h) continue
      for (let level = 0; level < h; level++) {
        b.place('brick-2x2', level === 0 ? 'black' : 'gray', x, H * level, z)
      }
      b.place('slope-2x2', h > 2 ? 'gray' : 'green', x, (h + 1) * H, z, rot)
    }
    for (const [x, h, rot] of [[-10, westPeak, 3], [-8, eastPeak, 1]] as const) {
      for (let level = 0; level < h; level++) {
        const tone = level === 0 && i > 10 && x === -8 ? 'trans-orange' : level < 3 ? 'black' : 'gray'
        b.place('brick-2x2', tone, x, (6 + level) * H, z)
      }
      b.place(h >= 4 ? 'slope-2x2x3' : 'slope-2x2', h >= 4 ? 'black' : 'gray', x, (6 + h) * H, z, rot)
    }
  }
  // The historic hot ridge and its IDs stay intact. New terrain north of
  // the original -96 seam is a cold rock tongue, not another lava gate.
  appendColdRidgeKeel(b, -10, northernEdge, start, true)
  const id = 'struct-xy-north-divide'
  const name = zh ? '断烬岭' : 'Cinder Divide'
  const description = zh ? '北峰背阴处已冷，靠山口的岩缝还透着火。' : 'The northern summit has cooled, but embers still glow in the cracks towards the pass.'
  const brickIds = b.bricks.map(piece => piece.id)
  return {
    bricks: b.bricks,
    structure: { id, name, description, brickIds },
    step: { id: 'step-' + id, title: zh ? '搭建断烬岭' : 'Build the Cinder Divide', description, brickIds },
  }
}

/** Permanent southern escarpment for the wetland annex. The baking red fold
 * breaks into three unequal teeth; the shoulders lower towards the marsh.
 * No extra gate or movement bound is added to the world. */
export function buildLongRoadSouthRidge(zh: boolean) {
  const b = new ArchitectureBuilder('xy-south-divide')
  const start = JOURNEY_WEST_MAP_BOUNDS.maxZ
  const end = 110
  const peaks = [
    2, 4, 6, 5, 3, 1, 0, 1, 2, 4,
    3, 1, 0, 0, 1, 3, 4, 6, 5, 4,
    2, 1, 0, 1, 2, 3, 3, 2, 1, 0,
  ] as const
  if (start + peaks.length * 2 !== end) throw new Error('Long Road south ridge no longer meets the wetlands')
  // Fit a staggered bed at the north joint, without overlapping old rock.
  for (const x of [-10, -8]) {
    let z = start
    if (x === -10) {
      b.place('brick-2x2', 'black', x, 0, z)
      z += 2
    }
    for (; z + 8 <= end; z += 8) b.place('brick-2x8', 'lego-72', x, 0, z, 1)
    b.place(x === -10 ? 'brick-2x2' : 'brick-2x4', 'gray', x, 0, z, 1)
  }
  for (const [i, peak] of peaks.entries()) {
    const z = start + 2 * i
    const flowsEast = i < 12 || i >= 22
    const shoulder = flowsEast ? -6 : -12
    const crest = flowsEast ? -8 : -10
    const shoulderHeight = Math.min(4, Math.floor((peak + 1) / 2))
    for (let k = 1; k < 6; k++) {
      const vein = (i >= 2 && i <= 11 && k === 5 - Math.floor((i - 2) / 3)) ||
        (i >= 17 && i <= 21 && k === 4 - Math.floor((i - 17) / 2))
      const tone = vein ? 'red' : k === 2 || k === 5 ? 'black' : 'gray'
      if (k === shoulderHeight) {
        // Each ledge is keyed into the keel; none floats as a decoration.
        b.place('brick-2x4', tone, flowsEast ? -8 : -12, k * H, z)
        b.place('brick-2x2', tone, flowsEast ? -10 : -8, k * H, z)
      } else {
        b.place('brick-2x4', tone, -10, k * H, z)
      }
    }
    if (shoulderHeight > 0) {
      for (let k = 0; k < shoulderHeight; k++) {
        b.place('brick-2x2', k === 0 ? 'black' : 'brown', shoulder, k * H, z)
      }
      b.place('slope-2x2', 'gray', shoulder, (shoulderHeight + 1) * H, z, flowsEast ? 1 : 3)
    }
    for (let k = 0; k < peak; k++) {
      b.place('brick-2x2', k === 0 && i < 7 ? 'trans-orange' : 'gray', crest, (6 + k) * H, z)
    }
    b.place('slope-2x2', peak > 3 ? 'black' : 'gray', crest, (6 + peak) * H, z, flowsEast ? 1 : 3)
    if (i === 5 || i === 12 || i === 18 || i === 24) {
      b.place('slope-2x2', 'dark-gray', flowsEast ? -10 : -8, 6 * H, z, flowsEast ? 3 : 1)
    }
  }
  const id = 'struct-xy-south-divide'
  const name = zh ? '赤脊南麓' : 'South Ash Bluffs'
  const description = zh ? '三道参差的焦岩折向湿地，火光只剩几丝。' : 'Three unequal ash bluffs bend toward the marsh, with the last embers in their seams.'
  const brickIds = b.bricks.map(piece => piece.id)
  return {
    bricks: b.bricks,
    structure: { id, name, description, brickIds },
    step: { id: 'step-' + id, title: zh ? '搭建赤脊南麓' : 'Build the South Ash Bluffs', description, brickIds },
  }
}

/** Four studs wide and six courses high; even an odd final stud has a
 * physical cross-section. Keep the neutral, stocked mould palette. */
export function appendColdRidgeKeel(b: ArchitectureBuilder, x: number, start: number, end: number, keyedSeam = false) {
  if (start >= end) return
  // Stagger the two foundation rows across adjoining transverse strata;
  // otherwise each 2-stud slice is an isolated stack beside its neighbours.
  for (const [lane, lead] of [[x, 0], [x + 2, 2]]) {
    const limit = keyedSeam && lane === x ? Math.max(start, end - 2) : end
    for (let z = start; z < limit;) {
      const piece = Math.min(z === start && lead ? lead : 4, limit - z)
      const run = piece >= 4 ? 4 : piece >= 2 ? 2 : 1
      b.place(run === 4 ? 'brick-2x4' : run === 2 ? 'brick-2x2' : 'brick-1x2', 'black', lane, 0, z, run === 4 ? 1 : 0)
      z += run
    }
  }
  for (let z = start; z < end;) {
    const width = Math.min(2, end - z)
    for (let course = 1; course < 6; course++)
      b.place(width === 2 ? 'brick-2x4' : 'brick-1x4', course < 3 ? 'black' : 'gray', x, course * H, z)
    z += width
  }
  // Cross-bond the top skin as well: truncated end bays must not split
  // into independent towers when both foundation rows meet the end joint.
  b.spanningDeck(x, x + 4, start, end, 6 * H, 'gray', { tag: 'floor' })
}

import type { ArchitectureBuilder } from '../lib/brickArchitecture'
import type { BrickStructure, BuildStep } from '../types/bricks'

/** Append to the completed builder: existing deterministic part IDs (and roof references)
 * do not change. Use its live occupancy map so annexes cannot intersect another shop. */
export function districtAnnex(b: ArchitectureBuilder, structures: BrickStructure[], steps: BuildStep[],
  id: string, build: () => number) {
  const group = structures.find(s => s.id === id)!
  const step = steps.find(s => s.id === 'step-' + id)!
  const start = b.bricks.length
  const cap = build()
  const extra = b.bricks.slice(start).map(p => p.id)
  // Some district builders deliberately share this array with the step.
  group.brickIds.push(...extra)
  if (step.brickIds !== group.brickIds) step.brickIds.push(...extra)
  const roof = extra.slice(cap - start)
  if (roof.length) group.roofBrickIds = [...(group.roofBrickIds ?? []), ...roof]
}

/** Preserve canonical structure/step iteration order, not assembly order. */
export function groupedDistrictParts(b: ArchitectureBuilder, groups: BrickStructure[]) {
  const byId = new Map(b.bricks.map(p => [p.id, p]))
  return groups.flatMap(g => g.brickIds.map(id => byId.get(id)!))
}

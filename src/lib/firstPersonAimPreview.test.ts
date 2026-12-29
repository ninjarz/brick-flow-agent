import { describe, expect, it } from 'vitest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { createWorldEntity } from './worldEntityCore'
import { clipTrajectoryToHostileActor, computeBreakHighlightBox } from './firstPersonAimPreview'
import { makeBrick } from './planUtils'

describe('firstPersonAimPreview', () => {
  it('clips an arrow trajectory when it intersects a hostile actor but ignores allies', () => {
    const archerDef = worldEntityDefinitionById.get('archer')!
    const shooter = createWorldEntity(archerDef, { id: 'p1', factionId: 'blue', transform: { x: 0, z: 0 } })
    const ally = createWorldEntity(archerDef, { id: 'a1', factionId: 'blue', transform: { x: 0, z: 6 } })
    const enemy = createWorldEntity(archerDef, { id: 'e1', factionId: 'red', transform: { x: 0, z: 12 } })
    const arc: [number, number, number][] = [
      [0, 3.5, 0],
      [0, 3.2, 6],
      [0, 2.4, 12],
      [0, 0.5, 16],
    ]
    const clipped = clipTrajectoryToHostileActor(arc, shooter, [shooter, ally, enemy], undefined, new Set(), 0)
    expect(clipped).toHaveLength(3)
    expect(clipped[clipped.length - 1]).toEqual([0, 2.4, 12])
  })

  it('computes rotated break highlight bounds with subtle shake', () => {
    const brick = makeBrick('brick-2x4', 'red', 2, 0, 4, 1)
    const box = computeBreakHighlightBox(brick, { widthStuds: 2, depthStuds: 4, heightStuds: 1.2 }, 0.5, 0)
    expect(box.sx).toBeCloseTo(4.06, 2)
    expect(box.sz).toBeCloseTo(2.06, 2)
    expect(box.sy).toBeCloseTo(1.26, 2)
    expect(box.x).toBeCloseTo(4, 2)
    expect(box.z).toBeCloseTo(5, 2)
  })
})

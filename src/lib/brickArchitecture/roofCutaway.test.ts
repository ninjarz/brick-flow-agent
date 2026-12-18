import { describe, expect, it } from 'vitest'
import { brickById } from '../../data/basicBricks'
import { worldEntityDefinitionById } from '../../data/worldEntityDefinitions'
import type { BrickStructure, PlacedBrick } from '../../types/bricks'
import { getBrickBounds, makeBrick } from '../planUtils'
import { createWorldEntity } from '../worldEntity'
import { seedLDrawContactHull, seedLDrawLocalBounds } from '../ldrawBounds'
import { createAutoRoofCutawayQuery, getAutoHiddenRoofBrickIds } from './roofCutaway'

const part = (id: string, x: number, y: number, z: number): PlacedBrick => ({
  ...makeBrick('brick-2x4', 'red', x, y, z), id,
})
const group = (parts: PlacedBrick[], roofs = parts): BrickStructure => ({
  id: 'hall', name: 'Hall', description: '', brickIds: parts.map(p => p.id), roofBrickIds: roofs.map(p => p.id),
})
const at = (x: number, y: number, z: number) => ({
  entities: [createWorldEntity(worldEntityDefinitionById.get('monkey-king')!, {
    id: 'actor', controller: 'player', transform: { x, y, z, rotationRadians: 0 },
  })],
  hiddenTargets: [],
})

describe('editor roof-footprint index', () => {
  it('matches direct per-brick bounds, including exact padding, rotations and repeated shapes', () => {
    const parts = [part('a', 3, 2, 8), part('b', -5, 9, 7), part('c', 17, 7, -2), part('d', 22, 13, 14)]
    parts[2].pose.rotationQuarterTurns = 1
    const c = Math.SQRT1_2
    parts[3].pose.orientationMatrix = [c, -c, 0, c, c, 0, 0, 0, 1]
    const structure = group(parts)
    const boxes = parts.map(p => getBrickBounds(p)!)
    const left = Math.min(...boxes.map(b => b.minX)) - .75, right = Math.max(...boxes.map(b => b.maxX)) + .75
    const near = Math.min(...boxes.map(b => b.minZ)) - .75, far = Math.max(...boxes.map(b => b.maxZ)) + .75
    const query = createAutoRoofCutawayQuery()
    for (const x of [left - .001, left, 0, right, right + .001]) {
      for (const z of [near - .001, near, 10, far, far + .001]) {
        expect(query([structure], parts, at(x, 0, z))).toEqual(
          x >= left && x <= right && z >= near && z <= far ? structure.roofBrickIds : [],
        )
      }
    }
  })

  it('keeps actor height, visibility, selection, group membership, undo and scene edits live', () => {
    const cap = part('roof', 0, 9, 0), top = part('wall', 0, 6, 0), far = part('far', 100, 9, 0)
    const pieces = [cap, top, far], groups = [group(pieces, [cap])]
    const query = createAutoRoofCutawayQuery()
    const a = at(1, 0, 1)
    expect(query(groups, pieces, a)).toEqual(['roof'])
    expect(query(groups, pieces, a, undefined, 'actor')).toEqual(['roof', 'wall', 'far'])
    expect(query(groups, pieces, at(1, 8, 1), undefined, 'actor')).toEqual(['roof'])
    expect(query(groups, pieces, { ...a, hiddenTargets: [{ kind: 'entity', id: 'actor' }] })).toEqual([])
    expect(query(groups, pieces, { ...a, entities: [{ ...a.entities[0], health: 0 }] })).toEqual([])
    expect(query(groups, pieces, a, 'actor')).toEqual([])
    expect(query(groups, pieces, at(50, 0, 50))).toEqual([])
    expect(query([group(pieces, [far])], pieces, a)).toEqual([])
    const moved = [part('roof', 20, 9, 0), top, far]
    expect(query(groups, moved, a)).toEqual([])
    expect(query(groups, moved, at(21, 0, 1))).toEqual(['roof'])
    expect(query(groups, pieces, a)).toEqual(['roof'])
    // A standalone authoring tool has no immutable-snapshot contract.
    expect(getAutoHiddenRoofBrickIds(groups, pieces, a)).toEqual(['roof'])
    cap.pose.xStud = 45
    expect(getAutoHiddenRoofBrickIds(groups, pieces, a)).toEqual([])
  })

  it('uses live exact mould bounds even when neither the bricks nor the structure changes', () => {
    const id = 'roof-test-streaming-mould'
    const def = { ...brickById.get('brick-1x1')!, id, partNumber: id }
    brickById.set(id, def)
    try {
      const pieces = [{ ...part('roof', 0, 8, 0), brickId: id }], groups = [group(pieces)]
      const world = at(4, 0, .5), query = createAutoRoofCutawayQuery()
      expect(query(groups, pieces, world)).toEqual([])
      seedLDrawLocalBounds(id, { minX: 0, maxX: 5, minY: 0, maxY: 1, minZ: 0, maxZ: 1 })
      expect(query(groups, pieces, world)).toEqual(['roof'])
      seedLDrawContactHull(id, [0,0,0, 1,1,1])
      expect(query(groups, pieces, world)).toEqual([])
      seedLDrawContactHull(id, [0,0,0, 6,1,1])
      expect(query(groups, pieces, world)).toEqual(['roof'])
    } finally {
      brickById.delete(id)
    }
  })
})

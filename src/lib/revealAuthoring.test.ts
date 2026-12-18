import { describe, expect, it } from 'vitest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import type { PlacedBrick } from '../types/bricks'
import { createEmptyWorldState, createWorldEntity } from './worldEntity'
import { createWorldVisibilityIndex } from './worldVisibility'
import { revealAuthoringOptions, revealAuthoringSelection } from './revealAuthoring'

describe('editor-only reveal', () => {
  it('locates a concealed unit, structure and brick without altering what exists in Play', () => {
    const guard = createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'guard' })
    const brick: PlacedBrick = { id: 'tile', brickId: 'brick-1x1', color: 'gray', pose: { xStud: 9, yStud: 0, zStud: 5, rotationQuarterTurns: 0 } }
    const plan = { bricks: [brick], structures: [{ id: 'house', name: '林间屋', description: '', brickIds: ['deleted', brick.id] }] }
    const world = createEmptyWorldState('example')
    world.entities = [guard]
    world.hiddenTargets = [{ kind: 'entity', id: guard.id }, { kind: 'structure', id: 'house' }, { kind: 'brick', id: brick.id }, { kind: 'entity', id: 'missing' }, { kind: 'entity', id: guard.id }]
    const before = JSON.stringify(world)
    const options = revealAuthoringOptions(plan, world, true)
    expect(options.map(row => row.key)).toEqual(['entity:guard', 'structure:house', 'brick:tile'])
    expect(options[1].label).toBe('建筑 · 林间屋')
    expect(options.map(({target}) => revealAuthoringSelection(plan, world, target))).toEqual([
      {kind: 'entity', id: guard.id, shot: expect.any(Object)},
      {kind: 'brick', id: brick.id, shot: expect.any(Object)},
      {kind: 'brick', id: brick.id, shot: expect.any(Object)},
    ])
    expect(revealAuthoringSelection(plan, world, {kind: 'brick', id:'not-hidden'})).toBeUndefined()
    expect(JSON.stringify(world)).toBe(before)
    const runtime = createWorldVisibilityIndex(world, plan.bricks, plan.structures)
    expect([runtime.visibleEntities, runtime.visibleBricks, runtime.visibleStructures]).toEqual([[], [], []])
  })
})

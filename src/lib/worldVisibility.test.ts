import { describe, expect, it } from 'vitest'
import type { BrickStructure, PlacedBrick } from '../types/bricks'
import { createEmptyWorldState, createWorldEntity, parseStoredWorldState } from './worldEntity'
import { createWorldObstacleIndex } from './worldObstacleIndex'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { createWorldHiddenTargetIndex, createWorldVisibilityIndex, isWorldEventVisible, isWorldStoryVisible } from './worldVisibility'

const bricks: PlacedBrick[] = [
  { id: 'public', brickId: 'brick-1x1', color: 'gray', pose: { xStud: 0, yStud: 0, zStud: 0, rotationQuarterTurns: 0 } },
  { id: 'secret', brickId: 'brick-1x1', color: 'gray', pose: { xStud: 1, yStud: 0, zStud: 0, rotationQuarterTurns: 0 } },
]
const structures: BrickStructure[] = [{ id: 'room', name: 'Room', description: '', brickIds: ['secret'] }]

describe('world visibility index', () => {
  it('reuses static scene arrays across cloned world snapshots and invalidates on edits', () => {
    const world = { ...createEmptyWorldState('plan'), hiddenTargets: [{ kind: 'structure' as const, id: 'room' }] }
    const first = createWorldVisibilityIndex(world, bricks, structures)
    const cloned = createWorldVisibilityIndex(structuredClone(world), bricks, structures)
    expect(cloned.visibleBricks).toBe(first.visibleBricks)
    expect(cloned.visibleStructures).toBe(first.visibleStructures)
    const revealed = createWorldVisibilityIndex({ ...world, hiddenTargets: [] }, bricks, structures)
    expect(revealed.visibleBricks).toBe(bricks)
    const edited = createWorldVisibilityIndex(world, bricks, [{ ...structures[0], brickIds: ['public'] }])
    expect(edited.visibleBricks.map(brick => brick.id)).toEqual(['secret'])
    const changedBricks = [bricks[0], { ...bricks[1], pose: { ...bricks[1].pose, xStud: 12 } }]
    expect(createWorldVisibilityIndex(world, changedBricks, []).visibleBricks).toBe(changedBricks)
  })

  it('reuses immutable filtered terrain through NPC-only changes and save reload', () => {
    const guard = createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'guard' })
    const world = {
      ...createEmptyWorldState('plan'), entities: [guard],
      hiddenTargets: [{ kind: 'structure' as const, id: 'room' }],
    }
    const terrain = [...bricks], rooms = [...structures]
    Object.freeze(world.hiddenTargets); Object.freeze(terrain); Object.freeze(rooms)
    const first = createWorldVisibilityIndex(world, terrain, rooms)
    const during = { ...world, hiddenTargets: [...world.hiddenTargets, { kind: 'entity' as const, id: guard.id }] }
    const hidden = createWorldVisibilityIndex(during, terrain, rooms)
    const restored = parseStoredWorldState(JSON.parse(JSON.stringify(during)), 'plan')!
    const reloaded = createWorldVisibilityIndex(restored, terrain, rooms)
    const visible = createWorldVisibilityIndex(world, terrain, rooms)
    for (const current of [hidden, reloaded, visible]) {
      expect(current.visibleBricks).toBe(first.visibleBricks)
      expect(current.visibleStructures).toBe(first.visibleStructures)
    }
    expect(hidden.visibleEntities).toEqual([])
    expect(reloaded.visibleEntities).toEqual([])
    expect(visible.visibleEntities).toEqual([guard])
    expect(first.hiddenEntityIds.size).toBe(0)
    expect(hidden.hiddenEntityIds.has(guard.id)).toBe(true)
    expect(hidden.hiddenStructureIds).toEqual(new Set(['room']))
    expect(terrain.map(b => b.id)).toEqual(['public', 'secret'])
  })

  it('compares hidden ID contents, not counts, and refreshes replaced structure objects', () => {
    const world = createEmptyWorldState('plan')
    const rooms = [...structures, { id: 'hall', name: 'Hall', description: '', brickIds: ['public'] }]
    const hide = (id: string, kind: 'brick' | 'structure' = 'structure', groups = rooms) =>
      createWorldVisibilityIndex({ ...world, hiddenTargets: [{ kind, id }] }, bricks, groups)
    const first = hide('room')
    const second = hide('hall')
    expect(first.visibleBricks.map(b => b.id)).toEqual(['public'])
    expect(second.visibleBricks.map(b => b.id)).toEqual(['secret'])
    expect(second.visibleStructures.map(s => s.id)).toEqual(['room'])
    expect(second.visibleBricks).not.toBe(first.visibleBricks)
    expect(second.visibleStructures).not.toBe(first.visibleStructures)
    const firstBrick = hide('secret', 'brick')
    expect(hide('public', 'brick').visibleBricks).not.toBe(firstBrick.visibleBricks)

    const beforeEdit = hide('room')
    const renamed = [rooms[0], { ...rooms[1], name: 'New Hall' }]
    const afterEdit = hide('room', 'structure', renamed)
    expect(afterEdit.visibleBricks).toBe(beforeEdit.visibleBricks)
    expect(afterEdit.visibleStructures).not.toBe(beforeEdit.visibleStructures)
    expect(afterEdit.visibleStructures[0]).toBe(renamed[1])
    expect(beforeEdit.visibleStructures[0]).toBe(rooms[1])

    const changedMembership = [{ ...rooms[0], brickIds: ['public'] }, rooms[1]]
    expect(hide('room', 'structure', changedMembership).visibleBricks.map(b => b.id)).toEqual(['secret'])
    expect(hide('room-v2', 'structure', [{ ...rooms[0], id: 'room-v2' }, rooms[1]]).visibleBricks.map(b => b.id)).toEqual(['public'])
  })

  it('does not carry the closed or open door geometry across a source brick replacement', () => {
    const door: PlacedBrick = { ...bricks[0], brickId: 'minecraft-oak-door', color: 'brown' }
    const closed = [door, bricks[1]]
    const opened = [{ ...door, voxelState: { open: true } }, bricks[1]]
    const world = { ...createEmptyWorldState('plan'), hiddenTargets: [{ kind: 'structure' as const, id: 'room' }] }
    const before = createWorldVisibilityIndex(world, closed, structures)
    const after = createWorldVisibilityIndex(world, opened, structures)
    const reclosed = createWorldVisibilityIndex(world, closed, structures)
    expect(after.visibleBricks).not.toBe(before.visibleBricks)
    expect(after.visibleBricks[0]).toBe(opened[0])
    expect(reclosed.visibleBricks).toBe(before.visibleBricks)
    expect(createWorldObstacleIndex(before.visibleBricks).bounds).toHaveLength(1)
    expect(createWorldObstacleIndex(after.visibleBricks).bounds).toHaveLength(0)
    expect(createWorldObstacleIndex(reclosed.visibleBricks).bounds).toHaveLength(1)
  })

  it('preserves collection identity when nothing is hidden', () => {
    const world = createEmptyWorldState('plan')
    const index = createWorldVisibilityIndex(world, bricks, structures)
    expect(index.visibleEntities).toBe(world.entities)
    expect(index.visibleBricks).toBe(bricks)
    expect(index.visibleStructures).toBe(structures)
  })

  it('expands hidden structures to their bricks and filters hidden entities', () => {
    const entity = createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'secret-guard' })
    const world = {
      ...createEmptyWorldState('plan'),
      entities: [entity],
      hiddenTargets: [
        { kind: 'entity' as const, id: entity.id },
        { kind: 'structure' as const, id: 'room' },
      ],
    }
    const index = createWorldVisibilityIndex(world, bricks, structures)
    expect(index.visibleEntities).toEqual([])
    expect(index.visibleStructures).toEqual([])
    expect(index.visibleBricks.map((brick) => brick.id)).toEqual(['public'])
    expect(index.hiddenBrickIds).toContain('secret')
  })

  it('builds the hidden target index without requiring world collections', () => {
    const index = createWorldHiddenTargetIndex([{ kind: 'structure', id: 'room' }], structures)
    expect(index.hiddenStructureIds).toEqual(new Set(['room']))
    expect(index.hiddenBrickIds).toEqual(new Set(['secret']))
  })

  it('keeps hidden participants out of visible events and stories', () => {
    const entity = createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'secret-guard' })
    const world = {
      ...createEmptyWorldState('plan'),
      entities: [entity],
      events: [
        { id: 'public-event', timeSeconds: 1, type: 'interaction' as const, actorId: 'public' },
        { id: 'actor-hidden', timeSeconds: 2, type: 'interaction' as const, actorId: 'secret-guard' },
        { id: 'target-hidden', timeSeconds: 3, type: 'interaction' as const, actorId: 'public', targetId: 'secret-guard' },
      ],
      narrative: {
        ...createEmptyWorldState('plan').narrative,
        stories: [
          { id: 'unattributed-story', title: 'Unattributed', body: 'A public tale without authored participants.', createdAtSeconds: 1, eventIds: [], characterIds: undefined, blocks: [{ type: 'narration' as const, text: 'Visible.' }], source: 'local' as const },
          { id: 'legacy-unattributed-story', title: 'Legacy Unattributed', body: 'A public tale without authored participants.', createdAtSeconds: 2, eventIds: [], source: 'local' as const },
          { id: 'block-secret', title: 'Block Secret', body: '', createdAtSeconds: 3, eventIds: [], blocks: [{ type: 'dialogue' as const, speakerId: 'secret-guard', text: 'Secret' }], source: 'local' as const },
        ],
      },
      hiddenTargets: [{ kind: 'entity' as const, id: 'secret-guard' }],
    }
    const index = createWorldVisibilityIndex(world, bricks, structures)

    expect(index.visibleEntities).toEqual([])
    expect(index.visibleEvents.map((event) => event.id)).toEqual(['public-event'])
    expect(index.visibleStories.map((story) => story.id)).toEqual(['unattributed-story', 'legacy-unattributed-story'])
    expect(isWorldEventVisible(world.events[2], index.hiddenEntityIds)).toBe(false)
    expect(isWorldStoryVisible({ characterIds: [], blocks: [], body: '' }, new Set(['public']))).toBe(true)
  })

  it('preserves event and story identity when no entities are hidden', () => {
    const world = createEmptyWorldState('plan')
    const index = createWorldVisibilityIndex(world, bricks, structures)
    expect(index.visibleEvents).toBe(world.events)
  })

  it('hides stories only when authored participants are absent', () => {
    expect(isWorldStoryVisible({
      body: 'A public tale',
      blocks: undefined,
      characterIds: undefined,
    }, new Set())).toBe(true)
  })
})

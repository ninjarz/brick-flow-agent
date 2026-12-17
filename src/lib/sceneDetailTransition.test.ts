import { describe, expect, it } from 'vitest'
import { createDefaultWorldScenario } from '../data/worldScenarios'
import { getAutoHiddenRoofBrickIds } from './brickArchitecture'
import { getVisibleSceneBricks } from './brickPlacementPreview'
import { getBrickBounds, makeBrick } from './planUtils'
import { isSameSceneDetailSource, shouldStageSceneDetail } from './sceneDetailTransition'

describe('scene detail transition', () => {
  it('does not stage the Long Road again on hiding or restoring a large temple roof', () => {
    const { plan, world } = createDefaultWorldScenario('zh-CN', 'scenario-journey-west-long-road')!
    const hall = plan.structures!.find(structure => structure.id === 'struct-xy-temple-hall')!
    const roof = plan.bricks.find(brick => brick.id === hall.roofBrickIds![0])!
    const bounds = getBrickBounds(roof)!
    const base = world.entities.find(actor => actor.health > 0)!
    const actor = { ...base, transform: { ...base.transform, x: (bounds.minX + bounds.maxX) / 2, z: (bounds.minZ + bounds.maxZ) / 2 } }
    const roofIds = getAutoHiddenRoofBrickIds(plan.structures, plan.bricks, {
      ...world, entities: [actor], hiddenTargets: [],
    }, undefined, actor.id, { includePlayerHero: false, cutawaySelectedBuilding: false })
    const source = { sourceBricks: plan.bricks, frameKey: 'long-road' }
    const cutaway = getVisibleSceneBricks(plan.bricks, new Set(roofIds), false)
    expect(plan.bricks.length - cutaway.length).toBeGreaterThan(128)
    expect(cutaway.some(brick => brick.id === roof.id)).toBe(false)
    expect(shouldStageSceneDetail(source, undefined, plan.bricks.length)).toBe(true)
    expect(isSameSceneDetailSource({ ...source }, source)).toBe(true)
    expect(shouldStageSceneDetail({ ...source }, source, cutaway.length)).toBe(false)
    const restored = getVisibleSceneBricks(plan.bricks, new Set(), false)
    expect(restored).toBe(plan.bricks)
    expect(shouldStageSceneDetail({ ...source }, source, restored.length)).toBe(false)
  })

  it('still stages a new map of the same size, and a genuinely large edit', () => {
    const bricks = Array.from({ length: 1000 }, (_, i) => makeBrick('brick-1x1', 'red', i, 0, 0))
    const current = { sourceBricks: bricks, frameKey: 'map-a' }
    expect(shouldStageSceneDetail({ sourceBricks: [...bricks], frameKey: 'map-b' }, current, 1000)).toBe(true)
    expect(shouldStageSceneDetail({ ...current, sourceBricks: bricks.slice(0, 850) }, current, 850)).toBe(true)
    expect(shouldStageSceneDetail({ ...current, sourceBricks: bricks.slice(0, 999) }, current, 999)).toBe(false)
  })

  it('does not restage the same tour stop for visibility, but does stage switching stops or exiting a tour', () => {
    const brick = makeBrick('brick-1x1', 'red', 0, 0, 0)
    const base = { sourceBricks: [brick], frameKey: 'map-a' }
    const stop = { ...base, tourIds: new Set([brick.id, 'other']), landmarkIds: [brick.id] }
    expect(shouldStageSceneDetail(stop, base, 1)).toBe(true)
    expect(shouldStageSceneDetail({ ...stop }, stop, 0)).toBe(false)
    expect(shouldStageSceneDetail({ ...stop, landmarkIds: ['other'] }, stop, 1)).toBe(true)
    expect(shouldStageSceneDetail(base, stop, 1)).toBe(true)
  })
})

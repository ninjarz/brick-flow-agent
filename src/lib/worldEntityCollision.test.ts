import { describe, expect, it } from 'vitest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { createWorldEntity } from './worldEntity'
import {
  createWorldEntityOccupancyIndex,
  findNearestAvailableWorldEntityPoint,
  queryWorldEntityOccupantIds,
  getWorldEntityCollisionRadius,
  resolveOverlappingWorldEntities,
} from './worldEntityCollision'

describe('WorldEntity collision', () => {
  it('keeps signed occupancy cells distinct across the world and adjacent columns', () => {
    const knight = worldEntityDefinitionById.get('knight')!
    const units = [-99998, -2, 2, 99998].flatMap(x =>
      [-99998, -65534, -2, 2, 65538, 99998].map(z =>
        createWorldEntity(knight, { id: `${x}/${z}`, transform: { x, z } })))
    const index = createWorldEntityOccupancyIndex(units)
    for (const unit of units) {
      expect(queryWorldEntityOccupantIds(index, unit.transform, 0)).toEqual([unit.id])
    }
  })

  it('separates a crowd onto clear ground without moving the guard post', () => {
    const definition = worldEntityDefinitionById.get('knight')!
    const first = createWorldEntity(definition, { id: 'first', transform: { x: 0, z: 0 } })
    const guard = createWorldEntity(definition, { id: 'guard', transform: { x: 0, z: 0 } })
    const [, separated] = resolveOverlappingWorldEntities([first, guard], (_entity, point) => point.x < 0.5)
    expect(separated.transform.x).toBeGreaterThanOrEqual(0.5)
    expect(separated.autonomy.home).toEqual(guard.autonomy.home)
  })

  it('uses the full box footprint when reserving vehicle space', () => {
    const catapult = createWorldEntity(worldEntityDefinitionById.get('catapult')!)
    expect(getWorldEntityCollisionRadius(catapult)).toBeCloseTo(Math.hypot(3.6, 5.6) / 2)
  })

  it('moves a placement point to the nearest non-overlapping grid position', () => {
    const knightDefinition = worldEntityDefinitionById.get('knight')!
    const existing = createWorldEntity(knightDefinition, { id: 'existing', transform: { x: 0, z: 0 } })
    const placed = createWorldEntity(knightDefinition, { id: 'placed', transform: { x: 0, z: 0 } })

    const point = findNearestAvailableWorldEntityPoint(placed, placed.transform, [existing])!
    const distance = Math.hypot(point.x - existing.transform.x, point.z - existing.transform.z)

    expect(point).toBeDefined()
    expect(distance).toBeGreaterThanOrEqual(
      getWorldEntityCollisionRadius(existing) + getWorldEntityCollisionRadius(placed) - 0.021,
    )
  })

  it('moves placement away from externally blocked world geometry', () => {
    const knight = createWorldEntity(worldEntityDefinitionById.get('knight')!, {
      transform: { x: 0, z: 0 },
    })

    const point = findNearestAvailableWorldEntityPoint(knight, knight.transform, [], {
      isBlocked: ({ x, z }) => Math.abs(x) <= 1 && Math.abs(z) <= 1,
    })

    expect(point).toBeDefined()
    expect(Math.abs(point!.x) > 1 || Math.abs(point!.z) > 1).toBe(true)
  })

  it('allows passage beneath a rampart defender and past a fallen unit', () => {
    const definition = worldEntityDefinitionById.get('knight')!
    const below = createWorldEntity(definition, { id: 'below', transform: { x: 3, z: 2 } })
    const above = createWorldEntity(definition, { id: 'above', transform: { x: 3, y: 7.2, z: 2 } })
    const fallen = { ...below, id: 'fallen', health: 0 }
    expect(findNearestAvailableWorldEntityPoint(below, below.transform, [above, fallen]))
      .toMatchObject({ x: 3, z: 2 })
  })
})

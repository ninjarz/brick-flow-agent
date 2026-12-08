import { describe, expect, it } from 'vitest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { createWorldEntity } from './worldEntity'
import {
  buildWorldEntityBatchPreview,
  copyWorldEntityToClipboard,
  cycleWorldEntityFaction,
  getWorldEntityFormationOffsets,
} from './worldEntityClipboard'

describe('worldEntityClipboard', () => {
  it('preserves faction, role, controller, and spark while resetting transient combat state', () => {
    const knight = createWorldEntity(worldEntityDefinitionById.get('knight')!, {
      id: 'knight-orig',
      name: '罗兰 2',
      factionId: 'red',
      controller: 'ai',
      transform: { x: 4, y: 2.4, z: -6, rotationRadians: Math.PI / 2 },
    })
    knight.health = 10
    knight.behaviorState = 'attacking'
    knight.activeCommand = { type: 'attack', target: { kind: 'entity', id: 'enemy-1' } }
    knight.speech = { message: 'attack', text: '冲锋！', expiresAtSeconds: 10 }
    knight.combat = {
      cooldownRemainingSeconds: 0.8,
      isBlocking: true,
      knockdown: { startedAtSeconds: 4, directionX: 1, directionZ: 0 },
    }

    const copied = copyWorldEntityToClipboard(knight)
    expect(copied.definitionId).toBe('knight')
    expect(copied.factionId).toBe('red')
    expect(copied.controller).toBe('ai')
    expect(copied.name).toBe('罗兰')
    expect(copied.health).toBe(knight.maxHealth)
    expect(copied.transform.y).toBe(0)
    expect(copied.transform.rotationRadians).toBeCloseTo(Math.PI / 2)
    expect(copied.activeCommand).toBeUndefined()
    expect(copied.speech).toBeUndefined()
    expect(copied.behaviorState).toBe('idle')
    expect(copied.combat).toEqual({ cooldownRemainingSeconds: 0 })
    expect(copied.autonomy.decisionKey).toBeUndefined()
  })

  it('cycles factions cleanly through blue -> red -> neutral', () => {
    expect(cycleWorldEntityFaction('blue')).toBe('red')
    expect(cycleWorldEntityFaction('red')).toBe('neutral')
    expect(cycleWorldEntityFaction('neutral')).toBe('blue')
  })

  it('builds non-overlapping multi-unit formations with unique IDs and names', () => {
    const template = copyWorldEntityToClipboard(createWorldEntity(worldEntityDefinitionById.get('archer')!, {
      name: '红弓手',
      factionId: 'red',
    }))
    const offsets = getWorldEntityFormationOffsets(5, 2.2, 0)
    expect(offsets).toHaveLength(5)

    const batch = buildWorldEntityBatchPreview(template, { x: 0, z: 0 }, 5, [], () => false)
    expect(batch).toHaveLength(5)
    expect(new Set(batch.map((u) => u.id)).size).toBe(5)
    expect(new Set(batch.map((u) => u.name)).size).toBe(5)
    expect(batch.every((u) => u.factionId === 'red')).toBe(true)
    // Verify no two placed units overlap
    for (let i = 0; i < batch.length; i += 1) {
      for (let j = i + 1; j < batch.length; j += 1) {
        const dist = Math.hypot(batch[i].transform.x - batch[j].transform.x, batch[i].transform.z - batch[j].transform.z)
        expect(dist).toBeGreaterThan(1.2)
      }
    }
  })

  it('keeps batch placements inside playable ground bounds so units never snap back when simulation resumes', () => {
    const template = copyWorldEntityToClipboard(createWorldEntity(worldEntityDefinitionById.get('knight')!, {
      name: '蓝骑士',
      factionId: 'blue',
    }))
    const bounds = { minX: -15, maxX: 15, minZ: -15, maxZ: 15 }
    const batch = buildWorldEntityBatchPreview(template, { x: 40, z: -40 }, 5, [], () => false, bounds)
    expect(batch).toHaveLength(5)
    for (const unit of batch) {
      expect(unit.transform.x).toBeGreaterThanOrEqual(bounds.minX)
      expect(unit.transform.x).toBeLessThanOrEqual(bounds.maxX)
      expect(unit.transform.z).toBeGreaterThanOrEqual(bounds.minZ)
      expect(unit.transform.z).toBeLessThanOrEqual(bounds.maxZ)
    }
  })
})

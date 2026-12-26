import { describe, expect, it } from 'vitest'
import { makeBrick } from './planUtils'
import { planAtmosphereNpcReactions } from './npcAtmosphereBehavior'
import type { WorldEntity } from '../types/world'

const makeActor = (id: string, x: number, z: number, active = false): WorldEntity => ({
  id,
  definitionId: 'guard',
  name: id,
  role: 'guard',
  factionId: 'neutral',
  health: 100,
  maxHealth: 100,
  transform: { x, y: 0, z, rotationRadians: 0 },
  behaviorState: active ? 'moving' : 'idle',
  autonomy: { mode: 'autonomous', patrolOrigin: { x, y: 0, z }, patrolRadius: 10 },
  combat: { attackDamage: 10, attackRange: 2, attackCooldownSeconds: 1, lastAttackSeconds: -10 },
  activeCommand: active ? { type: 'move', target: { kind: 'waypoint', id: 'point:0,0,0' } } : undefined,
  commandQueue: [],
} as unknown as WorldEntity)

describe('npcAtmosphereBehavior', () => {
  it('guides idle NPCs under roofed shelters during rain without interrupting busy or controlled actors', () => {
    const roofBrick = makeBrick('brick-2x4', 'dark-gray', 10, 6, 10)
    const structures = [{ id: 'pavilion', name: 'Pavilion', description: '', brickIds: [roofBrick.id], roofBrickIds: [roofBrick.id] }]
    const posted = makeActor('posted', 0, 0)
    posted.autonomy.holdPositionWhenIdle = true
    const entities = [
      posted,
      makeActor('idle-1', 0, 0, false),
      makeActor('busy-1', 2, 0, true),
      makeActor('player-1', 1, 2, false),
    ]
    const reactions = planAtmosphereNpcReactions({
      entities,
      bricks: [roofBrick],
      structures,
      weather: 'rain',
      timeOfDay: 'noon',
      controlledEntityId: 'player-1',
      locale: 'zh-CN',
    })
    expect(reactions).toHaveLength(1)
    expect(reactions[0].entityId).toBe('idle-1')
    expect(reactions[0].command.type).toBe('move')
    expect(reactions[0].speech).toContain('下雨')
  })

  it('guides idle NPCs gently toward glowing lanterns at night', () => {
    const entities = [makeActor('stroller', 0, 0, false)]
    const reactions = planAtmosphereNpcReactions({
      entities,
      bricks: [],
      nightLights: [{ x: 10, y: 3, z: 4, radius: 14, haloSize: 4.5, kind: 'lantern' }],
      weather: 'clear',
      timeOfDay: 'night',
      locale: 'en-US',
    })
    expect(reactions).toHaveLength(1)
    expect(reactions[0].entityId).toBe('stroller')
    expect(reactions[0].speech).toContain('lanterns')
  })
})

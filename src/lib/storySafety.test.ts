import { expect, it } from 'vitest'
import { createDefaultWorldScenario } from '../data/worldScenarios'
import { startWorldScenario } from './worldScenarioImport'
import { deletionImpact, retryStoryPath } from './storySafety'
import { getWorldStoryActions } from './worldStoryActions'
import type { WorldState } from '../types/world'

const opening = () => startWorldScenario(createDefaultWorldScenario('zh-CN', 'scenario-border-tavern')!)!

it('warns about referenced actors without altering the selection', () => {
  const { world, plan } = opening()
  const actor = world.entities.find(e => e.controller === 'player')!
  const ids = new Set([actor.id])
  expect(deletionImpact(world, plan, ids).length).toBeGreaterThan(0)
  expect([...ids]).toEqual([actor.id])
  expect(deletionImpact(world, plan, new Set(['unrelated']))).toEqual([])
})

it('offers retry only for a sustained block and preserves the quest and command', () => {
  const { world, plan } = opening()
  const action = getWorldStoryActions(world, plan.structures)[0]
  if (!('target' in action.command)) throw Error('expected targeted action')
  const target = action.command.target
  const blocked: WorldState = { ...world, elapsedSeconds: 10,
    entities: world.entities.map(e => e.id === action.actorId ? {
      ...e, activeCommand: action.command,
      navigation: { status: 'blocked', path: [], pathIndex: 0, target, blockedSinceSeconds: 1 },
    } : e) }
  expect(getWorldStoryActions({ ...blocked, elapsedSeconds: 2 }, plan.structures)[0].blockedActorId).toBeUndefined()
  expect(getWorldStoryActions(blocked, plan.structures)[0].blockedActorId).toBe(action.actorId)
  expect(retryStoryPath(blocked, action.actorId, 'stale')).toBe(blocked)
  const retried = retryStoryPath(blocked, action.actorId, target.id)
  const actor = retried.entities.find(e => e.id === action.actorId)!
  expect(actor.navigation.status).toBe('idle')
  expect(actor.activeCommand).toBe(action.command)
  expect(retried.scenarios).toBe(world.scenarios)
})

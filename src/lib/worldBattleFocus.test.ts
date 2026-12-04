import { expect, it } from 'vitest'
import type { WorldEvent } from '../types/world'
import { findWorldBattleFocus } from './worldBattleFocus'

it('frames clustered fighting while ignoring old combat and hidden actors', () => {
  const hit = (id: string, x: number, timeSeconds: number, type: WorldEvent['type'] = 'damage'): WorldEvent => ({
    id, timeSeconds, type, actorId: id, impactPoint: { x, y: 2, z: 1 },
  })
  const events = [
    hit('old', -80, 10, 'structure-hit'),
    hit('left', -2, 19), hit('right', 2, 19), hit('center', 0, 19),
    hit('isolated', 40, 20, 'defeated'),
    hit('hidden', 90, 20, 'structure-hit'),
  ]
  expect(findWorldBattleFocus(events, [], 20, new Set(['hidden']))).toEqual({ x: 0, y: 3.5, z: 1 })
  expect(findWorldBattleFocus(events, [], 27, new Set())).toBeUndefined()
})

import { expect, it } from 'vitest'
import type { WorldEvent } from '../types/world'
import { findWorldBattleFocus, getBattleShotDistance, sampleBattleFocus, type PendingBattleFocus } from './worldBattleFocus'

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
  const shot = findWorldBattleFocus(events, [], 20, new Set(['hidden']))
  expect(shot).toMatchObject({ x: 0, y: 3.5, z: 1 })
  expect(shot!.radius).toBeGreaterThan(6)
  expect(shot!.radius).toBeLessThan(10)
  expect(findWorldBattleFocus(events, [], 27, new Set())).toBeUndefined()
})

it('holds a shot through bursts on alternating fronts and follows sustained activity', () => {
  const current = { x: 0, y: 4, z: 0, radius: 8 }
  const right = { ...current, x: 30 }
  const left = { ...current, x: -30 }
  const frame = { point: current, movedAt: 14.5, switchedAt: 10 }
  let pending: PendingBattleFocus | undefined
  for (const [elapsed, shot] of [[14, right], [15, right], [15.5, left], [16, right], [16.5, right], [17, right]] as const) {
    const decision = sampleBattleFocus(frame, shot, elapsed, pending)
    expect(decision.frame).toBeUndefined()
    pending = decision.pending
  }
  expect(sampleBattleFocus(frame, right, 17.5, pending)).toEqual({
    frame: { point: right, movedAt: 17.5, switchedAt: 17.5 },
  })
})

it('gradually reframes movement and widening on the current front', () => {
  const current = { x: 0, y: 4, z: 0, radius: 8 }
  const frame = { point: current, movedAt: 0, switchedAt: 0 }
  const drifting = { ...current, x: 4.2 }
  const spreading = { ...current, radius: 12 }
  expect(sampleBattleFocus(frame, { ...current, x: 2 }, 6, undefined)).toEqual({})
  for (const shot of [drifting, spreading]) {
    const { pending } = sampleBattleFocus(frame, shot, 3, undefined)
    expect(sampleBattleFocus(frame, shot, 3, pending).frame).toBeUndefined()
    expect(sampleBattleFocus(frame, shot, 3.5, pending)).toEqual({ frame: { point: shot, movedAt: 3.5, switchedAt: 0 } })
  }
})

it('keeps broad clashes framed within both viewport dimensions', () => {
  const wide = getBattleShotDistance(13, 42, 16 / 9)
  const portrait = getBattleShotDistance(13, 42, 3 / 4)
  expect(wide).toBeGreaterThan(getBattleShotDistance(6, 42, 16 / 9))
  expect(portrait).toBeGreaterThan(wide)
  const horizontalHalfAngle = Math.atan(Math.tan(21 * Math.PI / 180) * 3 / 4)
  expect(Math.asin(13 / portrait)).toBeLessThan(horizontalHalfAngle)
})

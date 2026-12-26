import { expect, it } from 'vitest'
import type { WorldScenarioRuntime } from '../types/world'
import { needsPlayCheckpoint } from './playRunAutosave'

const dialogue = { graphState: { tokens: [{ status: 'dialogue' }] } } as WorldScenarioRuntime
const running = { paused: false, elapsedSeconds: 3, scenarios: [] }
const speaking = { ...running, scenarios: [dialogue] }

it('checkpoints the return to choices without saving every line or simulation tick', () => {
  expect(needsPlayCheckpoint(speaking, running)).toBe(true)
  expect(needsPlayCheckpoint(speaking, { ...speaking, scenarios: [dialogue] })).toBe(false)
  expect(needsPlayCheckpoint(running, { ...running, elapsedSeconds: 4 })).toBe(false)
})

it('preserves pause, resume and rewind checkpoints', () => {
  const paused = { ...running, paused: true }
  expect(needsPlayCheckpoint(running, paused)).toBe(true)
  expect(needsPlayCheckpoint(paused, running)).toBe(true)
  expect(needsPlayCheckpoint(running, { ...running, elapsedSeconds: 0 })).toBe(true)
})

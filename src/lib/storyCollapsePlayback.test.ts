import { expect, it } from 'vitest'
import { createStoryCollapsePlayback } from './storyCollapsePlayback'

it('plays once across repeated renders, worker clones and later sibling hides; reset starts a new playthrough', () => {
  const effects: string[] = []
  const emit = (id: string) => effects.push(id)
  const playback = createStoryCollapsePlayback()
  const cues = [{ sequence: 1, structureId: 'fire-wall' }]
  playback.consume(cues, emit)
  playback.consume(structuredClone(cues), emit)
  playback.consume([...cues, { sequence: 2, structureId: 'gate' }], emit)
  expect(effects).toEqual(['fire-wall', 'gate'])
  playback.consume(undefined, emit)
  expect(effects).toEqual(['fire-wall', 'gate'])
  playback.consume(cues, emit)
  expect(effects).toEqual(['fire-wall', 'gate', 'fire-wall'])
})

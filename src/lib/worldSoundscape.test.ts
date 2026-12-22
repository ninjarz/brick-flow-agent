import { expect, it } from 'vitest'
import { createDefaultWorldScenario } from '../data/worldScenarios'
import { LONG_ROAD_ID } from '../data/journeyWestLongRoad'
import { defaults, readLevels } from './audioMix'
import { changedCues, regionFor, storyNodes } from './worldSoundscape'

it('restores valid settings without trusting malformed levels', () => {
  expect(readLevels('broken')).toEqual(defaults)
  expect(readLevels('{"voice":0,"movement":-10,"master":300,"combat":"bad"}'))
    .toEqual({ ...defaults, voice: 0, movement: 0 })
})

it('uses occupied areas and retires the fire ambience after quenching', () => {
  expect(regionFor(['xy-area-temple'], false)).toBe('temple')
  expect(regionFor(['xy-area-black-pine'], false)).toBe('forest')
  expect(regionFor(['xy-area-banana-inner'], false)).toBe('cave')
  expect(regionFor(['xy-area-fire-front'], false)).toBe('fire')
  expect(regionFor(['xy-area-fire-front'], true)).toBe('wind')
})

it('only sounds newly fired nodes and checks their IDs against the shipped story', () => {
  const story = createDefaultWorldScenario('zh-CN', LONG_ROAD_ID)!.scenario!
  expect(story.graph.nodes.map(node => node.id)).toEqual(expect.arrayContaining(Object.values(storyNodes)))
  const saved = { fan: 1, gift: 1, quench: 0, exile: 1, depart: 1 }
  expect(changedCues(undefined, saved)).toEqual([])
  expect(changedCues(saved, saved)).toEqual([])
  expect(changedCues(saved, { ...saved, quench: 1 })).toEqual(['quench'])
})

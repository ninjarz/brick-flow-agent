import { expect, it } from 'vitest'
import type { PlacedBrick } from '../types/bricks'
import { getLinkedSceneVisuals, getTourBrickIds, resolveLinkedSceneLandmark, splitPreviewBricks } from './linkedSceneVisuals'

it('honors an explicit lightweight preview for a recognized scene, never for the normal editor', () => {
  const query = new URLSearchParams('scenario=scenario-journey-west-long-road&visual=lightweight')
  expect(getLinkedSceneVisuals(query, true)).toEqual({ view: 'borderless', lighting: 'off', deferDetailed: true })
  expect(getLinkedSceneVisuals(query, false)).toBeUndefined()
  expect(getLinkedSceneVisuals(new URLSearchParams('visual=building'), true)).toBeUndefined()
  expect(getLinkedSceneVisuals(new URLSearchParams(), true)).toBeUndefined()
})

it('opts into detail at a specific Long Road landmark only, otherwise the overview stays light', () => {
  const query = new URLSearchParams('scenario=scenario-journey-west-long-road&visual=landmark')
  expect(getLinkedSceneVisuals(query, true)).toEqual({ view: 'borderless', lighting: 'off', deferDetailed: true, landmark: 'overview' })
  query.set('landmark', 'struct-xy-atlas-market-bell')
  expect(getLinkedSceneVisuals(query, true)).toHaveProperty('landmark', 'struct-xy-atlas-market-bell')
  expect(getLinkedSceneVisuals(query, false)).toBeUndefined()
  query.set('scenario', 'scenario-odyssey-nostos')
  expect(getLinkedSceneVisuals(query, true)).toBeUndefined()
})

it('opens the same wide composition for explicit, omitted, stale, and hidden Long Road detail links', () => {
  const temple = { canonicalId: 'struct-ancient-temple', id: 'installed-temple' }
  const longRoad = 'scenario-journey-west-long-road'
  for (const requested of ['overview', null, 'does-not-exist', 'struct-hidden-stop']) {
    expect(resolveLinkedSceneLandmark(longRoad, 'landmark', requested, [temple])).toBe('overview')
  }
  expect(resolveLinkedSceneLandmark(longRoad, 'landmark', temple.canonicalId, [temple])).toBe(temple)
  expect(resolveLinkedSceneLandmark(longRoad, 'lightweight', 'overview', [temple])).toBe('overview')
  expect(resolveLinkedSceneLandmark(longRoad, 'lightweight', null, [temple])).toBeUndefined()
  expect(resolveLinkedSceneLandmark(longRoad, null, 'does-not-exist', [temple])).toBeUndefined()
  expect(resolveLinkedSceneLandmark('scenario-odyssey-nostos', 'landmark', null, [temple])).toBeUndefined()
})

it('partitions only visible installed pieces exactly once even for overlapping, stale or hidden IDs', () => {
  const visible: PlacedBrick[] = ['lane', 'bell', 'stairs', 'canal'].map(id => ({
    id, brickId: 'brick', color: 'red', pose: { xStud: 1, yStud: 2, zStud: 3, rotationQuarterTurns: 1 },
  }))
  const stops = [
    { id: 'installed-A', brickIds: ['bell', 'stairs', 'roof'] },
    { id: 'installed-B', brickIds: ['stairs', 'canal', 'missing'] },
    { id: 'not-a-stop', brickIds: ['lane'] },
  ].map(group => ({ ...group, name: group.id, description: '' }))
  const pool = splitPreviewBricks(visible, getTourBrickIds(stops, stops.slice(0, 2)))
  expect(pool.rest).toEqual([visible[0]])
  for (const ids of [stops[0].brickIds, stops[1].brickIds, ['roof'], [], ['lane']]) {
    const { selected, rest } = splitPreviewBricks(pool.selected, new Set(ids))
    const rendered = [...pool.rest, ...selected, ...rest]
    expect(rendered.length).toBe(visible.length)
    expect(visible.every(brick => rendered.includes(brick))).toBe(true)
    expect(selected.map(brick => brick.id)).toEqual(pool.selected.filter(brick => ids.includes(brick.id)).map(brick => brick.id))
  }
})

import type { WorldEntity } from '../types/world'
import { createWorldEntity } from './worldEntity'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { describe, expect, it } from 'vitest'
import { chooseCrowdedBattleSpeaker, getWorldBattleSpeechPriority, isWorldActionSpeechClose, layoutFirstPersonSpeech, layoutStorySpeech, layoutWorldSpeechBubbles, selectWorldSpeechEntities } from './worldSpeechLayout'

const overlaps = (
  left: ReturnType<typeof layoutWorldSpeechBubbles>[number]['rect'],
  right: ReturnType<typeof layoutWorldSpeechBubbles>[number]['rect'],
) => left.left < right.right && left.right > right.left && left.top < right.bottom && left.bottom > right.top

describe('world speech bubble layout', () => {
  it.each([320, 390, 1200])('reserves the entire measured multi-line box in both camera modes at %dpx', width => {
    const viewport = { width, height: 640 }
    const metric = { width: Math.min(360, width - 20), height: 92 }
    const dock = { dock: true, left: 0, right: width, top: 410, bottom: 640 }
    const actor = { left: width / 2 - 22, right: width / 2 + 22, top: 290, bottom: 385 }
    const third = layoutStorySpeech(width / 2, 330, viewport, [actor, dock], metric)
    const first = layoutFirstPersonSpeech(viewport, [dock], metric)
    for (const slot of [third, first]) {
      expect(slot?.width).toBe(metric.width)
      const rect = { ...slot!, right: slot!.left + metric.width, bottom: slot!.top + metric.height }
      expect(rect.left).toBeGreaterThanOrEqual(10)
      expect(rect.right).toBeLessThanOrEqual(width - 10)
      expect(rect.top).toBeGreaterThanOrEqual(0)
      expect(rect.bottom).toBeLessThanOrEqual(640)
      expect(overlaps(rect, dock)).toBe(false)
    }
    expect(third!.top + metric.height).toBeLessThan(actor.top)
  })
  it('does not narrow a measured box and accidentally wrap text over another panel', () => {
    const viewport = { width: 390, height: 300 }
    const dock = { dock: true, left: 0, right: 285, top: 0, bottom: 300 }
    expect(layoutFirstPersonSpeech(viewport, [dock], { width: 184, height: 76 })).toBeUndefined()
    expect(layoutFirstPersonSpeech(viewport, [dock], { width: 88, height: 140 })?.width).toBe(88)
  })
  it.each([320, 390, 1080])('keeps a first-person line readable around controls and a dragged dock at %dpx', width => {
    const viewport = { width, height: 600 }
    const toolbar = { left: 0, right: width, top: 0, bottom: 68 }
    const controls = { left: 40, right: width - 40, top: 70, bottom: 120 }
    const dock = { left: 10, right: width - 10, top: 290, bottom: 590, dock: true }
    const moved = { ...dock, top: 130, bottom: 430 }
    for (const panel of [dock, moved]) {
      const hud = [toolbar, controls, panel]
      const slot = layoutFirstPersonSpeech(viewport, hud)!
      expect(slot.tail).toBe('none')
      expect(slot.width).toBe(280)
      expect(slot.left + slot.width / 2).toBe(width / 2)
      const rect = { ...slot, right: slot.left + slot.width, bottom: slot.top + 44 }
      expect(hud.some(r => overlaps(rect, r))).toBe(false)
      expect(rect.bottom).toBeLessThanOrEqual(viewport.height)
    }
  })

  it('uses a side opening for first-person speech without covering the transcript or the relock button', () => {
    const dock = { left: 0, right: 390, top: 0, bottom: 260, dock: true }
    const lock = { left: 520, right: 655, top: 60, bottom: 120 }
    const slot = layoutFirstPersonSpeech({ width: 704, height: 260 }, [dock, lock])!
    expect(slot.left).toBeGreaterThan(dock.right)
    expect(slot.top + 44 <= lock.top || slot.top >= lock.bottom).toBe(true)
    expect(slot.width).toBe(280)
    expect(layoutFirstPersonSpeech({ width: 390, height: 260 }, [dock])).toBeUndefined()
  })

  it('lifts a single story line above both nearby nameplates without cropping the viewport', () => {
    const viewport = { width: 850, height: 960 }
    const speaker = { left: 296, right: 366, top: 238, bottom: 366 }
    const neighbour = { left: 369, right: 421, top: 215, bottom: 322 }
    const slot = layoutStorySpeech(334, 277, viewport, [speaker, neighbour])!
    expect(slot.tail).toBe('bottom')
    expect(slot.left + slot.pointer).toBe(334)
    expect(slot.top).toBeGreaterThan(0)
    expect(slot.top + 44).toBeLessThan(neighbour.top)
    expect(layoutStorySpeech(-55, 277, viewport, [speaker])).toBeUndefined()
  })

  it('keeps the scripted line visible when the no-follow overview places its speaker behind the transcript', () => {
    const dock = { dock: true, left: 119, right: 879, top: 308, bottom: 626 }
    const slot = layoutStorySpeech(400, 446, { width: 998, height: 685 }, [dock])!
    expect(slot.tail).toBe('bottom')
    expect(slot.left + slot.pointer).toBe(400)
    expect(slot.top + 44).toBe(dock.top - 12)
  })

  it.each([[356, 105.84], [286, 71]])('uses the remaining narrow side lane beside the whole cast on a %dpx canvas', (width, castLeft) => {
    const toolbar = { left: 12, right: width - 12, top: 12, bottom: 58 }
    const cast = { left: castLeft, right: width - 36, top: 6, bottom: 188 }
    const dock = { dock: true, left: 12, right: width - 12, top: 173, bottom: 460 }
    const slot = layoutStorySpeech(castLeft + 41, 71, { width, height: 518 }, [toolbar, cast, dock])!
    expect(slot.tail).toBe('right')
    expect(slot.left + slot.width).toBeCloseTo(castLeft - 12)
    expect(slot.top).toBeGreaterThan(toolbar.bottom)
    expect(slot.top + 44).toBeLessThan(dock.top)
  })

  it.each([320, 390, 1200])('points from beside the actor on a tight %dpx camera instead of covering a face, HUD or dock', width => {
    const x = width / 2
    const toolbar = { left: 10, right: width - 10, top: 12, bottom: 58 }
    const actor = { left: x - 36, right: x + 36, top: 62, bottom: 182 }
    const dock = { left: 10, right: width - 10, top: 198, bottom: 478 }
    const slot = layoutStorySpeech(x, 81, { width, height: 512 }, [actor, toolbar, dock])!
    const rect = { left: slot.left, right: slot.left + slot.width, top: slot.top, bottom: slot.top + 44 }
    expect(['left', 'right']).toContain(slot.tail)
    expect([toolbar, actor, dock].some(exclusion => overlaps(rect, exclusion))).toBe(false)
    expect(rect.left).toBeGreaterThanOrEqual(10)
    expect(rect.right).toBeLessThanOrEqual(width - 10)
    expect(slot.width).toBeGreaterThanOrEqual(84)
  })

  it('separates several bubbles sharing nearly the same screen anchor', () => {
    const layout = layoutWorldSpeechBubbles([
      { id: 'a', anchorX: 300, anchorY: 260, width: 180, height: 58 },
      { id: 'b', anchorX: 305, anchorY: 263, width: 180, height: 58 },
      { id: 'c', anchorX: 296, anchorY: 258, width: 180, height: 58 },
    ], { width: 640, height: 420 })

    expect(layout).toHaveLength(3)
    for (let left = 0; left < layout.length; left += 1) {
      for (let right = left + 1; right < layout.length; right += 1) {
        expect(overlaps(layout[left].rect, layout[right].rect)).toBe(false)
      }
    }
  })

  it('keeps bubbles inside the viewport and points the tail back toward the speaker', () => {
    const layout = layoutWorldSpeechBubbles([
      { id: 'left', anchorX: 2, anchorY: 30, width: 220, height: 72 },
      { id: 'right', anchorX: 498, anchorY: 35, width: 220, height: 72 },
    ], { width: 500, height: 300 })

    expect(layout.every((item) => (
      item.rect.left >= 0
      && item.rect.right <= 500
      && item.rect.top >= 0
      && item.rect.bottom <= 300
    ))).toBe(true)
    expect(layout.find((item) => item.id === 'left')!.tailOffsetX).toBeLessThan(0)
    expect(layout.find((item) => item.id === 'right')!.tailOffsetX).toBeGreaterThan(0)
    expect(layout.every((item) => item.tailSide === 'top')).toBe(true)
  })

  it('is deterministic regardless of input order', () => {
    const inputs = [
      { id: 'a', anchorX: 200, anchorY: 160, width: 160, height: 50 },
      { id: 'b', anchorX: 205, anchorY: 160, width: 160, height: 50 },
    ]
    expect(layoutWorldSpeechBubbles(inputs, { width: 500, height: 300 }))
      .toEqual(layoutWorldSpeechBubbles([...inputs].reverse(), { width: 500, height: 300 }))
  })

  it('does not exchange avoidance slots when nearby speakers cross vertically', () => {
    const before = layoutWorldSpeechBubbles([
      { id: 'a', anchorX: 200, anchorY: 160, width: 160, height: 50 },
      { id: 'b', anchorX: 202, anchorY: 161, width: 160, height: 50 },
    ], { width: 500, height: 300 })
    const previous = new Map(before.map((item) => [item.id, item]))
    const after = layoutWorldSpeechBubbles([
      { id: 'a', anchorX: 200, anchorY: 162, width: 160, height: 50 },
      { id: 'b', anchorX: 202, anchorY: 159, width: 160, height: 50 },
    ], { width: 500, height: 300 }, previous)

    expect(after.map((item) => item.id)).toEqual(before.map((item) => item.id))
    expect(Math.abs(after[0].offsetY - before[0].offsetY)).toBeLessThan(3)
    expect(Math.abs(after[1].offsetY - before[1].offsetY)).toBeLessThan(3)
  })

  it('does not jump an entire row when overlapping speakers move by sub-pixels', () => {
    const beforeInputs = [
      { id: 'a', anchorX: 300, anchorY: 220.2, width: 180, height: 58 },
      { id: 'b', anchorX: 300.2, anchorY: 220.05, width: 180, height: 58 },
    ]
    const afterInputs = [
      { id: 'a', anchorX: 300, anchorY: 219.82, width: 180, height: 58 },
      { id: 'b', anchorX: 299.85, anchorY: 219.86, width: 180, height: 58 },
    ]
    const before = layoutWorldSpeechBubbles(beforeInputs, { width: 640, height: 420 })
    const previous = new Map(before.map((item) => [item.id, item]))
    const after = layoutWorldSpeechBubbles(afterInputs, { width: 640, height: 420 }, previous)
    const beforeById = new Map(before.map((item, index) => [
      item.id,
      { centerY: beforeInputs[index].anchorY + item.offsetY },
    ]))

    for (let index = 0; index < after.length; index += 1) {
      const previousPosition = beforeById.get(after[index].id)!
      const nextCenterY = afterInputs[index].anchorY + after[index].offsetY
      expect(Math.abs(nextCenterY - previousPosition.centerY)).toBeLessThan(2)
    }
  })

  it('caps dense speech crowds while retaining selected actors and scenario dialogue', () => {
    const entities: WorldEntity[] = Array.from({ length: 60 }, (_, index) => ({
      ...createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: `actor-${index}` }),
      speech: { message: 'chat-greeting' as const, text: 'Hello', expiresAtSeconds: 10 },
    }))
    entities[58].speech!.message = 'scenario-dialogue'
    const selected = selectWorldSpeechEntities(entities, 'actor-59')
    expect(selected).toHaveLength(8)
    expect(selected.slice(0, 2).map((entity) => entity.id)).toEqual(['actor-59', 'actor-58'])
    expect(selectWorldSpeechEntities(entities.slice(0, 3))).toEqual(entities.slice(0, 3))
  })
  it('limits automatic speech without dropping selected speakers or story lines', () => {
    const knight = worldEntityDefinitionById.get('knight')!
    const speakers: WorldEntity[] = Array.from({ length: 8 }, (_, index) => ({
      ...createWorldEntity(knight, { id: `actor-${index}` }),
      speech: { message: 'combat-victory', expiresAtSeconds: 10 },
    }))
    speakers[5].speech = { message: 'scenario-dialogue', text: 'Hold the gate.', expiresAtSeconds: 10 }
    speakers[0].speech = { message: 'move', expiresAtSeconds: 10 }
    speakers[3].speech = { message: 'attack', expiresAtSeconds: 10 }
    speakers[6].speech = { message: 'follow', expiresAtSeconds: 10 }

    expect(selectWorldSpeechEntities(speakers, 'actor-7', 8, 2).map(({ id }) => id))
      .toEqual(['actor-7', 'actor-5', 'actor-1', 'actor-2'])

    expect(selectWorldSpeechEntities(speakers, 'actor-7', 8, 2, new Set(['actor-4', 'actor-6'])).map(({ id }) => id))
      .toEqual(['actor-7', 'actor-5', 'actor-4', 'actor-6'])
  })

  it('keeps combat bubbles stable across small camera movements', () => {
    expect(isWorldActionSpeechClose(76, false)).toBe(true)
    expect(isWorldActionSpeechClose(70, true)).toBe(true)
    expect(isWorldActionSpeechClose(63, true)).toBe(false)
    expect(isWorldActionSpeechClose(70, false)).toBe(false)
  })

  it('holds a visible milestone and then favors the revival nearest the viewport center', () => {
    expect(getWorldBattleSpeechPriority({ message: 'combat-attack', expiresAtSeconds: 4 })).toBe(0)
    const victory = { id: 'victory', priority: 1, viewDistance: .1, expiresAt: 5 }
    const sideRevival = { id: 'side-revival', priority: 2, viewDistance: .6, expiresAt: 7 }
    const centerRevival = { id: 'center-revival', priority: 2, viewDistance: .2, expiresAt: 6 }
    expect(chooseCrowdedBattleSpeaker([victory, sideRevival, centerRevival], 'victory')).toBe('victory')
    expect(chooseCrowdedBattleSpeaker([sideRevival, centerRevival], 'victory')).toBe('center-revival')
    expect(chooseCrowdedBattleSpeaker([victory, centerRevival], undefined)).toBe('center-revival')
    expect(chooseCrowdedBattleSpeaker([], 'center-revival')).toBeUndefined()
  })
})

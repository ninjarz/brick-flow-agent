import { describe, expect, it } from 'vitest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { createWorldEntity } from './worldEntity'
import { canPlayerControlWorldEntity } from './worldSettings'
import { getFirstPersonActor, getWatchLookTarget, getWatchOrientation, isPointerLockOriginReset } from './firstPersonWatch'

const actor = createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'actor', controller: 'rule' })
const speaker = createWorldEntity(worldEntityDefinitionById.get('priest')!, { id: 'speaker' })
const line = { id: 'greeting', durationSeconds: 3, speakerId: 'speaker', listenerId: 'actor', text: 'Hello' }
const entities = [actor, speaker]
const hidden = new Set<string>()

describe('first person watch', () => {
  it('distinguishes a pointer-lock reset over the control button from real mouse input', () => {
    const overButton = { clientX: 676, clientY: 352 }
    expect(isPointerLockOriginReset({ ...overButton, movementX: -676, movementY: -352 })).toBe(true)
    expect(isPointerLockOriginReset({ ...overButton, movementX: -650, movementY: -340 })).toBe(false)
    expect(isPointerLockOriginReset({ ...overButton, movementX: 1, movementY: 1 })).toBe(false)
    expect(isPointerLockOriginReset({ clientX: 3, clientY: 2, movementX: -3, movementY: -2 })).toBe(false)
  })

  it('can watch a visible NPC without changing permissions, pose or orders', () => {
    const previous = structuredClone(actor)
    expect(getFirstPersonActor({ entities, hiddenTargets: [] }, actor.id)).toBe(actor)
    expect(canPlayerControlWorldEntity(actor, { playerControlScope: 'player-only', controllableEntityIds: [] })).toBe(false)
    expect(actor).toEqual(previous)
  })

  it('leaves view if the actor dies, disappears or is hidden by the script', () => {
    expect(getFirstPersonActor({ entities, hiddenTargets: [{ kind: 'entity', id: actor.id }] }, actor.id)).toBeUndefined()
    expect(getFirstPersonActor({ entities: [{ ...actor, health: 0 }], hiddenTargets: [] }, actor.id)).toBeUndefined()
    expect(getFirstPersonActor({ entities: [], hiddenTargets: [] }, actor.id)).toBeUndefined()
  })

  it('looks at the speaker or explicit listener, never at a hidden or dead participant', () => {
    expect(getWatchLookTarget(actor.id, line, entities, hidden)).toBe(speaker)
    expect(getWatchLookTarget(speaker.id, line, entities, hidden)).toBe(actor)
    expect(getWatchLookTarget(actor.id, line, entities, new Set([speaker.id]))).toBeUndefined()
    expect(getWatchLookTarget(actor.id, line, [{ ...speaker, health: 0 }], hidden)).toBeUndefined()
    expect(getWatchLookTarget(speaker.id, { ...line, listenerId: undefined }, entities, hidden)).toBeUndefined()
  })

  it('leaves space below a speaking face without looking at the ground during travel', () => {
    const pose = { x: 0, y: 0, z: 0, rotationRadians: 0 }
    const subject = { x: 0, y: 4, z: 4 }
    let pitch = 0
    for (let i = 0; i < 40; i++) pitch = getWatchOrientation(Math.PI, pitch, pose, 4, subject, .05).pitch
    expect(pitch).toBeCloseTo(-.14, 3)
    for (let i = 0; i < 40; i++) pitch = getWatchOrientation(Math.PI, pitch, pose, 4, undefined, .05).pitch
    expect(pitch).toBeCloseTo(-.06, 3)
  })

  it('lifts for a nearby nameplate, keeps the face in shot and smoothly releases after dialogue', () => {
    const pose = { x: 0, y: 0, z: 0, rotationRadians: 0 }
    const partner = { x: 0, y: 4, nameY: 5.45, z: 2 }
    let pitch = -.06
    for (let i = 0; i < 40; i++) pitch = getWatchOrientation(Math.PI, pitch, pose, 4, partner, .05).pitch
    const ndc = (y: number) => Math.tan(Math.atan2(y - 4, 2) - pitch) / Math.tan(38 * Math.PI / 180)
    expect(ndc(partner.nameY)).toBeCloseTo(.64, 3)
    expect(Math.abs(ndc(partner.y))).toBeLessThan(.3)
    const released = getWatchOrientation(Math.PI, pitch, pose, 4, undefined, 1).pitch
    expect(released).toBeLessThan(pitch)
    expect(released).toBeGreaterThan(pitch - .07)
  })

  it('takes the short turn through the yaw seam and bounds sudden reversals even after slow frames', () => {
    const pose = { x: 0, y: 0, z: 0, rotationRadians: .01 }
    const current = Math.PI - .01
    const result = getWatchOrientation(current, 0, pose, 4, undefined, .016)
    expect(result.yaw).toBeGreaterThan(current)
    expect(result.yaw).toBeLessThan(Math.PI + .01)
    const reverse = getWatchOrientation(0, 0, pose, 4, { x: 0, y: 14, z: 2 }, 5)
    expect(Math.abs(reverse.yaw)).toBeLessThanOrEqual(.125)
    expect(reverse.pitch).toBeGreaterThan(0)
    expect(reverse.pitch).toBeLessThan(.1)
  })
})

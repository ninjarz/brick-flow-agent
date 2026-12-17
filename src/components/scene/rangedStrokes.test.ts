import { describe, expect, it } from 'vitest'
import { Color, PerspectiveCamera } from 'three'
import { getWorldProjectileProfile } from '../../data/worldProjectileProfiles'
import { worldEntityDefinitionById } from '../../data/worldEntityDefinitions'
import { createEmptyWorldState, createWorldEntity } from '../../lib/worldEntity'
import { stepWorldSimulation } from '../../lib/worldSimulation'
import { getRangedSigil, rangedWindup, releaseSeconds } from './rangedSigils'
import { RangedStrokes } from './rangedStrokes'

const camera = new PerspectiveCamera()
const shot = { id: 1, kind: 'arrow' as const, x: 2, y: 0, z: -10, vx: 10, vy: 0, vz: 0, age: .02 }
const profile = getWorldProjectileProfile(shot.kind)
const tint = new Color(profile.trailColor)

describe('shared ranged strokes', () => {
  it('stages the actual caster windup without anticipating cancelled or completed attacks', () => {
    const caster = createWorldEntity(worldEntityDefinitionById.get('gryffindor-wizard')!, {
      id: 'caster', factionId: 'blue', transform: { x: 0, z: 0, rotationRadians: 0 },
    })
    const target = createWorldEntity(worldEntityDefinitionById.get('knight')!, {
      id: 'other', factionId: 'red', transform: { x: 0, z: 8 },
    })
    target.controller = 'player'
    caster.activeCommand = { type: 'attack', target: { kind: 'entity', id: target.id } }
    let state = { ...createEmptyWorldState('windup-check'), entities: [caster, target] }
    expect(rangedWindup(caster, 0, 0)).toBeUndefined()
    for (let i = 0; i < 5; i++) state = stepWorldSimulation(state, [], .1, [])
    const actor = state.entities[0]
    const cue = rangedWindup(actor, state.elapsedSeconds, 0)
    expect(cue).toMatchObject({ kind: 'ranged-windup', sigil: 'split' })
    expect(state.events.some(ev => ev.type === 'attack')).toBe(false)
    expect(rangedWindup({ ...actor, behaviorState: 'idle' }, state.elapsedSeconds, 0)).toBeUndefined()
    expect(rangedWindup({ ...actor, health: 0 }, state.elapsedSeconds, 0)).toBeUndefined()
    for (let i = 0; i < 3; i++) state = stepWorldSimulation(state, [], .1, [])
    const cast = state.events.find(ev => ev.type === 'attack' && ev.actorId === caster.id)
    expect(cast?.projectileKind).toBe('disarm-ray')
    expect(getRangedSigil(cast!.projectileKind!)).toBe(cue?.sigil)
    expect(rangedWindup(state.entities[0], state.elapsedSeconds, 0)).toBeUndefined()
  })

  it('renders distinct profiles in the existing stream, expires them and rejects close-ups', () => {
    const batch = new RangedStrokes()
    const cue = { id: 7, kind: 'ranged-impact' as const, x: 0, y: 0, z: -8, age: .1, radius: 1.8, yaw: 0 }
    for (const [kind, count] of [['disarm-ray', 4], ['petrify-bolt', 6], ['phoenix-nova', 6],
      ['piercing-hex', 2], ['dark-curse', 5], ['arcane-bolt', 8], ['shadow-hex', 3], ['arrow', 4]] as const) {
      const sigil = getRangedSigil(kind)
      batch.begin(camera)
      batch.sigil({ ...cue, sigil }, tint, tint)
      batch.finish()
      expect(batch.mesh.geometry.drawRange.count).toBe(count * 6)
      batch.begin(camera)
      batch.sigil({ ...cue, sigil, age: releaseSeconds }, tint, tint)
      batch.sigil({ ...cue, sigil, z: -.9 }, tint, tint)
      batch.finish()
      expect(batch.mesh.visible).toBe(false)
    }
    expect(getRangedSigil('stone')).toBeUndefined()
    expect(getRangedSigil('spell')).toBeUndefined()
    batch.dispose()
  })

  it('never extends a wake before launch and hides it on the first empty frame', () => {
    const batch = new RangedStrokes()
    batch.begin(camera)
    batch.wake(shot, profile, tint)
    batch.finish()
    expect(batch.mesh.geometry.drawRange.count).toBe(6)
    const positions = batch.mesh.geometry.getAttribute('position')
    expect(positions.getX(0)).toBe(shot.x)
    expect(positions.getX(2)).toBeCloseTo(shot.x - shot.age * shot.vx)
    expect(batch.mesh.geometry.getAttribute('color').getW(2)).toBe(0)
    batch.begin(camera)
    batch.finish()
    expect(batch.mesh.visible).toBe(false)
    expect(batch.mesh.geometry.drawRange.count).toBe(0)
    batch.dispose()
  })

  it('keeps the eye clear and caps decorative geometry without growing its buffer', () => {
    const batch = new RangedStrokes()
    batch.begin(camera)
    batch.wake({ ...shot, x: 0, z: -.5 }, profile, tint)
    batch.finish()
    expect(batch.mesh.visible).toBe(false)
    expect(batch.visibility(0, 0, 1)).toBe(0)
    expect(batch.visibility(0, 0, 2)).toBeGreaterThan(0)
    expect(batch.visibility(0, 0, 4)).toBe(1)
    const geometry = batch.mesh.geometry
    const before = geometry.getAttribute('position')
    batch.begin(camera)
    for (let i = 0; i < 1000; i++) batch.wake(shot, profile, tint)
    batch.finish()
    expect(geometry.getAttribute('position')).toBe(before)
    expect(geometry.drawRange.count).toBe(geometry.index?.count)
    expect(batch.mesh.material.forceSinglePass).toBe(true)
    batch.dispose()
  })
})

import { Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Vector3 } from 'three'
import { describe, expect, it, vi } from 'vitest'
import { teleportAnimationPresets } from './teleportAnimation'
import { createTeleportLens, createTeleportPlayback, isolateTeleportMaterials } from './teleportPlayback'
import { buildTeleportMotionEffects } from './teleportMotionEffects'
import type { WorldTeleportAnimation } from '../types/world'

const from = { x: -10, y: .4, z: 2 }, to = { x: 30, y: .4, z: 2 }
const cue = { id: 'jump', entityId: 'lead', atSeconds: 4, from, to }
const play = (animation: WorldTeleportAnimation) => createTeleportPlayback({ ...cue, animation })!
const first = new Vector3().copy(from).setY(2)
const last = new Vector3().copy(to).setY(2)
const eye = (target: Vector3) => target.clone().add(new Vector3(0, 14, 24))

describe('teleport presentation', () => {
  it('keeps unconfigured legacy bursts outside actor playback', () => {
    expect(createTeleportPlayback(cue)).toBeUndefined()
  })
  it.each(['mist', 'lightning'] as const)('cuts both actor and lens without an intermediate position for %s', name => {
    const frame = play(teleportAnimationPresets[name])
    const lens = createTeleportLens(frame, first, eye(first), last, eye(last))
    const effect = buildTeleportMotionEffects(frame)
    const strokes = effect.root.getObjectByName('world-teleport-strokes') as InstancedMesh
    const matrix = new Matrix4()
    for (let i = 0; i <= 100; i++) {
      frame.sample(i / 100)
      lens.sample()
      effect.update(720)
      const end = frame.eased >= .5
      const point = end ? to : from
      expect(frame.position.toArray()).toEqual([point.x, point.y, point.z])
      expect(lens.target.toArray()).toEqual((end ? last : first).toArray())
      expect(lens.position.toArray()).toEqual(eye(end ? last : first).toArray())
      if (i === 50) expect(frame.opacity).toBe(0)
      if (i === 0 || i === 100) expect(frame.opacity).toBe(1)
      for (let j = 0; j < strokes.count; j++) {
        strokes.getMatrixAt(j, matrix)
        expect(Math.abs(matrix.elements[12] - point.x)).toBeLessThan(2)
      }
    }
    effect.dispose()
  })
  it('keeps a visible body, shared trail and camera over the arc and frees temporary draws', () => {
    const frame = play(teleportAnimationPresets.cloud)
    const lens = createTeleportLens(frame, first, eye(first), last, eye(last))
    const effect = buildTeleportMotionEffects(frame)
    const scene = new Group().add(effect.root)
    frame.sample(.5)
    lens.sample()
    effect.update(720)
    expect(frame.position.toArray()).toEqual([10, 6.4, 2])
    expect(frame.opacity).toBe(1)
    expect(lens.target.x).toBe(frame.position.x)
    expect(lens.target.y - frame.position.y).toBeCloseTo(1.6)
    expect(effect.root.children.filter(obj => obj.visible)).toHaveLength(2)
    frame.sample(1)
    lens.sample()
    effect.update(720)
    expect(lens.position.toArray()).toEqual(eye(last).toArray())
    expect(effect.root.children.filter(obj => obj.visible)).toHaveLength(0)
    effect.dispose()
    expect(scene.children).toHaveLength(0)
  })
  it('does not add an unrequested effect for plain travel, or leak motion into a later jump', () => {
    const frame = play({ ...teleportAnimationPresets.dash, easing: 'linear', travelEffects: [], arrivalEffects: [] })
    frame.sample(.25)
    const effect = buildTeleportMotionEffects(frame)
    effect.update(720)
    expect(frame.position.x).toBe(0)
    expect(effect.root.children.some(obj => obj.visible)).toBe(false)
    effect.dispose()
    expect(play(teleportAnimationPresets.mist).position.x).toBe(from.x)
    expect(cue.to.x).toBe(30)
  })
  it('isolates actor opacity and restores shared materials on cancellation', () => {
    const source = new MeshBasicMaterial({ opacity: .8 })
    const actor = new Mesh(undefined, source)
    const other = new Mesh(undefined, source)
    const fade = isolateTeleportMaterials(actor)
    const dispose = vi.spyOn(actor.material, 'dispose')
    fade.setOpacity(.5)
    expect(actor.material.opacity).toBe(.4)
    expect(other.material.opacity).toBe(.8)
    fade.dispose()
    expect(actor.material).toBe(source)
    expect(dispose).toHaveBeenCalledOnce()
  })
})

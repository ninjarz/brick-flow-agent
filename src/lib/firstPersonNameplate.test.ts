import { describe, expect, it } from 'vitest'
import { PerspectiveCamera, Vector3 } from 'three'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { createWorldEntity } from './worldEntity'
import { firstPersonNameplate } from './firstPersonNameplate'

const camera = new PerspectiveCamera(70, 1.6, .1, 100)
camera.position.set(0, 4.2, 0)
camera.updateMatrixWorld()
const actor = (x: number, z: number, id = 'a') => {
  const e = createWorldEntity(worldEntityDefinitionById.get('knight')!, { id })
  return { ...e, name: '村姑', transform: { ...e.transform, x, y: 0, z } }
}
const viewport = { width: 960, height: 600 }
const result = (actors: ReturnType<typeof actor>[], all = true) => firstPersonNameplate(
  actors, camera, viewport, [], undefined, all, undefined, undefined, undefined, new Vector3(),
)

describe('close first-person actor name', () => {
  it('rescues a cropped head but leaves a visible sprite alone', () => {
    expect(result([actor(0, -1.5)])?.entity.name).toBe('村姑')
    expect(result([actor(0, -7)])).toBeUndefined()
    expect(result([actor(0, -7)], false)?.entity.name).toBe('村姑')
  })
  it('chooses a single nearby visible face, not a dead, distant, behind-camera or side actor', () => {
    const invalid = [actor(0, 2), actor(4, -1), actor(0, -10), { ...actor(0, -1), health: 0 }]
    expect(result(invalid, false)).toBeUndefined()
    expect(result([...invalid, actor(.6, -1.5, 'side'), actor(0, -1.5, 'centre')])?.entity.id).toBe('centre')
  })
  it('does not promote a peripheral cropped actor when the central label already fits', () => {
    const target = actor(0, -7)
    const side = actor(1, -1.5, 'side')
    expect(result([target, side])).toBeUndefined()
    expect(result([side, target])).toBeUndefined()
  })
  it('keeps the fallback clear of the mode bar, active speech and dragged panel', () => {
    const bar = { left: 0, right: 960, top: 0, bottom: 115 }
    const speech = { left: 340, right: 620, top: 118, bottom: 162 }
    const dock = { left: 100, right: 860, top: 165, bottom: 390 }
    const label = firstPersonNameplate([actor(0, -1.5)], camera, viewport,
      [dock, bar], speech, true, undefined, undefined, undefined, new Vector3())!
    expect(label.top).toBeGreaterThan(dock.bottom)
    expect(label.left + label.width / 2).toBe(480)
  })
})

describe.each([['control', 0], ['watch', -.08]] as const)('%s first-person framing', (_, pitch) => {
  const h = worldEntityDefinitionById.get('knight')!.visual.heightStuds
  const view = new PerspectiveCamera(76, 1.6, .1, 100)
  function frame(z: number, eye: number, all = true) {
    view.position.set(0, eye, 0)
    view.rotation.x = pitch
    view.updateMatrixWorld()
    return firstPersonNameplate([actor(0, z)], view, viewport, [], undefined, all,
      undefined, undefined, undefined, new Vector3())
  }
  it('preserves native head sprites and keeps Auto gaze names on the projected head', () => {
    expect(frame(-6, h * .88)).toBeUndefined()
    const normal = frame(-6, h * .88, false)!
    expect(normal.placement).toBe('head')
    expect(normal.top).toBeGreaterThan(100)
    expect(frame(-4, h * .88, false)!.top).toBeLessThan(normal.top)
  })
  it('clamps a cropped anchor while the face remains in frame', () => {
    expect(frame(-1.2, h * .88)).toMatchObject({ placement: 'head', top: 8 })
  })
  it('uses the backup only for a close body with its face out of frame', () => {
    expect(frame(-1.2, h * .55)).toMatchObject({ placement: 'fallback', top: 8 })
  })
})

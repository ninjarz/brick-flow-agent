import { describe, expect, it } from 'vitest'
import { Color, Euler, InstancedBufferAttribute, InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { createWorldEntity } from './worldEntityCore'
import { createWorldIndicatorWriter, maxEntityIndicators } from './worldEntityIndicators'
import { markInstancePrefix } from './worldInstanceUpload'

const knight = worldEntityDefinitionById.get('knight')!
const actor = (id: string, x: number, factionId = 'blue') =>
  createWorldEntity(knight, { id, factionId, name: id, transform: { x, y: 1, z: 2 } })
const mesh = () => new InstancedMesh(undefined, undefined, maxEntityIndicators)
const colorAt = (mesh: InstancedMesh, index: number) => {
  const color = new Color()
  mesh.getColorAt(index, color)
  return color.getHexString()
}

describe('packed world indicators', () => {
  it('replaces a pending range when packed rows shrink and fully refreshes a growing batch', () => {
    for (const stride of [3, 4, 16]) {
      const attribute = new InstancedBufferAttribute(new Float32Array(512 * stride), stride)
      markInstancePrefix(attribute, 200)
      markInstancePrefix(attribute, 19)
      expect(attribute.updateRanges).toEqual([{ start: 0, count: 19 * stride }])
      const version = attribute.version
      markInstancePrefix(attribute, 0)
      expect(attribute.version).toBe(version)
      markInstancePrefix(attribute, 207)
      expect(attribute.updateRanges).toEqual([{ start: 0, count: 207 * stride }])
      markInstancePrefix(attribute, 512)
      expect(attribute.updateRanges).toEqual([])
      expect(attribute.version).toBe(version + 2)
    }
  })

  it('compacts casualties, selection and neutral units independently and restores revived slots', () => {
    const entities = Array.from({ length: 200 }, (_, i) => actor(String(i), i, i % 2 ? 'red' : 'blue'))
    const bg = mesh(), fill = mesh(), rings = mesh()
    const write = createWorldIndicatorWriter()
    const rotation = new Quaternion()
    const render = (selectedId?: string) => write(entities, selectedId, rotation, 1 / 60, bg, fill, rings)
    render()
    expect([bg.count, fill.count, rings.count]).toEqual([200, 200, 200])
    entities[0].health = 0
    entities[1].health = 1
    entities[2].factionId = 'neutral'
    entities[3].health = entities[3].maxHealth / 2
    render('1')
    expect([bg.count, fill.count, rings.count]).toEqual([199, 199, 197])
    expect(bg.instanceMatrix.updateRanges).toEqual([{ start: 0, count: 199 * 16 }])
    expect(fill.instanceColor!.updateRanges).toEqual([{ start: 0, count: 199 * 3 }])
    expect(rings.instanceMatrix.updateRanges).toEqual([{ start: 0, count: 197 * 16 }])
    expect(bg.instanceMatrix.array[12]).toBe(1)
    expect(rings.instanceMatrix.array[12]).toBe(3)
    expect(colorAt(rings, 0)).toBe('dc2626')
    expect([0, 1, 2].map(index => colorAt(fill, index))).toEqual(['ff3b30', '4ade80', 'facc15'])

    write([], undefined, rotation, 1 / 60, bg, fill, rings)
    expect([bg.count, fill.count, rings.count]).toEqual([0, 0, 0])
    entities[0].health = entities[0].maxHealth
    render()
    expect([bg.count, fill.count, rings.count]).toEqual([200, 200, 199])
    expect(colorAt(rings, 0)).toBe('2563eb')
    expect(colorAt(fill, 0)).toBe('4ade80')
    expect(colorAt(fill, 1)).toBe('ff3b30')
  })

  it('keeps the moving bar camera-facing and anchored at its left edge', () => {
    const unit = actor('unit', 0)
    const bg = mesh(), fill = mesh(), rings = mesh()
    const write = createWorldIndicatorWriter()
    write([unit], undefined, new Quaternion(), 1 / 60, bg, fill, rings)
    unit.health = unit.maxHealth / 2
    unit.transform.x = 10
    const rotation = new Quaternion().setFromEuler(new Euler(-0.27, 0.73, 0.42))
    write([unit], undefined, rotation, 1 / 60, bg, fill, rings)
    const center = new Vector3(10 * (1 - Math.exp(-18 / 60)), 1 + knight.visual.heightStuds + .65, 2)
    const origin = new Vector3(-.4, 0, 0).applyQuaternion(rotation).add(center)
    const expected = new Matrix4().compose(origin, rotation, new Vector3(1.55 / 2, .1, 1))
    expect(fill.instanceMatrix.array.slice(0, 16)).toEqual(new Float32Array(expected.elements))
    expect(bg.instanceMatrix.array[12]).toBeCloseTo(center.x)
    expect(rings.instanceMatrix.array[12]).toBeCloseTo(center.x)
  })
})

describe('indicator attributes whose packed values did not change', () => {
  it('leaves settled buffers untouched and updates camera-facing bars without re-uploading rings or unchanged colors', () => {
    const actors = [actor('first', 0), actor('second', 3, 'red')]
    const bg = mesh(), fill = mesh(), ring = mesh()
    const write = createWorldIndicatorWriter()
    const rotation = new Quaternion()
    const render = () => write(actors, undefined, rotation, 1 / 60, bg, fill, ring)
    const versions = () => [bg.instanceMatrix, fill.instanceMatrix, fill.instanceColor!, ring.instanceMatrix, ring.instanceColor!].map(a => a.version)
    render()
    const initial = versions()
    render()
    expect(versions()).toEqual(initial)
    rotation.setFromEuler(new Euler(-.13, .24, .02))
    render()
    const turned = initial.map((v, i) => v + (i < 2 ? 1 : 0))
    expect(versions()).toEqual(turned)
    actors[0].health = 1
    render()
    expect(versions()).toEqual(turned.map((v, i) => v + (i === 1 || i === 2 ? 1 : 0)))
  })

  it('refreshes the full live prefix when previously skipped tail updates become visible again', () => {
    const actors = [actor('first', 0), actor('second', 3, 'red')]
    const bg = mesh(), fill = mesh(), ring = mesh()
    const write = createWorldIndicatorWriter()
    const send = (units: typeof actors) => write(units, undefined, new Quaternion(), 1 / 60, bg, fill, ring)
    send(actors)
    const attrs = [bg.instanceMatrix, fill.instanceMatrix, fill.instanceColor!, ring.instanceMatrix, ring.instanceColor!]
    attrs.forEach(a => a.clearUpdateRanges())
    actors[1].health = 1
    actors[1].factionId = 'blue'
    send(actors) // No draw; tail row only known to CPU.
    actors[0].health = 1
    actors[0].factionId = 'red'
    send(actors.slice(0, 1)) // Can replace the pending colored uploads with a shorter live prefix.
    const versions = attrs.map(a => a.version)
    send(actors)
    attrs.forEach((a, i) => {
      expect(a.version).toBe(versions[i] + 1)
      expect(a.updateRanges).toEqual([{ start: 0, count: 2 * a.itemSize }])
    })
    expect(colorAt(fill, 1)).toBe('ff3b30')
    expect(colorAt(ring, 1)).toBe('2563eb')
  })
})

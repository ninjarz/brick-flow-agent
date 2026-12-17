import type { WorldVoyage } from '../types/world'
import { Group, Raycaster, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { loadLDrawGeneratedVisual } from './ldrawGeneratedVisualLoader'
import { buildLDrawSceneBatches, createLDrawBatchMesh } from './ldrawSceneBatches'
import { getBrickBounds, makeBrick } from './planUtils'
import { createVoyageOrbitBounds, createVoyagePartitioner, createVoyageSightTest, getVoyageChannel } from './voyageRender'

describe('rigid voyage display layers', () => {
  it('keeps the editor array intact and reuses both layers across copied worker frames', () => {
    const split = createVoyagePartitioner()
    const pier = makeBrick('brick-1x1', 'tan', -4, 0, 0)
    const bow = makeBrick('brick-1x1', 'red', 0, 0, 0)
    const stern = makeBrick('brick-1x1', 'red', 2, 0, 0)
    const plan = [pier, bow, stern]
    const ids = [stern.id, bow.id, 'hidden', bow.id]
    expect(split(plan).terrain).toBe(plan)
    const layers = split(plan, ids)
    expect(layers.terrain).toEqual([pier])
    expect(layers.vessel).toEqual([bow, stern])
    expect(layers.vessel[0]).toBe(bow)
    expect(split([pier, stern], ids).vessel).toEqual([stern])
    expect(split(plan, [...ids])).toBe(layers)
    expect(split(plan, [bow.id]).terrain).toEqual([pier, stern])
    expect(split(plan, ['hidden']).terrain).toBe(plan)
    expect(split(plan).vessel).toEqual([])
    expect(split(plan).terrain).toBe(plan)
  })

  it('moves story cutaway and orbit bounds without ghost obstructions at the slipway', () => {
    const pier = makeBrick('brick-2x2', 'tan', -5, 0, 0)
    const hull = makeBrick('brick-2x2', 'brown', 0, 0, 0)
    const layers = { terrain: [pier], vessel: [hull] }
    const offset = new Vector3()
    const orbit = createVoyageOrbitBounds(layers, getBrickBounds)
    const initial = orbit.bounds.map(b => b.clone())
    const clear = createVoyageSightTest(layers, offset, () => true)
    const clearAt = (x: number, z: number) => clear({ x, y: .6, z: z - 4 }, { x, y: .6, z: z + 4 })
    expect(clearAt(1, 1)).toBe(false)
    expect(clearAt(23, 9)).toBe(true)
    for (let tick = 0; tick <= 100; tick++) {
      offset.set(22 * tick / 100, 0, 8 * tick / 100)
      orbit.move(offset)
      expect(orbit.bounds[0]).toEqual(initial[0])
      expect(orbit.bounds[1]).toEqual(initial[1].clone().translate(offset))
      expect(clearAt(1 + offset.x, 1 + offset.z)).toBe(false)
      expect(clearAt(-4, 1)).toBe(false)
    }
    expect(clearAt(1, 1)).toBe(true)
    expect(clearAt(23, 9)).toBe(false)
    expect(createVoyageSightTest(layers, offset, brick => brick !== hull)(
      { x: 23, y: .6, z: 5 }, { x: 23, y: .6, z: 13 },
    )).toBe(true)
    orbit.move(offset.set(0, 0, 0))
    expect(orbit.bounds).toEqual(initial)
  })

  it('picks the translated LDraw instance without rewriting its mesh, source pose or instance buffer', async () => {
    await loadLDrawGeneratedVisual(['3005'])
    const deck = makeBrick('brick-1x1', 'red', 0, 0, 0)
    const pose = { ...deck.pose }
    const scene = buildLDrawSceneBatches([deck], {
      highlightedIds: new Set(), supportedByBrickId: new Map(), excludedIds: new Set(), showEdges: true,
    })
    expect(scene.individualBricks).toEqual([])
    expect(scene.meshBatches).toHaveLength(1)
    expect(scene.lineBatches.length).toBeGreaterThan(0)
    const mesh = createLDrawBatchMesh(scene.meshBatches[0])
    const group = new Group()
    group.add(mesh)
    const original = mesh.instanceMatrix.version
    const pick = (x: number, z: number) => new Raycaster(new Vector3(x, 5, z), new Vector3(0, -1, 0))
      .intersectObject(group, true)[0]?.instanceId
    for (let t = 0; t <= 10; t++) {
      group.position.set(2.2 * t, 0, .8 * t)
      group.updateMatrixWorld(true)
      expect(pick(.5 + group.position.x, .5 + group.position.z)).toBe(0)
      if (t > 0) expect(pick(.5, .5)).toBeUndefined()
    }
    expect(mesh.instanceMatrix.version).toBe(original)
    expect(deck.pose).toEqual(pose)
    mesh.dispose()
    mesh.material.dispose()
  }, 15_000)
})

it('limits surface dressing to the live passage, including the route bends', () => {
  const voyage: WorldVoyage = {
    brickIds: ['hull'], passengerIds: ['captain'], durationSeconds: 6, elapsedSeconds: 2, phase: 'sailing',
    deck: { minX: -56, maxX: -40, minZ: -22, maxZ: -18, y: 2 },
    via: [{ x: 4, z: 8 }], displacement: { x: 19, z: 5 },
  }
  expect(getVoyageChannel(voyage)).toEqual({ minX: -64, maxX: -13, minZ: -29, maxZ: -3 })
  expect(getVoyageChannel({ ...voyage, phase: 'docked' })).toEqual(getVoyageChannel(voyage))
  expect(getVoyageChannel({ ...voyage, phase: 'idle' })).toBeUndefined()
  expect(getVoyageChannel({ ...voyage, via: [{ x: 1000, z: 0 }] })).toBeUndefined()
  expect(getVoyageChannel()).toBeUndefined()
})

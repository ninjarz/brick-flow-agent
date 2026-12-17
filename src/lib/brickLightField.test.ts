import { describe, expect, it } from 'vitest'
import { bakeBrickLightField, getBrickLightField } from './brickLightField'
import { buildMoyunChamber, buildMoyunApproach } from '../data/journeyWestMoyunCave'
import { buildTroySlipway } from '../data/odysseyTroySlipway'
import type { PlacedBrick } from '../types/bricks'

const floor = { minX: -6, maxX: 7, minY: 0, maxY: .4, minZ: -5, maxZ: 6 }
const wall = { minX: -3, maxX: -2, minY: .4, maxY: 4, minZ: -4, maxZ: 5 }
type Field = NonNullable<ReturnType<typeof bakeBrickLightField>>
const probe = (f: Field, x: number, y: number, z: number) => {
  const row = Math.floor((y - f.originY) / f.dy) * f.depth + Math.floor(z - f.originZ)
  const i = (row * f.width + Math.floor(x - f.originX)) * 2
  return { contact: f.data[i], sunBlock: f.data[i + 1] }
}

describe('cinematic brick light field', () => {
  it('shades the wall contact, leaves open surfaces clear and does not double the real shadow map', () => {
    const f = bakeBrickLightField([wall, floor], false)!
    expect(probe(f, -1.5, .6, .5).contact).toBeGreaterThan(0)
    expect(probe(f, -1.5, 2, .5).contact).toBe(0)
    expect(probe(f, .5, .6, .5)).toEqual({ contact: 0, sunBlock: 0 })
    expect(f.data).toEqual(bakeBrickLightField([floor, wall], false)?.data)
  })

  it('blocks the west sun only east of the wall; a cutaway removes the occlusion', () => {
    const f = bakeBrickLightField([wall, floor], true)!
    expect(probe(f, .5, .6, .5).sunBlock).toBe(255)
    expect(probe(f, -4.5, .6, .5).sunBlock).toBe(0)
    expect(probe(bakeBrickLightField([floor], true)!, .5, .6, .5).sunBlock).toBe(0)
  })

  it('blends projected light transitions without changing texture size or removing the shadow core', () => {
    const crisp = bakeBrickLightField([wall, floor], true)!
    const soft = bakeBrickLightField([wall, floor], true, true)!
    const { data: crispData, ...layout } = crisp
    expect(soft).toMatchObject(layout)
    expect(soft.data.byteLength).toBe(crispData.byteLength)
    const partial = Array.from(soft.data).filter((value, index) => index % 2 === 1 && value > 0 && value < 255)
    expect(partial.length).toBeGreaterThan(20)
    expect(probe(soft, .5, .6, .5).sunBlock).toBeGreaterThan(190)
    expect(probe(soft, -6.5, 3, -.5).sunBlock).toBe(0)
    expect(soft.data).toEqual(bakeBrickLightField([floor, wall], true, true)?.data)
    expect(Array.from(bakeBrickLightField([wall, floor], false, true)!.data)
      .every((value, index) => index % 2 === 0 || value === 0)).toBe(true)
  })

  it('ignores glass and follows the world orientation of opaque bricks', () => {
    const brick: PlacedBrick = {
      id: 'block', brickId: 'brick-1x2', color: 'tan',
      pose: { xStud: 22, zStud: -3, yStud: .4, rotationQuarterTurns: 1 },
    }
    expect(getBrickLightField([{ ...brick, color: 'trans-blue' }], true)).toBeUndefined()
    const f = getBrickLightField([brick], false)!
    expect(probe(f, 22.5, .6, -1.5).contact).toBe(255)
    expect(probe(f, 23.5, .6, -2.5).contact).toBe(0)
  })

  it('bounds allocations even on dense overlapping or very sparse imports', () => {
    expect(bakeBrickLightField([], true)).toBeUndefined()
    expect(bakeBrickLightField([{ ...floor, maxX: 5000 }], true)).toBeUndefined()
    expect(bakeBrickLightField([{ ...floor, maxY: 3000 }], true)).toBeUndefined()
    const island = { ...floor, maxX: 145, maxZ: 99, maxY: 30 }
    const f = bakeBrickLightField([island], true)!
    expect(f.data.byteLength).toBeLessThanOrEqual(2 * 1024 * 1024)
    expect(bakeBrickLightField(Array(8).fill(island), true)).toBeUndefined()
  })
})

// The same byte is a sun mask only for projected shadows. With real
// shadow maps it can carry a local amber bounce instead.
describe('bounded warm glass lighting', () => {
  const warmth = (f: Field, x: number, y: number, z: number) => {
    expect(f.warm).toBe(true)
    return probe(f, x, y, z).sunBlock
  }
  it('keeps the lit hearth and quay readable without spilling past the cave wall', () => {
    const chamber = buildMoyunChamber()
    const cave = getBrickLightField([...chamber.bricks, ...buildMoyunApproach()], false)!
    expect(warmth(cave, 19.5, 3, -17.5)).toBeGreaterThan(175)
    expect(warmth(cave, 19.5, 3, -21.5)).toBe(0)
    const troy = getBrickLightField(buildTroySlipway().bricks, false)!
    expect(warmth(troy, -55.5, 3.4, -33.5)).toBeGreaterThan(175)
  })

  const coals: PlacedBrick = {
    id: 'coals', brickId: 'cone-1x1-stop', color: 'trans-orange',
    pose: { xStud: -1, zStud: 0, yStud: .4, rotationQuarterTurns: 0 },
  }
  const slab: PlacedBrick = { id: 'slab', brickId: 'plate-8x16', color: 'gray',
    pose: { xStud: -6, zStud: -4, yStud: 0, rotationQuarterTurns: 0 } }
  it('responds to small amber lamps, not stained windows or ordinary plastic', () => {
    const lit = getBrickLightField([slab, coals], false)!
    const empty = getBrickLightField([slab], false)!
    expect(lit.warm).toBe(true)
    expect(empty.warm).toBe(false)
    expect(lit.data.byteLength).toBe(empty.data.byteLength)
    const near = warmth(lit, -.5, .6, .5)
    const mid = warmth(lit, 1.5, .6, .5)
    expect(near).toBeGreaterThan(mid)
    expect(mid).toBeGreaterThan(0)
    expect(warmth(lit, 3.5, .6, .5)).toBe(0)
    for (const glass of [{ ...coals, brickId: 'brick-1x4' }, { ...coals, color: 'trans-green' as const }]) {
      expect(getBrickLightField([slab, glass], false)).toEqual(empty)
    }
    expect(getBrickLightField([slab, { ...coals, color: 'red' }], false)!.warm).toBe(false)
    expect(getBrickLightField([slab, coals], true)).toEqual(getBrickLightField([slab], true))
  })

  it('keeps light on the hearth side of stone and avoids additive white spots', () => {
    const lamp = { x: -1.5, y: 1, z: .5 }
    const atWall = bakeBrickLightField([floor, wall], false, false, [lamp])!
    expect(warmth(atWall, -1.5, 1, .5)).toBe(255)
    expect(warmth(atWall, -3.5, 1, .5)).toBe(0)
    expect(warmth(bakeBrickLightField([floor], false, false, [lamp])!, -3.5, 1, .5)).toBeGreaterThan(0)
    expect(bakeBrickLightField([wall, floor], false, false, [lamp, lamp])).toEqual(atWall)
  })

  it('only bakes local warmth on oversized worlds and bounds work on lamp-heavy imports', () => {
    const far = { minX: 174, maxX: 175, minY: 35, maxY: 36, minZ: 109, maxZ: 110 }
    const lamp = { x: .5, y: 1.8, z: .5 }
    const tall = bakeBrickLightField([floor, far], false, false, [lamp])!
    expect(tall.dy).toBe(.4)
    expect(tall.data.byteLength).toBeLessThan(10_000)
    expect(probe(tall, .5, .2, .5).contact).toBe(0)
    expect(warmth(tall, .5, 1.8, .5)).toBeGreaterThan(0)
    expect(bakeBrickLightField([floor, far], true)).toBeUndefined()
    expect(bakeBrickLightField([floor], false, false, Array(2000).fill(lamp))!.warm).toBe(false)
  })
})

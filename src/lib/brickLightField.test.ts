import { describe, expect, it } from 'vitest'
import { bakeBrickLightField, getBrickLightField } from './brickLightField'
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

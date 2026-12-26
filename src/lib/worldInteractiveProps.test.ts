import { describe, expect, it } from 'vitest'
import { createPropLookup } from './worldInteractiveProps'
import type { BrickStructure, PlacedBrick } from '../types/bricks'

const makeBrick = (id: string, brickId: string, color: PlacedBrick['color'], x: number, y: number, z: number, emissiveLight?: PlacedBrick['emissiveLight']): PlacedBrick => ({
  id,
  brickId,
  color,
  pose: { xStud: x, yStud: y, zStud: z, rotationQuarterTurns: 0 },
  ...(emissiveLight ? { emissiveLight } : {}),
})

function findNearbyInteractiveProp(pos: { x: number; y: number; z: number }, ...args: Parameters<typeof createPropLookup>) {
  return createPropLookup(...args)(pos)
}

it('queries across negative cell boundaries without rescanning bricks', () => {
  const bricks = [makeBrick('lamp', 'brick-1x1', 'trans-orange', -1, 2, -1, { enabled: true })]
  const lookup = createPropLookup(bricks)
  bricks.length = 0
  expect(lookup({ x: 1, y: 0, z: 1 })?.kind).toBe('lantern')
  expect(lookup({ x: 1, y: 30, z: 1 })).toBeUndefined()
  expect(lookup({ x: 10, y: 0, z: 1 })).toBeUndefined()
})

describe('findNearbyInteractiveProp', () => {
  it('detects a nearby auto-lit lantern and reflects custom off override', () => {
    const litLamp = makeBrick('l1', 'brick-1x1', 'trans-orange', 4, 2.4, 4)
    const offLamp = makeBrick('l2', 'brick-1x1', 'trans-orange', 2, 2.4, 2, { enabled: false })
    const prop = findNearbyInteractiveProp({ x: 2.2, y: 0, z: 2.2 }, [litLamp, offLamp])
    expect(prop?.kind).toBe('lantern')
    if (prop?.kind === 'lantern') {
      expect(prop.brickId).toBe('l2')
      expect(prop.currentlyLit).toBe(false)
    }
  })

  it('detects a nearby temple bell tower structure and returns its bell center', () => {
    const b1 = makeBrick('b1', 'brick-2x4', 'brown', 10, 0, 10)
    const b2 = makeBrick('b2', 'brick-2x4', 'yellow', 10, 4, 10)
    const structures: BrickStructure[] = [{
      id: 'bell-tower',
      name: '晨钟亭',
      description: '古寺晨钟',
      brickIds: ['b1', 'b2'],
    }]
    const prop = findNearbyInteractiveProp({ x: 13, y: 0, z: 12 }, [b1, b2], structures)
    expect(prop?.kind).toBe('bell')
    if (prop?.kind === 'bell') {
      expect(prop.label).toBe('晨钟亭')
      expect(prop.distance).toBeLessThan(10.5)
    }
  })

  it('returns undefined when far away from all props', () => {
    const lamp = makeBrick('l1', 'brick-1x1', 'trans-orange', 100, 2, 100)
    expect(findNearbyInteractiveProp({ x: 0, y: 0, z: 0 }, [lamp])).toBeUndefined()
  })
})

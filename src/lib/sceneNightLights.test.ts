import { describe, expect, it } from 'vitest'
import { ArchitectureBuilder, buildLanternPost } from './brickArchitecture'
import { buildNightLightGrid, extractNightLights, MAX_LIGHTS_PER_TILE, type NightLightSource } from './sceneNightLights'

describe('sceneNightLights', () => {
  it('extracts and clusters stone lanterns, timber lantern posts and glazed windows without picking ground plates', () => {
    const b = new ArchitectureBuilder('night-test')
    b.plateFloor(0, 20, 0, 12, 0, 'yellow') // yellow floor plates must NOT become lamps
    buildLanternPost(b, { x: 2, z: 2, y0: 0.4, style: 'stone', heightCourses: 2 })
    buildLanternPost(b, { x: 12, z: 2, y0: 0.4, style: 'timber', heightCourses: 3 })
    // Two stacked trans-orange bricks belonging to one hanging lantern should merge into 1 source
    b.place('brick-round-2x2-axle', 'trans-orange', 8, 4.0, 8)
    b.place('brick-round-2x2-axle', 'trans-orange', 8, 5.2, 8)

    const lights = extractNightLights(b.bricks)
    expect(lights).toHaveLength(3)
    expect(lights.some(l => l.kind === 'lantern')).toBe(true)
    expect(lights.some(l => l.kind === 'hearth')).toBe(true)
  })

  it('builds a 2D XZ spatial tiled light grid with exact lamp lookups and empty-scene handling', () => {
    const empty = buildNightLightGrid([])
    expect(empty.lampCount).toBe(0)
    expect(empty.gridWidth).toBe(1)
    expect(empty.gridHeight).toBe(1)

    const lamps: NightLightSource[] = [
      { x: 0, y: 4, z: 0, radius: 14, haloSize: 4, kind: 'lantern' },
      { x: 100, y: 5, z: 40, radius: 16, haloSize: 5, kind: 'hearth' },
    ]
    const grid = buildNightLightGrid(lamps)
    expect(grid.lampCount).toBe(2)

    const readCell = (wx: number, wz: number) => {
      const gx = Math.floor((wx - grid.originX) / grid.cellSize)
      const gz = Math.floor((wz - grid.originZ) / grid.cellSize)
      if (gx < 0 || gz < 0 || gx >= grid.gridWidth || gz >= grid.gridHeight) return []
      const base = (gz * grid.gridWidth + gx) * MAX_LIGHTS_PER_TILE
      const ids: number[] = []
      for (let i = 0; i < MAX_LIGHTS_PER_TILE; i += 1) {
        const v = grid.gridData[base + i]
        if (v >= 1) ids.push(v - 1)
      }
      return ids
    }

    // Cell containing lamp 0 has only lamp 0
    expect(readCell(0, 0)).toEqual([0])
    // Cell containing lamp 1 has only lamp 1
    expect(readCell(100, 40)).toEqual([1])
    // Midpoint far from both lamps is empty (0 lights evaluated!)
    expect(readCell(50, 20)).toEqual([])
  })

  it('prioritizes the closest/strongest lamps when more than MAX_LIGHTS_PER_TILE overlap one cell', () => {
    const lamps: NightLightSource[] = Array.from({ length: 12 }, (_, i) => ({
      x: i * 1.2,
      y: 4,
      z: 0,
      radius: 18,
      haloSize: 4,
      kind: 'lantern' as const,
    }))
    const grid = buildNightLightGrid(lamps)
    expect(grid.saturatedTiles).toBeGreaterThan(0)
    const gx = Math.floor((0 - grid.originX) / grid.cellSize)
    const gz = Math.floor((0 - grid.originZ) / grid.cellSize)
    const base = (gz * grid.gridWidth + gx) * MAX_LIGHTS_PER_TILE
    const slots = Array.from({ length: MAX_LIGHTS_PER_TILE }, (_, s) => grid.gridData[base + s] - 1)
    expect(slots).toHaveLength(MAX_LIGHTS_PER_TILE)
    // Lamp 0 (nearest to x=0) must be included in the cell covering x=0
    expect(slots).toContain(0)
    expect(new Set(slots).size).toBe(MAX_LIGHTS_PER_TILE)
  })

  it('honors per-brick emissiveLight overrides (force on with moon tone/radius, or mute auto lamps)', () => {
    const b = new ArchitectureBuilder('custom-light-test')
    b.place('brick-2x4', 'dark-gray', 0, 0, 0)
    b.bricks[0].emissiveLight = { enabled: true, radius: 22, tone: 'moon' }
    b.place('brick-round-1x1', 'yellow', 12, 3.6, 0)
    b.bricks[1].emissiveLight = { enabled: false }

    const lights = extractNightLights(b.bricks)
    expect(lights).toHaveLength(1)
    expect(lights[0].radius).toBe(22)
    expect(lights[0].tone).toBe('moon')

    const grid = buildNightLightGrid(lights)
    // Negative w encodes cool moonlight tone in the GPU data texture
    expect(grid.lampData[3]).toBe(-22)
  })
})

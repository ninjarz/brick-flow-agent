import { describe, expect, it } from 'vitest'
import { createMeadowDynamicField, MEADOW_DYNAMIC_SIZE } from './meadowDynamicField'

describe('meadowDynamicField', () => {
  it('stamps directional trample trails and decays them smoothly over time', () => {
    const field = createMeadowDynamicField(0, 0, 100)
    field.stampTrample(0, 0, 4, 1, 0, 1)
    const centerIdx = (Math.floor(MEADOW_DYNAMIC_SIZE / 2) * MEADOW_DYNAMIC_SIZE + Math.floor(MEADOW_DYNAMIC_SIZE / 2)) * 4
    expect(field.data[centerIdx]).toBeGreaterThan(200)
    // Direction (1, 0) -> B ≈ 255, A ≈ 128
    expect(field.data[centerIdx + 2]).toBeGreaterThan(240)
    expect(Math.abs(field.data[centerIdx + 3] - 128)).toBeLessThanOrEqual(2)

    // Decay over 5 seconds -> fully springs back to 0
    for (let i = 0; i < 60; i += 1) field.stepDecay(0.1)
    expect(field.data[centerIdx]).toBe(0)
    field.dispose()
  })

  it('stamps persistent battle scorch in G channel and clears on reset', () => {
    const field = createMeadowDynamicField(0, 0, 100)
    field.stampScorch(10, -10, 5, 1)
    const tx = Math.floor(((10 / 200) + 0.5) * MEADOW_DYNAMIC_SIZE)
    const ty = Math.floor(((-10 / 200) + 0.5) * MEADOW_DYNAMIC_SIZE)
    const idx = (ty * MEADOW_DYNAMIC_SIZE + tx) * 4
    expect(field.data[idx + 1]).toBeGreaterThan(200)

    // Scorch does not decay with trample
    field.stepDecay(0.1)
    expect(field.data[idx + 1]).toBeGreaterThan(200)

    field.clearScorch()
    expect(field.data[idx + 1]).toBe(0)
    field.dispose()
  })

  it('stamps radial outward blast shockwaves that flatten grass away from epicenter and recover', () => {
    const field = createMeadowDynamicField(0, 0, 100)
    field.stampShockwave(0, 0, 8, 1)
    const mid = Math.floor(MEADOW_DYNAMIC_SIZE / 2)
    // East of epicenter (+X) -> B > 220, A ≈ 128
    const eastIdx = (mid * MEADOW_DYNAMIC_SIZE + (mid + 3)) * 4
    expect(field.data[eastIdx]).toBeGreaterThan(150)
    expect(field.data[eastIdx + 2]).toBeGreaterThan(220)
    expect(Math.abs(field.data[eastIdx + 3] - 128)).toBeLessThanOrEqual(24)

    // West of epicenter (-X) -> B < 35
    const westIdx = (mid * MEADOW_DYNAMIC_SIZE + (mid - 3)) * 4
    expect(field.data[westIdx]).toBeGreaterThan(150)
    expect(field.data[westIdx + 2]).toBeLessThan(35)

    for (let i = 0; i < 60; i += 1) field.stepDecay(0.1)
    expect(field.data[eastIdx]).toBe(0)
    field.dispose()
  })
})

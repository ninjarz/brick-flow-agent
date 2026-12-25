import { describe, expect, it } from 'vitest'
import {
  createSandTrailController,
  evaluateSandTrailStrength,
  MAX_SAND_TRAIL_POINTS,
  SAND_TRAIL_FADE_IN_SECONDS,
  SAND_TRAIL_LIFETIME_SECONDS,
} from './sandTrail'

describe('sandTrail', () => {
  it('fades in quickly and dissolves smoothly over its ~1s lifetime', () => {
    expect(evaluateSandTrailStrength(-0.1)).toBe(0)
    expect(evaluateSandTrailStrength(0)).toBe(0)
    const peak = evaluateSandTrailStrength(SAND_TRAIL_FADE_IN_SECONDS)
    expect(peak).toBeGreaterThan(0.95)
    const mid = evaluateSandTrailStrength(SAND_TRAIL_LIFETIME_SECONDS * 0.5)
    expect(mid).toBeGreaterThan(0.2)
    expect(mid).toBeLessThan(peak)
    const late = evaluateSandTrailStrength(SAND_TRAIL_LIFETIME_SECONDS * 0.9)
    expect(late).toBeGreaterThan(0)
    expect(late).toBeLessThan(0.08)
    expect(evaluateSandTrailStrength(SAND_TRAIL_LIFETIME_SECONDS)).toBe(0)
  })

  it('records connected stroke segments, breaks across large jumps/pointer leaves, and prunes expired nodes', () => {
    const trail = createSandTrailController({ random: () => 0.5 })
    expect(trail.pushPoint(0, 0, 1.0)).toBe(true)
    // Freshly born node at age 0 still keeps demand-render active so fade-in animates smoothly.
    expect(trail.syncUniforms(1.0)).toBe(true)
    // Micro-jitter below minimum spacing is ignored to keep ring buffer smooth.
    expect(trail.pushPoint(0.1, 0.1, 1.02)).toBe(false)
    expect(trail.pushPoint(2.0, 0, 1.05)).toBe(true)
    expect(trail.pushPoint(4.0, 1.0, 1.1)).toBe(true)

    // Large jump breaks stroke connectivity so no teleport line is drawn across the map.
    expect(trail.pushPoint(40.0, 1.0, 1.15)).toBe(true)
    trail.endStroke()
    expect(trail.pushPoint(42.0, 1.0, 1.2)).toBe(true)

    expect(trail.syncUniforms(1.3)).toBe(true)
    expect(trail.uniforms.uSandTrailCount.value).toBe(5)
    expect(trail.uniforms.uSandTrailBounds.value.x).toBeLessThan(0)
    expect(trail.uniforms.uSandTrailBounds.value.z).toBeGreaterThan(42)
    const slots = trail.uniforms.uSandTrail.value
    // Slot 0 starts stroke (negative z), slots 1 & 2 connect (positive z), slot 3 breaks (negative z), slot 4 breaks after endStroke (negative z).
    expect(slots[0].z).toBeLessThan(0)
    expect(slots[1].z).toBeGreaterThan(0)
    expect(slots[2].z).toBeGreaterThan(0)
    expect(slots[3].z).toBeLessThan(0)
    expect(slots[4].z).toBeLessThan(0)

    // Once lifetime elapses (~1s), all nodes are pruned and syncUniforms returns false (idle GPU sleep).
    expect(trail.syncUniforms(1.3 + SAND_TRAIL_LIFETIME_SECONDS + 0.3)).toBe(false)
    expect(trail.uniforms.uSandTrailCount.value).toBe(0)
    expect(trail.getNodeCount()).toBe(0)
  })

  it('caps ring buffer length at MAX_SAND_TRAIL_POINTS and varies stroke radius/lifetime organically', () => {
    let seed = 0.1
    const trail = createSandTrailController({
      random: () => {
        seed = (seed * 9301 + 49297) % 233280
        return seed / 233280
      },
    })
    for (let i = 0; i < MAX_SAND_TRAIL_POINTS + 15; i += 1) {
      trail.pushPoint(i * 1.5, 0, 2.0 + i * 0.008)
    }
    expect(trail.getNodeCount()).toBe(MAX_SAND_TRAIL_POINTS)
    const afterAllBorn = 2.0 + (MAX_SAND_TRAIL_POINTS + 15) * 0.008 + 0.05
    expect(trail.syncUniforms(afterAllBorn)).toBe(true)
    expect(trail.uniforms.uSandTrailCount.value).toBe(MAX_SAND_TRAIL_POINTS)
    // Organic radius variation across nodes (not all identical).
    const radii = new Set(trail.uniforms.uSandTrail.value.slice(0, 10).map(v => Number(v.w.toFixed(3))))
    expect(radii.size).toBeGreaterThan(3)
  })
})

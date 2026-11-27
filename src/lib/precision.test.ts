import { Matrix4 } from 'three'
import { describe, expect, it } from 'vitest'
import hogwartsPlanJson from '../data/legoHogwartsPlan.json'
import type { BuildPlan } from '../types/bricks'
import { applyBrickRotationMatrix, getBrickRotationMatrix, isIdentityRotationMatrix } from './brickOrientation'
import { createBuildGraph, makeBrick } from './planUtils'
import {
  COLLISION_CONTACT_TOLERANCE,
  GROUND_CONTACT_TOLERANCE,
  MATH_EPSILON,
  normalizeBrickPosePrecision,
  normalizePlanPrecision,
  orthonormalizeOrientationTuple,
} from './precision'

describe('precision governance', () => {
  it('enforces a strict tolerance hierarchy', () => {
    expect(MATH_EPSILON).toBeLessThan(COLLISION_CONTACT_TOLERANCE)
    expect(COLLISION_CONTACT_TOLERANCE).toBeLessThan(GROUND_CONTACT_TOLERANCE)
  })

  it('orthonormalizes drifted rotation matrices while preserving both +1 and -1 handedness', () => {
    const checkOrthonormal = (m: readonly number[], expectedDet: 1 | -1) => {
      const lx = Math.hypot(m[0], m[3], m[6])
      const ly = Math.hypot(m[1], m[4], m[7])
      const lz = Math.hypot(m[2], m[5], m[8])
      const dxy = m[0] * m[1] + m[3] * m[4] + m[6] * m[7]
      const dxz = m[0] * m[2] + m[3] * m[5] + m[6] * m[8]
      const dyz = m[1] * m[2] + m[4] * m[5] + m[7] * m[8]
      const det = m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6])
      expect(lx).toBeCloseTo(1, 6)
      expect(ly).toBeCloseTo(1, 6)
      expect(lz).toBeCloseTo(1, 6)
      expect(Math.abs(dxy)).toBeLessThan(1e-6)
      expect(Math.abs(dxz)).toBeLessThan(1e-6)
      expect(Math.abs(dyz)).toBeLessThan(1e-6)
      expect(det).toBeCloseTo(expectedDet, 6)
    }

    // Slightly drifted proper rotation (det ~ +1)
    checkOrthonormal(orthonormalizeOrientationTuple([
      1.0004, 0.0002, 0,
      -0.0002, 0.9997, 0,
      0, 0, 1.0001,
    ]), 1)

    // Slightly drifted reflected LDraw matrix (det ~ -1)
    checkOrthonormal(orthonormalizeOrientationTuple([
      -1.0003, 0.0001, 0,
      0.0001, 0.9998, 0,
      0, 0, 1.0002,
    ]), -1)
  })

  it('accumulates zero rotational drift across 24 consecutive 15-degree steps (360 degrees)', () => {
    let brick = makeBrick('plate-1x3', 'gray', 4, 0, 4)
    const step15 = new Matrix4().makeRotationY((-15 * Math.PI) / 180)
    for (let i = 0; i < 24; i++) {
      const nextRot = step15.clone().multiply(getBrickRotationMatrix(brick.pose))
      brick = applyBrickRotationMatrix(brick, nextRot)
    }
    expect(isIdentityRotationMatrix(getBrickRotationMatrix(brick.pose), 1e-6)).toBe(true)
    expect(brick.pose.orientationMatrix).toBeUndefined()
  })

  it('snaps sub-millimeter floor residue to 0 without disturbing raised bricks', () => {
    const lowPose = normalizeBrickPosePrecision({ xStud: 1, yStud: 0.001257, zStud: 2, rotationQuarterTurns: 0 })
    expect(lowPose.yStud).toBe(0)

    const raisedPose = normalizeBrickPosePrecision({ xStud: 1, yStud: 0.4, zStud: 2, rotationQuarterTurns: 0 })
    expect(raisedPose.yStud).toBe(0.4)
  })

  it('normalizes LEGO 71043 Hogwarts Castle so Great Hall and East Castle are independently grounded', () => {
    const normalized = normalizePlanPrecision(hogwartsPlanJson as unknown as BuildPlan)
    const structures = normalized.structures ?? []
    const greatHall = structures.find((s) => s.name.includes('礼堂'))
    const eastCastle = structures.find((s) => s.name.includes('东侧'))
    expect(greatHall).toBeDefined()
    expect(eastCastle).toBeDefined()

    for (const structure of [greatHall!, eastCastle!]) {
      const idSet = new Set(structure.brickIds)
      const bricks = normalized.bricks.filter((b) => idSet.has(b.id))
      const minY = Math.min(...bricks.map((b) => b.pose.yStud))
      expect(minY).toBe(0)
      const graph = createBuildGraph(bricks)
      expect(graph.groundedIds.size).toBeGreaterThan(0)
    }
  })
})

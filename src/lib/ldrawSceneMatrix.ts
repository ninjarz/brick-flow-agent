import { Matrix4 } from 'three'
import type { BrickDefinition, PlacedBrick } from '../types/bricks'
import { getBrickWorldFrame } from './brickUnits'

const matrices = new WeakMap<BrickDefinition, WeakMap<PlacedBrick, Matrix4>>()

/** Exactly the same nested yaw / pitch / roll / source matrix as BrickPoseRotation. */
export const getLDrawSceneMatrix = (definition: BrickDefinition, brick: PlacedBrick) => {
  let byBrick = matrices.get(definition)
  if (!byBrick) { byBrick = new WeakMap(); matrices.set(definition, byBrick) }
  const cached = byBrick.get(brick)
  if (cached) return cached
  const frame = getBrickWorldFrame(definition, brick.pose)
  const { pose } = brick
  const matrix = new Matrix4().makeTranslation(frame.x, frame.y, frame.z)
  matrix.multiply(new Matrix4().makeRotationY(-pose.rotationQuarterTurns * Math.PI / 2))
  matrix.multiply(new Matrix4().makeRotationX(-(pose.verticalQuarterTurns ?? 0) * Math.PI / 2))
  matrix.multiply(new Matrix4().makeRotationZ((pose.rollQuarterTurns ?? 0) * Math.PI / 2))
  const m = pose.orientationMatrix
  if (m) matrix.multiply(new Matrix4().set(m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0, 0, 0, 0, 1))
  byBrick.set(brick, matrix)
  return matrix
}

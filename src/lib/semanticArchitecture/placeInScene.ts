import { brickById } from '../../data/basicBricks'
import type { BrickRotationQuarterTurns, PlacedBrick } from '../../types/bricks'
import { getBrickFootprintWorldBounds } from '../ldrawBounds'
import { compileArchitecture, type SemanticSpec } from './index'

export type SceneArchitectureAddition = SemanticSpec & { id: string; x: number; z: number; rotation: BrickRotationQuarterTurns }
export type SceneBrickBounds = ReturnType<typeof getBrickFootprintWorldBounds>
type Bounds = SceneBrickBounds

export const boundsOf = (brick: PlacedBrick) => {
  const part = brickById.get(brick.brickId)
  if (!part) throw new Error(`Unrecognized scene brick ${brick.brickId}.`)
  return getBrickFootprintWorldBounds(part, brick.pose)
}
export const mergeBounds = (items: Bounds[]): Bounds => items.reduce((a, b) => ({
  minX: Math.min(a.minX, b.minX), maxX: Math.max(a.maxX, b.maxX),
  minY: Math.min(a.minY, b.minY), maxY: Math.max(a.maxY, b.maxY),
  minZ: Math.min(a.minZ, b.minZ), maxZ: Math.max(a.maxZ, b.maxZ),
}))
const rotate = (x: number, z: number, turns: BrickRotationQuarterTurns): [number, number] => {
  switch (turns) {
    case 0: return [x, z]
    case 1: return [-z, x]
    case 2: return [-x, -z]
    case 3: return [z, -x]
  }
}

export function placeModule(addition: SceneArchitectureAddition) {
  const module = compileArchitecture({ intent: addition.intent, scale: addition.scale, palette: addition.palette })
  const prefix = `scene-add-${addition.id}`
  const idOf = (id: string) => `${prefix}-${id}`
  const rotated = module.bricks.map(brick => {
    // Orthogonal poses anchor the minimum X/Z corner, not the rotation pivot.
    const a = boundsOf(brick)
    const p0 = rotate(a.minX, a.minZ, addition.rotation)
    const p1 = rotate(a.maxX, a.maxZ, addition.rotation)
    const next = (brick.pose.rotationQuarterTurns + addition.rotation) % 4 as BrickRotationQuarterTurns
    return {
      ...brick, id: idOf(brick.id),
      pose: { ...brick.pose, xStud: Math.min(p0[0], p1[0]), zStud: Math.min(p0[1], p1[1]), rotationQuarterTurns: next },
    }
  })
  const bounds = mergeBounds(rotated.map(boundsOf))
  const bricks = rotated.map(brick => ({
    ...brick,
    pose: { ...brick.pose, xStud: Math.round(brick.pose.xStud - bounds.minX + addition.x), zStud: Math.round(brick.pose.zStud - bounds.minZ + addition.z) },
  }))
  const structure = module.structures![0]
  return {
    bricks,
    steps: module.steps.map(step => ({ ...step, id: idOf(step.id), brickIds: step.brickIds.map(idOf) })),
    structure: { ...structure, id: prefix, brickIds: structure.brickIds.map(idOf), roofBrickIds: structure.roofBrickIds?.map(idOf) },
    bounds: mergeBounds(bricks.map(boundsOf)),
  }
}


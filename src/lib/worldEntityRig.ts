import { Matrix4, Mesh, type Group, type Object3D } from 'three'
import type { WorldEntity } from '../types/world'

type RigPart = { mesh: Mesh; parent: Matrix4; local?: Matrix4 }
type RigJoint = { object: Object3D; parent: Matrix4; offset?: Matrix4; matrix: Matrix4 }
type RigVisual = { role: string; faction: string; factionColor?: string; height: number; visibilityRadius: number }
type RigPose = { root: Group; pivot: Group; offset: Matrix4 }

export type WorldEntityRig = {
  id: string
  anchor: Group
  rootMatrix: Matrix4
  joints: RigJoint[]
  parts: Record<string, RigPart[]>
  visual?: RigVisual
  pose?: RigPose
  distant: boolean
  offscreen: boolean
}
export type WorldEntityModelRegistry = Map<Group, WorldEntityRig>
export type WorldEntityFrame = {
  entity: WorldEntity
  elapsedSeconds: number
  paused: boolean
}
export type WorldEntityFrameReader = (id: string) => WorldEntityFrame | undefined

const identity = new Matrix4()

export function registerWorldEntityRig(
  registry: WorldEntityModelRegistry, id: string, model: Group, anchor: Group, animatedParts: readonly Object3D[], visual?: RigVisual,
  pose?: Pick<RigPose, 'root' | 'pivot'>,
) {
  const rig: WorldEntityRig = { id, anchor, rootMatrix: new Matrix4(), joints: [], parts: {}, visual, distant: false, offscreen: false }
  if (pose && pose.pivot.parent === pose.root) {
    const offset = new Matrix4()
    let part: Object3D | null = anchor
    for (; part && part !== pose.pivot; part = part.parent) {
      part.updateMatrix()
      offset.premultiply(part.matrix)
    }
    if (part === pose.pivot) rig.pose = { ...pose, offset }
  }
  const animated = new Set(animatedParts)
  // Collapse fixed transforms between animated joints once. Expressions can
  // switch visibility without having to recalculate the transform of the face.
  const visit = (object: Object3D, parent: Matrix4, offset?: Matrix4) => {
    object.updateMatrix()
    if (animated.has(object)) {
      const matrix = new Matrix4()
      rig.joints.push({ object, parent, offset, matrix })
      parent = matrix
      offset = undefined
    } else if (!object.matrix.equals(identity)) {
      offset = offset ? new Matrix4().multiplyMatrices(offset, object.matrix) : object.matrix.clone()
    }
    if (object instanceof Mesh && !Array.isArray(object.material)) {
      const key = `${object.geometry.id}:${object.material.id}:${object.castShadow}`
      const parts = rig.parts[key] ??= []
      parts.push({ mesh: object, parent, local: offset })
    }
    for (const child of object.children) visit(child, parent, offset)
  }
  visit(model, rig.rootMatrix)
  registry.set(model, rig)
  return () => { registry.delete(model) }
}

export function updateWorldEntityRigRoot(rig: WorldEntityRig, batchInverse: Matrix4, batchGroup?: Group) {
  const pose = rig.pose
  // A sibling batch renders in the same parent space as the character root.
  // The root and knockdown pivot are the only animated ancestors of the anchor.
  if (pose && batchGroup && pose.root.parent === batchGroup.parent && batchGroup.matrix.equals(identity)) {
    pose.root.updateMatrix()
    pose.pivot.updateMatrix()
    rig.rootMatrix.multiplyMatrices(pose.root.matrix, pose.pivot.matrix).multiply(pose.offset)
    return
  }
  rig.anchor.updateWorldMatrix(true, false)
  rig.rootMatrix.multiplyMatrices(batchInverse, rig.anchor.matrixWorld)
}

export function updateWorldEntityRigJoints(rig: WorldEntityRig) {
  if (rig.distant || rig.offscreen) return
  for (const { object, parent, offset, matrix } of rig.joints) {
    object.updateMatrix()
    if (offset) matrix.multiplyMatrices(parent, offset).multiply(object.matrix)
    else matrix.multiplyMatrices(parent, object.matrix)
  }
}

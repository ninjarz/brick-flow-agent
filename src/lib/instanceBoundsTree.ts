import { Box3, Matrix4, Ray } from 'three'

type BoundsNode = { bounds: Box3; indices?: number[]; left?: BoundsNode; right?: BoundsNode }
const leafSize = 8

/** Immutable instance broad phase. Results retain source order and exact leaf AABB semantics. */
export const createInstanceBoundsQuery = (bounds: Box3[]) => {
  const build = (indices: number[]): BoundsNode => {
    const envelope = new Box3()
    for (const index of indices) envelope.union(bounds[index])
    if (indices.length <= leafSize) return { bounds: envelope, indices }
    const extent = envelope.max.clone().sub(envelope.min)
    const axis = extent.x >= extent.y && extent.x >= extent.z ? 'x' : extent.y >= extent.z ? 'y' : 'z'
    indices.sort((a, b) => (bounds[a].min[axis] + bounds[a].max[axis]) - (bounds[b].min[axis] + bounds[b].max[axis]))
    const middle = Math.floor(indices.length / 2)
    return { bounds: envelope, left: build(indices.slice(0, middle)), right: build(indices.slice(middle)) }
  }
  return queryFromTree(bounds, build(bounds.map((_, index) => index)))
}

type InstanceBoundsQuery = {
  (ray: Ray, matrixWorld: Matrix4): number[]
  subset: (bounds: Box3[], sourceToDestination: Int32Array) => InstanceBoundsQuery
}

const queryFromTree = (bounds: Box3[], root: BoundsNode | undefined): InstanceBoundsQuery => {
  const query = (ray: Ray, matrixWorld: Matrix4): number[] => {
    const candidates: number[] = []
    const worldBounds = new Box3()
    const visit = (node: BoundsNode) => {
      if (!ray.intersectsBox(worldBounds.copy(node.bounds).applyMatrix4(matrixWorld))) return
      if (node.indices) {
        for (const index of node.indices) {
          if (ray.intersectsBox(worldBounds.copy(bounds[index]).applyMatrix4(matrixWorld))) candidates.push(index)
        }
      } else {
        visit(node.left!)
        visit(node.right!)
      }
    }
    if (root) visit(root)
    return candidates.sort((a, b) => a - b)
  }
  return Object.assign(query, {
    // Preserve the settled partition, but re-fit every surviving branch and
    // remap compacted rows. No subtree or source query is held by the result.
    subset: (nextBounds: Box3[], sourceToDestination: Int32Array) => {
      const filter = (node: BoundsNode): BoundsNode | undefined => {
        if (node.indices) {
          const indices: number[] = []
          const envelope = new Box3()
          for (const source of node.indices) {
            const destination = sourceToDestination[source]
            if (destination < 0) continue
            indices.push(destination)
            envelope.union(nextBounds[destination])
          }
          return indices.length ? { indices, bounds: envelope } : undefined
        }
        const left = filter(node.left!)
        const right = filter(node.right!)
        return left && right ? { bounds: left.bounds.clone().union(right.bounds), left, right } : left ?? right
      }
      return queryFromTree(nextBounds, root && filter(root))
    },
  })
}

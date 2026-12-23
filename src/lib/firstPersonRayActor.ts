import type { Object3D } from 'three'

// Batched soldiers share one object; individual actors instead own a parent group.
export function firstPersonRayActor(object: Object3D, instanceId?: number): string | undefined {
  for (let node: Object3D | null = object; node; node = node.parent) {
    const id = (instanceId === undefined ? undefined : node.userData.entityIds?.[instanceId]) ?? node.userData.worldActorId
    if (typeof id === 'string') return id
  }
  return undefined
}

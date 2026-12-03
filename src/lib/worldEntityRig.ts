import { Mesh, type Group } from 'three'

export type WorldEntityRig = { id: string; model: Group; anchor: Group; meshes: Record<string, Mesh[]> }

export type WorldEntityModelRegistry = Map<Group, WorldEntityRig>

export function registerWorldEntityRig(registry: WorldEntityModelRegistry, id: string, model: Group, anchor: Group) {
  const meshes: WorldEntityRig['meshes'] = {}
  model.traverse(object => {
    if (!(object instanceof Mesh) || Array.isArray(object.material)) return
    const key = `${object.geometry.id}:${object.material.id}:${object.castShadow}`
    const matchingMeshes = meshes[key] ??= []
    matchingMeshes.push(object)
  })
  registry.set(model, { id, model, anchor, meshes })
  return () => { registry.delete(model) }
}

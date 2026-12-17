import { DirectionalLight, InstancedBufferGeometry, InstancedMesh, PointLight, SpotLight, type Light, type Mesh } from 'three'

/** WebGL uploads whole attributes and selects programs/VAOs independently of
 * the submitted vertex and instance counts. Warm them with one triangle,
 * not an entire district. Nothing may yield with the shared mould clipped. */
export function renderUploadProbe(mesh: Mesh, render: () => void) {
  const geometry = mesh.geometry
  const { start, count } = geometry.drawRange
  const bodies = mesh instanceof InstancedMesh ? mesh : undefined
  const edges = geometry instanceof InstancedBufferGeometry ? geometry : undefined
  const bodyCount = bodies?.count
  const edgeCount = edges?.instanceCount
  try {
    geometry.setDrawRange(start, Math.min(count, 3))
    if (bodies) bodies.count = Math.min(bodies.count, 1)
    if (edges) edges.instanceCount = Math.min(edges.instanceCount, 1)
    render()
  } finally {
    geometry.setDrawRange(start, count)
    if (bodies && bodyCount !== undefined) bodies.count = bodyCount
    if (edges && edgeCount !== undefined) edges.instanceCount = edgeCount
  }
}

/** Keep the shadow shader variant, without clearing a full-size shadow
 * target for every single staged batch. Only the staging clone is changed. */
export function cloneProbeLight(source: Light) {
  const light = source.clone()
  if (light instanceof DirectionalLight || light instanceof SpotLight || light instanceof PointLight) {
    light.shadow.mapSize.set(1, 1)
  }
  return light
}

import { BasicShadowMap, DirectionalLight, MeshStandardMaterial, Object3D, PCFShadowMap, PCFSoftShadowMap } from 'three'
import type { BufferGeometry, Camera, Material, Mesh, Scene } from 'three'

// VSM can include receivers in its depth pass. The exact caster tracker
// deliberately does not infer VSM (or other future map types) from castShadow.
export const canTrackPausedShadowMap = (type: number) =>
  type === BasicShadowMap || type === PCFShadowMap || type === PCFSoftShadowMap

type Caster = Mesh<BufferGeometry, Material | Material[]> & {
  boundingSphere?: BufferGeometry['boundingSphere']
  count?: number
  instanceMatrix?: { version: number }
  isSkinnedMesh?: boolean
  isBatchedMesh?: boolean
}

type Snapshot = { frame: number; key: unknown[]; matrix: number[] }

const comparableMaterials = (material: Material): boolean => {
  // Do not cache unusual programmable/animated shadow casters. The LEGO
  // body's standard material and ordinary actor meshes have opaque depth.
  const m = material as Material & {
    isShaderMaterial?: boolean; alphaMap?: unknown; map?: unknown
    displacementMap?: unknown; wireframe?: boolean
  }
  return !m.isShaderMaterial && !m.alphaTest && !m.alphaHash && !m.displacementMap &&
    !m.clippingPlanes?.length && !(m.alphaMap || m.map && m.transparent)
}

/**
 * Tracks the exact caster transforms and uploaded positions of opaque paused
 * scenes. It runs after Three updates the world matrices, immediately before
 * the directional shadow pass. It never judges an actor by its ID or by the
 * camera's color frustum: actors may cast onto the view from outside it.
 */
export function createPausedShadowCasterTracker() {
  const previous = new Map<Object3D, Snapshot>()
  let frame = 0
  return (scene: Scene, camera: Camera) => {
    frame += 1
    let changed = false
    function track(object: Object3D, key: unknown[]) {
      const old = previous.get(object)
      const matrix = object.matrixWorld.elements
      if (!old || key.length !== old.key.length || key.some((value, i) => value !== old.key[i])
        || matrix.some((value, i) => value !== old.matrix[i])) {
        changed = true
        previous.set(object, { frame, key, matrix: matrix.slice() })
      } else {
        old.frame = frame
      }
    }
    scene.traverseVisible(object => {
      if (!object.castShadow || !object.layers.test(camera.layers)) return
      // A light requests a shadow pass but is not itself a drawable caster.
      // Keep the light, its target and projection in the cache key.
      if (object instanceof DirectionalLight) {
        const { shadow, target } = object
        track(object, [shadow, shadow.map, shadow.mapSize.x, shadow.mapSize.y,
          ...target.matrixWorld.elements, ...shadow.camera.projectionMatrix.elements, camera.layers.mask])
        return
      }
      const mesh = object as Caster
      if (!mesh.isMesh || mesh.customDepthMaterial || mesh.onBeforeShadow !== Object3D.prototype.onBeforeShadow || mesh.isSkinnedMesh || mesh.isBatchedMesh
        || mesh.morphTargetInfluences?.length || Array.isArray(mesh.material)
        || !comparableMaterials(mesh.material)) {
        // Safe fallback for custom casters whose shader can change without
        // changing the geometry, pose or standard material properties.
        changed = true
        return
      }
      if (!mesh.material.visible || mesh.count === 0) return
      const geometry = mesh.geometry
      const position = geometry.attributes.position
      if (!position || !('version' in position)) { changed = true; return }
      // Three r168 uses a separate depth material for opaque standard meshes.
      // Colour program revisions do not affect depth. Track depth inputs
      // explicitly and retain version invalidation for other materials.
      const standard = mesh.material instanceof MeshStandardMaterial && !mesh.material.wireframe
      const bounds = mesh.frustumCulled
        ? ('boundingSphere' in mesh ? mesh.boundingSphere : geometry.boundingSphere)
        : null
      track(mesh, [
        geometry, position, position.version, geometry.index, geometry.index?.version ?? 0,
        mesh.count ?? -1, mesh.instanceMatrix, mesh.instanceMatrix?.version ?? 0, mesh.material, standard ? null : mesh.material.version,
        mesh.material.side, mesh.material.shadowSide ?? -1,
        Number('wireframe' in mesh.material && mesh.material.wireframe),
        'wireframeLinewidth' in mesh.material ? mesh.material.wireframeLinewidth : undefined,
        mesh.frustumCulled, bounds?.center.x, bounds?.center.y, bounds?.center.z, bounds?.radius,
        geometry.drawRange.start, geometry.drawRange.count, camera.layers.mask,
      ])
    })
    for (const [mesh, record] of previous) {
      if (record.frame === frame) continue
      previous.delete(mesh)
      changed = true
    }
    return changed
  }
}

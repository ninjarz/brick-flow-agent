import { Color, Euler, Matrix4, Quaternion, Vector3, type InstancedMesh } from 'three'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import type { WorldEntity } from '../types/world'
import { getWorldFactionPalette } from './worldFactionStyle'
import type { TeleportPlayback } from './teleportPlayback'
import { markInstancePrefix } from './worldInstanceUpload'

export const maxEntityIndicators = 256
const healthy = new Color('#4ade80')
const wounded = new Color('#facc15')
const critical = new Color('#ff3b30')
const ringColors = new Map<string, Color>()

function finishBatch(mesh: InstancedMesh, count: number) {
  mesh.count = count
  markInstancePrefix(mesh.instanceMatrix, count)
  if (mesh.instanceColor) markInstancePrefix(mesh.instanceColor, count)
}

export function createWorldIndicatorWriter() {
  const positions = new Map<string, Vector3>()
  const right = new Vector3()
  const origin = new Vector3()
  const scale = new Vector3()
  const background = new Matrix4()
  const fill = new Matrix4()
  const ring = new Matrix4().makeRotationFromQuaternion(new Quaternion().setFromEuler(new Euler(-Math.PI / 2, 0, 0)))

  return (
    entities: readonly WorldEntity[], selectedId: string | undefined, rotation: Quaternion, deltaSeconds: number,
    bgMesh: InstancedMesh, fillMesh: InstancedMesh, ringMesh: InstancedMesh,
    teleport?: TeleportPlayback,
  ) => {
    const interp = 1 - Math.exp(-Math.min(deltaSeconds, 0.05) * 18)
    const count = Math.min(entities.length, maxEntityIndicators)
    // One camera basis for every billboard. Avoid converting quaternions to
    // Euler angles on a dummy Object3D for each of the three instances per unit.
    right.set(1, 0, 0).applyQuaternion(rotation)
    background.makeRotationFromQuaternion(rotation).scale(scale.set(1.65, 0.16, 1))

    let barCount = 0
    let ringCount = 0
    for (let i = 0; i < count; i += 1) {
      const entity = entities[i]
      const def = worldEntityDefinitionById.get(entity.definitionId)
      if (!def || entity.health <= 0) continue
      const { x, y, z } = entity.transform
      let pos = positions.get(entity.id)
      if (!pos) {
        pos = new Vector3(x, y, z)
        positions.set(entity.id, pos)
      } else {
        pos.x += (x - pos.x) * interp
        pos.y += (y - pos.y) * interp
        pos.z += (z - pos.z) * interp
      }

      if (teleport?.entityId === entity.id) pos.copy(teleport.position)
      const barY = pos.y + def.visual.heightStuds + 0.65
      bgMesh.setMatrixAt(barCount, background.setPosition(pos.x, barY, pos.z))
      const ratio = Math.max(0, Math.min(1, entity.health / Math.max(1, entity.maxHealth)))
      const offset = -0.8 + ratio * 0.8
      origin.set(pos.x + right.x * offset, barY + right.y * offset, pos.z + right.z * offset)
      scale.set(Math.max(0.001, 1.55 * ratio), 0.1, 1)
      fillMesh.setMatrixAt(barCount, fill.compose(origin, rotation, scale))
      fillMesh.setColorAt(barCount, ratio > 0.6 ? healthy : ratio > 0.3 ? wounded : critical)
      barCount += 1

      const hex = getWorldFactionPalette(entity.factionId).groundRing
      if (hex && entity.id !== selectedId && (teleport?.entityId !== entity.id || teleport.instant)) {
        let color = ringColors.get(hex)
        if (!color) {
          color = new Color(hex)
          ringColors.set(hex, color)
        }
        ringMesh.setMatrixAt(ringCount, ring.setPosition(pos.x, pos.y + 0.03, pos.z))
        ringMesh.setColorAt(ringCount, color)
        ringCount += 1
      }
    }

    finishBatch(bgMesh, barCount)
    finishBatch(fillMesh, barCount)
    finishBatch(ringMesh, ringCount)
  }
}

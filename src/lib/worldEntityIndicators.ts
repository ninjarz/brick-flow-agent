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

// Cache semantic inputs by packed slot, not actor ID. Precise doubles are compared
// before recomputing an identical matrix; do not quantize animation positions.
type BarSlot = { x: number; y: number; z: number; ratio: number; color: Color }
type RingSlot = { x: number; y: number; z: number; color: Color }

export function createWorldIndicatorWriter() {
  const positions = new Map<string, Vector3>()
  const right = new Vector3()
  const origin = new Vector3()
  const scale = new Vector3()
  const background = new Matrix4()
  const fill = new Matrix4()
  const ring = new Matrix4().makeRotationFromQuaternion(new Quaternion().setFromEuler(new Euler(-Math.PI / 2, 0, 0)))

  const barSlots: BarSlot[] = []
  const ringSlots: RingSlot[] = []
  let previousBackground: InstancedMesh | undefined
  let previousFill: InstancedMesh | undefined
  let previousRing: InstancedMesh | undefined
  let lastBars = 0
  let lastRings = 0
  const previousRotation = new Quaternion()
  return (
    entities: readonly WorldEntity[], selectedId: string | undefined, rotation: Quaternion, deltaSeconds: number,
    bgMesh: InstancedMesh, fillMesh: InstancedMesh, ringMesh: InstancedMesh,
    teleport?: TeleportPlayback, colors?: ReadonlyMap<string,string>,
  ) => {
    const interp = 1 - Math.exp(-Math.min(deltaSeconds, 0.05) * 18)
    const count = Math.min(entities.length, maxEntityIndicators)
    const newBars = previousBackground !== bgMesh || previousFill !== fillMesh
    const newRings = previousRing !== ringMesh
    const cameraChanged = newBars || !Object.is(rotation.x, previousRotation.x)
      || !Object.is(rotation.y, previousRotation.y) || !Object.is(rotation.z, previousRotation.z) || !Object.is(rotation.w, previousRotation.w)
    if (cameraChanged) {
      right.set(1, 0, 0).applyQuaternion(rotation)
      background.makeRotationFromQuaternion(rotation).scale(scale.set(1.65, 0.16, 1))
      previousRotation.copy(rotation)
    }
    let bgDirty = false
    let fillDirty = false
    let fillRgbDirty = false
    let ringDirty = false
    let ringRgbDirty = false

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
      const ratio = Math.max(0, Math.min(1, entity.health / Math.max(1, entity.maxHealth)))
      const color = ratio > 0.6 ? healthy : ratio > 0.3 ? wounded : critical
      const old = barSlots[barCount]
      const positionChanged = newBars || !old || !Object.is(pos.x, old.x)
        || !Object.is(barY, old.y) || !Object.is(pos.z, old.z)
      if (positionChanged || cameraChanged) {
        bgMesh.setMatrixAt(barCount, background.setPosition(pos.x, barY, pos.z))
        bgDirty = true
      }
      if (positionChanged || cameraChanged || !old || !Object.is(ratio, old.ratio)) {
        const offset = -0.8 + ratio * 0.8
        origin.set(pos.x + right.x * offset, barY + right.y * offset, pos.z + right.z * offset)
        scale.set(Math.max(0.001, 1.55 * ratio), 0.1, 1)
        fillMesh.setMatrixAt(barCount, fill.compose(origin, rotation, scale))
        fillDirty = true
      }
      if (newBars || !old || color !== old.color) {
        fillMesh.setColorAt(barCount, color)
        fillRgbDirty = true
      }
      if (old) {
        old.x = pos.x
        old.y = barY
        old.z = pos.z
        old.ratio = ratio
        old.color = color
      } else barSlots[barCount] = { x: pos.x, y: barY, z: pos.z, ratio, color }
      barCount += 1

      const hex = getWorldFactionPalette(entity.factionId, colors?.get(entity.factionId)).groundRing
      if (hex && entity.id !== selectedId && (teleport?.entityId !== entity.id || teleport.instant)) {
        let color = ringColors.get(hex)
        if (!color) {
          color = new Color(hex)
          ringColors.set(hex, color)
        }
        const oldRing = ringSlots[ringCount]
        const y = pos.y + .03
        if (newRings || !oldRing || !Object.is(oldRing.x, pos.x) || !Object.is(oldRing.y, y) || !Object.is(oldRing.z, pos.z)) {
          ringMesh.setMatrixAt(ringCount, ring.setPosition(pos.x, y, pos.z))
          ringDirty = true
        }
        if (newRings || !oldRing || oldRing.color !== color) {
          ringMesh.setColorAt(ringCount, color)
          ringRgbDirty = true
        }
        if (oldRing) {
          oldRing.x = pos.x
          oldRing.y = y
          oldRing.z = pos.z
          oldRing.color = color
        } else ringSlots[ringCount] = { x: pos.x, y, z: pos.z, color }
        ringCount += 1
      }
    }

    bgMesh.count = fillMesh.count = barCount
    ringMesh.count = ringCount
    // A previously skipped GPU draw may still own a shorter packed prefix.
    // Always refresh growing live tails; otherwise flag the original single
    // packed upload only if a current row can actually need it.
    if (bgDirty || barCount > lastBars) markInstancePrefix(bgMesh.instanceMatrix, barCount)
    if (fillDirty || barCount > lastBars) markInstancePrefix(fillMesh.instanceMatrix, barCount)
    if ((fillRgbDirty || barCount > lastBars) && fillMesh.instanceColor) markInstancePrefix(fillMesh.instanceColor, barCount)
    if (ringDirty || ringCount > lastRings) markInstancePrefix(ringMesh.instanceMatrix, ringCount)
    if ((ringRgbDirty || ringCount > lastRings) && ringMesh.instanceColor) markInstancePrefix(ringMesh.instanceColor, ringCount)
    lastBars = barCount
    lastRings = ringCount
    previousBackground = bgMesh
    previousFill = fillMesh
    previousRing = ringMesh
  }
}

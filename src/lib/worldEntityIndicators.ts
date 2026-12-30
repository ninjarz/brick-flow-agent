import { Color, Euler, Matrix4, Quaternion, Vector3, type InstancedMesh } from 'three'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import type { WorldEntity } from '../types/world'
import { getWorldFactionPalette } from './worldFactionStyle'
import type { TeleportPlayback } from './teleportPlayback'
import { markInstancePrefix } from './worldInstanceUpload'

export const maxEntityIndicators = 256
const staminaColor = new Color('#22d3ee')
const tiredColor = new Color('#fb923c')
const healthy = new Color('#4ade80')
const wounded = new Color('#facc15')
const critical = new Color('#ff3b30')
const shieldColor = new Color('#67e8f9')
const statusAuraColors: Record<string, Color> = {
  stun: new Color('#fde047'),
  burn: new Color('#f97316'),
  slow: new Color('#38bdf8'),
  armor: new Color('#facc15'),
  ward: new Color('#67e8f9'),
  regen: new Color('#4ade80'),
}
const ringColors = new Map<string, Color>()

// Cache semantic inputs by packed slot, not actor ID. Precise doubles are compared
// before recomputing an identical matrix; do not quantize animation positions.
type BarSlot = { x: number; y: number; z: number; ratio: number; color: Color }
type RingSlot = { x: number; y: number; z: number; color: Color }
type AuraSlot = { x: number; y: number; z: number; radius: number; color: Color }

export function createWorldIndicatorWriter() {
  const positions = new Map<string, Vector3>()
  const right = new Vector3()
  const up = new Vector3()
  const origin = new Vector3()
  const scale = new Vector3()
  const background = new Matrix4()
  const shieldBackground = new Matrix4()
  const fill = new Matrix4()
  const ring = new Matrix4().makeRotationFromQuaternion(new Quaternion().setFromEuler(new Euler(-Math.PI / 2, 0, 0)))
  const flatQuat = new Quaternion().setFromEuler(new Euler(-Math.PI / 2, 0, 0))
  const auraMatrix = new Matrix4()

  const barSlots: BarSlot[] = []
  const ringSlots: RingSlot[] = []
  const shieldSlots: BarSlot[] = []
  const auraSlots: AuraSlot[] = []
  let previousBackground: InstancedMesh | undefined
  let previousFill: InstancedMesh | undefined
  let previousRing: InstancedMesh | undefined
  let previousShield: InstancedMesh | undefined
  let previousAura: InstancedMesh | undefined
  let lastBars = 0
  let lastRings = 0
  let lastShields = 0
  let lastAuras = 0
  const previousRotation = new Quaternion()
  return (
    entities: readonly WorldEntity[], selectedId: string | undefined, rotation: Quaternion, deltaSeconds: number,
    bgMesh: InstancedMesh, fillMesh: InstancedMesh, ringMesh: InstancedMesh,
    teleport?: TeleportPlayback, colors?: ReadonlyMap<string,string>,
    shieldMesh?: InstancedMesh, auraMesh?: InstancedMesh,
  ) => {
    const interp = 1 - Math.exp(-Math.min(deltaSeconds, 0.05) * 18)
    const count = Math.min(entities.length, maxEntityIndicators)
    const newBars = previousBackground !== bgMesh || previousFill !== fillMesh
    const newRings = previousRing !== ringMesh
    const newShields = Boolean(shieldMesh && previousShield !== shieldMesh)
    const newAuras = Boolean(auraMesh && previousAura !== auraMesh)
    const cameraChanged = newBars || !Object.is(rotation.x, previousRotation.x)
      || !Object.is(rotation.y, previousRotation.y) || !Object.is(rotation.z, previousRotation.z) || !Object.is(rotation.w, previousRotation.w)
    if (cameraChanged) {
      right.set(1, 0, 0).applyQuaternion(rotation)
      up.set(0, 1, 0).applyQuaternion(rotation)
      background.makeRotationFromQuaternion(rotation).scale(scale.set(1.65, 0.16, 1))
      shieldBackground.makeRotationFromQuaternion(rotation).scale(scale.set(1.65, 0.34, 1))
      previousRotation.copy(rotation)
    }
    let selectedBar = -1
    let selectedEnergy: WorldEntity['stamina']
    let bgDirty = false
    let fillDirty = false
    let fillRgbDirty = false
    let ringDirty = false
    let ringRgbDirty = false
    let shieldDirty = false
    let auraDirty = false
    let auraRgbDirty = false

    let barCount = 0
    let ringCount = 0
    let shieldCount = 0
    let auraCount = 0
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
      const buffs = entity.combat.buffs
      const hasWard = Boolean(shieldMesh && buffs?.ward && buffs.ward.power > 0)
      const ratio = Math.max(0, Math.min(1, entity.health / Math.max(1, entity.maxHealth)))
      const color = ratio > 0.6 ? healthy : ratio > 0.3 ? wounded : critical
      const old = barSlots[barCount]
      const positionChanged = newBars || !old || !Object.is(pos.x, old.x)
        || !Object.is(barY, old.y) || !Object.is(pos.z, old.z)
      if (positionChanged || cameraChanged || hasWard) {
        if (hasWard) {
          bgMesh.setMatrixAt(barCount, shieldBackground.setPosition(
            pos.x + up.x * 0.085,
            barY + up.y * 0.085,
            pos.z + up.z * 0.085,
          ))
        } else {
          bgMesh.setMatrixAt(barCount, background.setPosition(pos.x, barY, pos.z))
        }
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
      if (entity.id === selectedId && entity.kind === 'actor' && entity.stamina) {
        selectedBar = barCount
        selectedEnergy = entity.stamina
      }
      barCount += 1

      if (hasWard && shieldMesh && buffs?.ward && shieldCount < maxEntityIndicators) {
        const shieldRatio = Math.max(0.08, Math.min(1, buffs.ward.power / Math.max(24, entity.maxHealth * 0.4)))
        const shieldX = pos.x + up.x * 0.155
        const shieldY = barY + up.y * 0.155
        const shieldZ = pos.z + up.z * 0.155
        const oldShield = shieldSlots[shieldCount]
        if (newShields || cameraChanged || !oldShield || !Object.is(shieldX, oldShield.x)
          || !Object.is(shieldY, oldShield.y) || !Object.is(shieldZ, oldShield.z) || !Object.is(shieldRatio, oldShield.ratio)) {
          const offset = -0.8 + shieldRatio * 0.8
          origin.set(shieldX + right.x * offset, shieldY + right.y * offset, shieldZ + right.z * offset)
          scale.set(Math.max(0.001, 1.55 * shieldRatio), 0.12, 1)
          shieldMesh.setMatrixAt(shieldCount, fill.compose(origin, rotation, scale))
          shieldDirty = true
        }
        if (oldShield) {
          oldShield.x = shieldX; oldShield.y = shieldY; oldShield.z = shieldZ; oldShield.ratio = shieldRatio
        } else shieldSlots[shieldCount] = { x: shieldX, y: shieldY, z: shieldZ, ratio: shieldRatio, color: shieldColor }
        shieldCount += 1
      }

      if (auraMesh && buffs && auraCount < maxEntityIndicators) {
        const priority = buffs.stun ? 'stun' : buffs.burn ? 'burn' : buffs.slow ? 'slow'
          : buffs.ward ? 'ward' : buffs.armor ? 'armor' : buffs.regen ? 'regen' : undefined
        if (priority) {
          const auraColor = statusAuraColors[priority]
          const auraY = priority === 'stun'
            ? pos.y + def.visual.heightStuds + 0.28
            : pos.y + 0.06
          const bodyRadius = 'radiusStuds' in def.body ? def.body.radiusStuds : Math.max(def.body.widthStuds, def.body.depthStuds) * 0.5
          const auraRadius = priority === 'stun' ? 0.52 : Math.min(1.65, Math.max(0.85, bodyRadius * 1.12))
          const oldAura = auraSlots[auraCount]
          if (newAuras || !oldAura || !Object.is(pos.x, oldAura.x) || !Object.is(auraY, oldAura.y)
            || !Object.is(pos.z, oldAura.z) || !Object.is(auraRadius, oldAura.radius)) {
            origin.set(pos.x, auraY, pos.z)
            scale.set(auraRadius, auraRadius, 1)
            auraMesh.setMatrixAt(auraCount, auraMatrix.compose(origin, flatQuat, scale))
            auraDirty = true
          }
          if (newAuras || !oldAura || oldAura.color !== auraColor) {
            auraMesh.setColorAt(auraCount, auraColor)
            auraRgbDirty = true
          }
          if (oldAura) {
            oldAura.x = pos.x; oldAura.y = auraY; oldAura.z = pos.z; oldAura.radius = auraRadius; oldAura.color = auraColor
          } else auraSlots[auraCount] = { x: pos.x, y: auraY, z: pos.z, radius: auraRadius, color: auraColor }
          auraCount += 1
        }
      }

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

    // Append only the selected actor's meter; keep the two existing draw calls.
    if (selectedBar >= 0 && barCount < bgMesh.instanceMatrix.count && barCount < fillMesh.instanceMatrix.count) {
      const { x, y, z } = barSlots[selectedBar]
      const fraction = (selectedEnergy?.value ?? 100) / 100
      origin.set(x, y, z).addScaledVector(up, -.16)
      bgMesh.setMatrixAt(barCount, fill.compose(origin, rotation, scale.set(1.65, .115, 1)))
      origin.addScaledVector(right, (fraction - 1) * .775)
      fillMesh.setMatrixAt(barCount, fill.compose(origin, rotation, scale.set(Math.max(.001, 1.55 * fraction), .065, 1)))
      fillMesh.setColorAt(barCount, selectedEnergy?.exhausted ? tiredColor : staminaColor)
      barSlots.length = barCount
      barCount++
      bgDirty = fillDirty = fillRgbDirty = true
    }
    bgMesh.count = fillMesh.count = barCount
    ringMesh.count = ringCount
    if (shieldMesh) shieldMesh.count = shieldCount
    if (auraMesh) auraMesh.count = auraCount
    // A previously skipped GPU draw may still own a shorter packed prefix.
    // Always refresh growing live tails; otherwise flag the original single
    // packed upload only if a current row can actually need it.
    if (bgDirty || barCount > lastBars) markInstancePrefix(bgMesh.instanceMatrix, barCount)
    if (fillDirty || barCount > lastBars) markInstancePrefix(fillMesh.instanceMatrix, barCount)
    if ((fillRgbDirty || barCount > lastBars) && fillMesh.instanceColor) markInstancePrefix(fillMesh.instanceColor, barCount)
    if (ringDirty || ringCount > lastRings) markInstancePrefix(ringMesh.instanceMatrix, ringCount)
    if ((ringRgbDirty || ringCount > lastRings) && ringMesh.instanceColor) markInstancePrefix(ringMesh.instanceColor, ringCount)
    if (shieldMesh && (shieldDirty || shieldCount > lastShields)) markInstancePrefix(shieldMesh.instanceMatrix, shieldCount)
    if (auraMesh && (auraDirty || auraCount > lastAuras)) markInstancePrefix(auraMesh.instanceMatrix, auraCount)
    if (auraMesh && (auraRgbDirty || auraCount > lastAuras) && auraMesh.instanceColor) markInstancePrefix(auraMesh.instanceColor, auraCount)
    lastBars = barCount
    lastRings = ringCount
    lastShields = shieldCount
    lastAuras = auraCount
    previousBackground = bgMesh
    previousFill = fillMesh
    previousRing = ringMesh
    previousShield = shieldMesh
    previousAura = auraMesh
  }
}

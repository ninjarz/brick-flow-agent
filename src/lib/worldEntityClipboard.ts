import type { WorldEntity } from '../types/world'
import { clampWorldCoordinate } from './worldCoordinates'
import { findNearestAvailableWorldEntityPoint, getWorldEntityCollisionRadius } from './worldEntityCollision'
import { stableEntityNumber } from './worldEntityCore'

export type WorldEntityFactionOption = 'blue' | 'red' | 'neutral'
export const WORLD_ENTITY_FACTION_ORDER: readonly WorldEntityFactionOption[] = ['blue', 'red', 'neutral']
export const WORLD_ENTITY_BATCH_COUNTS = [1, 3, 5, 10] as const
export type WorldEntityBatchCount = (typeof WORLD_ENTITY_BATCH_COUNTS)[number]

let entityPasteSeq = 0

const createCopiedEntityId = () => {
  entityPasteSeq += 1
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `entity-${crypto.randomUUID().slice(0, 8)}-${entityPasteSeq}`
  }
  return `entity-${Math.random().toString(36).slice(2, 8)}-${entityPasteSeq}`
}

const stripNumericSuffix = (name: string) => name.trim().replace(/\s+\d+$/, '').trim() || name.trim()

const makeUniqueEntityName = (baseName: string, usedNames: Set<string>) => {
  const cleanBase = stripNumericSuffix(baseName) || '未命名单位'
  const lower = (value: string) => value.trim().replace(/\s+/g, ' ').toLocaleLowerCase()
  if (!usedNames.has(lower(cleanBase))) {
    usedNames.add(lower(cleanBase))
    return cleanBase
  }
  for (let suffix = 2; suffix < 10_000; suffix += 1) {
    const candidate = `${cleanBase} ${suffix}`
    const key = lower(candidate)
    if (!usedNames.has(key)) {
      usedNames.add(key)
      return candidate
    }
  }
  const fallback = `${cleanBase} ${Date.now().toString(36)}`
  usedNames.add(lower(fallback))
  return fallback
}

export const cycleWorldEntityFaction = (factionId: string): WorldEntityFactionOption => {
  const index = WORLD_ENTITY_FACTION_ORDER.indexOf(factionId as WorldEntityFactionOption)
  return WORLD_ENTITY_FACTION_ORDER[(index + 1) % WORLD_ENTITY_FACTION_ORDER.length]
}

/**
 * Copies a character's identity/preset settings (role, faction, controller,
 * maxHealth, description, spark, facing) while clearing transient runtime
 * state (wounds, active commands, pathing, speech, knockdown, stale goals).
 */
export const copyWorldEntityToClipboard = (entity: WorldEntity): WorldEntity => ({
  id: entity.id,
  definitionId: entity.definitionId,
  kind: entity.kind,
  name: stripNumericSuffix(entity.name),
  description: entity.description,
  factionId: entity.factionId,
  controller: entity.controller === 'player' ? 'rule' : entity.controller,
  health: entity.maxHealth,
  maxHealth: entity.maxHealth,
  transform: {
    x: clampWorldCoordinate(entity.transform.x),
    y: 0,
    z: clampWorldCoordinate(entity.transform.z),
    rotationRadians: entity.transform.rotationRadians,
  },
  commandQueue: [],
  navigation: {
    status: 'idle',
    path: [],
    pathIndex: 0,
  },
  behaviorState: 'idle',
  combat: { cooldownRemainingSeconds: 0 },
  autonomy: {
    nextDecisionAtSeconds: 2,
    home: {
      x: clampWorldCoordinate(entity.transform.x),
      z: clampWorldCoordinate(entity.transform.z),
    },
  },
  mind: {
    spark: structuredClone(entity.mind.spark),
    goals: [],
  },
})

export const instantiateWorldEntityFromTemplate = (
  template: WorldEntity,
  options: {
    x: number
    z: number
    rotationRadians?: number
    factionId?: string
    usedNames: Set<string>
    id?: string
  },
): WorldEntity => {
  const id = options.id ?? createCopiedEntityId()
  const x = clampWorldCoordinate(options.x)
  const z = clampWorldCoordinate(options.z)
  const rotationRadians = options.rotationRadians ?? template.transform.rotationRadians
  const factionId = options.factionId ?? template.factionId
  return {
    ...copyWorldEntityToClipboard(template),
    id,
    name: makeUniqueEntityName(template.name, options.usedNames),
    factionId,
    transform: { x, y: 0, z, rotationRadians },
    autonomy: {
      nextDecisionAtSeconds: 2 + (stableEntityNumber(id) % 5),
      home: { x, z },
    },
  }
}

export const getWorldEntityFormationOffsets = (
  count: number,
  spacingStuds: number,
  rotationRadians: number,
): Array<{ x: number; z: number }> => {
  const safeCount = Math.max(1, Math.floor(count))
  if (safeCount === 1) return [{ x: 0, z: 0 }]
  const columns = safeCount <= 5 ? safeCount : Math.ceil(safeCount / 2)
  const rows = Math.ceil(safeCount / columns)
  const cos = Math.cos(rotationRadians)
  const sin = Math.sin(rotationRadians)
  const offsets: Array<{ x: number; z: number }> = []
  for (let i = 0; i < safeCount; i += 1) {
    const row = Math.floor(i / columns)
    const rowCount = row === rows - 1 ? safeCount - row * columns : columns
    const col = i % columns
    // Local +X is right rank, -Z is behind the front rank (entities face +Z at rotation 0).
    const localX = (col - (rowCount - 1) * 0.5) * spacingStuds
    const localZ = -((row - (rows - 1) * 0.5) * spacingStuds)
    offsets.push({
      x: localX * cos + localZ * sin,
      z: -localX * sin + localZ * cos,
    })
  }
  return offsets
}

export type WorldEntityPlacementBounds = {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

export const buildWorldEntityBatchPreview = (
  template: WorldEntity,
  center: { x: number; z: number },
  count: number,
  existingEntities: readonly WorldEntity[],
  isBlocked: (entity: WorldEntity, point: { x: number; z: number }) => boolean,
  groundBounds?: WorldEntityPlacementBounds,
): WorldEntity[] => {
  const radius = getWorldEntityCollisionRadius(template)
  const spacing = Math.max(2.1, radius * 2.5)
  const offsets = getWorldEntityFormationOffsets(count, spacing, template.transform.rotationRadians)
  const usedNames = new Set(existingEntities.map((e) => e.name.trim().replace(/\s+/g, ' ').toLocaleLowerCase()))
  const occupied: WorldEntity[] = [...existingEntities]
  const batch: WorldEntity[] = []
  const isOutsideGround = (point: { x: number; z: number }) => (
    groundBounds !== undefined && (
      point.x < groundBounds.minX + radius
      || point.x > groundBounds.maxX - radius
      || point.z < groundBounds.minZ + radius
      || point.z > groundBounds.maxZ - radius
    )
  )
  const clampPoint = (point: { x: number; z: number }) => (
    groundBounds
      ? {
          x: Math.max(groundBounds.minX + radius, Math.min(groundBounds.maxX - radius, point.x)),
          z: Math.max(groundBounds.minZ + radius, Math.min(groundBounds.maxZ - radius, point.z)),
        }
      : point
  )
  const clampedCenter = clampPoint(center)

  for (let i = 0; i < offsets.length; i += 1) {
    const desired = clampPoint({
      x: clampedCenter.x + offsets[i].x,
      z: clampedCenter.z + offsets[i].z,
    })
    const available = findNearestAvailableWorldEntityPoint(template, desired, occupied, {
      isBlocked: (point) => isOutsideGround(point) || isBlocked(template, point),
    })
    if (!available) continue
    const unit = instantiateWorldEntityFromTemplate(template, {
      x: available.x,
      z: available.z,
      rotationRadians: template.transform.rotationRadians,
      factionId: template.factionId,
      usedNames,
    })
    batch.push(unit)
    occupied.push(unit)
  }

  return batch
}

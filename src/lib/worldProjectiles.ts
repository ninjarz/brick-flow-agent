import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import type { WorldEntity, WorldEvent, WorldProjectileKind } from '../types/world'

export const worldSpellSpeedStudsPerSecond = 24
export const worldLightningJumpRangeStuds = 2.8
export const worldLightningDamageFactors = [1, 0.7, 0.5] as const
export const worldLightningEffectSeconds = 0.3

export type WorldProjectileVisual = {
  id: string
  kind: WorldProjectileKind
  createdAtSeconds: number
  lifetimeSeconds: number
  start: { x: number; y: number; z: number }
  end: { x: number; y: number; z: number }
  arcHeightStuds: number
}

export const getWorldProjectileFlightSeconds = (kind: WorldProjectileKind, distanceStuds: number) => {
  if (kind === 'spell') return Math.max(0.16, distanceStuds / worldSpellSpeedStudsPerSecond)
  if (kind === 'fireball') return Math.max(0.24, Math.min(0.9, distanceStuds / 16))
  if (kind === 'arrow') return Math.max(0.22, Math.min(0.75, distanceStuds / 18))
  return Math.max(0.55, Math.min(1.45, distanceStuds / 10))
}

export const getWorldProjectileArcHeight = (kind: WorldProjectileKind, distanceStuds: number) => {
  if (kind === 'spell') return 0
  if (kind === 'fireball') return Math.min(1.6, 0.55 + distanceStuds * 0.055)
  return kind === 'stone' ? Math.max(4.8, distanceStuds * 0.36) : Math.min(0.45, distanceStuds * 0.03)
}

export const sampleWorldProjectileArc = (
  start: { x: number; y: number; z: number },
  end: { x: number; y: number; z: number },
  arcHeightStuds: number,
  progress: number,
) => {
  const clamped = Math.max(0, Math.min(1, progress))
  return {
    x: start.x + (end.x - start.x) * clamped,
    y: start.y + (end.y - start.y) * clamped + Math.sin(Math.PI * clamped) * arcHeightStuds,
    z: start.z + (end.z - start.z) * clamped,
    progress: clamped,
  }
}

export const getWorldProjectileVisuals = (
  events: WorldEvent[],
  entities: WorldEntity[],
  elapsedSeconds: number,
) => {
  const entitiesById = new Map(entities.map((entity) => [entity.id, entity]))
  return events.flatMap((event): WorldProjectileVisual[] => {
    if (event.type !== 'attack' || !event.targetId || elapsedSeconds - event.timeSeconds > 1.6) return []
    const actor = entitiesById.get(event.actorId)
    const target = entitiesById.get(event.targetId)
    const actorDefinition = actor ? worldEntityDefinitionById.get(actor.definitionId) : undefined
    const targetDefinition = target ? worldEntityDefinitionById.get(target.definitionId) : undefined
    const kind = event.projectileKind ?? actorDefinition?.combat.projectileKind
    const start = event.origin ?? (actor && actorDefinition ? {
      x: actor.transform.x,
      y: actor.transform.y + actorDefinition.body.attackOriginHeightStuds,
      z: actor.transform.z,
    } : undefined)
    const end = event.impactPoint ?? (target ? {
      x: target.transform.x,
      y: target.transform.y + (targetDefinition?.body.heightStuds ?? 2) * 0.55,
      z: target.transform.z,
    } : undefined)
    if (!kind || kind === 'spell' || !start || !end) return []
    const distance = Math.hypot(end.x - start.x, end.z - start.z)
    const lifetimeSeconds = getWorldProjectileFlightSeconds(kind, distance)
    if (elapsedSeconds - event.timeSeconds > lifetimeSeconds + 0.15) return []
    return [{
      id: event.id,
      kind,
      createdAtSeconds: event.timeSeconds,
      lifetimeSeconds,
      start,
      end,
      arcHeightStuds: getWorldProjectileArcHeight(kind, distance),
    }]
  })
}

export const sampleWorldProjectilePosition = (projectile: WorldProjectileVisual, elapsedSeconds: number) => (
  sampleWorldProjectileArc(
    projectile.start,
    projectile.end,
    projectile.arcHeightStuds,
    (elapsedSeconds - projectile.createdAtSeconds) / projectile.lifetimeSeconds,
  )
)

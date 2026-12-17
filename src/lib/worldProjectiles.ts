import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { getWorldProjectileProfile } from '../data/worldProjectileProfiles'
import type { WorldEntity, WorldEntityDefinition, WorldEvent, WorldProjectileKind } from '../types/world'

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
  const profile = getWorldProjectileProfile(kind)
  const raw = Math.max(profile.minFlightSeconds, distanceStuds / profile.speedStudsPerSecond)
  return profile.maxFlightSeconds !== undefined ? Math.min(profile.maxFlightSeconds, raw) : raw
}

export const getWorldProjectileArcHeight = (kind: WorldProjectileKind, distanceStuds: number) => {
  const profile = getWorldProjectileProfile(kind)
  if (profile.arcFactor === 0 && !profile.arcBaseStuds && !profile.arcMinStuds) return 0
  let height = (profile.arcBaseStuds ?? 0) + distanceStuds * profile.arcFactor
  if (profile.arcMinStuds !== undefined) height = Math.max(profile.arcMinStuds, height)
  if (profile.arcMaxStuds !== undefined) height = Math.min(profile.arcMaxStuds, height)
  return height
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

// The recorded alternate melee strike has no projectileKind. Do not turn it
// back into the role's default projectile just because the target has since moved.
// Explicit shots and partial legacy events retain the normal projectile fallback.
export const getWorldAttackVisualProfile = (event: WorldEvent, actor?: WorldEntityDefinition) => {
  const primary = actor?.combat
  const alternate = primary?.alternateAttack
  if (event.type !== 'attack' || event.projectileKind || !primary?.projectileKind || !alternate ||
    alternate.projectileKind || event.amount !== alternate.damage || !event.origin || !event.impactPoint) return primary
  const gap = Math.hypot(event.impactPoint.x - event.origin.x, event.impactPoint.z - event.origin.z)
  return gap >= alternate.minRangeStuds && gap <= alternate.maxRangeStuds ? alternate : primary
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
    const kind = event.projectileKind ?? getWorldAttackVisualProfile(event, actorDefinition)?.projectileKind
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
    if (!kind || getWorldProjectileProfile(kind).meshStyle === 'instant-beam' || !start || !end) return []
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

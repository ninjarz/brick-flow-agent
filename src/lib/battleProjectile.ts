import type { WorldEntity, WorldProjectileKind } from '../types/world'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { getWorldProjectileFlightSeconds } from './worldProjectiles'
type Point = { x:number; y:number; z:number }
export const projectileLead = (
  actor: WorldEntity,
  targetEntity: WorldEntity | undefined,
  targetPoint: Point,
  projectileKind: WorldProjectileKind,
): Point => {
  if (!targetEntity) return targetPoint
  const targetDef = worldEntityDefinitionById.get(targetEntity.definitionId)
  let tvx = targetEntity.physics?.vx ?? 0
  let tvz = targetEntity.physics?.vz ?? 0
  if (Math.hypot(tvx, tvz) < 0.25 && targetEntity.behaviorState === 'moving' && targetDef) {
    tvx = Math.sin(targetEntity.transform.rotationRadians) * targetDef.movement.speedStudsPerSecond
    tvz = Math.cos(targetEntity.transform.rotationRadians) * targetDef.movement.speedStudsPerSecond
  }
  const speed = Math.hypot(tvx, tvz)
  if (speed < 0.25) return targetPoint
  const dist = Math.hypot(actor.transform.x-targetPoint.x,actor.transform.z-targetPoint.z)
  const flightSeconds = getWorldProjectileFlightSeconds(projectileKind, dist)
  const leadFactor = projectileKind === 'stone' ? 0.65 : 0.72
  const maxLead = projectileKind === 'stone' ? 5.5 : 4.5
  const rawDx = tvx * flightSeconds * leadFactor
  const rawDz = tvz * flightSeconds * leadFactor
  const rawLen = Math.hypot(rawDx, rawDz)
  const scale = rawLen > maxLead ? maxLead / rawLen : 1
  return { x: targetPoint.x + rawDx * scale, y: targetPoint.y, z: targetPoint.z + rawDz * scale }
}

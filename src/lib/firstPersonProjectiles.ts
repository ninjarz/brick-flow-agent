import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { stepCatapultBoulder, type ActiveBoulder, type CatapultVec3 } from './catapultBallistics'
import type { ThirdPersonCollider } from './thirdPersonPhysics'
import { isActiveActor } from './worldActorStatus'
import { allied, type Diplomacy } from './worldCombatDiplomacy'
import type { WorldEntity } from '../types/world'

export type ProjectileImpactEvent = {
  kind: ActiveBoulder['kind']
  impact: CatapultVec3
}

/**
 * Advances all active first-person projectiles (catapult stones & archer arrows)
 * against both brick colliders and hostile characters in one pure pass.
 */
export function stepFirstPersonProjectiles(
  projectiles: readonly ActiveBoulder[],
  collider: ThirdPersonCollider,
  deltaSeconds: number,
  shooter: WorldEntity,
  others: readonly WorldEntity[],
  diplomacy: Diplomacy | undefined,
  hiddenIds: ReadonlySet<string>,
  elapsedSeconds: number,
  maxLifetimeSeconds = 5,
): { surviving: ActiveBoulder[]; impacts: ProjectileImpactEvent[] } {
  const surviving: ActiveBoulder[] = []
  const impacts: ProjectileImpactEvent[] = []
  for (const projectile of projectiles) {
    const stepDt = Math.min(deltaSeconds, maxLifetimeSeconds - projectile.age)
    const { boulder: moved, impact: brickImpact } = stepCatapultBoulder(projectile, collider, stepDt)
    let impact = brickImpact
    if (!impact && moved.age > 0.06) {
      const hitPad = projectile.kind === 'stone' ? 1.15 : 0.85
      const hitPadSq = hitPad * hitPad
      for (let i = 0; i < others.length; i++) {
        const other = others[i]
        if (other.id === shooter.id || !isActiveActor(other, hiddenIds, elapsedSeconds) || allied(diplomacy, shooter, other)) continue
        const otherH = worldEntityDefinitionById.get(other.definitionId)?.body.heightStuds ?? 4.8
        const dx = moved.x - other.transform.x
        const dz = moved.z - other.transform.z
        if (
          dx * dx + dz * dz <= hitPadSq
          && moved.y >= other.transform.y - 0.3
          && moved.y <= other.transform.y + otherH + 0.4
        ) {
          impact = { x: moved.x, y: moved.y, z: moved.z }
          break
        }
      }
    }
    if (impact) {
      impacts.push({ kind: projectile.kind, impact })
    } else if (moved.age < maxLifetimeSeconds - 1e-5) {
      surviving.push(moved)
    }
  }
  return { surviving, impacts }
}

import { Box3, Vector3, type Ray } from 'three'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import type { WorldEntity } from '../types/world'
import type { SkillChoice } from './firstPersonSkills'
import type { Diplomacy } from './worldCombatDiplomacy'
import { isActiveActor } from './worldActorStatus'
import { getWorldEntityCollisionRadius } from './worldEntityCollision'
import { canWorldLightningHit, getWorldLightningChain, type createWorldClearSegmentTest } from './worldSimulation'

export function aimedStrikes(actor: WorldEntity, skill: SkillChoice, ray: Ray,
  entities: readonly WorldEntity[], diplomacy: Diplomacy, hiddenIds: ReadonlySet<string>,
  elapsed: number, isClear: ReturnType<typeof createWorldClearSegmentTest>) {
  const definition = worldEntityDefinitionById.get(actor.definitionId)
  if (!definition) return []
  const bash = skill === 'bash'
  const single = bash || skill === 'bolt'
  const origin = ray.origin
  const bounds = new Box3()
  const contact = new Vector3()
  let primary: WorldEntity | undefined
  let nearest = bash ? 3.5 : definition.combat.attackRangeStuds
  const targets = entities.filter(unit => isActiveActor(unit, hiddenIds, elapsed))
  for (const enemy of targets) {
    if (!canWorldLightningHit(actor, enemy, diplomacy)) continue
    const { x, y, z } = enemy.transform
    const radius = getWorldEntityCollisionRadius(enemy)
    const height = worldEntityDefinitionById.get(enemy.definitionId)?.body.heightStuds ?? 4.8
    bounds.min.set(x - radius, y, z - radius)
    bounds.max.set(x + radius, y + height, z + radius)
    if (!ray.intersectBox(bounds, contact)) continue
    const distance = origin.distanceTo(contact)
    if (distance > nearest || !isClear(origin, contact)) continue
    primary = enemy
    nearest = distance
  }
  if (!primary) return []
  return getWorldLightningChain(actor, primary, definition.combat.damage * (single ? 2 : 1),
    () => targets, isClear, undefined, single ? [1] : undefined, diplomacy)
}

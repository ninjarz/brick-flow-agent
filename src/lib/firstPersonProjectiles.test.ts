import { describe, expect, it } from 'vitest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import type { ActiveBoulder } from './catapultBallistics'
import { createThirdPersonCollider } from './thirdPersonPhysics'
import { createWorldEntity } from './worldEntityCore'
import { stepFirstPersonProjectiles } from './firstPersonProjectiles'
import { recordWorldCombatCallout, getVisibleWorldCombatNumbers } from './worldCombatPresentation'

describe('firstPersonProjectiles', () => {
  it('impacts hostile actors while passing through allies', () => {
    const archer = worldEntityDefinitionById.get('archer')!
    const shooter = createWorldEntity(archer, { id: 'p1', factionId: 'blue', transform: { x: 0, z: 0 } })
    const ally = createWorldEntity(archer, { id: 'a1', factionId: 'blue', transform: { x: 0, z: 2 } })
    const enemy = createWorldEntity(archer, { id: 'e1', factionId: 'red', transform: { x: 0, z: 4 } })
    const collider = createThirdPersonCollider([])
    let projectiles: ActiveBoulder[] = [{ id: 1, kind: 'arrow', x: 0, y: 2.5, z: 1.5, vx: 0, vy: 0, vz: 24, age: 0.08 }]

    // Step past ally at z=2 -> no impact
    const step1 = stepFirstPersonProjectiles(projectiles, collider, 0.04, shooter, [shooter, ally, enemy], undefined, new Set(), 1)
    expect(step1.impacts).toHaveLength(0)
    expect(step1.surviving).toHaveLength(1)

    // Step into enemy at z=4 -> hits enemy
    projectiles = step1.surviving
    const step2 = stepFirstPersonProjectiles(projectiles, collider, 0.06, shooter, [shooter, ally, enemy], undefined, new Set(), 1.04)
    expect(step2.impacts).toHaveLength(1)
    expect(step2.impacts[0].kind).toBe('arrow')
    expect(step2.surviving).toHaveLength(0)
  })

  it('records and exposes status callout labels in combat numbers', () => {
    const archer = worldEntityDefinitionById.get('archer')!
    const unit = createWorldEntity(archer, { id: 'p1', factionId: 'blue' })
    const updated = recordWorldCombatCallout(unit.combat, '破盾!', 10)
    const visible = getVisibleWorldCombatNumbers(updated, 10.2)
    expect(visible).toHaveLength(1)
    expect(visible[0]).toMatchObject({ kind: 'status', label: '破盾!' })
  })
})

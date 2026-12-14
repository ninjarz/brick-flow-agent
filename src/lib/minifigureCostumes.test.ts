import { Box3, Color, Mesh, type Object3D } from 'three'
import { beforeAll, describe, expect, it } from 'vitest'
import { createHarryPotterScenario, HP_ENTITY_IDS as HP } from '../data/worldScenarioHarryPotter'
import { createJourneyWestScenario, JOURNEY_WEST_ENTITY_IDS as XY } from '../data/worldScenarioJourneyWest'
import { resolveWorldEntityVisualRole } from './minifigureCostumes'
import { createWorldEntityVisual, getDistantWorldEntityVisual, loadMinifigureMoulds } from './worldEntityVisual'
import { startWorldScenario } from './worldScenarioImport'
import { parseStoredWorldState } from './worldStateStorage'

function hasPaint(model: Object3D, hex: string, above: number) {
  const c = new Color(hex)
  let found = false
  model.traverse(mesh => {
    if (found || !(mesh instanceof Mesh)) return
    const paint = mesh.geometry.getAttribute('color')
    const position = mesh.geometry.getAttribute('position')
    if (!paint) return
    for (let i = 0; i < paint.count; i++) {
      if (position.getY(i) < above) continue
      if (Math.abs(paint.getX(i) - c.r) + Math.abs(paint.getY(i) - c.g) + Math.abs(paint.getZ(i) - c.b) < 1e-6) {
        found = true
        break
      }
    }
  })
  return found
}

describe('story minifigure identity', () => {
  beforeAll(loadMinifigureMoulds, 30_000)

  it('survives scenario ID remapping, renaming and saved-world reload without changing the simulation role', () => {
    let serial = 0
    for (const [asset, expected] of [
      [createHarryPotterScenario('zh-CN'), [
        [HP.harry, 'gryffindor-wizard', 'gryffindor-wizard'],
        [HP.ron, 'gryffindor-wizard', 'ginger-student'],
      ]],
      [createJourneyWestScenario('en-US'), [
        [XY.tang, 'priest', 'pilgrim-monk'],
        [XY.earthGod, 'priest', 'earth-god'],
        [XY.lingji, 'priest', 'priest'],
      ]],
    ] as const) {
      const { world, plan } = startWorldScenario(asset, prefix => `${prefix}-${serial++}`)!
      const restored = parseStoredWorldState(JSON.parse(JSON.stringify(world)), plan.id)!
      for (const [key, base, visual] of expected) {
        const actor = restored.entities.find(e => e.autonomy.decisionKey === key)!
        expect(actor.id).not.toBe(key)
        expect(actor.definitionId).toBe(base)
        const renamed = { ...actor, name: 'Custom', factionId: 'red' }
        expect(resolveWorldEntityVisualRole(renamed)).toBe(visual)
        expect(resolveWorldEntityVisualRole({ ...actor, definitionId: 'swine' })).toBe('swine')
        const legacy = { ...actor, autonomy: { ...actor.autonomy, decisionKey: undefined } }
        expect(resolveWorldEntityVisualRole({ ...legacy, id: key })).toBe(visual)
        expect(resolveWorldEntityVisualRole(legacy)).toBe(base)
      }
    }
  }, 30_000)

  it.each([
    ['ginger-student', 'gryffindor-wizard', '#d85a17', 4.6, '#853039'],
    ['earth-god', 'priest', '#15373a', 4.6, '#177764'],
    ['pilgrim-monk', 'priest', '#f6bf50', 5, '#eda63d'],
  ] as const)('keeps %s distinguishable and grounded in both detail levels', (role, base, head, y, shirt) => {
    const main = createWorldEntityVisual(role, 'blue')
    const other = createWorldEntityVisual(base, 'blue')
    const far = getDistantWorldEntityVisual(role, 'blue')
    expect(far).not.toBe(getDistantWorldEntityVisual(base, 'blue'))
    expect(far).toBe(getDistantWorldEntityVisual(role, 'blue'))
    for (const model of [main, far]) {
      const bounds = new Box3().setFromObject(model, true)
      expect(bounds.min.y).toBeCloseTo(0)
      expect(bounds.max.y).toBeLessThan(5.5)
      expect(hasPaint(model, head, y)).toBe(true)
      expect(hasPaint(model, shirt, 2.5)).toBe(true)
    }
    expect(hasPaint(other, head, y)).toBe(false)
    const grip = (model: Object3D) => model.getObjectByName('right-grip')!.getObjectByName('weapon')!
    expect(new Box3().setFromObject(grip(main), true)).toEqual(new Box3().setFromObject(grip(other), true))
    expect(main.getObjectByName('shield')).toBeUndefined()
    if (role === 'earth-god') expect(hasPaint(main, '#fff7de', 3)).toBe(true)
    if (role === 'ginger-student') {
      expect(main.getObjectByName('scarf')).toBeUndefined()
      expect(other.getObjectByName('scarf')).toBeDefined()
    }
  })
})

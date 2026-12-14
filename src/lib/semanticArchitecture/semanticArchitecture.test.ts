import { beforeAll, describe, expect, it } from 'vitest'
import { brickById } from '../../data/basicBricks'
import { parseImportedPlan } from '../planFileIO'
import { getBrickBounds, validateBuildPlan } from '../planUtils'
import { prepareAnalysisGeometry } from '../prepareAnalysisGeometry'
import { createThirdPersonCollider, stepThirdPersonPhysics } from '../thirdPersonPhysics'
import {
  compileArchitecture, parseSemanticSpec, searchArchitecture,
  semanticCatalog, semanticPalettes, semanticScales,
} from './index'

const specs = semanticCatalog.flatMap(({ id: intent }) => semanticScales.flatMap(scale =>
  semanticPalettes.map(palette => ({ intent, scale, palette }))))

describe('semantic architecture vocabulary', () => {
  it('discovers multiple options, but only compiles an explicit selection', () => {
    expect(searchArchitecture()).toEqual(semanticCatalog)
    expect(searchArchitecture('建一座凉亭和山门').map(match => match.id)).toEqual(['pavilion', 'gate'])
    expect(searchArchitecture('An open gazebo').map(match => match.id)).toEqual(['pavilion'])
    expect(searchArchitecture('spaceship')).toEqual([])
    expect(() => searchArchitecture('a'.repeat(129))).toThrow(/128/)
    expect(() => compileArchitecture({ intent: '建一座凉亭和山门' })).toThrow(/intent/)
    expect(compileArchitecture({ intent: '凉亭' })).toEqual(
      compileArchitecture({ intent: ' PAVILION ', scale: 'standard', palette: 'vermilion' }),
    )
    for (const item of semanticCatalog) {
      for (const intent of [item.id, item.name, item.nameEn, ...item.aliases]) {
        expect(parseSemanticSpec({ intent }).intent).toBe(item.id)
      }
    }
  })

  it('refuses invalid fields instead of silently resizing, recoloring or executing input', () => {
    for (const input of [
      null, [], {}, 'hall', { intent: 4 }, { intent: 'unknown' }, { intent: 'hall', scale: null },
      { intent: 'gate', palette: 'custom' }, { intent: 'hall', width: Infinity }, { intent: 'gate', bricks: [] },
    ]) expect(() => compileArchitecture(input)).toThrow()
  })
})

describe('editor-ready architecture', () => {
  beforeAll(async () => {
    const bricks = specs.flatMap(spec => compileArchitecture(spec).bricks)
    expect(new Set(bricks.map(brick => brick.id)).size).toBe(bricks.length)
    const partIds = new Set(bricks.map(brick => brick.brickId))
    await prepareAnalysisGeometry([...partIds].map(id => brickById.get(id)!), [])
  }, 30_000)

  it.each(specs)('imports $intent / $scale / $palette as one connected, supported structure', spec => {
    const source = compileArchitecture(spec)
    const plan = parseImportedPlan(JSON.parse(JSON.stringify(source)))!
    expect(validateBuildPlan(plan)).toEqual([])
    expect(plan.structures).toEqual(source.structures)
    const ids = plan.bricks.map(brick => brick.id)
    expect(plan.steps.flatMap(step => step.brickIds)).toEqual(ids)
    expect(plan.structures![0].brickIds).toEqual(ids)
    expect(plan.structures![0].roofBrickIds!.length).toBeGreaterThan(0)

    // The palette only changes colors. Check each intermediate assembly and
    // walk the actual third-person collider once per distinct geometry.
    if (spec.palette !== 'vermilion') return
    let count = 0
    for (const [i, step] of plan.steps.slice(0, -1).entries()) {
      count += step.brickIds.length
      expect(validateBuildPlan({ ...plan, bricks: plan.bricks.slice(0, count), steps: plan.steps.slice(0, i + 1) })).toEqual([])
    }
    const deck = plan.bricks.filter(brick => brick.pose.yStud === 0).map(brick => getBrickBounds(brick)!)
    const x = Math.max(...deck.map(box => box.maxX)) / 2
    const depth = Math.max(...deck.map(box => box.maxZ))
    const collider = createThirdPersonCollider(plan.bricks)
    const move = {
      forward: true, backward: false, left: false, right: false, jump: false, sprint: false,
      cameraForwardX: 0, cameraForwardZ: -1,
    }
    let state = { x, y: 0, z: depth + 1, vy: 0, rotationRadians: 0, grounded: true, moving: false }
    const target = spec.intent === 'gate' ? -1 : depth / 2
    for (let frame = 0; frame < 200 && state.z > target; frame++) {
      state = stepThirdPersonPhysics(state, move, collider, 1 / 60, 5.5)
    }
    expect(state.z).toBeLessThanOrEqual(target)
    if (spec.intent !== 'gate') expect(state.y).toBeCloseTo(0.8)
  })
})

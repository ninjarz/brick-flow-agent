import { beforeAll, describe, expect, it } from 'vitest'
import { brickById } from '../../data/basicBricks'
import { worldEntityDefinitionById } from '../../data/worldEntityDefinitions'
import type { BuildPlan } from '../../types/bricks'
import { createEmptyWorldState, createWorldEntity } from '../worldEntity'
import { getBlockingBuildPlanIssues, validateBuildPlan, validateBuildPlanBasics } from '../planUtils'
import { prepareAnalysisGeometry } from '../prepareAnalysisGeometry'
import { isWorldEntityGroundPointBlockedByBricks } from '../worldSimulation'
import {
  ARCH_BRICK_H,
  ARCH_PLATE_H,
  ArchitectureBuilder,
  buildChineseGableRoof,
  buildVaultedCaveRoof,
  getAutoHiddenRoofBrickIds,
} from './index'

const buildSampleChineseHall = (): { plan: BuildPlan; roofBrickIds: string[] } => {
  const b = new ArchitectureBuilder('sample-hall')
  // Raised plinth platform X[0,32] Z[0,24], 3 plates high (1.2 studs)
  b.plateFloor(0, 32, 0, 24, 0, 'gray')
  b.plateFloor(0, 32, 0, 24, 0.4, 'gray')
  b.plateFloor(0, 32, 0, 24, 0.8, 'tan')
  // Walkable 3-step grand staircase approaching south entrance (X[12,20] Z[24,27], climbing -z from y=0 to y=1.2)
  b.stairs({ x0: 12, z0: 24, width: 8, steps: 3, climbDirection: '-z', y0: 0, color: 'tan', stepTrimColor: 'gray' })

  const wallY0 = 1.2
  const wallCourses = 9 // 10.8 studs tall interior -> wall top at y = 12.0
  // North wall with two translucent golden clerestory windows
  b.wallSegment({
    axis: 'x', fixed: 0, from: 0, to: 32, y0: wallY0, courses: wallCourses, thickness: 2, color: 'red',
    openings: [
      { from: 6, to: 10, yStart: wallY0 + 4 * ARCH_BRICK_H, yEnd: wallY0 + 7 * ARCH_BRICK_H, glazeColor: 'trans-yellow' },
      { from: 22, to: 26, yStart: wallY0 + 4 * ARCH_BRICK_H, yEnd: wallY0 + 7 * ARCH_BRICK_H, glazeColor: 'trans-yellow' },
    ],
  })
  // South wall with grand 8-stud-wide, 7.2-stud-tall central doorway X[12,20]
  b.wallSegment({
    axis: 'x', fixed: 22, from: 0, to: 32, y0: wallY0, courses: wallCourses, thickness: 2, color: 'red',
    openings: [
      { from: 12, to: 20, yStart: wallY0, yEnd: wallY0 + 6 * ARCH_BRICK_H },
    ],
  })
  // East & West walls with high clerestory windows
  b.wallSegment({
    axis: 'z', fixed: 0, from: 2, to: 22, y0: wallY0, courses: wallCourses, thickness: 2, color: 'red',
    openings: [
      { from: 8, to: 16, yStart: wallY0 + 4 * ARCH_BRICK_H, yEnd: wallY0 + 7 * ARCH_BRICK_H, glazeColor: 'trans-yellow' },
    ],
  })
  b.wallSegment({
    axis: 'z', fixed: 30, from: 2, to: 22, y0: wallY0, courses: wallCourses, thickness: 2, color: 'red',
    openings: [
      { from: 8, to: 16, yStart: wallY0 + 4 * ARCH_BRICK_H, yEnd: wallY0 + 7 * ARCH_BRICK_H, glazeColor: 'trans-yellow' },
    ],
  })

  // Four interior vermilion columns supporting the ceiling deck
  for (const [px, pz] of [[8, 6], [22, 6], [8, 16], [22, 16]] as const) {
    b.pillar({ x: px, z: pz, y0: wallY0, courses: wallCourses, color: 'red', baseColor: 'gray', capitalColor: 'yellow' })
  }

  // Full pitched Chinese gable roof with suspended interior lanterns
  const wallTopY = wallY0 + wallCourses * ARCH_BRICK_H
  buildChineseGableRoof(b, {
    x0: 0,
    x1: 32,
    z0: 0,
    z1: 24,
    yBase: wallTopY,
    ridgeAxis: 'x',
    roofColor: 'dark-gray',
    trimColor: 'yellow',
    gableColor: 'tan',
    beamColor: 'brown',
    maxTiers: 4,
    lanternPositions: [
      { x: 12, z: 12, dropCourses: 2 },
      { x: 19, z: 12, dropCourses: 2 },
    ],
  })

  const roofBrickIds = b.getRoofBrickIds()
  const plan: BuildPlan = {
    id: 'sample-hall-plan',
    title: 'Sample Grand Hall',
    prompt: 'Sample Grand Hall',
    source: 'template-local',
    bricks: b.bricks,
    steps: [{ id: 'step-1', title: 'Build Hall', description: 'Build Hall', brickIds: b.bricks.map((br) => br.id) }],
    structures: [{
      id: 'struct-sample-hall',
      name: 'Grand Hall',
      description: 'Roofed Chinese Hall',
      brickIds: b.bricks.map((br) => br.id),
      roofBrickIds,
    }],
  }
  return { plan, roofBrickIds }
}

const buildSampleVaultedCave = (): { plan: BuildPlan; roofBrickIds: string[] } => {
  const b = new ArchitectureBuilder('sample-cave')
  b.plateFloor(0, 24, 0, 20, 0, 'dark-gray')
  b.wallSegment({ axis: 'x', fixed: 0, from: 0, to: 24, y0: ARCH_PLATE_H, courses: 7, thickness: 2, color: 'gray' })
  b.wallSegment({
    axis: 'x', fixed: 18, from: 0, to: 24, y0: ARCH_PLATE_H, courses: 7, thickness: 2, color: 'gray',
    openings: [{ from: 9, to: 15, yStart: ARCH_PLATE_H, yEnd: ARCH_PLATE_H + 5 * ARCH_BRICK_H }],
  })
  b.wallSegment({ axis: 'z', fixed: 0, from: 2, to: 18, y0: ARCH_PLATE_H, courses: 7, thickness: 2, color: 'dark-gray' })
  b.wallSegment({ axis: 'z', fixed: 22, from: 2, to: 18, y0: ARCH_PLATE_H, courses: 7, thickness: 2, color: 'dark-gray' })

  buildVaultedCaveRoof(b, {
    x0: 0,
    x1: 24,
    z0: 0,
    z1: 20,
    yBase: ARCH_PLATE_H + 7 * ARCH_BRICK_H,
    rockColor: 'gray',
    accentColor: 'dark-gray',
    tiers: 3,
    stalactites: [{ x: 6, z: 6, lengthCourses: 2 }, { x: 16, z: 8, lengthCourses: 2 }],
  })

  const roofBrickIds = b.getRoofBrickIds()
  const plan: BuildPlan = {
    id: 'sample-cave-plan',
    title: 'Sample Cave',
    prompt: 'Sample Cave',
    source: 'template-local',
    bricks: b.bricks,
    steps: [{ id: 'step-1', title: 'Build Cave', description: 'Build Cave', brickIds: b.bricks.map((br) => br.id) }],
    structures: [{
      id: 'struct-sample-cave',
      name: 'Vaulted Cave',
      description: 'Roofed Cavern',
      brickIds: b.bricks.map((br) => br.id),
      roofBrickIds,
    }],
  }
  return { plan, roofBrickIds }
}

describe('brickArchitecture Layer 1: occupancy-checked builder, full roofs, and top-down roof cutaway', () => {
  const hall = buildSampleChineseHall()
  const cave = buildSampleVaultedCave()

  beforeAll(async () => {
    const usedIds = Array.from(new Set([
      ...hall.plan.bricks.map((br) => br.brickId),
      ...cave.plan.bricks.map((br) => br.brickId),
    ]))
    await prepareAnalysisGeometry(usedIds.map((id) => brickById.get(id)!), [])
  }, 30_000)

  it('catches overlapping placements immediately at authoring time and supports skip mode', () => {
    const b = new ArchitectureBuilder('overlap-test')
    b.place('brick-2x4', 'red', 0, 0, 0, 0)
    expect(() => b.place('brick-2x2', 'blue', 2, 0, 0, 0)).toThrow(/overlap/i)
    expect(b.place('brick-2x2', 'blue', 2, 0, 0, 0, { onConflict: 'skip' })).toBeUndefined()
    expect(b.bricks).toHaveLength(1)
  })

  it('builds a 32x24 fully-roofed Chinese Main Hall with 0 overlaps and 0 floating bricks under real LDraw geometry', () => {
    expect(validateBuildPlanBasics(hall.plan)).toEqual([])
    expect(getBlockingBuildPlanIssues(validateBuildPlan(hall.plan))).toEqual([])
    expect(hall.roofBrickIds.length).toBeGreaterThan(80)

    // Character stands cleanly on the hall interior floor at y = 1.2 (clear of roof & columns)
    expect(isWorldEntityGroundPointBlockedByBricks(
      { definitionId: 'monkey-king', transform: { y: 1.2 } },
      { x: 16, z: 12 },
      hall.plan.bricks,
    )).toBe(false)
    // Character stands cleanly on the doorway threshold at y = 1.2
    expect(isWorldEntityGroundPointBlockedByBricks(
      { definitionId: 'monkey-king', transform: { y: 1.2 } },
      { x: 16, z: 23 },
      hall.plan.bricks,
    )).toBe(false)
  })

  it('builds a 24x20 fully-roofed vaulted cavern with stalactites and 0 LDraw structural issues', () => {
    expect(validateBuildPlanBasics(cave.plan)).toEqual([])
    expect(getBlockingBuildPlanIssues(validateBuildPlan(cave.plan))).toEqual([])
    expect(cave.roofBrickIds.length).toBeGreaterThan(40)
    expect(isWorldEntityGroundPointBlockedByBricks(
      { definitionId: 'monkey-king', transform: { y: 0.4 } },
      { x: 12, z: 10 },
      cave.plan.bricks,
    )).toBe(false)
  })

  it('auto-hides roof bricks in top-down view when the player enters a roofed hall, and restores full roof in 3rd person', () => {
    const def = worldEntityDefinitionById.get('monkey-king')!
    const wukongOutside = createWorldEntity(def, {
      id: 'wk',
      name: '孙悟空',
      factionId: 'blue',
      controller: 'player',
      transform: { x: 16, y: 0, z: 32, rotationRadians: 0 },
    })
    const outsideWorld = { ...createEmptyWorldState(hall.plan.id), entities: [wukongOutside] }
    expect(getAutoHiddenRoofBrickIds(hall.plan.structures, hall.plan.bricks, outsideWorld)).toEqual([])

    // An outdoor landing can belong to the hall without being under its roof.
    const landing = new ArchitectureBuilder('landing')
    landing.plateFloor(12, 20, 28, 38, 0, 'tan')
    const withLanding = hall.plan.structures?.map(structure => ({
      ...structure, brickIds: [...structure.brickIds, ...landing.bricks.map(brick => brick.id)],
    }))
    expect(getAutoHiddenRoofBrickIds(withLanding, [...hall.plan.bricks, ...landing.bricks], outsideWorld)).toEqual([])
    // Play's story focus can select a character on the outdoor landing.
    // That does not count as an editor request to remove walls or the hall roof.
    const roofOnly = { cutawaySelectedBuilding: false }
    expect(getAutoHiddenRoofBrickIds(withLanding, [...hall.plan.bricks, ...landing.bricks], outsideWorld, undefined, wukongOutside.id, roofOnly)).toEqual([])

    // Walk inside the grand hall -> top-down view hides roofBrickIds
    const insideWorld = {
      ...outsideWorld,
      entities: [{ ...wukongOutside, transform: { x: 16, y: 1.2, z: 12, rotationRadians: 0 } }],
    }
    const hiddenTopDown = getAutoHiddenRoofBrickIds(hall.plan.structures, hall.plan.bricks, insideWorld)
    expect(hiddenTopDown).toHaveLength(hall.roofBrickIds.length)
    expect(getAutoHiddenRoofBrickIds(hall.plan.structures, hall.plan.bricks, insideWorld, undefined, wukongOutside.id, roofOnly)).toEqual(hiddenTopDown)
    const openAir = hall.plan.structures?.map(structure => ({ ...structure, roofBrickIds: undefined }))
    expect(getAutoHiddenRoofBrickIds(openAir, hall.plan.bricks, insideWorld, undefined, wukongOutside.id, roofOnly)).toEqual([])

    // Enter 3rd person -> full roof, beams, and hanging lanterns remain visible overhead!
    const hiddenThirdPerson = getAutoHiddenRoofBrickIds(hall.plan.structures, hall.plan.bricks, insideWorld, wukongOutside.id)
    expect(hiddenThirdPerson).toEqual([])

    // Edit mode (includePlayerHero: false): roof stays visible when nothing is selected,
    // and auto-cuts away the roof + upper walls the moment the character is selected!
    expect(getAutoHiddenRoofBrickIds(hall.plan.structures, hall.plan.bricks, insideWorld, undefined, undefined, { includePlayerHero: false })).toEqual([])
    const hiddenEditSelected = getAutoHiddenRoofBrickIds(
      hall.plan.structures,
      hall.plan.bricks,
      insideWorld,
      undefined,
      wukongOutside.id,
      { includePlayerHero: false, cutawaySelectedBuilding: true },
    )
    expect(hiddenEditSelected.length).toBeGreaterThan(hall.roofBrickIds.length)
  })
})

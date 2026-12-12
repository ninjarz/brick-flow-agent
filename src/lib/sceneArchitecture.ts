import { createJourneyWestScenario, JOURNEY_WEST_CELL_DOOR, JOURNEY_WEST_EXPANDED_ROUTE, JOURNEY_WEST_FIRE_ROUTE, JOURNEY_WEST_MOONWELL_ROUTE, JOURNEY_WEST_MOYUN_ROUTE, JOURNEY_WEST_WAYPOINTS } from '../data/worldScenarioJourneyWest'
import { createOdysseyScenario, ODYSSEY_CIRCE_ROUTE, ODYSSEY_CYCLOPS_ROUTE, ODYSSEY_ITHACA_ROUTE, ODYSSEY_TROY_ROUTE, ODYSSEY_WAYPOINTS } from '../data/worldScenarioOdyssey'
import type { BuildPlan } from '../types/bricks'
import type { WorldScenarioAsset } from '../types/worldScenario'
import { parseSemanticSpec, semanticSpecSchema } from './semanticArchitecture'
import { boundsOf, mergeBounds, placeModule, type SceneArchitectureAddition, type SceneBrickBounds } from './semanticArchitecture/placeInScene'
import { createSceneRouteValidator, type SceneCheckpoint } from './sceneArchitectureRoutes'
import { scenarioAuthoredActions } from './worldScenarioValidation'

const scenes = ['odyssey', 'journey-west'] as const
const editions = ['classic', 'expanded'] as const
type SceneId = typeof scenes[number]
type SceneEdition = typeof editions[number]
type Bounds = SceneBrickBounds
type Addition = SceneArchitectureAddition
const maxAdditions = 8
const maxCoordinate = 160
const outerMargin = 20
const EPS = 1e-6
const plotClearance = 2
export const scenePlotLimits = { outerMargin, plotClearance } as const

const descriptors = {
  odyssey: { title: '奥德赛：归乡群岛', titleEn: 'The Odyssey: Aegean Archipelago', focus: '伊塔卡王宫与周边', focusEn: 'Ithaca Palace and its surroundings' },
  'journey-west': { title: '西游记：白虎岭与火焰山', titleEn: 'Journey to the West: White Bone Ridge & Flaming Mountain', focus: '古寺与洞府', focusEn: 'Mountain temple and caves' },
} satisfies Record<SceneId, { title: string; titleEn: string; focus: string; focusEn: string }>

export const listSceneArchitecture = () => scenes.map(id => ({ id, ...descriptors[id], editions }))
const sceneField = { type: 'string', enum: scenes } as const
const coordinateField = { type: 'integer', minimum: -maxCoordinate, maximum: maxCoordinate } as const
export const sceneInspectSchema = {
  type: 'object', properties: { scene: sceneField }, required: ['scene'], additionalProperties: false,
} as const
export const sceneCompileSchema = {
  type: 'object',
  properties: {
    scene: sceneField,
    edition: { type: 'string', enum: editions, default: 'expanded' },
    additions: {
      description: 'Optional ground-level modules on empty land. x/z are the lower-left world-axis bounds after rotation, in studs. 0 faces +Z.',
      type: 'array', maxItems: maxAdditions,
      items: {
        type: 'object',
        properties: {
          ...semanticSpecSchema.properties,
          id: { type: 'string', pattern: '^[a-z][a-z0-9-]{0,31}$' },
          x: coordinateField, z: coordinateField, rotation: { type: 'integer', enum: [0, 1, 2, 3], default: 0 },
        },
        required: ['id', 'intent', 'x', 'z'], additionalProperties: false,
      },
    },
  },
  required: ['scene'], additionalProperties: false,
} as const

function readObject(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))) {
    throw new Error(`Expected an object with only these fields: ${keys.join(', ')}.`)
  }
  return value as Record<string, unknown>
}
function readScene(value: unknown): SceneId {
  if (value === 'odyssey' || value === 'journey-west') return value
  throw new Error('Unknown scene; use odyssey or journey-west.')
}
function readCoordinate(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || Math.abs(value) > maxCoordinate) {
    throw new Error(`x and z must be whole studs in [-${maxCoordinate}, ${maxCoordinate}].`)
  }
  return value
}
function readAddition(value: unknown): Addition {
  const { id, intent, scale, palette, x, z, rotation = 0 } = readObject(value, Object.keys(sceneCompileSchema.properties.additions.items.properties))
  if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{0,31}$/.test(id)) throw new Error('Invalid addition ID.')
  if (rotation !== 0 && rotation !== 1 && rotation !== 2 && rotation !== 3) throw new Error('Rotation must be 0, 1, 2, or 3 quarter turns.')
  return { ...parseSemanticSpec({ intent, scale, palette }), id, x: readCoordinate(x), z: readCoordinate(z), rotation }
}
export function parseSceneArchitectureSpec(input: unknown) {
  const { scene, edition = 'expanded', additions = [] } = readObject(input, Object.keys(sceneCompileSchema.properties))
  if (edition !== 'classic' && edition !== 'expanded') throw new Error('Edition must be classic or expanded.')
  if (!Array.isArray(additions) || additions.length > maxAdditions) throw new Error(`Provide no more than ${maxAdditions} additions.`)
  const parsed = additions.map(readAddition)
  if (new Set(parsed.map(entry => entry.id)).size !== parsed.length) throw new Error('Addition IDs must be unique.')
  return { scene: readScene(scene), edition, additions: parsed } as { scene: SceneId; edition: SceneEdition; additions: Addition[] }
}

const buildScene = (scene: SceneId, edition: SceneEdition) => scene === 'odyssey'
  ? createOdysseyScenario('zh-CN', edition)
  : createJourneyWestScenario('zh-CN', edition)

const overlapXZ = (a: Bounds, b: Bounds) => (
  a.minX < b.maxX - EPS && a.maxX > b.minX + EPS &&
  a.minZ < b.maxZ - EPS && a.maxZ > b.minZ + EPS
)
const inXZ = (a: Bounds, x: number, z: number, margin: number) =>
  x > a.minX - margin && x < a.maxX + margin && z > a.minZ - margin && z < a.maxZ + margin
const insideLimit = (a: Bounds, b: Bounds) =>
  a.minX >= b.minX - outerMargin && a.maxX <= b.maxX + outerMargin
  && a.minZ >= b.minZ - outerMargin && a.maxZ <= b.maxZ + outerMargin

function summarize(plan: BuildPlan) {
  const brickBounds = new Map(plan.bricks.map(brick => [brick.id, boundsOf(brick)]))
  const structures = (plan.structures ?? []).map(structure => {
    const members = structure.brickIds.flatMap(id => brickBounds.get(id) ?? [])
    return {
      id: structure.id, title: structure.name, brickCount: members.length,
      roofBrickCount: structure.roofBrickIds?.length ?? 0,
      bounds: members.length ? mergeBounds(members) : null,
    }
  })
  return {
    bounds: mergeBounds([...brickBounds.values()]), brickCount: plan.bricks.length,
    buildStepCount: plan.steps.length, structures,
  }
}

const storylineList = (asset: WorldScenarioAsset) =>
  [asset.scenario, ...(asset.additionalScenarios ?? [])].filter(value => value !== undefined)

function protectedAreas(asset: WorldScenarioAsset) {
  return [...new Map(storylineList(asset).flatMap(story => (story.areas ?? []).map(area => [area.id, area] as const))).values()]
}

function intersectsArea(bounds: Bounds, area: ReturnType<typeof protectedAreas>[number]) {
  const shape = area.shape
  if (shape.kind === 'structure') return false // Existing structure footprints are already reserved.
  if (shape.kind === 'box') {
    // An area can be upstairs; do not reserve it beyond the model's own vertical extent.
    return (shape.minY === undefined || shape.minY < bounds.maxY)
      && (shape.maxY === undefined || shape.maxY > bounds.minY)
      && overlapXZ(bounds, { ...shape, minY: 0, maxY: 0 })
  }
  const dx = Math.max(bounds.minX - shape.x, 0, shape.x - bounds.maxX)
  const dz = Math.max(bounds.minZ - shape.z, 0, shape.z - bounds.maxZ)
  return dx * dx + dz * dz < shape.radius * shape.radius
}

function anchorPoints(id: SceneId, asset: WorldScenarioAsset) {
  const named = id === 'odyssey' ? ODYSSEY_WAYPOINTS : JOURNEY_WEST_WAYPOINTS
  const points = [
    ...Object.entries(named).map(([key, point]) => ({ id: key, x: point.x, z: point.z })),
    ...asset.world.entities.map(entity => ({ id: entity.id, x: entity.transform.x, z: entity.transform.z })),
  ]
  for (const scenario of storylineList(asset)) for (const action of scenarioAuthoredActions(scenario)) {
    const target = action.type === 'teleport' ? action.target
      : action.type === 'issue-command' && 'target' in action.command ? action.command.target : undefined
    if (target?.kind !== 'waypoint' || !target.id.startsWith('point:')) continue
    const [x, , z] = target.id.slice(6).split(',').map(Number)
    if (Number.isFinite(x) && Number.isFinite(z)) points.push({ id: target.id, x, z })
  }
  return points
}

type AuthoredRoute = {
  id: string
  title: string
  expected: 'open' | 'locked'
  checkpoints: readonly SceneCheckpoint[]
  hideStructures?: readonly string[]
  hideBricks?: readonly string[]
  showBricks?: readonly string[]
  showStructures?: readonly string[]
  blockedBy?: string
  blockedByBrick?: string
}
const bananaPassage = [
  { id: 'banana-front', x: 12, z: 13, nameZh: '芭蕉洞外' },
  { id: 'banana-interior', x: 12, z: 26, nameZh: '芭蕉洞内' },
] as const

const moonwellCellPassage = [
  { id: 'bowl-cell-approach', x: 43, z: 24, nameZh: '牢门外' },
  { id: 'bowl-cell-interior', x: 43, z: 29, nameZh: '牢门内' },
] as const

function authoredRoutes(scene: SceneId, edition: SceneEdition): AuthoredRoute[] {
  const routes: AuthoredRoute[] = []
  if (scene === 'journey-west') routes.push(
    { id: 'banana-sealed', title: '芭蕉洞（门未开）', expected: 'locked', checkpoints: bananaPassage, blockedBy: 'struct-banana-gate' },
    { id: 'banana-open', title: '芭蕉洞（门已开）', expected: 'open', checkpoints: bananaPassage, hideStructures: ['struct-banana-gate'] },
  )
  if (edition === 'expanded') {
    if (scene === 'odyssey') routes.push(
      { id: 'troy-slipway', title: '特洛伊海滩：残城门、下水道至甲板', expected: 'open', checkpoints: ODYSSEY_TROY_ROUTE },
      {
        id: 'cyclops-sealed', title: '独眼巨人岛（巨石封住洞口）', expected: 'locked',
        checkpoints: ODYSSEY_CYCLOPS_ROUTE, blockedBy: 'struct-cyclops-boulder',
      },
      {
        id: 'cyclops-escape', title: '独眼巨人岛（巨石已移开）', expected: 'open',
        checkpoints: ODYSSEY_CYCLOPS_ROUTE, hideStructures: ['struct-cyclops-boulder'],
      },
      { id: 'aeaea-terrace', title: '喀耳刻岛：码头、药室至观海台', expected: 'open', checkpoints: ODYSSEY_CIRCE_ROUTE },
      { id: 'ithaca-estate', title: '伊塔卡港城主线', expected: 'open', checkpoints: ODYSSEY_ITHACA_ROUTE },
      {
        id: 'ithaca-contest', title: '伊塔卡港城主线（十二把斧已摆出）', expected: 'open',
        checkpoints: ODYSSEY_ITHACA_ROUTE, showStructures: ['struct-axe-line'],
      },
    )
    else routes.push(
      { id: 'journey-temple-district', title: '古寺至白虎岭', expected: 'open', checkpoints: JOURNEY_WEST_EXPANDED_ROUTE },
      { id: 'moonwell-gallery', title: '波月洞与照月井', expected: 'open', checkpoints: JOURNEY_WEST_MOONWELL_ROUTE },
      { id: 'moyun-audience', title: '黑松岔口至摩云洞议事厅', expected: 'open', checkpoints: JOURNEY_WEST_MOYUN_ROUTE },
      {
        id: 'bowl-cell-locked', title: '波月洞牢门（上锁）', expected: 'locked', checkpoints: moonwellCellPassage,
        showBricks: [JOURNEY_WEST_CELL_DOOR.id], blockedByBrick: JOURNEY_WEST_CELL_DOOR.id,
      },
      {
        id: 'bowl-cell-open', title: '波月洞牢门（解锁）', expected: 'open', checkpoints: moonwellCellPassage,
        hideBricks: [JOURNEY_WEST_CELL_DOOR.id],
      },
      {
        id: 'flaming-pass-locked', title: '望火台与火焰山口（火未熄）', expected: 'locked',
        checkpoints: JOURNEY_WEST_FIRE_ROUTE, showStructures: ['struct-fire-wall'], blockedBy: 'struct-fire-wall',
      },
      {
        id: 'flaming-pass-open', title: '火焰山口至西去大道（火已熄）', expected: 'open',
        checkpoints: JOURNEY_WEST_FIRE_ROUTE, hideStructures: ['struct-fire-wall'],
      },
    )
  }
  return routes
}

function checkRoutes(asset: WorldScenarioAsset, scene: SceneId, edition: SceneEdition) {
  const routesByVisibility = new Map<string, ReturnType<typeof createSceneRouteValidator>>()
  const initiallyHidden = asset.world.hiddenTargets.filter(target => target.kind === 'structure').map(target => target.id)
  const initiallyHiddenBricks = asset.world.hiddenTargets.filter(target => target.kind === 'brick').map(target => target.id)
  return authoredRoutes(scene, edition).map(({ id, title, expected, checkpoints, hideStructures = [], hideBricks = [], showBricks = [], showStructures = [], blockedBy, blockedByBrick }) => {
    const invisible = [...new Set([...initiallyHidden.filter(id => !showStructures.includes(id)), ...hideStructures])].sort()
    const invisibleBricks = [...new Set([...initiallyHiddenBricks.filter(id => !showBricks.includes(id)), ...hideBricks])].sort()
    const key = JSON.stringify([invisible, invisibleBricks])
    let validator = routesByVisibility.get(key)
    if (!validator) {
      const remove = new Set([...invisibleBricks, ...(asset.plan.structures ?? []).filter(s => invisible.includes(s.id)).flatMap(s => s.brickIds)])
      const visible = asset.plan.bricks.filter(brick => !remove.has(brick.id))
      validator = createSceneRouteValidator(visible)
      routesByVisibility.set(key, validator)
    }
    const result = validator(checkpoints)
    const stoppedBy = result.failure?.brickId
    const expectedBlock = blockedByBrick ? stoppedBy === blockedByBrick
      : !blockedBy || asset.plan.structures?.some(
        structure => structure.id === blockedBy && stoppedBy !== undefined && structure.brickIds.includes(stoppedBy),
      )
    const passes = expected === 'open' ? result.valid
      : Boolean(!result.valid && result.failure?.reason === 'blocked' && expectedBlock)
    return { id, title, expected, passes, ...result }
  })
}

export function inspectSceneArchitecture(input: unknown) {
  const scene = readScene(readObject(input, ['scene']).scene)
  const classic = buildScene(scene, 'classic')
  const expanded = buildScene(scene, 'expanded')
  return {
    scene, ...descriptors[scene],
    classic: summarize(classic.plan), expanded: summarize(expanded.plan),
    classicRoutes: checkRoutes(classic, scene, 'classic'), expandedRoutes: checkRoutes(expanded, scene, 'expanded'),
    protectedPoints: anchorPoints(scene, expanded), protectedAreas: protectedAreas(expanded),
    routeCheck: 'Static corridor and clearance check, not a full story playthrough or live NPC simulation.',
  }
}

/** Prepare the authored map and the existing additions once. Alternative sites
 * share this exact snapshot, including the *original* expansion boundary. */
export function prepareSceneArchitecture(input: unknown) {
  const spec = parseSceneArchitectureSpec(input)
  const scene = buildScene(spec.scene, spec.edition)
  const points = anchorPoints(spec.scene, scene)
  const areas = protectedAreas(scene)
  const reservations = scene.plan.bricks.map(brick => ({ id: brick.id, bounds: boundsOf(brick) }))
  const originalBounds = mergeBounds(reservations.map(item => item.bounds))
  const plan = scene.plan
  function placementConflict(id: string, bounds: Bounds) {
    if (!insideLimit(bounds, originalBounds)) {
      return `Addition ${id} must remain within ${outerMargin} studs of the scene boundary.`
    }
    const anchor = points.find(point => inXZ(bounds, point.x, point.z, plotClearance))
    if (anchor) return `Addition ${id} would crowd protected plot point ${anchor.id}.`
    // Ground-level modules reserve the whole footprint. Reject overlap even
    // with initially hidden mechanisms, and don't allow covering existing roads.
    const blocker = reservations.find(item => overlapXZ(bounds, item.bounds))
    if (blocker) return `Addition ${id} occupies existing space at ${blocker.id}. Choose empty ground.`
    const area = areas.find(item => intersectsArea(bounds, item))
    if (area) return `Addition ${id} occupies protected story area ${area.id}.`
  }
  for (const addition of spec.additions) {
    const module = placeModule(addition)
    const conflict = placementConflict(addition.id, module.bounds)
    if (conflict) throw new Error(conflict)
    plan.bricks.push(...module.bricks)
    plan.steps.push(...module.steps)
    plan.structures ??= []
    plan.structures.push(module.structure)
    reservations.push({ id: module.structure.id, bounds: module.bounds })
  }
  const routes = checkRoutes(scene, spec.scene, spec.edition)
  const failed = routes.find(route => !route.passes)
  if (failed) {
    const point = failed.failure
    const location = point ? ` at (${point.x}, ${point.z}): ${point.reason}` : ''
    throw new Error(`Route ${failed.id} did not match its expected state (${failed.expected})${location}.`)
  }
  const report = {
    scene: spec.scene, edition: spec.edition, ...descriptors[spec.scene],
    ...summarize(plan), protectedPoints: points, protectedAreas: areas, additions: spec.additions, routes,
  }

  function tryAddition(input: unknown) {
    const trial = parseSceneArchitectureSpec({ ...spec, additions: [...spec.additions, input] })
    const addition = trial.additions.at(-1)!
    const module = placeModule(addition)
    if (placementConflict(addition.id, module.bounds)) return
    const trialPlan = {
      ...plan, bricks: [...plan.bricks, ...module.bricks], steps: [...plan.steps, ...module.steps],
      structures: [...(plan.structures ?? []), module.structure],
    }
    const trialRoutes = checkRoutes({ ...scene, plan: trialPlan }, spec.scene, spec.edition)
    if (trialRoutes.every(route => route.passes)) return trial
  }
  return { compiled: { spec, scene, report }, originalBounds, reservations, tryAddition }
}

export const compileSceneArchitecture = (input: unknown) => prepareSceneArchitecture(input).compiled

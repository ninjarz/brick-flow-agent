import { JOURNEY_WEST_BAIHU_ROUTE } from '../data/journeyWestBaihuRidge'
import { ODYSSEY_AEOLIA_ROUTE } from '../data/odysseyAeolia'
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

// Only these two assemblies can change independently of campaign staging.
// Each includes its own exterior details; neither owns the shared road/sea step.
export const rebuildTargets = {
  odyssey: {
    target: 'struct-troy-shore', exteriorStepId: 'step-od-sea', exterior: '特洛伊外海的一对水面标记',
    expanded: { id: 'troy-slipway', title: '特洛伊海岸：残城门经登船栈桥至甲板', checkpoints: ODYSSEY_TROY_ROUTE },
    classic: {
      id: 'troy-muster', title: '特洛伊海岸（经典几何）：整军沙滩至搁浅黑船旁',
      checkpoints: [
        { id: 'muster', x: -46, y: 0.4, z: -32, nameZh: '整军海滩', nameEn: 'Mustering beach' },
        { id: 'ruins', x: -46, y: 0.4, z: -38, nameZh: '残垣', nameEn: 'Ruined wall' },
        { id: 'old-wall', x: -52, y: 0.4, z: -38, nameZh: '城墙下', nameEn: 'At the wall' },
        { id: 'beached-hull', x: -52, y: 0.4, z: -30, nameZh: '黑船旁', nameEn: 'Beached ship' },
      ],
    },
  },
  'journey-west': {
    target: 'struct-moyun-cave', exteriorStepId: 'step-xy-roads', exterior: '摩云洞外的玉泉酒台、两盏铜灯和接路板',
    expanded: { id: 'moyun-audience', title: '黑松岔口经双角门至摩云洞议事厅', checkpoints: JOURNEY_WEST_MOYUN_ROUTE },
    classic: {
      id: 'moyun-porch', title: '摩云洞（经典几何）：黑松岔口经木门到洞内',
      checkpoints: [
        { id: 'black-pine', x: 22, y: 0.4, z: 0, nameZh: '黑松林', nameEn: 'Black Pine Grove' },
        { id: 'pine-fork', x: 20, y: 0.4, z: 0, nameZh: '北行岔路', nameEn: 'North fork' },
        { id: 'timber-gate', x: 20, y: 0, z: -10, nameZh: '木门', nameEn: 'Timber gate' },
        { id: 'old-cave', x: 20, y: 0.4, z: -12, nameZh: '摩云洞内', nameEn: 'Inside the cave' },
      ],
    },
  },
} as const
type Rebuild = { target: typeof rebuildTargets[SceneId]['target']; variant: SceneEdition }
const classicCampaignWarning = 'Classic keeps legacy gameplay, including known traversal issues. A local geometry swap does not upgrade the story. Use expanded for the updated campaign.'
const rebuildConstraint = (field: keyof Rebuild, value: string) => ({
  properties: { rebuild: { properties: { [field]: { const: value } } } },
})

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
    rebuild: {
      description: 'Switch just the inspected target to the other geometry variant. Omit to restore the campaign default. No story edits.',
      type: 'object',
      properties: {
        target: { type: 'string', enum: scenes.map(scene => rebuildTargets[scene].target) },
        variant: { type: 'string', enum: editions },
      },
      required: ['target', 'variant'], additionalProperties: false,
    },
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
  dependentSchemas: {
    rebuild: {
      allOf: [
        ...scenes.map(scene => ({
          if: { properties: { scene: { const: scene } } },
          then: rebuildConstraint('target', rebuildTargets[scene].target),
        })),
        {
          if: { required: ['edition'], properties: { edition: { const: 'classic' } } },
          then: rebuildConstraint('variant', 'expanded'), else: rebuildConstraint('variant', 'classic'),
        },
      ],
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
function readRebuild(scene: SceneId, edition: SceneEdition, value: unknown): Rebuild {
  const { target, variant } = readObject(value, Object.keys(sceneCompileSchema.properties.rebuild.properties))
  const allowed = rebuildTargets[scene].target
  if (target !== allowed) throw new Error(`Only ${allowed} can be rebuilt in ${scene}. See inspect_scene_architecture.`)
  if (variant !== 'classic' && variant !== 'expanded') throw new Error('Rebuild variant must be classic or expanded.')
  if (variant === edition) throw new Error(`${target} already uses ${edition} geometry. Remove rebuild to use the campaign default.`)
  return { target: allowed, variant }
}
type SceneSpec = { scene: SceneId; edition: SceneEdition; additions: Addition[]; rebuild?: Rebuild }
export function parseSceneArchitectureSpec(input: unknown): SceneSpec {
  const { scene, edition = 'expanded', additions = [], rebuild } = readObject(input, Object.keys(sceneCompileSchema.properties))
  if (edition !== 'classic' && edition !== 'expanded') throw new Error('Edition must be classic or expanded.')
  if (!Array.isArray(additions) || additions.length > maxAdditions) throw new Error(`Provide no more than ${maxAdditions} additions.`)
  const parsed = additions.map(readAddition)
  if (new Set(parsed.map(entry => entry.id)).size !== parsed.length) throw new Error('Addition IDs must be unique.')
  const spec: SceneSpec = { scene: readScene(scene), edition, additions: parsed }
  if (rebuild !== undefined) spec.rebuild = readRebuild(spec.scene, edition, rebuild)
  return spec
}

const buildScene = (scene: SceneId, edition: SceneEdition, rebuild?: Rebuild) => scene === 'odyssey'
  // A static architecture swap must work without replacing the script or
  // requiring a moving deck in the classic geometry.
  ? createOdysseyScenario('zh-CN', edition, rebuild?.variant, 'static')
  : createJourneyWestScenario('zh-CN', edition, rebuild?.variant)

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

function authoredRoutes(scene: SceneId, edition: SceneEdition, rebuild?: Rebuild): AuthoredRoute[] {
  const routes: AuthoredRoute[] = []
  const { id, title, checkpoints } = rebuildTargets[scene][rebuild?.variant ?? edition]
  const local: AuthoredRoute = { id, title, expected: 'open', checkpoints }
  if (scene === 'journey-west') routes.push(
    { id: 'banana-sealed', title: '芭蕉洞（门未开）', expected: 'locked', checkpoints: bananaPassage, blockedBy: 'struct-banana-gate' },
    { id: 'banana-open', title: '芭蕉洞（门已开）', expected: 'open', checkpoints: bananaPassage, hideStructures: ['struct-banana-gate'] },
  )
  if (edition === 'expanded') {
    if (scene === 'odyssey') routes.push(
      local,
      {
        id: 'cyclops-sealed', title: '独眼巨人岛（巨石封住洞口）', expected: 'locked',
        checkpoints: ODYSSEY_CYCLOPS_ROUTE, blockedBy: 'struct-cyclops-boulder',
      },
      {
        id: 'cyclops-escape', title: '独眼巨人岛（巨石已移开）', expected: 'open',
        checkpoints: ODYSSEY_CYCLOPS_ROUTE, hideStructures: ['struct-cyclops-boulder'],
      },
      { id: 'aeolia-lookout', title: '风神岛：登陆、风袋王厅至望海台', expected: 'open', checkpoints: ODYSSEY_AEOLIA_ROUTE },
      { id: 'aeaea-terrace', title: '喀耳刻岛：码头、药室至观海台', expected: 'open', checkpoints: ODYSSEY_CIRCE_ROUTE },
      { id: 'ithaca-estate', title: '伊塔卡港城主线', expected: 'open', checkpoints: ODYSSEY_ITHACA_ROUTE },
      {
        id: 'ithaca-contest', title: '伊塔卡港城主线（十二把斧已摆出）', expected: 'open',
        checkpoints: ODYSSEY_ITHACA_ROUTE, showStructures: ['struct-axe-line'],
      },
    )
    else routes.push(
      { id: 'journey-temple-district', title: '古寺至白虎岭', expected: 'open', checkpoints: JOURNEY_WEST_EXPANDED_ROUTE },
      { id: 'baihu-ridge-inn-and-recess', title: '黑松林经白虎岭驿舍至东崖石龛', expected: 'open', checkpoints: JOURNEY_WEST_BAIHU_ROUTE },
      { id: 'moonwell-gallery', title: '波月洞与照月井', expected: 'open', checkpoints: JOURNEY_WEST_MOONWELL_ROUTE },
      local,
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
  } else if (rebuild) routes.push(local)
  return routes
}

function checkRoutes(asset: WorldScenarioAsset, scene: SceneId, edition: SceneEdition, rebuild?: Rebuild) {
  const routesByVisibility = new Map<string, ReturnType<typeof createSceneRouteValidator>>()
  const initiallyHidden = asset.world.hiddenTargets.filter(target => target.kind === 'structure').map(target => target.id)
  const initiallyHiddenBricks = asset.world.hiddenTargets.filter(target => target.kind === 'brick').map(target => target.id)
  return authoredRoutes(scene, edition, rebuild).map(({ id, title, expected, checkpoints, hideStructures = [], hideBricks = [], showBricks = [], showStructures = [], blockedBy, blockedByBrick }) => {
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

function rebuildScope(scene: SceneId) {
  const { target, exterior, exteriorStepId } = rebuildTargets[scene]
  return { target, structureStepId: `step-${target}`, exterior, exteriorStepId }
}
function describeGeometry(scene: SceneId, variant: SceneEdition, plan: BuildPlan) {
  const assembly = rebuildTargets[scene]
  const structure = plan.structures!.find(item => item.id === assembly.target)!
  return {
    variant, title: structure.name, description: structure.description, routeId: assembly[variant].id,
    brickCount: structure.brickIds.length, roofBrickCount: structure.roofBrickIds?.length ?? 0,
  }
}

export function inspectSceneArchitecture(input: unknown) {
  const scene = readScene(readObject(input, ['scene']).scene)
  const classic = buildScene(scene, 'classic')
  const expanded = buildScene(scene, 'expanded')
  return {
    scene, ...descriptors[scene],
    classic: summarize(classic.plan), expanded: summarize(expanded.plan),
    classicRoutes: checkRoutes(classic, scene, 'classic'), expandedRoutes: checkRoutes(expanded, scene, 'expanded'),
    rebuildTargets: [{
      ...rebuildScope(scene),
      variants: [describeGeometry(scene, 'classic', classic.plan), describeGeometry(scene, 'expanded', expanded.plan)],
    }],
    classicCampaignWarning,
    protectedPoints: anchorPoints(scene, expanded), protectedAreas: protectedAreas(expanded),
    routeCheck: 'Static corridor and clearance check, not a full story playthrough or live NPC simulation.',
  }
}

/** Prepare the authored map and the existing additions once. Alternative sites
 * share this exact snapshot, including the *original* expansion boundary. */
export function prepareSceneArchitecture(input: unknown) {
  const spec = parseSceneArchitectureSpec(input)
  const scene = buildScene(spec.scene, spec.edition, spec.rebuild)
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
  const routes = checkRoutes(scene, spec.scene, spec.edition, spec.rebuild)
  const failed = routes.find(route => !route.passes)
  if (failed) {
    const point = failed.failure
    const location = point ? ` at (${point.x}, ${point.z}): ${point.reason}` : ''
    throw new Error(`Route ${failed.id} did not match its expected state (${failed.expected})${location}.`)
  }
  const report = {
    scene: spec.scene, edition: spec.edition, ...descriptors[spec.scene],
    ...summarize(plan), protectedPoints: points, protectedAreas: areas, additions: spec.additions, routes,
    ...(spec.edition === 'classic' && { classicCampaignWarning }),
    ...(spec.rebuild && {
      rebuild: {
        campaignEdition: spec.edition, ...rebuildScope(spec.scene),
        ...describeGeometry(spec.scene, spec.rebuild.variant, plan),
        undo: 'Remove rebuild and preview again. Recheck additions against the restored geometry.',
      },
    }),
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
    const trialRoutes = checkRoutes({ ...scene, plan: trialPlan }, spec.scene, spec.edition, spec.rebuild)
    if (trialRoutes.every(route => route.passes)) return trial
  }
  return { compiled: { spec, scene, report }, originalBounds, reservations, tryAddition }
}

export const compileSceneArchitecture = (input: unknown) => prepareSceneArchitecture(input).compiled

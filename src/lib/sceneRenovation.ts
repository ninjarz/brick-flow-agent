import type { BuildPlan } from '../types/bricks'
import type { WorldState } from '../types/world'
import { parseImportedProject } from './planFileIO'
import { compileSceneArchitecture, parseSceneArchitectureSpec, rebuildTargets, sceneCompileSchema } from './sceneArchitecture'
import { createSceneRouteValidator } from './sceneArchitectureRoutes'
import { sceneProjectFormat } from './sceneProject'
import { compileArchitecture } from './semanticArchitecture'
import { boundsOf, mergeBounds } from './semanticArchitecture/placeInScene'
import { createWorldHiddenTargetIndex } from './worldVisibility'

type SceneSpec = ReturnType<typeof parseSceneArchitectureSpec>
type Snapshot = { plan: BuildPlan; world: WorldState }
type Issue = 'unsupported' | 'stale' | 'story' | 'conflict' | 'invalid'
export class SceneRenovationError extends Error {
  readonly code: Issue
  constructor(code: Issue, message: string, readonly detail?: 'actors' | 'scripts' | 'visibility') {
    super(message)
    this.code = code
  }
}

export const sceneRenovationSchema = {
  type: 'object', required: ['before', 'after'], additionalProperties: false,
  properties: {
    before: { ...sceneCompileSchema, description: 'Current v1 spec, not a full scene or project wrapper.' },
    after: { ...sceneCompileSchema, description: 'Same scene, edition and additions. Only set or remove rebuild.' },
  },
} as const

// Compare normalized plain data, not JSON key order. Missing optional fields
// and undefined are equivalent after save/reload. No approximate pose matching.
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((v, i) => same(v, b[i]))
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(b)) return false
  const left = a as Record<string, unknown>, right = b as Record<string, unknown>
  return Object.keys(left).every(k => same(left[k], right[k]))
    && Object.keys(right).every(k => right[k] === undefined || Object.hasOwn(left, k))
}

// Both entry paths use the same importer. The provenance is checked separately;
// never let a source tag bypass the exact authored data comparison.
const storyState = (world: WorldState) => ({ ...world, id: undefined, settings: undefined, scenarioSource: undefined })

function readPair(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || Object.keys(input).some(k => k !== 'before' && k !== 'after') || !('before' in input) || !('after' in input)) {
    throw new SceneRenovationError('invalid', 'Supply only before and after v1 scene specs.')
  }
  const before = parseSceneArchitectureSpec(input.before)
  const after = parseSceneArchitectureSpec(input.after)
  if (before.scene !== after.scene || before.edition !== after.edition || !same(before.additions, after.additions)
    || Boolean(before.rebuild) === Boolean(after.rebuild)) {
    throw new SceneRenovationError('invalid', 'Keep scene, edition and additions unchanged. Set or remove only rebuild.')
  }
  return { before, after }
}

// A v1 project is flattened on import. Read the exact compiler IDs only as
// hints, then recompile and verify the ENTIRE model and story before promotion.
function recoverPair({ plan, world }: Snapshot) {
  const scene = world.scenarioAssetId === 'scenario-odyssey-nostos' ? 'odyssey'
    : world.scenarioAssetId === 'scenario-journey-west-flaming-mountain' ? 'journey-west' : undefined
  if (!scene) throw new SceneRenovationError('unsupported', 'Import a supported Odyssey or Journey to the West scene.')
  const structures = plan.structures ?? []
  const { target } = rebuildTargets[scene]
  const landmark = structures.find(s => s.id === target)
  if (!landmark) throw new SceneRenovationError('stale', 'The authored landmark is missing or remapped.')
  const expandedId = scene === 'odyssey' ? 'struct-ithaca-port' : 'struct-xy-lotus-court'
  const edition = structures.some(s => s.id === expandedId) ? 'expanded' : 'classic'
  const expanded = scene === 'odyssey' ? landmark.brickIds[0] === 'od-troy-slip-1' : Boolean(landmark.roofBrickIds?.length)
  const additions = structures.filter(s => s.id.startsWith('scene-add-'))
  if (additions.length > sceneCompileSchema.properties.additions.maxItems) {
    throw new SceneRenovationError('stale', 'Too many scene additions.')
  }
  const byId = new Map(plan.bricks.map(b => [b.id, b]))
  const modules = additions.map(s => {
    const first = plan.steps.find(step => step.brickIds[0] === s.brickIds[0])?.id
    const match = first?.match(/^scene-add-([a-z][a-z0-9-]{0,31})-semantic-([a-z]+)-([a-z]+)-([a-z]+)-step-1$/)
    if (!match || !s.brickIds.length || s.brickIds.length > 1024) {
      throw new SceneRenovationError('stale', 'Cannot verify a semantic addition.')
    }
    const [, id, intent, scale, palette] = match
    const bricks = s.brickIds.map(ref => byId.get(ref)!)
    const bounds = mergeBounds(bricks.map(boundsOf))
    const start = compileArchitecture({ intent, scale, palette }).bricks[0]
    const rotation = (bricks[0].pose.rotationQuarterTurns - start.pose.rotationQuarterTurns + 4) % 4
    return { id, intent, scale, palette, x: bounds.minX, z: bounds.minZ, rotation }
  })
  const base = { scene, edition, additions: modules }
  const mixed = { ...base, rebuild: { target, variant: edition === 'expanded' ? 'classic' : 'expanded' } }
  return expanded === (edition === 'expanded') ? { before: base, after: mixed } : { before: mixed, after: base }
}

function resolve(spec: SceneSpec) {
  const { scene: asset, report } = compileSceneArchitecture(spec)
  const imported = parseImportedProject(asset)
  if (!imported?.world) throw new SceneRenovationError('story', 'Scene references did not survive editor import.')
  const { plan, world } = imported
  const region = rebuildTargets[spec.scene]
  const variant = spec.rebuild?.variant ?? spec.edition
  const route = region[variant]
  const structure = plan.structures!.find(s => s.id === region.target)!
  const { hiddenBrickIds } = createWorldHiddenTargetIndex(world.hiddenTargets, plan.structures!)
  // A classic campaign normally omits this optional walk. Check it explicitly
  // in both directions of a renovation, on the same normalized parts as import.
  const visible = plan.bricks.filter(b => !hiddenBrickIds.has(b.id))
  const walk = createSceneRouteValidator(visible)
  const check = walk(route.checkpoints)
  if (!check.valid || !walk([...route.checkpoints].reverse()).valid) {
    throw new SceneRenovationError('conflict', `Local route ${route.id} is not clear in both directions.`)
  }
  const routeIds = [...new Set([...report.routes.map(r => r.id), route.id])]
  // Never swap a whole shared sea/road step as local geometry. The second sea
  // marker pair belongs to the Cyclops, not Troy.
  const exterior = plan.steps.find(step => step.id === region.exteriorStepId)!.brickIds.filter(id =>
    spec.scene === 'odyssey' ? id === 'od-sea-9' || id === 'od-sea-10' : id.startsWith('xy-cloud-path-'))
  if (!same(plan.steps.find(step => step.id === `step-${structure.id}`)?.brickIds, structure.brickIds)) {
    throw new SceneRenovationError('story', 'The landmark is not an independent construction step.')
  }
  const ids = new Set([...structure.brickIds, ...exterior])
  const summary = {
    variant, brickCount: structure.brickIds.length, roofBrickCount: structure.roofBrickIds?.length ?? 0,
    exteriorBrickCount: exterior.length, totalBrickCount: plan.bricks.length,
    routeId: route.id, routeTitle: route.title, checkpoints: check.checkpoints, routeChecked: check.valid, lengthStuds: check.lengthStuds, routeIds,
  }
  return { plan, world, report, ids, summary, structure, project: { format: sceneProjectFormat, spec } }
}
type Resolved = ReturnType<typeof resolve>

function matchesOpenedStory(source: Resolved, opened: WorldState) {
  const expected = storyState(source.world)
  if (source.report.scene === 'odyssey' && source.report.edition === 'classic') {
    // The same classic Circe spawn rests at Y=.4 before LDraw geometry loads,
    // Y=.6 afterwards. Match only those two authored heights at the exact home
    // tile. Keep the editor's actor untouched; no tolerance for moved actors.
    const actual = opened.entities.find(actor => actor.id === 'od-circe')?.transform
    expected.entities = expected.entities.map(actor => {
      const { x, y, z } = actor.transform
      if (actor.id !== 'od-circe' || x !== 50 || z !== -35 || (y !== .4 && y !== .6) ||
        (actual?.y !== .4 && actual?.y !== .6)) return actor
      return { ...actor, transform: { ...actor.transform, y: actual.y } }
    })
  }
  return same(expected, storyState(opened))
}

function outside({ plan, structure, ids, report }: Resolved) {
  const { exteriorStepId } = rebuildTargets[report.scene]
  return {
    ...plan, prompt: undefined, title: undefined,
    bricks: plan.bricks.filter(b => !ids.has(b.id)),
    structures: plan.structures!.filter(s => s.id !== structure.id),
    steps: plan.steps.filter(s => s.id !== `step-${structure.id}`).map(s =>
      s.id === exteriorStepId ? { ...s, brickIds: s.brickIds.filter(id => !ids.has(id)) } : s),
  }
}

// A surviving brick ID need not mean the same thing: Moyun uses the same
// prefix for both variants. Reject even a valid reference to a replaced member
// outside the local assembly. Only walk bounded, compiler-authored plain data.
function refersToMember(value: unknown, members: Set<string>): boolean {
  if (typeof value === 'string') return members.has(value)
  if (!value || typeof value !== 'object') return false
  return Object.entries(value).some(([key, entry]) => members.has(key) || refersToMember(entry, members))
}

function changes(before: Resolved, after: Resolved) {
  const old = new Map(before.plan.bricks.filter(b => before.ids.has(b.id)).map(b => [b.id, b]))
  let added = 0, moved = 0
  for (const b of after.plan.bricks) {
    if (!after.ids.has(b.id)) continue
    const previous = old.get(b.id)
    // Moyun reuses IDs for different moulds; those are replacements, not moves.
    if (!previous || previous.brickId !== b.brickId || previous.color !== b.color) { added++; continue }
    if (!same(previous.pose, b.pose)) moved++
    old.delete(b.id)
  }
  return { added, removed: old.size, moved }
}

function compare(input: unknown) {
  const pair = readPair(input)
  const before = resolve(pair.before), after = resolve(pair.after)
  const preserved = outside(before)
  if (!same(storyState(before.world), storyState(after.world)) ||
    !same(before.report.protectedPoints, after.report.protectedPoints) ||
    !same(before.report.protectedAreas, after.report.protectedAreas) || !same(preserved, outside(after)) ||
    refersToMember([before.world, preserved], new Set([...before.ids, ...after.ids]))) {
    throw new SceneRenovationError('story', 'The change is not confined to the named landmark and its exterior.')
  }
  const { scene, edition, classicCampaignWarning } = after.report
  const report = {
    scene, edition, target: before.structure.id, title: before.structure.name,
    before: before.summary, after: after.summary, ...changes(before, after),
    exteriorStepId: rebuildTargets[scene].exteriorStepId, anchorCount: after.report.protectedPoints.length,
    routeCount: after.summary.routeIds.length, ...(classicCampaignWarning && { classicCampaignWarning }),
  }
  return { before, after, result: { report, beforeProject: before.project, afterProject: after.project } }
}

export function previewSceneRenovation(input: unknown) {
  const { after, result } = compare(input)
  return { ...result, plan: after.plan }
}

/** Pure candidate only. The editor validates geometry and rechecks its captured
 * workspace revision immediately before the user's single same-plan edit. */
export function prepareSceneRenovation(snapshot: Snapshot, request?: unknown) {
  const { plan, world } = snapshot
  if ((world.scenarioSource !== 'file' && world.scenarioSource !== 'renovation-example') || plan.bricks.length > 16_000 ||
      (plan.structures?.length ?? 0) > 40 || plan.steps.length > 128) {
    throw new SceneRenovationError('unsupported', 'Use a canonical file import, not a remapped or merged scene.')
  }
  if (!world.paused || world.elapsedSeconds !== 0 || world.planId !== plan.id) {
    throw new SceneRenovationError('story', 'Use an unplayed, paused campaign in Edit mode.')
  }
  try {
    const { before, after, result } = compare(request === undefined ? recoverPair(snapshot) : request)
    if (!matchesOpenedStory(before, world)) {
      const detail = !same(before.world.entities, world.entities) ? 'actors'
        : !same(before.world.scenarios, world.scenarios) ? 'scripts'
          : !same(before.world.hiddenTargets, world.hiddenTargets) ? 'visibility' : undefined
      throw new SceneRenovationError('story', 'Story, cast, hidden objects or active references differ from the authored scene.', detail)
    }
    if (!same({ ...before.plan, title: plan.title, prompt: plan.prompt }, plan)) {
      throw new SceneRenovationError('stale', 'Edited, translated or stale geometry. Restore the matching scene first.')
    }
    const unchanged = new Map(plan.bricks.filter(b => !before.ids.has(b.id)).map(b => [b.id, b]))
    const { target, exteriorStepId } = result.report
    const next: BuildPlan = {
      ...plan,
      bricks: after.plan.bricks.map(b => unchanged.get(b.id) ?? b),
      structures: plan.structures!.map(s => s.id === target ? after.structure : s),
      steps: plan.steps.map(s => s.id === `step-${target}` || s.id === exteriorStepId
        ? after.plan.steps.find(item => item.id === s.id)! : s),
    }
    return { ...result, plan: next }
  } catch (error) {
    if (error instanceof SceneRenovationError) throw error
    throw new SceneRenovationError('conflict', 'Cannot verify this placement. Check existing additions and protected routes.')
  }
}

export type SceneRenovation = ReturnType<typeof prepareSceneRenovation>
export type SceneRenovationReport = SceneRenovation['report']

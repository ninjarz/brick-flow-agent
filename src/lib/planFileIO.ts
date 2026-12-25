import { isValidImportedPose, normalizeImportedPose, normalizeImportedVoxelState, tryNormalizeImportedPlan } from './planImport'
import type { BuildPlan, PlacedBrick } from '../types/bricks'
import type { WorldState } from '../types/world'
import { parseStoredWorldState } from './worldEntity'
import { validateWorldScenario } from './worldScenarioValidation'

export type ImportText = {
  importedPlanTitle: string
  importedStepTitle: (stepNumber: number) => string
}

const defaultImportText: ImportText = {
  importedPlanTitle: '导入的手册方案',
  importedStepTitle: (stepNumber) => `第 ${stepNumber} 步`,
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const isBuildPlan = (value: unknown): value is BuildPlan => {
  if (!isRecord(value)) return false
  const plan = value as Partial<BuildPlan>
  return Boolean(
    plan.id &&
      plan.title &&
      typeof plan.prompt === 'string' &&
      (plan.source === 'template-local' || plan.source === 'llm') &&
      Array.isArray(plan.bricks) &&
      Array.isArray(plan.steps),
  )
}

const isValidSource = (value: unknown): value is BuildPlan['source'] =>
  value === 'template-local' || value === 'llm'

const buildPlanFromManualJson = (
  value: unknown,
  text: ImportText,
): BuildPlan | undefined => {
  if (!isRecord(value) || ![1, 2, 3, 4, 5, 6, 7].includes(Number(value.schemaVersion)) || !Array.isArray(value.steps)) return undefined

  const bricks: PlacedBrick[] = []
  const steps: BuildPlan['steps'] = []
  const constructionVersion = Number(value.schemaVersion) === 7
  let invalid = false

  value.steps.forEach((rawStep, stepIndex) => {
    if (!isRecord(rawStep) || !Array.isArray(rawStep.addPieces)) { invalid = true; return }
    if (constructionVersion && rawStep.construction !== undefined && rawStep.constructionStep === undefined) invalid = true

    const brickIds: string[] = []
    rawStep.addPieces.forEach((rawPiece) => {
      if (!isRecord(rawPiece) || typeof rawPiece.instanceId !== 'string' || typeof rawPiece.brickId !== 'string') { invalid = true; return }
      if (typeof rawPiece.color !== 'string' || !isValidImportedPose(rawPiece.pose)) { invalid = true; return }

      bricks.push({
        id: rawPiece.instanceId,
        brickId: rawPiece.brickId,
        color: rawPiece.color as PlacedBrick['color'],
        pose: normalizeImportedPose(rawPiece.pose),
        ...(rawPiece.voxelState ? { voxelState: normalizeImportedVoxelState(rawPiece.voxelState) } : {}),
        ...(isRecord(rawPiece.emissiveLight) && typeof rawPiece.emissiveLight.enabled === 'boolean' ? {
          emissiveLight: {
            enabled: rawPiece.emissiveLight.enabled,
            ...(typeof rawPiece.emissiveLight.radius === 'number' && Number.isFinite(rawPiece.emissiveLight.radius)
              ? { radius: Math.max(8, Math.min(28, rawPiece.emissiveLight.radius)) } : {}),
            ...(rawPiece.emissiveLight.tone === 'warm' || rawPiece.emissiveLight.tone === 'moon'
              ? { tone: rawPiece.emissiveLight.tone } : {}),
          },
        } : {}),
      })
      brickIds.push(rawPiece.instanceId)
    })

    steps.push({
      id: `manual-step-${stepIndex + 1}`,
      title: typeof rawStep.title === 'string' ? rawStep.title : text.importedStepTitle(stepIndex + 1),
      description: typeof rawStep.description === 'string' ? rawStep.description : '',
      brickIds,
      ...(constructionVersion ? { instructionStep: stepIndex + 1,
        ...(rawStep.constructionStep !== undefined ? { construction: rawStep.constructionStep as BuildPlan['steps'][number]['construction'] } : {}),
      } : {}),
    })
  })

  if (bricks.length === 0 || steps.length === 0) return undefined
  if (constructionVersion && (invalid || new Set(bricks.map(brick => brick.id)).size !== bricks.length
    || typeof value.totalPieces === 'number' && value.totalPieces !== bricks.length)) return undefined

  return {
    id: typeof value.planId === 'string' ? value.planId : `imported-manual-${Date.now().toString(36)}`,
    title: typeof value.title === 'string' ? value.title : text.importedPlanTitle,
    prompt: typeof value.prompt === 'string' ? value.prompt : '',
    source: isValidSource(value.source) ? value.source : 'template-local',
    bricks,
    steps,
    ...(constructionVersion && value.constructionAssemblies !== undefined ? { constructionAssemblies: value.constructionAssemblies as BuildPlan['constructionAssemblies'] } : {}),
  }
}

export const parseImportedPlan = (
  value: unknown,
  text: ImportText = defaultImportText,
): BuildPlan | undefined => {
  if (isBuildPlan(value)) return tryNormalizeImportedPlan(value)
  if (isRecord(value)) {
    const nestedPlan = parseImportedPlan(value.plan, text)
    if (nestedPlan) return nestedPlan
  }
  const manualPlan = buildPlanFromManualJson(value, text)
  return manualPlan ? tryNormalizeImportedPlan(manualPlan) : undefined
}

export type ImportedProject = {
  plan: BuildPlan
  world?: WorldState
}

// Scenario assets store authored graphs alongside the world. Ordinary project
// snapshots store running graphs inside it, and must keep their existing path.
export const isWorldScenarioFile = (value: unknown): value is Record<string, unknown> =>
  isRecord(value) && ('scenario' in value || 'additionalScenarios' in value ||
    ('plan' in value && 'world' in value && 'category' in value))

const sameIds = (source: unknown, parsed: { id: string }[]) =>
  Array.isArray(source) && source.length === parsed.length &&
  new Set(parsed.map(item => item.id)).size === parsed.length &&
  parsed.every((item, i) => item.id.trim() && source[i]?.id === item.id)

/** Restore an authored scene in its own coordinate frame. Do not run additive
 * import: it regenerates IDs and can move actors, props and area triggers. */
const parseScenarioWorld = (value: Record<string, unknown>, plan: BuildPlan): WorldState | undefined => {
  const { id, world, scenario, additionalScenarios = [] } = value
  if (typeof id !== 'string' || !id.trim() || id.length > 160 ||
      typeof value.title !== 'string' || typeof value.category !== 'string' || typeof value.description !== 'string' ||
      !isBuildPlan(value.plan) || !isRecord(world) || !Array.isArray(additionalScenarios)) return
  const stories = [...(scenario === undefined ? [] : [scenario]), ...additionalScenarios]
  if (!stories.length && Array.isArray(world.scenarios)) stories.push(...world.scenarios)
  if (stories.length > 20 || stories.some(story => !isRecord(story) || story.graphState !== undefined)) return
  const parsed = parseStoredWorldState({
    ...world, scenarioAssetId: id, scenarioSource: 'file', scenarios: stories, paused: true,
  }, plan.id)
  // Persistence tolerates partial saves. A new file must not silently lose
  // scripts, interactions, roofs or references while replacing a healthy world.
  if (!parsed || !sameIds(world.entities, parsed.entities) || !sameIds(stories, parsed.scenarios) ||
      !sameIds(value.plan.structures ?? [], plan.structures ?? []) ||
      !sameIds(value.plan.bricks, plan.bricks)) return
  const structures = value.plan.structures ?? []
  if (structures.some((structure, i) =>
    structure.brickIds.length !== plan.structures![i].brickIds.length ||
    (structure.roofBrickIds?.length ?? 0) !== (plan.structures![i].roofBrickIds?.length ?? 0))) return
  if (value.plan.bricks.some((brick, i) => brick.voxelState?.storyContents &&
    !sameIds(brick.voxelState.storyContents, plan.bricks[i].voxelState?.storyContents ?? []))) return
  const refs = {
    entity: new Set(parsed.entities.map(entity => entity.id)),
    structure: new Set(structures.map(structure => structure.id)),
    brick: new Set(plan.bricks.map(brick => brick.id)),
  }
  if (!Array.isArray(world.hiddenTargets) || world.hiddenTargets.length !== parsed.hiddenTargets.length ||
    parsed.hiddenTargets.some(target => !refs[target.kind].has(target.id))) return
  const areaIds = parsed.scenarios.flatMap(story => (story.areas ?? []).map(area => area.id))
  for (const [index, story] of parsed.scenarios.entries()) {
    const source = stories[index]
    if (!sameIds(source.graph.nodes, story.graph.nodes) || !sameIds(source.graph.edges, story.graph.edges) ||
      story.graph.nodes.some((node, i) => source.graph.nodes[i].kind !== node.kind) ||
      (source.castEntityIds && source.castEntityIds.length !== story.castEntityIds?.length)) return
    const issues = validateWorldScenario(story, {
      entityIds: refs.entity, structureIds: refs.structure, brickIds: refs.brick, areaIds,
    })
    if (issues.some(issue => issue.severity === 'error')) return
  }
  return parsed
}

export const parseImportedProject = (
  value: unknown,
  text: ImportText = defaultImportText,
): ImportedProject | undefined => {
  const plan = parseImportedPlan(value, text)
  if (!plan) return undefined
  if (isWorldScenarioFile(value)) {
    const world = parseScenarioWorld(value, plan)
    return world ? { plan, world } : undefined
  }
  const world = isRecord(value) && value.world !== undefined
    ? parseStoredWorldState(value.world, plan.id)
    : undefined
  return { plan, world }
}

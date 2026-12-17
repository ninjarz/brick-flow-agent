import { getEditorValidation } from './editorAnalysisClient'
import { parseImportedProject } from './planFileIO'
import { getBlockingBuildPlanIssues } from './planUtils'
import type { createWorkspaceSession, WorkspaceSnapshot } from './workspaceSession'
import { yieldToBrowser } from './yieldToBrowser'

type Session = ReturnType<typeof createWorkspaceSession>

// A library scene remaps IDs. Only the strict importer and the examples built
// through it preserve the authored frame. The comparator checks actual contents.
export const localRenovationScene = (session: Session) => {
  const snapshot = session.getSnapshot()
  const { world } = snapshot
  if (session.getPersistentSnapshot() !== snapshot || !world.paused || world.elapsedSeconds !== 0 ||
    (world.scenarioSource !== 'file' && world.scenarioSource !== 'renovation-example')) return
  if (world.scenarioAssetId === 'scenario-odyssey-nostos') return 'odyssey'
  if (world.scenarioAssetId === 'scenario-journey-west-flaming-mountain') return 'journey-west'
}

class PreviewError extends Error {
  constructor(readonly code: 'unsupported' | 'stale' | 'invalid' | 'geometry') { super(code) }
}

export type RenovationScene = NonNullable<ReturnType<typeof localRenovationScene>>

const validateGeometry = async (plan: WorkspaceSnapshot['plan']) => {
  const issues = await getEditorValidation(plan).catch(() => { throw new PreviewError('geometry') })
  if (getBlockingBuildPlanIssues(issues).length) throw new PreviewError('invalid')
  return issues
}

export const createRenovationExample = async (scene: RenovationScene, signal: AbortSignal): Promise<WorkspaceSnapshot> => {
  signal.throwIfAborted()
  const [{ compileSceneArchitecture, rebuildTargets }] = await Promise.all([
    import('./sceneArchitecture'), yieldToBrowser(),
  ])
  signal.throwIfAborted()
  // Start with only this landmark in its old form. Keep the updated campaign,
  // mechanisms and all other routes, rather than reverting the entire story.
  const { target } = rebuildTargets[scene]
  const built = compileSceneArchitecture({ scene, edition: 'expanded', rebuild: { target, variant: 'classic' } })
  const imported = parseImportedProject(built.scene)
  if (!imported?.world || imported.plan.id !== built.scene.plan.id || !imported.world.paused ||
      imported.world.elapsedSeconds !== 0 || imported.world.planId !== imported.plan.id ||
      !imported.plan.structures?.some(structure => structure.id === target)) throw new PreviewError('invalid')
  await validateGeometry(imported.plan)
  signal.throwIfAborted()
  return { plan: imported.plan, world: { ...imported.world, scenarioSource: 'renovation-example' }, prompt: imported.plan.prompt }
}

export const previewEditorRenovation = async (session: Session, signal: AbortSignal, isCurrent = () => true) => {
  const scene = localRenovationScene(session)
  if (!scene) throw new PreviewError('unsupported')
  const source = session.getSnapshot()
  const epoch = session.getEpoch()
  const revision = session.getRevision()
  const checkCurrent = () => {
    if (signal.aborted || !isCurrent() || session.getEpoch() !== epoch || session.getRevision() !== revision ||
      session.getSnapshot() !== source || localRenovationScene(session) !== scene) throw new PreviewError('stale')
  }

  const [{ prepareSceneRenovation }] = await Promise.all([import('./sceneRenovation'), yieldToBrowser()])
  checkCurrent()
  const { plan, report } = prepareSceneRenovation(source)
  // setPlan with a different ID would replace the world. Never allow that
  // fallback, an unchecked local route, or unvalidated external plan JSON here.
  if (plan.id !== source.plan.id || report.scene !== scene || !report.after.routeChecked) throw new PreviewError('invalid')
  const issues = await validateGeometry(plan)
  checkCurrent()

  return {
    before: source.plan, after: plan, report, warnings: issues,
    apply() {
      // Explicit apply only. Never use replace(), even for the same campaign:
      // this one plan edit must retain the exact world, prompt and undo history.
      checkCurrent()
      session.setPlan(plan)
    },
  }
}

export type EditorRenovationPreview = Awaited<ReturnType<typeof previewEditorRenovation>>

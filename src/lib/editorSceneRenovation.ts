import { getEditorValidation } from './editorAnalysisClient'
import { getBlockingBuildPlanIssues } from './planUtils'
import type { createWorkspaceSession } from './workspaceSession'
import { yieldToBrowser } from './yieldToBrowser'

type Session = ReturnType<typeof createWorkspaceSession>

// Starting or adding a library scene remaps IDs. Only the paused file importer
// preserves the authored frame. The comparator verifies the actual contents.
export const localRenovationScene = (session: Session) => {
  const snapshot = session.getSnapshot()
  const { world } = snapshot
  if (session.getPersistentSnapshot() !== snapshot || !world.paused || world.elapsedSeconds !== 0 ||
    world.scenarioSource !== 'file') return
  if (world.scenarioAssetId === 'scenario-odyssey-nostos') return 'odyssey'
  if (world.scenarioAssetId === 'scenario-journey-west-flaming-mountain') return 'journey-west'
}

class PreviewError extends Error {
  constructor(readonly code: 'unsupported' | 'stale' | 'invalid' | 'geometry') { super(code) }
}

export const previewEditorRenovation = async (session: Session, signal: AbortSignal) => {
  const scene = localRenovationScene(session)
  if (!scene) throw new PreviewError('unsupported')
  const source = session.getSnapshot()
  const epoch = session.getEpoch()
  const revision = session.getRevision()
  const checkCurrent = () => {
    if (signal.aborted || session.getEpoch() !== epoch || session.getRevision() !== revision ||
      session.getSnapshot() !== source || localRenovationScene(session) !== scene) throw new PreviewError('stale')
  }

  const [{ prepareSceneRenovation }] = await Promise.all([import('./sceneRenovation'), yieldToBrowser()])
  checkCurrent()
  const { plan, report } = prepareSceneRenovation(source)
  // setPlan with a different ID would replace the world. Never allow that
  // fallback, an unchecked local route, or unvalidated external plan JSON here.
  if (plan.id !== source.plan.id || report.scene !== scene || !report.after.routeChecked) throw new PreviewError('invalid')
  const issues = await getEditorValidation(plan).catch(() => { throw new PreviewError('geometry') })
  checkCurrent()
  if (getBlockingBuildPlanIssues(issues).length) throw new PreviewError('invalid')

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

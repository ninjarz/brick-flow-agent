import { subscribePlayRunAutosave } from './lib/playRunAutosave'
import { updateBrickLights } from './lib/brickLighting'
import { paintBricks } from './lib/brickPaint'
import { SoundControls, SceneAtmosphereSoundscape, WorldSoundscape } from './components/SoundControls'
import { deletionImpact, retryStoryPath } from './lib/storySafety'
import sceneCatalog from './data/sceneCatalog.generated.json'
import { readSceneLightingPreference, readSceneTimeOfDayPreference, writeSceneLightingPreference, writeSceneTimeOfDayPreference, type SceneLightingLevel, type SceneTimeOfDay } from './lib/sceneLighting'
import { WorldFactionContext } from './components/WorldFactionContext'
import { getWorldFactions } from './lib/worldFactions'
import { resolveNarrativeSelection, type NarrativeTarget } from './lib/narrativeReference'
import type { SceneGroundMode } from './lib/sceneGround'
import type { SceneWeatherMode } from './lib/sceneAmbientLife'
import { buildCinematicTourStops, type CinematicTourStop } from './lib/cinematicTour'
import { planAtmosphereNpcReactions } from './lib/npcAtmosphereBehavior'
import { createPropLookup } from './lib/worldInteractiveProps'
import { extractNightLights } from './lib/sceneNightLights'
import { ScenePerformanceHud } from './components/ScenePerformanceHud'
import { createSceneFrameMeter } from './lib/sceneFrameMeter'
import { revealAuthoringOptions, revealAuthoringSelection } from './lib/revealAuthoring'
import { SceneRevealPicker, SceneDisplayToolbar } from './components/SceneDisplayToolbar'
import { WorldVoyageStatus } from './components/WorldVoyageStatus'
import { RenovationPlaytestBar } from './components/RenovationPlaytestBar'
import type { RenovationPlaytestRoute } from './lib/renovationPlaytest'
import { findWorldBattleFocus, sampleBattleFocus, type BattleFocusFrame, type BattleFocusPoint, type BattleFocusShot, type PendingBattleFocus } from './lib/worldBattleFocus'
import { countBattleFactions, getWorldBattleResult, hasScriptedBattleOutcome, usesTwoTeamResult } from './lib/worldBattleResult'
import { getWorldStoryActions } from './lib/worldStoryActions'
import { getStoryCameraCue, type StoryCameraCue } from './lib/storyCameraCue'
import { createCumulativeManualView } from './lib/manualPresentation'
import { createKeyboardMoveSession } from './lib/keyboardMoveSession'
import { getEditorKeyboardMove } from './lib/editorAnalysisClient'
import { getBrickAssemblyPosition, getBrickSelectionReference } from './lib/brickEditorCoordinates'
import { applyBrickRotationMatrix, getBrickRotationMatrix, isIdentityRotationMatrix, rotationMatrixFromEulerAngles } from './lib/brickOrientation'
import { getEditorValidation, getEditorGenerationValidation, getEditorConnectedSelection, getEditorSupport, getEditorManual, getPreparedManualPlan, getEditorTransform, setEditorAnalysisActive, backgroundAnalysisThreshold } from './lib/editorAnalysisClient'
import { rotateRigidBrickGroup, rotateRigidBrickGroupByMatrix, translateRigidBrickGroup } from './lib/rigidBrickGroup'
import { createManualHtmlBlob, createLDrawBlob } from './lib/manualExportClient'
import { useIntentState } from './hooks/useIntentState'
import { yieldToBrowser } from './lib/yieldToBrowser'
import { createRenovationExample, localRenovationScene, previewEditorRenovation, type RenovationScene } from './lib/editorSceneRenovation'
import { useModalFocus } from './hooks/useModalFocus'
import { importLDrawInWorker } from './lib/ldrawImportWorkerClient'
import { aiTasks } from './lib/aiTasks'
import { useAiTaskContext } from './hooks/useAiTaskContext'
import { useLlmConnection } from './hooks/useLlmConnection'
import { useWorkspacePersistence } from './hooks/useWorkspacePersistence'
import { WorkspaceStorageStatus } from './components/WorkspaceStorageStatus'
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { BookOpen, CircleHelp, ClipboardList, Crosshair, Eye, EyeOff, FileUp, FolderOpen, Gauge, Github, Globe2, Layers, Link, Maximize, MessageCircle, MessageSquareText, Minimize, Paintbrush, Pause, Pencil, Pipette, Play, Redo2, RotateCcw, Settings2, Trash2, Trophy, Undo2, Unlink2, X } from 'lucide-react'
import { BrickEditorPanel } from './components/BrickEditorPanel'
import { BrickCountsPanel } from './components/BrickCountsPanel'
import { PlayLocationCard } from './components/PlayLocationCard'
import { WorldUnitRoster } from './components/WorldUnitRoster'
import type { WorldCommandTargetOption } from './components/WorldEntityEditorPanel'
import type { BrickSceneTransform, BrickSceneViewMode } from './components/BrickScene'
import { ControlPanel } from './components/ControlPanel'
import { activePersonalScene, personalSceneLibrary, readPersonalBinding, writePersonalBinding, type PersonalBinding, type PersonalSceneEntry } from './lib/personalSceneLibrary'
import type { AssetLibraryKind, LocalizedFinishedAsset } from './components/AssetLibraryModal'
import { SceneErrorBoundary } from './components/SceneErrorBoundary'
import { useWorkspace } from './hooks/useWorkspace'
import { useWorldSimulationLoop } from './hooks/useWorldSimulationLoop'
import { brickById, getDefaultBrickColor } from './data/basicBricks'
import { localizeWorldEntityDefinition, worldEntityDefinitionById } from './data/worldEntityDefinitions'
import type { ActorViewportVisibility } from './lib/actorViewportFocus'
import { getWorldEntityCollisionRadius } from './lib/worldEntityCollision'
import { createDefaultWorldScenario, hasDefaultWorldScenario } from './data/worldScenarios'
import { findResettableScenarioId } from './data/worldScenarioIdentity'
import { getCanonicalFeaturedLandmarkNames } from './data/featuredLandmarkNames.generated'
import { DeferBrickGlyphs } from './lib/deferBrickGlyphs'
import { frameSceneLandmark, frameStoryTravel, getSceneLandmarks } from './lib/sceneLandmarks'
import { getLinkedSceneVisuals, getTourBrickIds, resolveLinkedSceneLandmark } from './lib/linkedSceneVisuals'
import { dropBrickGroupAtPoint, findNearestOpenBrickGroupAround, getBrickGroupDragPointerOffset, offsetBrickGroupDragPoint, rotationRepositionSearchRadiusStuds, type HorizontalDropPoint, type StationaryPlanSpatialData } from './lib/brickGroupPlacement'
import { copyBrickGroupToClipboard, findClipboardInventoryViolation, instantiateBrickClipboard, type BrickClipboardPayload } from './lib/brickClipboard'
import {
  buildWorldEntityBatchPreview,
  copyWorldEntityToClipboard,
  cycleWorldEntityFaction,
  WORLD_ENTITY_BATCH_COUNTS,
  type WorldEntityBatchCount,
  type WorldEntityFactionOption,
} from './lib/worldEntityClipboard'
import { createEmptyBuildPlan, generateBuildPlan, robotTemplateTitle } from './lib/localGenerator'
import { buildLlmUserPrompt, generateLlmBuildPlan, llmSystemPrompt, requestLlmJsonContent, requestLlmTextStream, testLlmConnection } from './lib/llmGenerator'
import { clearLlmConnection, normalizeMaxRepairAttempts, saveLlmConnection } from './lib/llmConfig'
import { defaultFinishedAssets, getFinishedAssetCounts, hogwartsAssetId, isFinishedAssetPlanDeferred, needsFinishedAssetsRecovery, isDefaultFinishedAsset, mergeRecoveredFinishedAssets, loadAllDefaultFinishedAssets, loadFinishedAssets, loadFinishedAssetsFromIndexedDb, mergeWithDefaultAssets, resolveFinishedAssetPlan, saveFinishedAssets } from './lib/finishedAssets'
import { preparePlanGeometry } from './lib/planGeometry'
import { formatBuildManualMarkdown, getAssemblyGuide, type BuildManual } from './lib/manualSerializer'
import { getManualStepPage } from './lib/manualPagination'
import { createSingleBrickSteps, countBricks, createBrickCollisionIndex, createPlanSpatialState, duplicateBrick, findNearestOpenPoseAround, findSupportedOpenPose, getBlockingBuildPlanIssues, getBrickPlacementDiagnostics, getBrickRawOverlapScore, getCollidingBrickIds, hasBrickCollision, isBrickAboveGround, makeBrick, snapBrickToPlan, summarizeBuildPlanIssues, validateBuildPlan } from './lib/planUtils'
import { loadCatalogPreferences, type CatalogPackPreference } from './lib/catalogPreferences'
import { getBrickWorldFrame, normalizeHorizontalStud, normalizeYStud, roundToGrid, STUD_PITCH_WORLD, translateBrickPose } from './lib/brickUnits'
import { useI18n } from './lib/i18n'
import type { ObjImportResult } from './lib/objImport'
import { isWorldScenarioFile, parseImportedProject, type ImportText } from './lib/planFileIO'
import { isSceneProject } from './lib/sceneProject'
import { prepareReferenceImage } from './lib/referenceImage'
import { toggleBrickSelection } from './lib/brickSelection'
import { playBrickAssembleChord, playBrickPlaceSound, playBrickRemoveSound, playBrickRotateSound, playBrickUndoSound, playLanternToggleSound, playTempleBellSound, setSoundMuted } from './lib/soundEffects'
import { dissolveBrickStructure, getBrickStructure, getExactSelectionStructure, pruneBrickStructures, solidifyBrickSelection, updateBrickStructure } from './lib/brickStructures'
import { changeAllWorldEntityControllers, createEmptyWorldState, createWorldEntity, issueWorldEntityCommand, issueWorldPartyOrder, leaveWorldParty, setWorldPartyMemberStatus } from './lib/worldEntity'
import { getWorldGroundBounds, isWorldEntityGroundPointBlockedByBricks } from './lib/worldSimulation'
import { beginWorldDirectorPlayback, finishWorldDirectorPlayback, isWorldDirectorDialogueVisible, isWorldDirectorPlaybackSettledIgnoringSpeech, prepareWorldForDirectorPlayback, type WorldDirectorPlaybackSession } from './lib/worldDirectorPlayback'
import { createWorldDirectorSequenceRunner } from './lib/worldDirectorSequence'
import { getWorldDirectorReplayEntries, replaceWorldDirectorTurnEntry, restoreWorldDirectorCheckpoint } from './lib/worldDirectorReplay'
import { buildDirectorCompactionPrompt, buildDirectorMessages, createDirectorMemoryCheckpoint, createFallbackDirectorSummary, estimateDirectorMessagesTokens, getDirectorTurnsAfterMemory, parseDirectorCompactionSummary, planDirectorCompaction } from './lib/worldDirectorContext'
import { addWorldStory, createLocalTavernStory } from './lib/worldNarrative'
import { playTavernActivity, type TavernActivityKind } from './lib/worldTavernActivities'
import { applyTavernAiResponse, requestTavernAiActivity } from './lib/worldTavernAi'
import { buildTavernDirectorPrompt, createTavernDirectorStreamParser, tavernDirectorSystemPrompt, type TavernDirectorEntry, type TavernDirectorEvent, type TavernDirectorStreamPreview } from './lib/worldTavernDirector'
import { createWorldAiSnapshot } from './lib/worldAi'
import type { StabilityAnalysis } from './lib/stabilityAnalysis'
import { canBackgroundDrop, getEditorDrop, getEditorStability } from './lib/editorAnalysisClient'
import { ldrawImportLimits, parseLDrawPlan } from './lib/ldrawPlan'
import { getEffectiveInventory, loadInventoryOverrides, saveInventoryOverrides } from './lib/userInventory'
import { importAssetPlanIncrementally } from './lib/incrementalAssetImport'
import { addWorldScenario, startWorldScenario } from './lib/worldScenarioImport'
import { isWorldEntityDowned, isWorldScenarioHalted } from './lib/worldScenarioExtensions'
import { canPlayerControlWorldEntity, canPlayerIssueOrderToWorldEntity, resolveWorldSettings } from './lib/worldSettings'
import { createAutoRoofCutawayQuery } from './lib/brickArchitecture'
import { buildWorldScenarioAiPrompt, parseWorldScenarioAiResolution, worldScenarioAiSystemPrompt } from './lib/worldScenarioAi'
import { getStoryDockDialogue, graphHasDialogueToken, graphPendingAi } from './lib/worldScenarioGraph'
import { advanceWorldScenarioDialogue, advanceWorldScenarios, resolveWorldScenarioAi } from './lib/worldScenarioRuntime'
import { getWorldScenarioObjectives, scenarioTriggerActorIds } from './lib/worldScenarioObjectives'
import { stageWorldScenarioRehearsal } from './lib/worldScenarioPlaytest'
import { prepareNodeRehearsal, type NodeRehearsalPreparation } from './lib/nodeRehearsalPreparation'
import { NodeRehearsalDialog } from './components/NodeRehearsalDialog'
import { clearWorkspaceDraft, loadWorkspaceDraft } from './lib/workspaceDraft'
import type { WorkspaceSnapshot } from './lib/workspaceSession'
import {
  copySceneSnapshot, resetWorkspaceScene, restorePlayOpening,
  type PlayOpening, type SceneSnapshot,
} from './lib/workspaceSceneReset'
import type { SceneRenovationReport } from './lib/sceneRenovation'
import { createPlayRunStorage } from './lib/playRunStorage'
import { withoutPresentationCues } from './lib/workspaceSerialization'
import { applyVoxelPlacementSurface, isVoxelDoorStateClear, isVoxelPlantSupported, synchronizePlanVoxelBlockStates, synchronizeVoxelBlockStates, type VoxelPlacementSurface } from './lib/voxelBlockState'
import { createWorldHiddenTargetIndex } from './lib/worldVisibility'
import { createFeedbackUrl } from './lib/appDiagnostics'
import { clearStabilityHistory } from './lib/stabilityHistory'
import { isDebugModeEnabled } from './lib/debugMode'
import { loadImportDiagnostics, saveImportDiagnostic, type ImportDiagnostic } from './lib/importDiagnostics'
import type { BrickColor, BrickEmissiveLight, BrickStructure, BuildPlan, FinishedAsset, PlacedBrick } from './types/bricks'
import type { AssemblyIssue, AssemblyModuleProgress } from './lib/llmAssembly'
import type { AgenticStatus } from './lib/agenticBuild/loop'
import type { WorldDirectorTurn, WorldEntity, WorldEntityCommand, WorldEntityControllerKind, WorldState } from './types/world'
import { FirstPersonHudOverlay } from './components/FirstPersonHudOverlay'
import { useFirstPersonSession } from './hooks/useFirstPersonSession'
import { useWorldDestruction } from './hooks/useWorldDestruction'
import { useWorldSettings } from './hooks/useWorldSettings'
import { firstPersonHudStore } from './stores/firstPersonHudStore'
import { skillLoadout } from './lib/firstPersonSkills'
import './App.css'

const loadBrickScene = () => import('./components/BrickScene').then((module) => ({ default: module.BrickScene }))
const BrickScene = lazy(loadBrickScene)
const ObjImportModal = lazy(() => import('./components/ObjImportModal').then((module) => ({ default: module.ObjImportModal })))
const StabilityLab = lazy(() => import('./components/StabilityLab').then((module) => ({ default: module.StabilityLab })))
const ImportDiagnosticsModal = lazy(() => import('./components/ImportDiagnosticsModal').then((module) => ({ default: module.ImportDiagnosticsModal })))
const ConfigModal = lazy(() => import('./components/ConfigModal').then((module) => ({ default: module.ConfigModal })))
const WorldEntityEditorPanel = lazy(() => import('./components/WorldEntityEditorPanel').then((module) => ({ default: module.WorldEntityEditorPanel })))
const WorldTavern = lazy(() => import('./components/WorldTavern').then((module) => ({ default: module.WorldTavern })))
const WorldStoryDock = lazy(() => import('./components/WorldStoryDock').then((module) => ({ default: module.WorldStoryDock })))
const PromptPreviewModal = lazy(() => import('./components/PromptPreviewModal').then((module) => ({ default: module.PromptPreviewModal })))
const AssetLibraryModal = lazy(() => import('./components/AssetLibraryModal').then((module) => ({ default: module.AssetLibraryModal })))
const BuildManualModal = lazy(() => import('./components/BuildManualModal').then((module) => ({ default: module.BuildManualModal })))
const GuideModal = lazy(() => import('./components/GuideModal').then((module) => ({ default: module.GuideModal })))

const defaultFinishedAssetI18nKeys = new Map(
  defaultFinishedAssets
    .filter((asset) => asset.i18nKey)
    .map((asset) => [asset.id, asset.i18nKey!]),
)
const isInventoryLimited = (inventory: number) => Number.isFinite(inventory)
type LlmEngineStatus = 'incomplete' | 'untested' | 'testing' | 'connected' | 'failed'
type PlacementSession = {
  kind: 'new' | 'move'
  anchorBrickId: string
  sourceBricks: PlacedBrick[]
  previewBricks: PlacedBrick[]
  isPaste?: boolean
  dragPointerOffset?: HorizontalDropPoint
  backgroundDropPoint?: HorizontalDropPoint
}
type WorldEntityPlacementSession = {
  template: WorldEntity
  entities: WorldEntity[]
  center: { x: number; z: number }
  count: WorldEntityBatchCount
  continuous: boolean
}
type ClipboardNotice =
  | { kind: 'bricks'; count: number }
  | { kind: 'entity'; factionId: string; name: string }
type NodeRehearsalRequest = {
  baseline: WorldState
  plan: BuildPlan
  scenarioId: string
  stageId: string
  label: string
  choices: Record<string, string>
  result: NodeRehearsalPreparation
}
type ScenarioPlaytestSession = {
  world: WorldState
  plan: BuildPlan
  scenarioTitle: string
  stageTitle: string
  linked?: boolean
  openingShot?: BattleFocusShot
}
const tavernDirectorPlaybackTimeoutMs = 15_000
const tavernScenarioDialogueTimeoutMs = 60_000
// The robot's eyes and grille are on its negative-Z side.
const robotFrontCameraAzimuthDegrees = 198
const ignoreSceneInteraction = () => {}

const localizeFinishedAsset = (
  asset: FinishedAsset,
  t: ReturnType<typeof useI18n>['t'],
): LocalizedFinishedAsset => {
  const i18nKey = asset.i18nKey ?? defaultFinishedAssetI18nKeys.get(asset.id)
  const title = i18nKey ? t(`${i18nKey}.title`) : asset.title
  const prompt = i18nKey ? t(`${i18nKey}.prompt`) : asset.plan.prompt
  const counts = getFinishedAssetCounts(asset)
  return {
    source: asset,
    displayTitle: title,
    displayCategory: i18nKey ? t(`${i18nKey}.category`) : asset.category,
    displayDescription: i18nKey ? t(`${i18nKey}.description`) : asset.description,
    displayPrompt: prompt,
    displayPlan: {
      ...asset.plan,
      title,
      prompt,
    },
    partCount: counts.bricks,
    stepCount: counts.steps,
  }
}

/** The asset's full display plan, fetching a deferred replica on first use. */
const getAssetDisplayPlan = async (asset: LocalizedFinishedAsset): Promise<BuildPlan> => {
  if (!isFinishedAssetPlanDeferred(asset.source)) return asset.displayPlan
  const resolved = await resolveFinishedAssetPlan(asset.source)
  return { ...resolved.plan, title: asset.displayTitle, prompt: asset.displayPrompt }
}

const getLlmEngineStatusTone = (status: LlmEngineStatus) => {
  if (status === 'connected') return 'success'
  if (status === 'failed') return 'error'
  if (status === 'testing') return 'pending'
  if (status === 'untested') return 'warning'
  return 'neutral'
}

const addBrickToManualStep = (
  plan: BuildPlan,
  brickId: string,
  manualStepTitle: string,
  manualStepDescription: string,
): BuildPlan => {
  const manualStep = plan.steps.find((step) => step.title === manualStepTitle)
  if (manualStep) {
    return {
      ...plan,
      steps: plan.steps.map((step) =>
        step.id === manualStep.id
          ? { ...step, brickIds: [...step.brickIds, brickId] }
          : step,
      ),
    }
  }

  return {
    ...plan,
    steps: [
      ...plan.steps,
      {
        id: `step-manual-${Date.now().toString(36)}`,
        title: manualStepTitle,
        description: manualStepDescription,
        brickIds: [brickId],
      },
    ],
  }
}

const isTypingElement = (target: EventTarget | null) => {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}

function App() {
  useModalFocus()
  const { locale, t } = useI18n()
  const workspaceDraft = useMemo(() => loadWorkspaceDraft(), [])
  const defaultPrompt = t('prompt.default')
  const fallbackPrompt = t('prompt.fallback')
  const manualStepTitle = t('manual.manualStepTitle')
  const manualStepDescription = t('manual.manualStepDescription')
  const importText = useMemo<ImportText>(() => ({
    importedPlanTitle: t('manual.importedPlanTitle'),
    importedStepTitle: (stepNumber) => t('manual.importedStepTitle', { step: stepNumber }),
  }), [t])
  const [launchParams] = useState(() => new URLSearchParams(window.location.search))
  const linkedScenario = useMemo(() => createDefaultWorldScenario(locale, launchParams.get('scenario')), [launchParams, locale])
  const linkedAssetId = linkedScenario ? null : launchParams.get('asset')
  const [linkStage, setLinkStage] = useState<'opening' | 'refining' | 'ready'>(linkedScenario || linkedAssetId ? 'opening' : 'ready')
  const openingLink = linkStage === 'opening'
  useEffect(() => {
    // Fetch the renderer in parallel with storage. Do not mount it on the
    // robot or the previous project's parts while the playtest is opening.
    if (openingLink) void loadBrickScene().catch(() => { /* React.lazy handles a failed import. */ })
  }, [openingLink])
  const useRobotPreset = launchParams.get('preset') === 'robot'
  const shouldLoadDefaultHogwarts = !workspaceDraft && !useRobotPreset && !linkedScenario && !linkedAssetId
  const [initialPlan] = useState(() => synchronizePlanVoxelBlockStates(
    workspaceDraft?.plan
      ?? (useRobotPreset || linkedScenario || linkedAssetId
        ? generateBuildPlan({ prompt: defaultPrompt })
        : createEmptyBuildPlan({ title: locale === 'zh-CN' ? 'LEGO 71043 霍格沃茨城堡' : 'LEGO 71043 Hogwarts Castle' })),
  ))
  const resolveDefaultHogwartsSnapshot = useCallback(async () => {
    const hogwartsAsset = defaultFinishedAssets.find((asset) => asset.id === hogwartsAssetId)
    if (!hogwartsAsset) {
      const fallbackPlan = synchronizePlanVoxelBlockStates(generateBuildPlan({ prompt: defaultPrompt }))
      return { plan: fallbackPlan, prompt: defaultPrompt, world: createEmptyWorldState(fallbackPlan.id) }
    }
    const resolved = await resolveFinishedAssetPlan(hogwartsAsset)
    const hogwartsPlan = synchronizePlanVoxelBlockStates({
      ...resolved.plan,
      title: locale === 'zh-CN' ? 'LEGO 71043 霍格沃茨城堡' : 'LEGO 71043 Hogwarts Castle',
    })
    return {
      plan: hogwartsPlan,
      prompt: hogwartsPlan.prompt || defaultPrompt,
      world: createEmptyWorldState(hogwartsPlan.id),
    }
  }, [defaultPrompt, locale])
  const { plan, world, prompt, planRef, worldRef, promptRef, setPlan, setWorld, editWorld, setPrompt, session: workspaceSession } = useWorkspace({
    plan: initialPlan,
    world: workspaceDraft?.world ?? createEmptyWorldState(initialPlan.id),
    prompt: workspaceDraft?.prompt ?? defaultPrompt,
  })
  const [imagePreview, setImagePreview] = useState<string>()
  const [imageName, setImageName] = useState<string>()
  const [nodeRehearsalLabel, setNodeRehearsalLabel] = useState('')
  const [nodeRehearsalRequest, setNodeRehearsalRequest] = useState<NodeRehearsalRequest>()
  const nodeRehearsal = useRef<{ restore: () => void }>()
  const [scenarioPlaytest, setScenarioPlaytest] = useState<ScenarioPlaytestSession>()
  const stationarySpatialStateCacheRef = useRef<StationaryPlanSpatialData>()
  const placementPointerKeyRef = useRef('')
  const connectedSelectionRequest = useRef(0)
  const actorViewportVisibility = useRef<ActorViewportVisibility | undefined>(undefined)
  const [selectedId, setSelectedId] = useState('')
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([])
  const [selectedWorldEntityId, setSelectedWorldEntityId] = useState('')
  const [placementSession, setPlacementSession, placementSessionRef] = useIntentState<PlacementSession | undefined>(undefined)
  const [worldEntityPlacement, setWorldEntityPlacement] = useState<WorldEntityPlacementSession>()
  const [npcPlacementFaction, setNpcPlacementFaction] = useState<WorldEntityFactionOption>('blue')
  const [npcPlacementBatchCount, setNpcPlacementBatchCount] = useState<WorldEntityBatchCount>(1)
  const brickClipboardRef = useRef<BrickClipboardPayload | undefined>(undefined)
  const worldEntityClipboardRef = useRef<WorldEntity | undefined>(undefined)
  const lastClipboardKindRef = useRef<'bricks' | 'entity' | undefined>(undefined)
  const [clipboardNotice, setClipboardNotice] = useState<ClipboardNotice>()
  const clipboardNoticeTimerRef = useRef<number | undefined>(undefined)
  const { llmConfig, llmConfigComplete, isLlmConnectionVerified, setIsLlmConnectionVerified,
    isTestingLlmConfig, setIsTestingLlmConfig, llmConfigFeedback, setLlmConfigFeedback,
    updateLlmConfig, handleTestLlmConfig, cancelConfigTest } = useLlmConnection(workspaceSession)
  const [inventoryOverrides, setInventoryOverrides] = useState(() => loadInventoryOverrides())
  const [catalogPack, setCatalogPack] = useState<CatalogPackPreference>(() => loadCatalogPreferences().pack)
  const [isGenerating, setIsGenerating] = useState(false)
  const [generationPhase, setGenerationPhase] = useState<'planning' | 'thinking' | 'building' | 'validating'>('planning')
  const [generationModule, setGenerationModule] = useState<AssemblyModuleProgress>()
  const [agentStatus, setAgentStatus] = useState<AgenticStatus>()
  const [generationPreview, setGenerationPreview] = useState<BuildPlan & { frameBricks: PlacedBrick[] }>()
  const generationAbortRef = useRef<AbortController | undefined>(undefined)
  const [exportingManualHtml, setExportingManualHtml] = useState(false)
  const [generationError, setGenerationError] = useState<string>()
  const [generationFeedbackTone, setGenerationFeedbackTone] = useState<'error' | 'warning'>('error')
  const [generationManualOffer, setGenerationManualOffer] = useState(false)
  const [generationSummary, setGenerationSummary] = useState<string>()
  const [importReport, setImportReport] = useState<{ title: string; details: string[] }>()
  const [isConfigOpen, setIsConfigOpen] = useState(false)
  const [isGuideOpen, setIsGuideOpen] = useState(false)
  const [blockedCollisionIds, setBlockedCollisionIds] = useState<string[]>([])
  const blockedCollisionTimerRef = useRef<number | undefined>(undefined)
  const flashBlockedCollisions = useCallback((ids: string[]) => {
    if (ids.length === 0) return
    setBlockedCollisionIds(ids)
    if (blockedCollisionTimerRef.current !== undefined) window.clearTimeout(blockedCollisionTimerRef.current)
    blockedCollisionTimerRef.current = window.setTimeout(() => {
      setBlockedCollisionIds([])
      blockedCollisionTimerRef.current = undefined
    }, 900)
  }, [])
  useEffect(() => () => {
    if (blockedCollisionTimerRef.current !== undefined) window.clearTimeout(blockedCollisionTimerRef.current)
  }, [])
  const [isPromptPreviewOpen, setIsPromptPreviewOpen] = useState(false)
  const [isAssetLibraryOpen, setIsAssetLibraryOpen] = useState(false)
  const linkedPreview = openingLink || Boolean(scenarioPlaytest?.linked)
  // Keep synchronous thumbnail readbacks out of disposable linked playtests.
  // The original editor restores its real glyphs when the preview exits.
  const previewIsRefining = linkedPreview && linkStage !== 'ready'
  const deferAssetLibrary = linkedPreview && !isAssetLibraryOpen
  const [isLoadingAsset, setIsLoadingAsset, isLoadingAssetRef] = useIntentState(false)
  const [isObjImportOpen, setIsObjImportOpen] = useState(false)
  const debugMode = isDebugModeEnabled(window.location.search)
  const frameMeter = useMemo(() => debugMode ? createSceneFrameMeter() : undefined, [debugMode])
  const [isImportDiagnosticsOpen, setIsImportDiagnosticsOpen] = useState(false)
  const [importDiagnostics, setImportDiagnostics] = useState<ImportDiagnostic[]>(loadImportDiagnostics)
  const [droppedObjFile, setDroppedObjFile] = useState<File>()
  const [isFileDragActive, setIsFileDragActive] = useState(false)
  const fileDragDepthRef = useRef(0)
  const [isStabilityLabOpen, setIsStabilityLabOpen] = useState(false)
  const { worldSettings, updateWorldSettings, gravityCollapseEnabled } = useWorldSettings(world, editWorld)
  const [workspaceMode, setWorkspaceMode] = useState<'edit' | 'play'>('edit')
  const playModeSnapshotRef = useRef<PlayOpening | undefined>(undefined)
  const [playRunStorage] = useState(createPlayRunStorage)
  const playSaveFailed = useSyncExternalStore(playRunStorage.subscribe, playRunStorage.getFailed)
  const ownsEditorPlayCheckpoint = useRef(false)
  const [renovationOffer, setRenovationOffer] = useState<{ routeId: string; token: WorkspaceSnapshot; projectId: string }>()
  const renovationOfferRef = useRef<typeof renovationOffer>()
  const [renovationIsPreparing, setRenovationIsPreparing] = useState(false)
  const renovationPreparing = useRef(false)
  const [renovationStartError, setRenovationStartError] = useState<string>()
  const [renovationGuide, setRenovationGuide] = useState<RenovationPlaytestRoute>()
  const renovationRun = useRef<{ routeId: string; actorId: string }>()
  const renovationPendingControl = useRef<string>()
  const [renovationControlAttempt, setRenovationControlAttempt] = useState(0)
  const dismissRenovationOffer = () => {
    renovationOfferRef.current = undefined
    setRenovationOffer(undefined)
    setRenovationStartError(undefined)
  }

  const isPlayMode = workspaceMode === 'play'
  const isImmersivePlayLocked = isPlayMode
  // In a sandbox the first player unit is not necessarily a story protagonist.
  const [storyFollowPreference, setStoryFollowEnabled] = useState<boolean>()
  const storyFollowEnabled = storyFollowPreference ?? world.scenarios.some(s => s.enabled !== false)
  const storyLead = useRef<{ planId: string; actorId?: string }>()
  const [tavernCharacterId, setTavernCharacterId] = useState<string>()
  const openTavern = (entityId?: string) => {
    // The dialog lives outside the fullscreen viewer, so the browser would hide it.
    if (document.fullscreenElement && document.fullscreenElement === viewerRef.current) {
      toggleViewerFullscreen()
    }
    setTavernCharacterId(entityId)
    setIsTavernOpen(true)
  }
  const [isTavernOpen, setIsTavernOpen] = useState(false)
  const [isWorldStoryDockOpen, setIsWorldStoryDockOpen] = useState(false)
  const [storyDockOpenRequest, setStoryDockOpenRequest] = useState(0)
  const [battleFocus, setBattleFocus] = useState<BattleFocusFrame & { planId: string }>()
  const [scenarioCameraFocus, setScenarioCameraFocus] = useState<{ requestId: string; planId: string; shot: BattleFocusShot; entityId?: string; manual?: boolean; narrative?: boolean }>()
  const lastCameraFocusRequestIdRef = useRef('')
  const [hasBattleFocus, setHasBattleFocus] = useState(false)
  const [cinematicTour, setCinematicTour] = useState<{
    sceneKey: string
    index: number
    stops: CinematicTourStop[]
    prevTimeOfDay: SceneTimeOfDay
    prevLighting: SceneLightingLevel
  } | null>(null)
  const stopBattleFocus = useCallback(() => setBattleFocus(undefined), [])
  const stopCameraFocus = useCallback(() => {
    setBattleFocus(undefined)
    setScenarioCameraFocus(undefined)
    setCinematicTour(null)
  }, [])
  const finishManualStoryCameraShot = useCallback((shot: BattleFocusShot) => {
    setScenarioCameraFocus((current) => current?.manual && current.shot === shot ? undefined : current)
  }, [])
  const [isWorldRosterOpen, setIsWorldRosterOpen] = useState(false)
  const [isTavernAiThinking, setIsTavernAiThinking] = useState(false)
  const [isTavernDirectorThinking, setIsTavernDirectorThinking] = useState(false)
  const [isContinuousAiDirectorEnabled, setIsContinuousAiDirectorEnabled] = useState(false)
  const tavernAiAbortRef = useRef<AbortController>()
  const tavernDirectorAbortRef = useRef<AbortController>()
  const worldScenarioAiAbortRef = useRef<AbortController>()
  const worldScenarioAiRequestKeyRef = useRef('')
  const tavernDirectorPlaybackRef = useRef<{
    controller: AbortController
    session: WorldDirectorPlaybackSession
    simulationStarted: boolean
  }>()
  const manualRequest = useRef(0)
  const [isManualPreparing, setIsManualPreparing] = useState(false)
  const exportPending = useRef(false)
  const [isExportingPlan, setIsExportingPlan] = useState(false)
  const [isManualOpen, setIsManualOpen] = useState(false)
  const [manualStepCheck, setManualStepCheck] = useState<{ bricks: PlacedBrick[]; issues: Awaited<ReturnType<typeof getEditorValidation>> }>()
  const [preparedManual, setPreparedManual] = useState<{ plan: BuildPlan; locale: typeof locale; manual: BuildManual }>()
  const [manualPlan, setManualPlan] = useState<BuildPlan>()
  const [manualStepIndex, setManualStepIndex] = useState(0)
  const [isManualPlaying, setIsManualPlaying] = useState(false)
  const [isManualExploded, setIsManualExploded] = useState(false)
  const [manualPlaybackIntervalMs, setManualPlaybackIntervalMs] = useState(1200)
  const [manualCopyStatus, setManualCopyStatus] = useState<'idle' | 'copied' | 'failed'>('idle')
  const [promptCopyStatus, setPromptCopyStatus] = useState<'idle' | 'copied' | 'failed'>('idle')
  const [promptPreview, setPromptPreview] = useState({ original: '', system: '', user: '' })
  const [finishedAssets, setFinishedAssets] = useState<FinishedAsset[]>(() => loadFinishedAssets())
  const workspaceStorage = useWorkspacePersistence(
    workspaceSession,
    shouldLoadDefaultHogwarts ? resolveDefaultHogwartsSnapshot : undefined,
  )
  const isLoadingDefaultHogwarts = shouldLoadDefaultHogwarts && !workspaceStorage.hydrated && plan.bricks.length === 0
  // The known bundled castle can show its lightweight frame while detail
  // streams. Other editor plans retain their existing staged replacement.
  const progressiveScenePreview = scenarioPlaytest?.linked || (!generationPreview && plan.id === 'lego-71043-hogwarts-castle')
  const activeProjectId = workspaceStorage.current?.id
  const playRunScope = nodeRehearsalLabel ? undefined : scenarioPlaytest?.linked && linkedScenario
    ? `linked:${linkedScenario.id}`
    : !linkedPreview && !scenarioPlaytest && activeProjectId ? `project:${activeProjectId}` : undefined
  useEffect(() => {
    if (!workspaceStorage.hydrated || !playRunScope) return
    let canceled = false
    const epoch = workspaceSession.getEpoch()
    const editRevision = workspaceSession.getEditRevision()
    void playRunStorage.read(playRunScope).then(run => {
      if (!run || canceled || playModeSnapshotRef.current || workspaceSession.getEpoch() !== epoch
        || workspaceSession.getEditRevision() !== editRevision
        || (!scenarioPlaytest?.linked && workspaceSession.getSnapshot().plan.id !== run.base.plan.id)) return
      const history = workspaceSession.getHistory()
      playModeSnapshotRef.current = { ...run.base, history }
      if (!scenarioPlaytest?.linked) {
        ownsEditorPlayCheckpoint.current = true
        workspaceSession.beginPlaytest(run.live.world)
      }
      workspaceSession.restoreEditingSnapshot(run.live, workspaceSession.getHistory())
      playRunStorage.begin(playRunScope, run.id)
      renovationRun.current = run.renovation
      const renovation = run.renovation
      if (renovation) void import('./lib/renovationPlaytest').then(({ getRenovationPlaytestRoute }) => {
        if (canceled || renovationRun.current !== renovation) return
        const route = getRenovationPlaytestRoute(renovation.routeId)
        if (!route || route.assetId !== run.live.world.scenarioAssetId || route.actorId !== renovation.actorId) return
        renovationPendingControl.current = route.actorId
        setRenovationGuide(route)
      }).catch(() => { /* Core playback does not depend on the route guide. */ })
      setWorkspaceMode('play')
      if (!renovation && resolveWorldSettings(run.live.world).autoOpenStoryDock) setIsWorldStoryDockOpen(true)
    })
    return () => { canceled = true }
  }, [playRunScope, playRunStorage, scenarioPlaytest?.linked, workspaceSession, workspaceStorage.hydrated])
  useEffect(() => {
    if (!isPlayMode || !playRunScope) return
    const persist = () => {
      const base = playModeSnapshotRef.current
      if (base && !nodeRehearsal.current) {
        const { plan, world, prompt } = base
        playRunStorage.save({ plan, world, prompt }, workspaceSession.getSnapshot(), renovationRun.current)
      }
    }
    return subscribePlayRunAutosave(workspaceSession, persist)
  }, [isPlayMode, playRunScope, playRunStorage, workspaceSession])
  useAiTaskContext(workspaceSession, activeProjectId ?? 'loading', llmConfig)

  const [isAssetStorageHydrated, setIsAssetStorageHydrated] = useState(() => !needsFinishedAssetsRecovery())
  const [assetRecoveryAttempt, setAssetRecoveryAttempt] = useState(0)
  const [assetRecoveryFailed, setAssetRecoveryFailed] = useState(false)
  const storageWarningShownRef = useRef(false)
  const [assetTitle, setAssetTitle] = useState('')
  const [assetCategory, setAssetCategory] = useState(() => t('asset.customCategory'))
  const [assetDescription, setAssetDescription] = useState('')
  const [assetQuery, setAssetQuery] = useState('')
  const [assetCategoryFilter, setAssetCategoryFilter] = useState('all')
  const [assetLibraryKind, setAssetLibraryKind] = useState<AssetLibraryKind>('current')
  const [scenarioQuery, setScenarioQuery] = useState('')
  const viewerRef = useRef<HTMLDivElement>(null)
  const [viewerFullscreen, setViewerFullscreen] = useState(false)
  useEffect(() => {
    const onChange = () => {
      const fullscreen = document.fullscreenElement === viewerRef.current
      setViewerFullscreen(fullscreen)
      if (!fullscreen) setBattleFocus(undefined)
    }
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])
  const toggleViewerFullscreen = () => {
    const viewer = viewerRef.current
    if (!viewer) return
    const request = document.fullscreenElement === viewer ? document.exitFullscreen() : viewer.requestFullscreen()
    void request.catch(() => {})
  }
  const linkedVisuals = getLinkedSceneVisuals(launchParams, Boolean(linkedScenario))
  const [deferPreviewDetail, setDeferPreviewDetail] = useState(() => Boolean(linkedVisuals?.deferDetailed))
  const [previewLandmark, setPreviewLandmark] = useState(() => linkedVisuals && 'landmark' in linkedVisuals ? linkedVisuals.landmark : undefined)
  const [sceneViewMode, setSceneViewMode] = useState<BrickSceneViewMode>(() => linkedVisuals?.view ?? 'border')
  const [sceneLightingLevel, setSceneLightingLevel] = useState<SceneLightingLevel>(() => linkedVisuals?.lighting ?? readSceneLightingPreference())
  const changeSceneLightingPreference = useCallback((level: SceneLightingLevel) => {
    setSceneLightingLevel(level)
    writeSceneLightingPreference(level)
  }, [])
  const [sceneTimeOfDay, setSceneTimeOfDay] = useState<SceneTimeOfDay>(() => readSceneTimeOfDayPreference())
  const [sceneWeather, setSceneWeather] = useState<SceneWeatherMode>('clear')
  const changeSceneTimeOfDayPreference = useCallback((value: SceneTimeOfDay) => {
    setSceneTimeOfDay(value)
    writeSceneTimeOfDayPreference(value)
  }, [])
  const [sceneGroundMode, setSceneGroundMode] = useState<SceneGroundMode>('grid')
  const diagnosticView = sceneViewMode === 'voxel' || sceneViewMode === 'xray'
  const [showHiddenScenarioObjects, setShowHiddenScenarioObjects] = useState(false)
  const [assetImportFrameVersion, setAssetImportFrameVersion] = useState(0)
  const [isAutoSnapEnabled, setIsAutoSnapEnabled] = useState(false)
  const [paintToolMode, setPaintToolMode] = useState<'off' | 'brush' | 'eyedropper'>('off')
  const [paintColor, setPaintColor] = useState<BrickColor>('red')
  const [paintSameColorGroup, setPaintSameColorGroup] = useState(false)
  useEffect(() => {
    if (paintToolMode === 'off') return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPaintToolMode('off')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [paintToolMode])
  const [firstPersonPreviewSurface, setFirstPersonPreviewSurface] = useState<VoxelPlacementSurface | undefined>()
  const [firstPersonBrickRotation, setFirstPersonBrickRotation] = useState<0 | 1 | 2 | 3>(0)
  const worldResetSnapshotRef = useRef<SceneSnapshot | null>(null)
  const clearFirstPersonSelections = useCallback(() => {
    setBattleFocus(undefined)
    setScenarioCameraFocus(undefined)
    setSelectedWorldEntityId('')
    setSelectedId('')
    setSelectedGroupIds([])
  }, [setSelectedGroupIds, setSelectedId])
  const {
    setControlledWorldEntityId,
    controlledWorldEntity,
    activeControlledWorldEntityId,
    firstPersonMode,
    setFirstPersonMode,
    thirdPersonHotbarIndex,
    setThirdPersonHotbarIndex,
    thirdPersonHotbar,
    isThirdPersonPointerLocked,
    setIsThirdPersonPointerLocked,
    sfxMuted,
    setSfxMuted,
    firstPersonWatching,
    enterFirstPersonWatch,
    enterThirdPersonControl,
    switchThirdPersonControlTarget,
    exitThirdPersonControl,
    handleAssignHotbarSlot,
    handleThirdPersonCombatHit,
  } = useFirstPersonSession({
    world,
    worldRef,
    setWorld,
    planId: plan.id,
    planRef,
    locale,
    onClearSelections: clearFirstPersonSelections,
  })
  useEffect(() => {
    const actorId = renovationPendingControl.current
    if (!isPlayMode || !actorId) return
    renovationPendingControl.current = undefined
    enterThirdPersonControl(actorId)
  }, [enterThirdPersonControl, isPlayMode, renovationControlAttempt, renovationGuide])
  const {
    destroyBricks: handleThirdPersonDestroyBricks,
    repairLastDestroyedBatch: handleThirdPersonRepair,
    clearDestructionHistory,
    hitWeakBrick,
    handleUnsupportedBricksDetected,
  } = useWorldDestruction({
    planRef,
    setPlan,
    applyBattleDamage: workspaceSession.applyBattleDamage,
    world,
    gravityCollapseEnabled,
    isPlacing: Boolean(placementSession),
  })
  const handleThirdPersonSceneCombatHit = useCallback((hit: Parameters<typeof handleThirdPersonCombatHit>[0]) => {
    if (hit.brickId) hitWeakBrick(hit.brickId, hit.impact, hit.damage, worldEntityDefinitionById.get(hit.roleId)?.combat.projectileKind)
    handleThirdPersonCombatHit(hit)
  }, [handleThirdPersonCombatHit, hitWeakBrick])

  // Capture initial world+bricks snapshot per plan so the Reset button restores custom scenes too
  useEffect(() => {
    if (world.entities.length === 0) return
    if (worldResetSnapshotRef.current?.plan.id !== plan.id) {
      worldResetSnapshotRef.current = copySceneSnapshot({ plan, world })
    }
  }, [plan, world])

  const resetWorldScene = useCallback(() => {
    setBattleFocus(undefined)
    setScenarioCameraFocus(undefined)
    setControlledWorldEntityId('')
    firstPersonHudStore.reset()
    clearDestructionHistory()

    const reset = resetWorkspaceScene(workspaceSession, {
      locale,
      opening: workspaceMode === 'play' ? playModeSnapshotRef.current : undefined,
      baseline: worldResetSnapshotRef.current,
    })
    if (reset.kind === 'built-in') worldResetSnapshotRef.current = reset.baseline
    if (reset.kind === 'play' && renovationRun.current) {
      renovationPendingControl.current = renovationRun.current.actorId
      setRenovationControlAttempt(attempt => attempt + 1)
    }
  }, [clearDestructionHistory, locale, setControlledWorldEntityId, workspaceMode, workspaceSession])

  useEffect(() => {
    if (world.hiddenTargets.length === 0) setShowHiddenScenarioObjects(false)
  }, [world.hiddenTargets.length])
  const [sceneAnalysis, setSceneAnalysis] = useState<{ bricks: PlacedBrick[]; analysis: StabilityAnalysis }>()
  useEffect(() => {
    if (sceneViewMode !== 'xray') return
    let canceled = false
    getEditorStability(plan.bricks).then(analysis => {
      if (!canceled) setSceneAnalysis({ bricks: plan.bricks, analysis })
    }).catch(() => { /* Keep the scene usable; validation reports analysis failures. */ })
    return () => { canceled = true }
  }, [plan.bricks, sceneViewMode])
  const sceneStabilityAnalysis = sceneViewMode === 'xray' && sceneAnalysis?.bricks === plan.bricks
    ? sceneAnalysis.analysis
    : undefined
  const defaultAssetCategoryLabels = useMemo(() => new Set(['自定义', 'Custom']), [])
  const llmEngineStatus: LlmEngineStatus = !llmConfigComplete
    ? 'incomplete'
    : isTestingLlmConfig
      ? 'testing'
      : isLlmConnectionVerified
        ? 'connected'
        : llmConfigFeedback?.tone === 'error'
          ? 'failed'
          : 'untested'
  const llmEngineStatusLabel = t(`config.status.${llmEngineStatus}`)
  const llmEngineStatusTone = getLlmEngineStatusTone(llmEngineStatus)

  useEffect(() => {
    const unsubscribe = workspaceSession.onInvalidate(() => {
      generationAbortRef.current?.abort()
      generationAbortRef.current = undefined
      tavernAiAbortRef.current?.abort()
      tavernAiAbortRef.current = undefined
      tavernDirectorAbortRef.current?.abort()
      tavernDirectorAbortRef.current = undefined
      tavernDirectorPlaybackRef.current?.controller.abort()
      tavernDirectorPlaybackRef.current = undefined
      worldScenarioAiAbortRef.current?.abort()
      worldScenarioAiAbortRef.current = undefined
      worldScenarioAiRequestKeyRef.current = ''
      cancelConfigTest()
      setIsGenerating(false)
      setGenerationPreview(undefined)
      setIsTavernAiThinking(false)
      setIsTavernDirectorThinking(false)
      setIsTestingLlmConfig(false)
      setIsContinuousAiDirectorEnabled(false)
    })
    return () => { workspaceSession.invalidate(); unsubscribe() }
  }, [cancelConfigTest, setIsTestingLlmConfig, workspaceSession])

  const closeManual = useCallback(() => {
    manualRequest.current++
    setIsManualPreparing(false)
    setPreparedManual(undefined)
    setIsManualOpen(false)
    setManualPlan(undefined)
    setManualCopyStatus('idle')
    setIsManualPlaying(false)
  }, [])

  const clearGenerationFeedback = useCallback(() => {
    setGenerationError(undefined)
    setGenerationFeedbackTone('error')
    setGenerationManualOffer(false)
    setGenerationSummary(undefined)
  }, [])

  const setGenerationFailure = useCallback((message: string) => {
    setGenerationFeedbackTone('error')
    setGenerationError(message)
  }, [])

  const setGenerationWarning = useCallback((message: string) => {
    setGenerationFeedbackTone('warning')
    setGenerationError(message)
  }, [])

  useEffect(() => {
    if (!generationError || generationFeedbackTone === 'error') return

    const timeoutId = window.setTimeout(() => {
      setGenerationError(undefined)
      setGenerationFeedbackTone('error')
    }, 4200)

    return () => window.clearTimeout(timeoutId)
  }, [generationError, generationFeedbackTone])

  const applyStructuralReinforcement = useCallback((addedBricks: PlacedBrick[]) => {
    setPlan((current) => {
      const existingIds = new Set(current.bricks.map((brick) => brick.id))
      const accepted = addedBricks.filter((brick) => !existingIds.has(brick.id))
      if (accepted.length === 0) return current
      return {
        ...current,
        bricks: [...current.bricks, ...accepted],
        steps: [...current.steps, {
          id: `reinforcement-step-${Date.now().toString(36)}`,
          title: locale === 'zh-CN' ? '结构加固' : 'Structural reinforcement',
          description: locale === 'zh-CN' ? '根据稳定性实验室验证结果添加支撑。' : 'Add supports validated by Stability Lab.',
          brickIds: accepted.map((brick) => brick.id),
        }],
      }
    })
  }, [locale, setPlan])

  const clearWorkspaceSelection = useCallback(() => {
    connectedSelectionRequest.current += 1
    placementPointerKeyRef.current = ''
    setPlacementSession(undefined)
    setWorldEntityPlacement(undefined)
    setSelectedId('')
    setSelectedGroupIds([])
    setSelectedWorldEntityId('')
  }, [setPlacementSession])
  useEffect(() => { setScenarioPlaytest(undefined); clearWorkspaceSelection(); closeManual() }, [workspaceStorage.current?.id, clearWorkspaceSelection, closeManual])
  const undoPlan = useCallback(() => {
    if (workspaceSession.undo()) {
      clearWorkspaceSelection()
      playBrickUndoSound('undo')
    }
  }, [workspaceSession, clearWorkspaceSelection])
  const redoPlan = useCallback(() => {
    if (workspaceSession.redo()) {
      clearWorkspaceSelection()
      playBrickUndoSound('redo')
    }
  }, [workspaceSession, clearWorkspaceSelection])
  const canUndo = workspaceSession.getHistory().past.length > 0
  const canRedo = workspaceSession.getHistory().future.length > 0

  const selectBrick = useCallback((id: string, options?: { toggle?: boolean; altKey?: boolean }) => {
    setScenarioCameraFocus(current => current?.narrative ? undefined : current)
    connectedSelectionRequest.current += 1
    setSelectedWorldEntityId('')
    if (isPlayMode) {
      const structure = id ? getBrickStructure(planRef.current, id) : undefined
      if (structure) {
        setSelectedId(id)
        setSelectedGroupIds(structure.brickIds.length > 1 ? structure.brickIds : [])
      } else {
        setSelectedId('')
        setSelectedGroupIds([])
      }
      return
    }
    if (paintToolMode !== 'off') {
      if (!id) return
      const clicked = planRef.current.bricks.find((brick) => brick.id === id)
      if (!clicked) return
      if (paintToolMode === 'eyedropper' || options?.altKey) {
        setPaintColor(clicked.color)
        setPaintToolMode('brush')
        playBrickRotateSound()
        return
      }
      const base = planRef.current
      const result = paintBricks(base, clicked, paintColor, paintSameColorGroup)
      if (!result.count) return
      setPlan(current => current === base ? result.plan : paintBricks(current, clicked, paintColor, paintSameColorGroup).plan)
      playBrickPlaceSound(Math.min(24, Math.max(2, result.count)))
      return
    }
    if (!options?.toggle || !id) {
      const structure = id ? getBrickStructure(planRef.current, id) : undefined
      setSelectedId(id)
      setSelectedGroupIds(structure && structure.brickIds.length > 1 ? structure.brickIds : [])
      return
    }

    const nextSelection = toggleBrickSelection(selectedId, selectedGroupIds, id)
    setSelectedId(nextSelection.selectedId)
    setSelectedGroupIds(nextSelection.selectedGroupIds)
  }, [isPlayMode, paintColor, paintSameColorGroup, paintToolMode, planRef, selectedGroupIds, selectedId, setPlan])

  const selectWorldEntity = useCallback((id: string) => {
    setScenarioCameraFocus(current => current?.narrative ? undefined : current)
    connectedSelectionRequest.current += 1
    setSelectedId('')
    setSelectedGroupIds([])
    setSelectedWorldEntityId(id)

    const isInViewport = actorViewportVisibility.current
    if (!id || !isInViewport) return
    const entity = worldRef.current.entities.find((actor) => actor.id === id)
    if (!entity || worldRef.current.hiddenTargets.some((target) => target.kind === 'entity' && target.id === id)) return
    const { x, y, z } = entity.transform
    const definition = worldEntityDefinitionById.get(entity.definitionId)
    const scale = entity.visualScale ?? 1
    const height = (definition?.visual.heightStuds ?? 4.8) * scale
    const radius = Math.max(getWorldEntityCollisionRadius(entity), (definition?.body.heightStuds ?? 4.8) * 0.25) * scale
    if (isInViewport({ x, y, z, height, radius })) return
    setScenarioCameraFocus({
      requestId: `selection:${id}:${connectedSelectionRequest.current}`,
      manual: true,
      planId: planRef.current.id,
      shot: { x, y: y + height * 0.5, z, radius: Math.max(6, height * 1.1) },
    })
  }, [planRef, worldRef])

  const selectConnectedGroup = useCallback((id: string) => {
    if (!id) {
      selectBrick('')
      return
    }

    const bricks = planRef.current.bricks
    const epoch = workspaceSession.getEpoch()
    const request = ++connectedSelectionRequest.current
    const result = getEditorConnectedSelection(bricks, id)
    const applySelection = (ids: string[]) => {
      if (connectedSelectionRequest.current !== request || planRef.current.bricks !== bricks || workspaceSession.getEpoch() !== epoch) return
      setSelectedId(id)
      setSelectedGroupIds(ids)
    }
    if (Array.isArray(result)) applySelection(result)
    else void result.then(applySelection).catch(() => {
      // Keep the single-click selection if background analysis is unavailable.
    })
  }, [planRef, selectBrick, workspaceSession])

  const selectedBrick = useMemo(
    () => plan.bricks.find((brick) => brick.id === selectedId),
    [plan.bricks, selectedId],
  )
  const selectedWorldEntity = useMemo(
    () => world.entities.find((entity) => entity.id === selectedWorldEntityId),
    [selectedWorldEntityId, world.entities],
  )
  const worldHiddenTargets = useMemo(
    () => createWorldHiddenTargetIndex(world.hiddenTargets, plan.structures ?? []),
    [plan.structures, world.hiddenTargets],
  )
  const revealActive = showHiddenScenarioObjects && !isPlayMode && !isManualOpen && !generationPreview
  const revealOptions = useMemo(() => revealActive ? revealAuthoringOptions(plan, world, locale === 'zh-CN') : [],
    [revealActive, plan, world, locale])
  const editRevealedObject = (key: string) => {
    if (!revealActive || placementSession || worldEntityPlacement) return
    const target = revealOptions.find(option => option.key === key)?.target
    const selected = target && revealAuthoringSelection(plan, world, target)
    if (!selected) return
    if (selected.kind === 'entity') selectWorldEntity(selected.id)
    else selectBrick(selected.id)
    if (selected.shot) {
      setBattleFocus(undefined)
      setScenarioCameraFocus({ requestId: `reveal:${key}:${connectedSelectionRequest.current}`, planId: plan.id, manual: true, shot: selected.shot })
    }
  }
  const visibleWorldEntities = useMemo(
    () => revealActive || worldHiddenTargets.hiddenEntityIds.size === 0
      ? world.entities
      : world.entities.filter((entity) => !worldHiddenTargets.hiddenEntityIds.has(entity.id)),
    [revealActive, world.entities, worldHiddenTargets],
  )
  const scriptedBattleOutcome = useMemo(() => hasScriptedBattleOutcome(world.scenarios), [world.scenarios])
  const combatants = useMemo(() => worldHiddenTargets.hiddenEntityIds.size > 0
    ? world.entities.filter(entity => !worldHiddenTargets.hiddenEntityIds.has(entity.id))
    : world.entities, [world.entities, worldHiddenTargets.hiddenEntityIds])
  const showTeamResult = !scriptedBattleOutcome && usesTwoTeamResult(world, combatants)
  const battleResult = useMemo(() => showTeamResult
    ? getWorldBattleResult(countBattleFactions(combatants), combatants, world.pendingImpacts)
    : undefined, [combatants, world.pendingImpacts, showTeamResult])
  const battleResultLabel = battleResult === 'draw' ? t('worldEntity.rosterDraw')
    : battleResult ? t('worldEntity.rosterVictory', { faction: t(`worldEntity.faction.${battleResult}`) }) : undefined
  const replaySnapshot = worldResetSnapshotRef.current
  const replayCounts = battleResult && replaySnapshot?.plan.id === plan.id
    ? countBattleFactions(replaySnapshot.world.entities) : undefined
  const resetScenarioAssetId = world.scenarioAssetId ?? world.scenarios[0]?.assetId
  const canReplayBuiltInBattle = useMemo(() => Boolean(battleResult && !world.scenarioSource
    && findResettableScenarioId(locale, plan.id, plan.title, resetScenarioAssetId)),
  [battleResult, locale, plan.id, plan.title, resetScenarioAssetId, world.scenarioSource])
  const canReplayBattle = Boolean(battleResult && (canReplayBuiltInBattle || (replayCounts?.blue.alive && replayCounts.red.alive)))
  const canFollowBattle = viewerFullscreen && !activeControlledWorldEntityId && !placementSession
  const followingBattle = canFollowBattle && battleFocus?.planId === plan.id
  const readBattleFocus = useCallback((previous?: BattleFocusPoint) => {
    const snapshot = workspaceSession.getSnapshot()
    if (snapshot.plan.id !== plan.id) return
    const { world, plan: currentPlan } = snapshot
    const targets = createWorldHiddenTargetIndex(world.hiddenTargets, currentPlan.structures ?? [])
    const hidden = new Set([...targets.hiddenEntityIds, ...targets.hiddenBrickIds, ...targets.hiddenStructureIds])
    const point = findWorldBattleFocus(world.events, world.entities, world.elapsedSeconds, hidden, previous)
    return { point, elapsed: world.elapsedSeconds, paused: world.paused }
  }, [plan.id, workspaceSession])
  useEffect(() => {
    if (!canFollowBattle) {
      setHasBattleFocus(false)
      stopBattleFocus()
      return
    }
    let pending: PendingBattleFocus | undefined
    const sample = () => {
      const view = readBattleFocus(followingBattle ? battleFocus?.point : undefined)
      if (!view) return
      const { point, elapsed, paused } = view
      if (!followingBattle || !battleFocus) {
        setHasBattleFocus(Boolean(point))
        return
      }
      if (paused) return
      const decision = sampleBattleFocus(battleFocus, point, elapsed, pending)
      pending = decision.pending
      if (decision.frame) setBattleFocus({ planId: plan.id, ...decision.frame })
    }
    sample()
    const interval = window.setInterval(sample, 500)
    return () => window.clearInterval(interval)
  }, [battleFocus, canFollowBattle, followingBattle, plan.id, readBattleFocus, stopBattleFocus])
  const ambientStoryCamera = isPlayMode && !diagnosticView && !isManualOpen
  const storyDockVisible = isPlayMode && isWorldStoryDockOpen && (Boolean(nodeRehearsalLabel) || visibleWorldEntities.length > 0) && !placementSession && !worldEntityPlacement
  const readActiveLine = storyDockVisible || Boolean(isPlayMode && activeControlledWorldEntityId && worldSettings.showSpeechBubbles)
  const storyDialogue = useMemo(() => readActiveLine ? getStoryDockDialogue(world) : undefined, [readActiveLine, world])
  const storyActions = useMemo(() => storyDockVisible ? getWorldStoryActions(world, plan.structures, { rehearsal: Boolean(nodeRehearsalLabel) }) : [], [plan.structures, storyDockVisible, world, nodeRehearsalLabel])
  const firstPersonStoryPromptKey = storyDockVisible && activeControlledWorldEntityId && !firstPersonWatching
    ? storyDialogue
      ? `dialogue:${storyDialogue.scenario.id}:${storyDialogue.active.eventId}:${storyDialogue.active.stageId}`
      : storyActions.filter(action => !action.running).map(action => action.id).join('|')
    : undefined
  const watchFirstPerson = (id: string) => {
    if (!isPlayMode || worldHiddenTargets.hiddenEntityIds.has(id)) return
    enterFirstPersonWatch(id)
    if (world.scenarios.some(scenario => scenario.enabled !== false)) {
      setIsWorldStoryDockOpen(true)
      setStoryDockOpenRequest(request => request + 1)
    }
  }
  const storyFollowInPlay = storyFollowEnabled && ambientStoryCamera
  const storyCameraCue = useMemo<StoryCameraCue | undefined>(() => {
    if (!ambientStoryCamera) return undefined
    const activeScenario = world.scenarios.some(scenario => scenario.enabled !== false
      && !scenario.graphState?.ended && !isWorldScenarioHalted(scenario))
    if (!storyFollowInPlay && !activeScenario) return undefined
    return getStoryCameraCue(world, storyLead.current?.planId === plan.id ? storyLead.current.actorId : undefined)
  }, [ambientStoryCamera, plan.id, storyFollowInPlay, world])
  const hasStoryCameraCue = Boolean(storyCameraCue)
  const storyCameraLeadId = storyCameraCue?.leadId
  useEffect(() => {
    if (storyCameraLeadId) storyLead.current = { planId: plan.id, actorId: storyCameraLeadId }
    else if (!hasStoryCameraCue || storyLead.current?.planId !== plan.id) storyLead.current = undefined
  }, [hasStoryCameraCue, plan.id, storyCameraLeadId])
  const activeScenarioCameraFocus = !activeControlledWorldEntityId && !placementSession && scenarioCameraFocus?.planId === plan.id
    && (!storyFollowInPlay || scenarioCameraFocus.manual)
    ? scenarioCameraFocus.shot
    : undefined
  const activeCameraFocus = activeScenarioCameraFocus ?? (!storyFollowInPlay && followingBattle ? battleFocus.point : undefined)
  useEffect(() => {
    const request = world.cameraFocusRequest
    if (!request || request.id === lastCameraFocusRequestIdRef.current) return
    lastCameraFocusRequestIdRef.current = request.id
    if (firstPersonWatching || (scenarioCameraFocus?.narrative && scenarioCameraFocus.planId === plan.id) || worldHiddenTargets.hiddenEntityIds.has(request.entityId)) return
    const target = world.entities.find((entity) => (
      entity.id === request.entityId
      && entity.health > 0
      && !isWorldEntityDowned(entity, worldRef.current.elapsedSeconds)
    ))
    if (!target) return
    if (activeControlledWorldEntityId && target.controller === 'player') {
      switchThirdPersonControlTarget(target.id)
      return
    }
    if (storyFollowInPlay) return
    setBattleFocus(undefined)
    // A linked preview's cutscene focuses the camera without opening an
    // inspector over the set. A player can still click a character explicitly.
    if (!scenarioPlaytest?.linked && request.kind !== 'arrival') setSelectedWorldEntityId(target.id)
    const cue = world.teleportCue
    const teleportCueId = request.kind === 'arrival' && cue?.entityId === request.entityId
      && cue.atSeconds === request.requestedAtSeconds && cue.animation
      ? cue.id : undefined
    setScenarioCameraFocus({
      requestId: request.id,
      planId: plan.id,
      // Keep the arrival vista intact. Only a targeted character focus
      // (or explicit selection) opens the local wireframe cutaway.
      ...(request.kind !== 'arrival' ? { entityId: target.id } : {}),
      shot: { x: target.transform.x, y: target.transform.y + 1.5, z: target.transform.z, radius: request.kind === 'arrival' ? 10 : 6, teleportCueId },
    })
  }, [activeControlledWorldEntityId, firstPersonWatching, plan.id, scenarioCameraFocus?.narrative, scenarioCameraFocus?.planId, scenarioPlaytest?.linked, storyFollowInPlay, switchThirdPersonControlTarget, world.cameraFocusRequest, world.entities, world.teleportCue, worldHiddenTargets.hiddenEntityIds, worldRef])
  // Keep Context consumers stable across simulation ticks that only move actors.
  const factionIdsKey = useMemo(() => JSON.stringify([...new Set(world.entities.map(e => e.factionId))].sort()), [world.entities])
  const factionOptions = useMemo(() => getWorldFactions({
    factions: world.factions, entities: (JSON.parse(factionIdsKey) as string[]).map(factionId => ({ factionId })),
  }, locale), [world.factions, factionIdsKey, locale])
  const factionName = useCallback((id: string) => factionOptions.find(f => f.id === id)?.name ?? id, [factionOptions])
  const worldCommandTargets = useMemo<WorldCommandTargetOption[]>(() => [
    ...visibleWorldEntities.map((entity) => {
      const downed = isWorldEntityDowned(entity, world.elapsedSeconds)
      const statusSuffix = entity.health <= 0
        ? ` · ${t('worldEntity.behavior.dead')}`
        : downed
          ? ` · ${locale === 'zh-CN' ? '倒地' : 'Downed'}`
          : ''
      return {
        kind: 'entity' as const,
        id: entity.id,
        label: `${entity.name} · ${factionName(entity.factionId)}${statusSuffix}`,
        health: entity.health,
        downed,
      }
    }),
    ...(worldHiddenTargets.hiddenStructureIds.size === 0
      ? plan.structures ?? []
      : (plan.structures ?? []).filter((structure) => !worldHiddenTargets.hiddenStructureIds.has(structure.id))
    ).map((structure) => ({
      kind: 'structure' as const,
      id: structure.id,
      label: `${structure.name} · ${t('structure.solidified')}`,
    })),
  ], [factionName, locale, plan.structures, t, visibleWorldEntities, world.elapsedSeconds, worldHiddenTargets.hiddenStructureIds])
  const activeSelectedIds = useMemo(() => {
    if (!selectedId) return []
    const liveBrickIds = new Set(plan.bricks.map((brick) => brick.id))
    const groupIds = selectedGroupIds.includes(selectedId) ? selectedGroupIds : []
    const ids = groupIds.length > 1 ? groupIds : [selectedId]
    return ids.filter((id) => liveBrickIds.has(id))
  }, [plan.bricks, selectedGroupIds, selectedId])
  const movingSourceBricks = placementSession?.kind === 'move' ? placementSession.sourceBricks : undefined
  const placementSourceBrickIds = useMemo(
    () => movingSourceBricks?.map(brick => brick.id) ?? [],
    [movingSourceBricks],
  )
  const highlightedSceneIds = useMemo(() => activeSelectedIds.filter(id => id !== selectedId), [activeSelectedIds, selectedId])
  const selectedBatchCount = activeSelectedIds.length
  const selectedStructure = useMemo(
    () => getExactSelectionStructure(plan, activeSelectedIds),
    [activeSelectedIds, plan],
  )
  const selectedNarrativeStructureId = selectedStructure?.id
  const selectedNarrativeReference = useMemo<NarrativeTarget | undefined>(() => selectedWorldEntityId
    ? { kind: 'entity', id: selectedWorldEntityId }
    : selectedNarrativeStructureId ? { kind: 'structure', id: selectedNarrativeStructureId } : undefined,
    [selectedWorldEntityId, selectedNarrativeStructureId])
  const selectNarrativeReference = (target: NarrativeTarget) => {
    if (placementSession || generationPreview) return
    const selection = resolveNarrativeSelection(planRef.current, worldRef.current, target)
    if (!selection) return
    // Clicking a story reference is explicit inspection, not a movement order.
    if (activeControlledWorldEntityId) exitThirdPersonControl(activeControlledWorldEntityId)
    const request = ++connectedSelectionRequest.current
    setStoryFollowEnabled(false)
    setBattleFocus(undefined)
    if (target.kind === 'entity') {
      setSelectedId(''); setSelectedGroupIds([]); setSelectedWorldEntityId(target.id)
    } else {
      const ids = selection.brickIds!
      setSelectedWorldEntityId(''); setSelectedId(ids[0]); setSelectedGroupIds(ids.length > 1 ? ids : [])
    }
    setScenarioCameraFocus({ requestId: `narrative:${target.kind}:${target.id}:${request}`,
      planId: planRef.current.id, manual: true, narrative: true,
      ...(target.kind === 'entity' ? { entityId: target.id } : {}), shot: selection.shot })
  }

  const getSelectedIdsForPlan = (bricks: PlacedBrick[]) => {
    if (!selectedId) return []
    const liveBrickIds = new Set(bricks.map((brick) => brick.id))
    const ids = selectedGroupIds.includes(selectedId) && selectedGroupIds.length > 1
      ? selectedGroupIds
      : [selectedId]
    return ids.filter((id) => liveBrickIds.has(id))
  }
  const brickCounts = useMemo(() => countBricks(plan), [plan])
  const worldEntityCounts = useMemo(() => world.entities.reduce<Record<string, number>>((counts, entity) => {
    counts[entity.definitionId] = (counts[entity.definitionId] ?? 0) + 1
    return counts
  }, {}), [world.entities])
  const globalWorldController = useMemo<WorldEntityControllerKind | 'mixed'>(() => {
    const firstController = world.entities[0]?.controller
    return firstController && world.entities.every((entity) => entity.controller === firstController)
      ? firstController
      : 'mixed'
  }, [world.entities])
  const activeWorldScenarios = useMemo(() => getWorldScenarioObjectives(world), [world])
  const hiddenScenarioEntityIds = useMemo(() => [...worldHiddenTargets.hiddenEntityIds], [worldHiddenTargets])
  const prevHiddenScenarioBrickIdsRef = useRef<string[]>([])
  const storyCameraKeepsRoofs = Boolean(storyCameraCue?.dialogueActorIds?.length || storyCameraCue?.leadId) && !activeScenarioCameraFocus
  const getAutoHiddenRoofBrickIds = useMemo(createAutoRoofCutawayQuery, [])
  const storyHiddenBrickIds = useMemo(
    () => [...worldHiddenTargets.hiddenBrickIds],
    [worldHiddenTargets],
  )
  const hiddenScenarioBrickIds = useMemo(() => {
    const base = new Set(worldHiddenTargets.hiddenBrickIds)
    for (const cutawayId of getAutoHiddenRoofBrickIds(
      plan.structures,
      plan.bricks,
      world,
      activeControlledWorldEntityId,
      selectedWorldEntityId || undefined,
      // Scripted focus also selects a character in Play. Do not mistake that
      // for an editor inspection and remove the open-air set above their head.
      // Follow uses the narrower occlusion-driven camera window instead of
      // removing a protagonist's entire roof. Explicit selection stays intact.
      { includePlayerHero: isPlayMode && !storyCameraKeepsRoofs, cutawaySelectedBuilding: !isPlayMode },
    )) {
      base.add(cutawayId)
    }
    const next = [...base]
    const prev = prevHiddenScenarioBrickIdsRef.current
    if (prev.length === next.length && prev.every((id, index) => id === next[index])) {
      return prev
    }
    prevHiddenScenarioBrickIdsRef.current = next
    return next
  }, [activeControlledWorldEntityId, getAutoHiddenRoofBrickIds, isPlayMode, plan.bricks, plan.structures, selectedWorldEntityId, storyCameraKeepsRoofs, world, worldHiddenTargets])
  const landmarkSource = linkedScenario?.id === world.scenarioAssetId
    ? linkedScenario?.plan.structures : getCanonicalFeaturedLandmarkNames(locale, world.scenarioAssetId)
  const scenarioLandmarks = useMemo(() => getSceneLandmarks(
    world.scenarioAssetId, plan.structures, landmarkSource, worldHiddenTargets.hiddenStructureIds,
  ), [plan.structures, world.scenarioAssetId, worldHiddenTargets.hiddenStructureIds, landmarkSource])
  const landmarkMode = Boolean(scenarioPlaytest?.linked && deferPreviewDetail && previewLandmark !== undefined && !generationPreview)
  const tourBrickIds = useMemo(() => {
    if (!landmarkMode || !linkedScenario) return
    // Visibility changes during play, but tour membership doesn't. The
    // renderer intersects this pool with currently visible terrain only.
    const guide = getSceneLandmarks(linkedScenario.id, plan.structures, linkedScenario.plan.structures, new Set())
    return getTourBrickIds(plan.structures, guide)
  }, [landmarkMode, linkedScenario, plan.structures])
  const previewStop = tourBrickIds && scenarioLandmarks.find(stop => stop.canonicalId === previewLandmark)
  const previewBrickIds = previewStop && plan.structures?.find(group => group.id === previewStop.id)?.brickIds
  const focusSceneLandmark = useCallback((id: string) => {
    if (!id || activeControlledWorldEntityId || placementSession || generationPreview) return
    const landmark = scenarioLandmarks.find(point => point.id === id)
    if (id !== 'overview' && !landmark) return
    const shot = frameSceneLandmark(plan, id, new Set(hiddenScenarioBrickIds), landmark?.canonicalId,
      world.scenarioAssetId === 'scenario-journey-west-long-road')
    if (!shot) return
    if (landmarkMode) setPreviewLandmark(landmark?.canonicalId ?? 'overview')
    setBattleFocus(undefined)
    setScenarioCameraFocus({ requestId: id, planId: plan.id, manual: true, shot: { ...shot, azimuthDegrees: landmark?.azimuthDegrees ?? shot.azimuthDegrees, landmarkTour: true } })
  }, [activeControlledWorldEntityId, generationPreview, hiddenScenarioBrickIds, landmarkMode, plan, placementSession, scenarioLandmarks, world.scenarioAssetId])
  const cinematicTourSceneKey = `${plan.id}:${world.scenarioAssetId ?? ''}:${assetImportFrameVersion}`
  const activeCinematicTour = cinematicTour && cinematicTour.sceneKey === cinematicTourSceneKey ? cinematicTour : null
  const cinematicTourStops = useMemo(() => buildCinematicTourStops(scenarioLandmarks), [scenarioLandmarks])
  const applyCinematicStop = useCallback((stop: CinematicTourStop) => {
    focusSceneLandmark(stop.landmarkId)
    setSceneTimeOfDay(stop.timeOfDay)
  }, [focusSceneLandmark])
  const startCinematicTour = useCallback(() => {
    if (cinematicTourStops.length < 2 || activeControlledWorldEntityId || placementSession || generationPreview) return
    const prevLighting = sceneLightingLevel
    const prevTimeOfDay = sceneTimeOfDay
    if (sceneLightingLevel === 'off') setSceneLightingLevel('building')
    setCinematicTour({ sceneKey: cinematicTourSceneKey, index: 0, stops: cinematicTourStops, prevTimeOfDay, prevLighting })
    applyCinematicStop(cinematicTourStops[0])
  }, [activeControlledWorldEntityId, applyCinematicStop, cinematicTourSceneKey, cinematicTourStops, generationPreview, placementSession, sceneLightingLevel, sceneTimeOfDay])
  const exitCinematicTour = useCallback((restoreAtmosphere = true) => {
    if (cinematicTour && restoreAtmosphere) {
      setSceneTimeOfDay(cinematicTour.prevTimeOfDay)
      if (cinematicTour.prevLighting === 'off') setSceneLightingLevel('off')
    }
    setCinematicTour(null)
    setScenarioCameraFocus(undefined)
  }, [cinematicTour])
  const stepCinematicTour = useCallback((delta: -1 | 1) => {
    if (!activeCinematicTour || activeCinematicTour.stops.length === 0) return
    const nextIndex = (activeCinematicTour.index + delta + activeCinematicTour.stops.length) % activeCinematicTour.stops.length
    setCinematicTour({ ...activeCinematicTour, index: nextIndex })
    applyCinematicStop(activeCinematicTour.stops[nextIndex])
  }, [activeCinematicTour, applyCinematicStop])
  useEffect(() => {
    if (!cinematicTour) return
    if (
      cinematicTour.sceneKey !== cinematicTourSceneKey
      || activeControlledWorldEntityId
      || placementSession
      || generationPreview
      || openingLink
      || scenarioLandmarks.length === 0
    ) {
      setSceneTimeOfDay(cinematicTour.prevTimeOfDay)
      if (cinematicTour.prevLighting === 'off') setSceneLightingLevel('off')
      setCinematicTour(null)
      setScenarioCameraFocus(current => (current?.shot.landmarkTour ? undefined : current))
      return
    }
    const stop = cinematicTour.stops[cinematicTour.index]
    if (!stop) return
    const timer = window.setTimeout(() => {
      stepCinematicTour(1)
    }, stop.dwellSeconds * 1000)
    return () => window.clearTimeout(timer)
  }, [activeControlledWorldEntityId, cinematicTour, cinematicTourSceneKey, generationPreview, openingLink, placementSession, scenarioLandmarks.length, stepCinematicTour])
  const lastNpcAtmosphereKeyRef = useRef('')
  useEffect(() => {
    if (!isPlayMode || world.paused || activeControlledWorldEntityId || generationPreview) {
      lastNpcAtmosphereKeyRef.current = ''
      return
    }
    if (sceneWeather !== 'rain' && sceneTimeOfDay !== 'night') {
      lastNpcAtmosphereKeyRef.current = `${sceneWeather}:${sceneTimeOfDay}`
      return
    }
    const key = `${plan.id}:${sceneWeather}:${sceneTimeOfDay}`
    if (lastNpcAtmosphereKeyRef.current === key) return
    lastNpcAtmosphereKeyRef.current = key
    const nightLights = sceneTimeOfDay === 'night' ? extractNightLights(plan.bricks) : []
    const reactions = planAtmosphereNpcReactions({
      entities: world.entities,
      bricks: plan.bricks,
      structures: plan.structures,
      nightLights,
      weather: sceneWeather,
      timeOfDay: sceneTimeOfDay,
      controlledEntityId: activeControlledWorldEntityId,
      locale,
    })
    if (reactions.length === 0) return
    const reactionById = new Map(reactions.map(r => [r.entityId, r]))
    setWorld(current => ({
      ...current,
      entities: current.entities.map(entity => {
        const reaction = reactionById.get(entity.id)
        if (!reaction || entity.activeCommand || entity.commandQueue.length > 0 || entity.health <= 0) return entity
        return {
          ...entity,
          activeCommand: reaction.command,
          ...(reaction.speech && !entity.speech ? {
            speech: { message: 'chat-greeting' as const, text: reaction.speech, expiresAtSeconds: current.elapsedSeconds + 4.5 },
          } : {}),
        }
      }),
    }))
  }, [activeControlledWorldEntityId, generationPreview, isPlayMode, locale, plan.bricks, plan.id, plan.structures, sceneTimeOfDay, sceneWeather, setWorld, world.entities, world.paused])

  const manualSourcePlan = isManualOpen ? manualPlan ?? plan : undefined
  useEffect(() => {
    setEditorAnalysisActive(plan.bricks.length >= backgroundAnalysisThreshold || (manualSourcePlan?.bricks.length ?? 0) >= backgroundAnalysisThreshold || isManualPreparing)
  }, [plan.bricks.length, manualSourcePlan, isManualPreparing])

  const buildManual = useMemo(() => preparedManual && preparedManual.plan === manualSourcePlan && preparedManual.locale === locale
    ? createCumulativeManualView(preparedManual.manual, locale) : undefined, [preparedManual, manualSourcePlan, locale])
  useEffect(() => {
    if (!manualSourcePlan) return
    let active = true
    void getEditorManual(manualSourcePlan, locale).then(manual => {
      if (active) setPreparedManual({ plan: manualSourcePlan, locale, manual })
    }).catch(error => { if (active) setGenerationFailure(error instanceof Error ? error.message : t('error.generationFailed')) })
    return () => { active = false }
  }, [manualSourcePlan, locale, setGenerationFailure, t])
  const getManualMarkdown = useMemo(() => {
    let text: string | undefined
    return () => {
      if (text === undefined) text = buildManual ? formatBuildManualMarkdown(buildManual, locale) : ''
      return text
    }
  }, [buildManual, locale])
  const manualIssueCount = buildManual?.validation.issueCount ?? 0
  const manualBlockingIssueCount = buildManual?.validation.blockingIssueCount ?? 0
  const manualIssueSummary = buildManual?.validation.summary ?? ''
  const selectedManualStep = buildManual?.steps[Math.min(manualStepIndex, Math.max(0, buildManual.steps.length - 1))]
  const manualStepPage = getManualStepPage(buildManual?.steps.length ?? 0, manualStepIndex)
  const visibleManualSteps = buildManual?.steps.slice(manualStepPage.start, manualStepPage.end) ?? []
  const manualHighlightedIds = useMemo(() => selectedManualStep?.constructionStep?.focusBrickIds
    ?? selectedManualStep?.addPieces.map(piece => piece.instanceId) ?? [], [selectedManualStep])
  const manualPreviewBricks = useMemo(() => {
    if (!manualSourcePlan || !buildManual || !selectedManualStep) return []
    const cumulativeIds = new Set(
      buildManual.steps
        .slice(0, manualStepIndex + 1)
        .flatMap((step) => step.addPieces.map((piece) => piece.instanceId)),
    )
    return manualSourcePlan.bricks.filter((brick) => cumulativeIds.has(brick.id))
  }, [buildManual, manualSourcePlan, manualStepIndex, selectedManualStep])
  useEffect(() => {
    if (!manualSourcePlan || !selectedManualStep || selectedManualStep.constructionStep || selectedManualStep.validation.checked !== false || isManualPlaying) return
    let active = true
    const snapshot = { ...manualSourcePlan, bricks: manualPreviewBricks, steps: createSingleBrickSteps(manualPreviewBricks) }
    void getEditorValidation(snapshot).then(issues => {
      if (active) setManualStepCheck({ bricks: manualPreviewBricks, issues })
    }).catch(() => { /* The existing unchecked status remains visible when analysis fails. */ })
    return () => { active = false }
  }, [manualSourcePlan, selectedManualStep, manualPreviewBricks, isManualPlaying])
  const selectedManualValidation = manualStepCheck?.bricks === manualPreviewBricks && !selectedManualStep?.constructionStep && selectedManualStep?.validation.checked === false
    ? { checked: true, ok: getBlockingBuildPlanIssues(manualStepCheck.issues).length === 0,
        issueCount: manualStepCheck.issues.length, summary: summarizeBuildPlanIssues(manualStepCheck.issues, locale) }
    : selectedManualStep?.validation
  const manualCameraFocusIds = useMemo(() => {
    const isLastStep = buildManual && manualStepIndex === buildManual.steps.length - 1
    return isLastStep || !manualHighlightedIds.length ? manualPreviewBricks.map(brick => brick.id) : manualHighlightedIds
  }, [buildManual, manualStepIndex, manualHighlightedIds, manualPreviewBricks])
  const manualDisplayBricks = useMemo(() => {
    if (!isManualExploded || !selectedManualStep) return manualPreviewBricks
    const focus = new Set(manualHighlightedIds)
    const targets = manualPreviewBricks.filter(brick => focus.has(brick.id))
    const commonGuide = targets[0] ? getAssemblyGuide(targets[0], locale) : undefined
    const guideByBrickId = new Map(targets.map(brick => [brick.id, selectedManualStep.addPieces.length ? getAssemblyGuide(brick, locale) : commonGuide]))
    return manualPreviewBricks.map((brick) => {
      const guide = guideByBrickId.get(brick.id)
      if (!guide) return brick
      return {
        ...brick,
        pose: {
          ...brick.pose,
          xStud: brick.pose.xStud + guide.explodedOffset.xStud,
          yStud: brick.pose.yStud + guide.explodedOffset.yStud,
          zStud: brick.pose.zStud + guide.explodedOffset.zStud,
        },
      }
    })
  }, [isManualExploded, manualPreviewBricks, selectedManualStep, manualHighlightedIds, locale])
  const generationLabel = [
    t(`scene.${generationPhase}`),
    generationPhase !== 'validating' && generationModule && t('scene.moduleProgress', { index: generationModule.index + 1, total: generationModule.total, name: generationModule.name }),
    generationModule && generationModule.attempt > 0 && t('scene.moduleRepair', { attempt: generationModule.attempt, retries: generationModule.retries }),
    generationModule && generationModule.ahead > 0 && t('scene.moduleAhead', { count: generationModule.ahead }),
    (agentStatus?.phase === 'building' || agentStatus?.phase === 'details') && t('scene.moduleProgress', { index: (agentStatus.index ?? 0) + 1, total: agentStatus.total ?? 1, name: agentStatus.phase === 'details' ? t('scene.agentDetails') : agentStatus.component ?? '' }),
    (agentStatus?.phase === 'building' || agentStatus?.phase === 'details') && t('scene.agentTurn', { turn: agentStatus.turn + 1, parts: agentStatus.parts }),
  ].filter(Boolean).join(' · ')
  const localizedFinishedAssets = useMemo(
    () => finishedAssets.map((asset) => localizeFinishedAsset(asset, t)),
    [finishedAssets, t],
  )
  const assetCategories = useMemo(
    () => [
      { value: 'all', label: t('common.all') },
      ...Array.from(new Set(localizedFinishedAssets.map((asset) => asset.displayCategory))).sort().map((category) => ({
        value: category,
        label: category,
      })),
    ],
    [localizedFinishedAssets, t],
  )
  const visibleFinishedAssets = useMemo(() => {
    const query = assetQuery.trim().toLowerCase()

    return localizedFinishedAssets.filter((asset) => {
      const matchesCategory = assetCategoryFilter === 'all' || asset.displayCategory === assetCategoryFilter
      const matchesQuery = !query || [
        asset.displayTitle,
        asset.displayCategory,
        asset.displayDescription,
        asset.displayPrompt,
      ].some((value) => value.toLowerCase().includes(query))

      return matchesCategory && matchesQuery
    })
  }, [assetCategoryFilter, assetQuery, localizedFinishedAssets])
  useEffect(() => {
    if (!linkedAssetId || !openingLink || !workspaceStorage.hydrated) return
    let cancelled = false
    const open = async () => {
      const asset = defaultFinishedAssets.find(item => item.id === linkedAssetId)
        ?? (await loadAllDefaultFinishedAssets({ deferPlans: true })).find(item => item.id === linkedAssetId)
      if (!asset) throw new Error('Unknown built-in model')
      const model = asset.id === hogwartsAssetId
        ? (await resolveDefaultHogwartsSnapshot()).plan
        : synchronizePlanVoxelBlockStates(await getAssetDisplayPlan(localizeFinishedAsset(asset, t)))
      if (cancelled) return
      const original = workspaceSession.getSnapshot()
      clearDestructionHistory()
      workspaceSession.beginPlaytest(createEmptyWorldState(model.id), { plan: model, prompt: model.prompt })
      setScenarioPlaytest({
        world: original.world, plan: original.plan, scenarioTitle: model.title,
        stageTitle: locale === 'zh-CN' ? '模型预览' : 'Model preview', linked: true,
      })
      setAssetImportFrameVersion(version => version + 1)
      setLinkStage('refining')
    }
    void open().catch(() => {
      if (cancelled) return
      setLinkStage('ready')
      setGenerationFailure(locale === 'zh-CN' ? '无法打开模型，请检查链接或从素材库重试。' : 'Could not open the model. Check the link or try the Asset Library.')
    })
    return () => { cancelled = true }
  }, [linkedAssetId, resolveDefaultHogwartsSnapshot, openingLink, workspaceStorage.hydrated, workspaceSession, clearDestructionHistory, locale, t, setGenerationFailure])

  useEffect(() => {
    if (!linkedScenario || !workspaceStorage.hydrated || !openingLink) return
    const result = startWorldScenario(linkedScenario)
    setLinkStage(result ? 'refining' : 'ready')
    if (!result) return
    clearDestructionHistory()
    // A scene opened in another tab is a disposable playtest, not a write to
    // the active project shared by both tabs.
    const original = workspaceSession.getSnapshot()
    workspaceSession.beginPlaytest(result.world, { plan: result.plan, prompt: result.plan.prompt })
    let openingShot: BattleFocusShot | undefined
    const landmarkId = launchParams.get('landmark')
    const visual = launchParams.get('visual')
    if (landmarkId || (visual === 'landmark' && linkedScenario.id === 'scenario-journey-west-long-road')) {
      const hidden = createWorldHiddenTargetIndex(result.world.hiddenTargets, result.plan.structures ?? [])
      const visible = getSceneLandmarks(linkedScenario.id, result.plan.structures, linkedScenario.plan.structures, hidden.hiddenStructureIds)
      const landmark = resolveLinkedSceneLandmark(linkedScenario.id, visual, landmarkId, visible)
      if (landmark === 'overview') {
        openingShot = frameSceneLandmark(result.plan, 'overview', hidden.hiddenBrickIds, 'overview', true)
        if (visual === 'landmark') setPreviewLandmark('overview')
      } else if (landmark) {
        const shot = frameSceneLandmark(result.plan, landmark.id, hidden.hiddenBrickIds, landmark.canonicalId)
        if (shot) openingShot = { ...shot, azimuthDegrees: landmark.azimuthDegrees ?? shot.azimuthDegrees }
      }
    }
    // A linked destination is the initial composition, not travel from the map.
    setScenarioPlaytest({
      world: original.world, plan: original.plan, scenarioTitle: linkedScenario.title,
      stageTitle: locale === 'zh-CN' ? '场景预览' : 'Scene preview', linked: true, openingShot,
    })
    worldResetSnapshotRef.current = copySceneSnapshot(result)
    setAssetImportFrameVersion((version) => version + 1)
    const targetWorldSettings = resolveWorldSettings(result.world)
    if (isPlayMode && targetWorldSettings.autoOpenStoryDock && Boolean(linkedScenario.scenario)) {
      setIsWorldStoryDockOpen(true)
      setStoryDockOpenRequest((request) => request + 1)
    } else {
      setIsWorldStoryDockOpen(false)
    }
  }, [clearDestructionHistory, isPlayMode, launchParams, linkedScenario, locale, openingLink, workspaceSession, workspaceStorage.hydrated])
  const worldScenarios = sceneCatalog[locale]
  const visibleWorldScenarios = useMemo(() => {
    const query = scenarioQuery.trim().toLowerCase()
    if (!query) return worldScenarios
    return worldScenarios.filter((scenario) => [
      scenario.title,
      scenario.category,
      scenario.description,
      scenario.prompt,
    ].some((value) => value.toLowerCase().includes(query)))
  }, [scenarioQuery, worldScenarios])
  useEffect(() => {
    saveInventoryOverrides(inventoryOverrides)
  }, [inventoryOverrides])

  useEffect(() => {
    if (deferAssetLibrary) return
    let isCanceled = false

    loadAllDefaultFinishedAssets({ deferPlans: true }).then((defaultAssets) => {
      if (isCanceled) return
      setFinishedAssets((current) => mergeWithDefaultAssets(current, defaultAssets))
    })

    return () => {
      isCanceled = true
    }
  }, [deferAssetLibrary])

  useEffect(() => {
    if (isAssetStorageHydrated) return
    let isCanceled = false

    loadFinishedAssetsFromIndexedDb().then((result) => {
      if (isCanceled) return
      if (result.status === 'unavailable' || result.status === 'invalid') { setAssetRecoveryFailed(true); return }
      if (result.status === 'loaded') setFinishedAssets((current) => mergeRecoveredFinishedAssets(result.assets, current))
      setAssetRecoveryFailed(false)
      setIsAssetStorageHydrated(true)
    })

    return () => {
      isCanceled = true
    }
  }, [assetRecoveryAttempt, isAssetStorageHydrated])

  useEffect(() => {
    setAssetCategory((current) => defaultAssetCategoryLabels.has(current) ? t('asset.customCategory') : current)
  }, [defaultAssetCategoryLabels, t])

  useEffect(() => {
    if (assetCategoryFilter === 'all') return
    if (assetCategories.some((category) => category.value === assetCategoryFilter)) return
    setAssetCategoryFilter('all')
  }, [assetCategories, assetCategoryFilter])


  useEffect(() => {
    worldScenarioAiAbortRef.current?.abort()
    worldScenarioAiAbortRef.current = undefined
    worldScenarioAiRequestKeyRef.current = ''
  }, [llmConfig])

  useEffect(() => {
    if (!workspaceStorage.hydrated || !llmConfigComplete || worldScenarioAiAbortRef.current) return
    const scenario = world.scenarios.find((candidate) => Boolean(graphPendingAi(candidate)))
    const pending = scenario ? graphPendingAi(scenario) : undefined
    if (!scenario || !pending) return
    const requestKey = `${scenario.id}:${pending.stageId}:${pending.eventId}:${pending.requestedAtSeconds}`
    if (worldScenarioAiRequestKeyRef.current === requestKey) return

    const controller = new AbortController()
    worldScenarioAiAbortRef.current = controller
    worldScenarioAiRequestKeyRef.current = requestKey
    const prompt = buildWorldScenarioAiPrompt(world, scenario, locale)

    void aiTasks.run('scenario', controller.signal, async taskSignal => {
      taskSignal.addEventListener('abort', () => controller.abort(), { once: true })
      aiTasks.bind(taskSignal, controller.signal)
      const content = await requestLlmJsonContent({
      config: llmConfig,
      systemPrompt: worldScenarioAiSystemPrompt,
      userPrompt: prompt,
      signal: controller.signal,
      locale,
      temperature: 0.65,
      maxTokens: 1_000,
    })
      aiTasks.phase(controller.signal, 'validating')
      if (controller.signal.aborted) return
      const latest = worldRef.current
      const latestScenario = latest.scenarios.find((candidate) => candidate.id === scenario.id)
      const latestPending = latestScenario ? graphPendingAi(latestScenario) : undefined
      if (!latestPending || latestPending.stageId !== pending.stageId || latestPending.eventId !== pending.eventId) return
      const resolved = resolveWorldScenarioAi(latest, scenario.id, parseWorldScenarioAiResolution(content), planRef.current)

      aiTasks.phase(controller.signal, 'executing')
      setWorld(resolved)
    }).catch(() => {
      if (controller.signal.aborted) return
      const latest = worldRef.current
      const latestScenario = latest.scenarios.find((candidate) => candidate.id === scenario.id)
      const latestPending = latestScenario ? graphPendingAi(latestScenario) : undefined
      if (!latestPending || latestPending.stageId !== pending.stageId || latestPending.eventId !== pending.eventId) return
      const fallback = resolveWorldScenarioAi(latest, scenario.id, {}, planRef.current)

      setWorld(fallback)
    }).finally(() => {
      if (worldScenarioAiAbortRef.current !== controller) return
      worldScenarioAiAbortRef.current = undefined
      worldScenarioAiRequestKeyRef.current = ''
    })
  }, [llmConfig, llmConfigComplete, locale, planRef, setWorld, world, worldRef, workspaceStorage.hydrated])

  useEffect(() => {
    if (isWorldStoryDockOpen && llmConfigComplete && world.entities.length > 0) return
    setIsContinuousAiDirectorEnabled(false)
  }, [isWorldStoryDockOpen, llmConfigComplete, world.entities.length])

  useEffect(() => {
    if (!workspaceStorage.hydrated || !isContinuousAiDirectorEnabled) return
    const prepared = prepareWorldForDirectorPlayback(worldRef.current)
    if (prepared === worldRef.current) return

    setWorld(prepared)
  }, [isContinuousAiDirectorEnabled, setWorld, worldRef, workspaceStorage.hydrated])

  useWorldSimulationLoop({
    active: workspaceStorage.hydrated && !workspaceStorage.busy
      && isPlayMode && world.entities.length > 0 && !world.paused && !placementSession && !worldEntityPlacement,
    enableAi: llmConfigComplete,
    readPlan: () => planRef.current,
    readWorld: () => worldRef.current,
    localControlActive: isThirdPersonPointerLocked || Boolean(activeControlledWorldEntityId && !firstPersonWatching),
    readDirectorPlayback: () => ({
      active: Boolean(tavernDirectorPlaybackRef.current),
      simulationStarted: Boolean(tavernDirectorPlaybackRef.current?.simulationStarted),
      suspendAutomaticControllers: isContinuousAiDirectorEnabled,
    }),
    setWorld,
  })

  useEffect(() => {
    setFinishedAssets((current) => {
      const validAssets = current.filter((asset) => (
        isDefaultFinishedAsset(asset) ||
        getBlockingBuildPlanIssues(validateBuildPlan(asset.plan)).length === 0
      ))

      if (validAssets.length === current.length) return current
      return validAssets
    })
  }, [])

  useEffect(() => {
    if (!isAssetStorageHydrated) return
    void saveFinishedAssets(finishedAssets).then((saved) => {
      if (saved || storageWarningShownRef.current) return
      storageWarningShownRef.current = true
      setGenerationWarning(t('error.storageUnavailable'))
    })
  }, [finishedAssets, isAssetStorageHydrated, setGenerationWarning, t])

  useEffect(() => {
    if (!isManualOpen) return

    const handleManualKeyDown = (event: KeyboardEvent) => {
      if (isTypingElement(event.target)) return
      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        setIsManualPlaying(false)
        setManualStepIndex((current) => Math.max(0, current - 1))
      } else if (event.key === 'ArrowRight') {
        event.preventDefault()
        setIsManualPlaying(false)
        setManualStepIndex((current) => Math.min((buildManual?.steps.length ?? 1) - 1, current + 1))
      }
    }

    window.addEventListener('keydown', handleManualKeyDown)
    return () => window.removeEventListener('keydown', handleManualKeyDown)
  }, [buildManual?.steps.length, isManualOpen])

  useEffect(() => {
    if (!isManualOpen || !isManualPlaying || !buildManual || buildManual.steps.length <= 1) return
    const timeoutId = window.setTimeout(() => {
      setManualStepIndex((current) => {
        if (current >= buildManual.steps.length - 1) {
          setIsManualPlaying(false)
          return current
        }
        return current + 1
      })
    }, manualPlaybackIntervalMs)
    return () => window.clearTimeout(timeoutId)
  }, [buildManual, isManualOpen, isManualPlaying, manualPlaybackIntervalMs, manualStepIndex])

  useEffect(() => {
    if (!isConfigOpen && !isGuideOpen && !isPromptPreviewOpen && !isAssetLibraryOpen && !isObjImportOpen && !isImportDiagnosticsOpen && !isManualOpen && !isManualPreparing && !isStabilityLabOpen && !isTavernOpen) return

    const handleModalEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()

      if (isTavernOpen) {
        setIsTavernOpen(false)
      } else if (isGuideOpen) {
        setIsGuideOpen(false)
      } else if (isManualOpen || isManualPreparing) {
        closeManual()
      } else if (isStabilityLabOpen) {
        setIsStabilityLabOpen(false)
      } else if (isPromptPreviewOpen) {
        setIsPromptPreviewOpen(false)
        setPromptCopyStatus('idle')
      } else if (isAssetLibraryOpen) {
        setIsAssetLibraryOpen(false)
      } else if (isObjImportOpen) {
        setIsObjImportOpen(false)
      } else if (isImportDiagnosticsOpen) {
        setIsImportDiagnosticsOpen(false)
      } else if (isConfigOpen) {
        setIsConfigOpen(false)
      }
    }

    window.addEventListener('keydown', handleModalEscape)
    return () => window.removeEventListener('keydown', handleModalEscape)
  }, [closeManual, isAssetLibraryOpen, isConfigOpen, isGuideOpen, isImportDiagnosticsOpen, isManualOpen, isManualPreparing, isObjImportOpen, isPromptPreviewOpen, isStabilityLabOpen, isTavernOpen])

  useEffect(() => {
    if (isImmersivePlayLocked) return
    const handleHistoryKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey) return
      if (isConfigOpen || isGuideOpen || isPromptPreviewOpen || isAssetLibraryOpen || isObjImportOpen || isImportDiagnosticsOpen || isManualOpen || isManualPreparing || isStabilityLabOpen || isTavernOpen) return
      if (isTypingElement(event.target)) return
      if (!event.metaKey && !event.ctrlKey) return

      const key = event.key.toLowerCase()
      if (key === 'z' && event.shiftKey) {
        event.preventDefault()
        redoPlan()
      } else if (key === 'z') {
        event.preventDefault()
        undoPlan()
      } else if (key === 'y') {
        event.preventDefault()
        redoPlan()
      }
    }

    window.addEventListener('keydown', handleHistoryKeyDown)
    return () => window.removeEventListener('keydown', handleHistoryKeyDown)
  }, [isAssetLibraryOpen, isConfigOpen, isGuideOpen, isImmersivePlayLocked, isImportDiagnosticsOpen, isManualOpen, isManualPreparing, isObjImportOpen, isPromptPreviewOpen, isStabilityLabOpen, isTavernOpen, redoPlan, undoPlan])


  const handleImage = async (file?: File) => {
    if (!file) {
      setImageName(undefined)
      setImagePreview(undefined)
      return
    }

    try {
      const prepared = await prepareReferenceImage(file)
      setImageName(prepared.name)
      setImagePreview(prepared.dataUrl)
      clearGenerationFeedback()
    } catch (error) {
      const code = error instanceof Error ? error.message : ''
      setGenerationFailure(code === 'REFERENCE_IMAGE_SIZE'
        ? t('error.referenceImageSize')
        : code === 'REFERENCE_IMAGE_TYPE'
          ? t('error.referenceImageType')
          : t('error.referenceImageRead'))
    }
  }

  const pendingImportRef = useRef<File>()
  const handleImportPlan = useCallback((file?: File) => {
    if (!file) return
    if (scenarioPlaytest?.linked) {
      setGenerationFailure(locale === 'zh-CN'
        ? '这是临时场景。请先点「退出并还原」，再导入文件。'
        : 'This scene is temporary. Choose “Exit and restore” before importing a file.')
      return
    }
    // Hydration replaces the initial session epoch. Start the user's import
    // afterwards so storage restoration cannot silently cancel it.
    if (!workspaceStorage.hydrated) { pendingImportRef.current = file; return }

    if (/\.(?:ldr|mpd)$/i.test(file.name) && file.size > ldrawImportLimits.sourceCharacters * 2) {
      setGenerationFailure(locale === 'zh-CN' ? 'LDraw 文件超过导入大小上限。' : 'LDraw file exceeds the import size limit.')
      return
    }
    const importEpoch = workspaceSession.getEpoch()
    const reader = new FileReader()
    reader.onload = async () => {
      if (workspaceSession.getEpoch() !== importEpoch) return
      const isLDrawFile = /\.(?:ldr|mpd)$/i.test(file.name)
      let parsedLDraw: ReturnType<typeof parseLDrawPlan> = undefined
      const recordFailure = (message: string) => {
        const extension = file.name.split('.').at(-1)?.toUpperCase()
        setImportDiagnostics(saveImportDiagnostic({
          id: `import-${Date.now().toString(36)}`,
          createdAt: new Date().toISOString(),
          fileName: file.name,
          format: extension === 'LDR' || extension === 'MPD' ? extension : 'JSON',
          status: 'error',
          importedPartCount: parsedLDraw?.plan.bricks.length ?? 0,
          ignoredPartCount: parsedLDraw?.ignoredParts ?? 0,
          unsupportedParts: Object.entries(parsedLDraw?.unknownPartCounts ?? {}).map(([partNumber, count]) => ({ partNumber, count })),
          unsupportedColorCodes: parsedLDraw?.unsupportedColorCodes ?? [],
          unsupportedPoseCount: parsedLDraw?.unsupportedPoseCount ?? 0,
          validationMessages: [message],
          repairs: [],
        }))
      }
      try {
        const text = String(reader.result)
        const controller = new AbortController()
        const unsubscribe = workspaceSession.onInvalidate(() => controller.abort())
        let workerResult: Awaited<ReturnType<typeof importLDrawInWorker>> | undefined
        try {
          if (isLDrawFile) workerResult = await importLDrawInWorker(text, file.name.replace(/\.(?:ldr|mpd)$/i, ''), controller.signal)
        } finally { unsubscribe() }
        if (workspaceSession.getEpoch() !== importEpoch) return
        const ldrawResult = workerResult?.result
        parsedLDraw = ldrawResult
        let json: unknown = isLDrawFile ? undefined : JSON.parse(text)
        if (isSceneProject(json)) {
          try {
            const { compileSceneArchitecture } = await import('./lib/sceneArchitecture')
            if (workspaceSession.getEpoch() !== importEpoch) return
            json = compileSceneArchitecture(json.spec).scene
          } catch (error) {
            if (workspaceSession.getEpoch() !== importEpoch) return
            const message = error instanceof Error
              ? t('error.importSceneSpec', { reason: error.message })
              : t('error.importScenarioInvalid')
            recordFailure(message)
            setGenerationFailure(message)
            return
          }
        }
        const scenarioFile = isWorldScenarioFile(json)
        const importedProject = isLDrawFile
          ? ldrawResult?.plan ? { plan: ldrawResult.plan } : undefined
          : parseImportedProject(json, importText)
        const importedPlan = importedProject?.plan
        if (!importedPlan) {
          const message = t(isLDrawFile ? 'error.importLDrawInvalid' : scenarioFile ? 'error.importScenarioInvalid' : 'error.importInvalid')
          recordFailure(message)
          setGenerationFailure(message)
          return
        }

        let issues = workerResult?.issues
        if (scenarioFile) {
          // Large maps share the editor's geometry worker and validation cache.
          setIsLoadingAsset(true)
          try {
            issues = await getEditorValidation(importedPlan)
          } catch {
            if (workspaceSession.getEpoch() !== importEpoch) return
            const message = t('error.geometryLoad')
            recordFailure(message)
            setGenerationFailure(message)
            return
          } finally {
            setIsLoadingAsset(false)
          }
          if (workspaceSession.getEpoch() !== importEpoch) return
        }
        issues ??= validateBuildPlan(importedPlan)
        const blockingIssues = getBlockingBuildPlanIssues(issues)
        if (blockingIssues.length > 0) {
          const message = t('error.importIssues', { summary: summarizeBuildPlanIssues(issues, locale) })
          recordFailure(message)
          setGenerationFailure(message)
          return
        }

        const importedWorld = importedProject.world ?? createEmptyWorldState(importedPlan.id)
        if (scenarioFile) {
          const current = workspaceSession.getSnapshot()
          if ((current.plan.bricks.length || current.world.entities.length || current.world.scenarios.length) &&
            !window.confirm(t('asset.importScenarioConfirm', {
              parts: importedPlan.bricks.length, characters: importedWorld.entities.length, stories: importedWorld.scenarios.length,
            }))) return
          // A later exit from Play must not bring back the previous canvas.
          playModeSnapshotRef.current = undefined
          playRunStorage.clear()
          ownsEditorPlayCheckpoint.current = false
          worldResetSnapshotRef.current = null
          setWorkspaceMode('edit')
          setIsWorldStoryDockOpen(false)
          setShowHiddenScenarioObjects(false)
          setControlledWorldEntityId('')
          setBattleFocus(undefined)
          setScenarioCameraFocus(undefined)
          setPlacementSession(undefined)
          setWorldEntityPlacement(undefined)
          clearDestructionHistory()
          setAssetImportFrameVersion(version => version + 1)
        }
        workspaceSession.replace({ plan: importedPlan, world: importedWorld, prompt: importedPlan.prompt })
        setScenarioPlaytest(undefined)
        selectBrick('')
        clearGenerationFeedback()
        const warnings = [
          issues.length > 0 ? summarizeBuildPlanIssues(issues, locale) : '',
          ldrawResult && ldrawResult.ignoredParts > 0
            ? t('error.importLDrawIgnored', {
                count: ldrawResult.ignoredParts,
                parts: ldrawResult.unknownPartNumbers.slice(0, 6).join(', ') || '-',
              })
            : '',
        ].filter(Boolean)
        setImportReport({
          title: locale === 'zh-CN'
            ? `已导入“${importedPlan.title}” · ${importedPlan.bricks.length} 个零件`
            : `Imported “${importedPlan.title}” · ${importedPlan.bricks.length} parts`,
          details: scenarioFile
            ? [t('asset.importScenarioReady', { characters: importedWorld.entities.length, stories: importedWorld.scenarios.length }), ...warnings]
            : warnings.length > 0
            ? warnings
            : [locale === 'zh-CN' ? '没有发现阻塞问题或不支持的零件。' : 'No blocking issues or unsupported parts were found.'],
        })
        const extension = file.name.split('.').at(-1)?.toUpperCase()
        const diagnostic: ImportDiagnostic = {
          id: `import-${Date.now().toString(36)}`,
          createdAt: new Date().toISOString(),
          fileName: file.name,
          format: extension === 'LDR' || extension === 'MPD' ? extension : 'JSON',
          status: warnings.length > 0 ? 'warning' : 'success',
          importedPartCount: importedPlan.bricks.length,
          ignoredPartCount: ldrawResult?.ignoredParts ?? 0,
          unsupportedParts: Object.entries(ldrawResult?.unknownPartCounts ?? {}).map(([partNumber, count]) => ({ partNumber, count })),
          unsupportedColorCodes: ldrawResult?.unsupportedColorCodes ?? [],
          unsupportedPoseCount: ldrawResult?.unsupportedPoseCount ?? 0,
          validationMessages: warnings,
          repairs: [],
        }
        setImportDiagnostics(saveImportDiagnostic(diagnostic))
        if (warnings.length > 0) {
          setGenerationWarning(warnings.join('；'))
        }
      } catch (error) {
        if (workspaceSession.getEpoch() !== importEpoch) return
        const message = error instanceof RangeError && error.message === 'LDRAW_IMPORT_LIMIT_EXCEEDED'
          ? (locale === 'zh-CN' ? 'LDraw 文件过大，或子模型展开超过了零件和处理预算。' : 'LDraw input exceeds the file, expansion or processing budget.')
          : t(isLDrawFile ? 'error.importLDrawInvalid' : 'error.importParse')
        recordFailure(message)
        setGenerationFailure(message)
      }
    }
    reader.readAsText(file)
  }, [clearDestructionHistory, clearGenerationFeedback, importText, locale, playRunStorage, scenarioPlaytest?.linked, selectBrick, setControlledWorldEntityId, setGenerationFailure, setGenerationWarning, setIsLoadingAsset, setPlacementSession, t, workspaceSession, workspaceStorage.hydrated])

  useEffect(() => {
    if (!workspaceStorage.hydrated || !pendingImportRef.current) return
    const file = pendingImportRef.current
    pendingImportRef.current = undefined
    handleImportPlan(file)
  }, [handleImportPlan, workspaceStorage.hydrated])

  useLayoutEffect(() => {
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') === true
    const handleDragEnter = (event: DragEvent) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      fileDragDepthRef.current += 1
      setIsFileDragActive(true)
    }
    const handleDragOver = (event: DragEvent) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
    }
    const handleDragLeave = (event: DragEvent) => {
      if (!hasFiles(event)) return
      fileDragDepthRef.current = Math.max(0, fileDragDepthRef.current - 1)
      if (fileDragDepthRef.current === 0) setIsFileDragActive(false)
    }
    const handleDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      fileDragDepthRef.current = 0
      setIsFileDragActive(false)
      const file = event.dataTransfer?.files[0]
      if (!file) return
      if (/\.obj$/i.test(file.name)) {
        setDroppedObjFile(file)
        setIsObjImportOpen(true)
        return
      }
      if (/\.(?:json|ldr|mpd)$/i.test(file.name)) {
        handleImportPlan(file)
        return
      }
      setGenerationFailure(t('error.importFileType'))
    }
    window.addEventListener('dragenter', handleDragEnter)
    window.addEventListener('dragover', handleDragOver)
    window.addEventListener('dragleave', handleDragLeave)
    window.addEventListener('drop', handleDrop)
    return () => {
      window.removeEventListener('dragenter', handleDragEnter)
      window.removeEventListener('dragover', handleDragOver)
      window.removeEventListener('dragleave', handleDragLeave)
      window.removeEventListener('drop', handleDrop)
    }
  }, [handleImportPlan, setGenerationFailure, t])

  const resetWorkspace = () => {
    if (!window.confirm(t('error.resetConfirm'))) return
    setControlledWorldEntityId('')
    pendingImportRef.current = undefined

    generationAbortRef.current?.abort()
    generationAbortRef.current = undefined
    tavernAiAbortRef.current?.abort()
    tavernAiAbortRef.current = undefined
    tavernDirectorAbortRef.current?.abort()
    tavernDirectorAbortRef.current = undefined
    tavernDirectorPlaybackRef.current?.controller.abort()
    tavernDirectorPlaybackRef.current = undefined
    worldScenarioAiAbortRef.current?.abort()
    worldScenarioAiAbortRef.current = undefined
    worldScenarioAiRequestKeyRef.current = ''

    const clearedPlanId = planRef.current.id
    const clearedProjectId = activeProjectId
    void clearWorkspaceDraft().catch(() => setGenerationWarning(t('error.storageUnavailable')))
    if (clearedProjectId) {
      clearStabilityHistory(clearedPlanId, clearedProjectId)
      void import('./lib/stabilitySuite').then(({ clearStabilitySuiteResult }) => clearStabilitySuiteResult(clearedPlanId, clearedProjectId))
    }
    const nextPlan = createEmptyBuildPlan({ title: t('control.planNamePlaceholder') })
    const nextWorld = createEmptyWorldState(nextPlan.id)
    workspaceSession.replace({ plan: nextPlan, world: nextWorld, prompt: '' }, false)
    setScenarioPlaytest(undefined)
    setPlacementSession(undefined)
    setWorldEntityPlacement(undefined)
    setPrompt('')
    selectBrick('')
    setImageName(undefined)
    setImagePreview(undefined)
    setIsGenerating(false)
    setIsTavernAiThinking(false)
    setIsTavernDirectorThinking(false)
    setIsContinuousAiDirectorEnabled(false)
    closeManual()
    clearGenerationFeedback()
  }

  /** A JPEG of the main 3D view, for the agent's detail pass. */
  const captureSceneView = async () => {
    // Let the latest draft render, including geometry that loads asynchronously.
    await new Promise(resolve => setTimeout(resolve, 900))
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const source = viewerRef.current?.querySelector('canvas')
    if (!source || !source.width || !source.height) return undefined
    const width = Math.min(960, source.width)
    const output = document.createElement('canvas')
    output.width = width
    output.height = Math.round(source.height * width / source.width)
    const context = output.getContext('2d')
    if (!context) return undefined
    context.fillStyle = '#eef2f6'
    context.fillRect(0, 0, output.width, output.height)
    context.drawImage(source, 0, 0, output.width, output.height)
    return output.toDataURL('image/jpeg', 0.85)
  }

  const handleGenerate = async () => {
    const input = {
      prompt: prompt.trim() || fallbackPrompt,
      imageName,
      imageDataUrl: imagePreview,
      inventoryOverrides,
      pack: catalogPack === 'minecraft' ? ('minecraft' as const) : ('lego' as const),
    }

    clearGenerationFeedback()

    if (!llmConfigComplete) {
      setIsConfigOpen(true)
      setGenerationFailure(t('error.needLlmConfig'))
      return
    }

    setIsGenerating(true)
    setGenerationPhase('planning')
    setGenerationModule(undefined)
    setAgentStatus(undefined)
    setGenerationPreview(undefined)
    generationAbortRef.current?.abort()
    const requestEpoch = workspaceSession.getEpoch()
    const generationController = new AbortController()
    generationAbortRef.current = generationController

    let shownCount = 0
    let previewPlanId = ''
    const showBuildProgress = async (candidate: BuildPlan) => {
      if (previewPlanId !== candidate.id) { shownCount = 0; previewPlanId = candidate.id }
      for (let count = shownCount + 48; count < candidate.bricks.length + 48; count += 48) {
        generationController.signal.throwIfAborted()
        if (workspaceSession.getEpoch() !== requestEpoch || generationAbortRef.current !== generationController) return
        shownCount = Math.min(count, candidate.bricks.length)
        setGenerationPreview({ ...candidate, frameBricks: candidate.bricks, bricks: candidate.bricks.slice(0, shownCount) })
        await new Promise<void>(resolve => window.setTimeout(resolve, 50))
      }
      generationController.signal.throwIfAborted()
      setGenerationPreview({ ...candidate, frameBricks: candidate.bricks })
    }

    const isCurrentGeneration = () => !generationController.signal.aborted &&
      workspaceSession.getEpoch() === requestEpoch && generationAbortRef.current === generationController
    const assemblyIssues: AssemblyIssue[] = []
    const describeAssemblyIssue = (issue: AssemblyIssue) => t('error.assemblyColors', { name: issue.module, colors: issue.detail })

    let lastDraftAt = 0
    const showDraft = (candidate: BuildPlan) => {
      if (generationController.signal.aborted || workspaceSession.getEpoch() !== requestEpoch || generationAbortRef.current !== generationController) return
      const now = performance.now()
      if (candidate.bricks.length && now - lastDraftAt < 120) return
      lastDraftAt = now
      previewPlanId = candidate.id
      shownCount = candidate.bricks.length
      setGenerationPreview({ ...candidate, frameBricks: candidate.bricks, bricks: candidate.bricks })
    }
    try {
      const verifiedIds = new Set<string>()
      const rememberVerifiedIds = (ids: readonly string[]) => { for (const id of ids) verifiedIds.add(id) }
      const validateCandidate = async (candidate: BuildPlan) => {
        generationController.signal.throwIfAborted()
        setGenerationPhase('validating')
        setGenerationModule(undefined)
        setAgentStatus(undefined)
        const startedAt = performance.now()
        try {
          const result = await getEditorGenerationValidation(candidate, generationController.signal)
          if (!result.repairedLocally || !result.plan || !verifiedIds.size) return result
          const original = new Map(candidate.bricks.map(brick => [brick.id, brick]))
          const repaired = new Map(result.plan.bricks.map(brick => [brick.id, brick]))
          return [...verifiedIds].every(id => JSON.stringify(original.get(id)) === JSON.stringify(repaired.get(id)))
            ? result : { ...result, plan: undefined }
        } finally {
          if (import.meta.env.DEV) performance.measure('brick-flow-generation-validation', { start: startedAt, end: performance.now() })
        }
      }

      const useAgent = llmConfig.buildMode === 'agentic' && input.pack === 'lego'
      const initialPlan = useAgent
        ? await (await import('./lib/agenticBuild/loop')).generateAgenticBuildPlan({
            prompt: input.prompt, config: llmConfig, signal: generationController.signal, locale,
            imageDataUrl: input.imageDataUrl,
            captureView: captureSceneView,
            onFoundationAccepted: rememberVerifiedIds,
            onComponentVerified: rememberVerifiedIds,
            onStatus: status => { if (isCurrentGeneration()) { setAgentStatus(status); setGenerationPhase(status.phase === 'manual' ? 'planning' : 'building') } },
            onProgress: showDraft,
          })
        : await generateLlmBuildPlan({ ...input, config: llmConfig, signal: generationController.signal, locale, onProgress: showBuildProgress, onPhase: phase => { if (isCurrentGeneration()) setGenerationPhase(phase) }, onModuleProgress: progress => { if (isCurrentGeneration()) setGenerationModule(progress) }, onAssemblyIssue: issue => { assemblyIssues.push(issue) } })
      if (generationController.signal.aborted || workspaceSession.getEpoch() !== requestEpoch) return
      let candidatePlan = initialPlan
      let result = await validateCandidate(candidatePlan)
      const firstFailureSummary = summarizeBuildPlanIssues(result.issues, locale)
      const repairBudget = llmConfig.autoRepair
        ? normalizeMaxRepairAttempts(llmConfig.maxRepairAttempts)
        : 0
      let repairAttempts = 0

      while (!useAgent && !result.plan && repairAttempts < repairBudget && isCurrentGeneration()) {
        repairAttempts += 1
        setGenerationPhase('thinking')
        candidatePlan = await generateLlmBuildPlan({
          ...input,
          config: llmConfig,
          signal: generationController.signal,
          locale,
          repairFeedback: summarizeBuildPlanIssues(result.issues, locale),
          previousPlan: candidatePlan,
        })
        result = await validateCandidate(candidatePlan)
      }

      if (generationController.signal.aborted || workspaceSession.getEpoch() !== requestEpoch) return
      if (!result.plan) {
        setGenerationFailure(t('error.generationBlocked', {
          summary: summarizeBuildPlanIssues(result.issues, locale),
        }))
        return
      }

      setPlan(result.plan)
      selectBrick('')
      setGenerationSummary(t('generation.report', {
        pack: t(`control.pack.${input.pack}`),
        bricks: result.plan.bricks.length,
        repairs: repairAttempts + (result.repairedLocally ? 1 : 0),
      }))
      setGenerationManualOffer(true)
      const repairWarning = repairAttempts > 0
        ? t('error.generationRetried', { summary: firstFailureSummary, attempts: repairAttempts })
        : result.repairedLocally
          ? t('error.generationRepaired', { summary: firstFailureSummary })
          : result.issues.length > 0 ? summarizeBuildPlanIssues(result.issues, locale) : ''
      const warning = [...assemblyIssues.map(describeAssemblyIssue), repairWarning].filter(Boolean).join('\n')
      if (warning) setGenerationWarning(warning)
    } catch (error) {
      if (!isCurrentGeneration()) return
      setGenerationFailure(error instanceof Error ? error.message : t('error.generationFailed'))
    } finally {
      if (generationAbortRef.current === generationController) {
        generationAbortRef.current = undefined
        setIsGenerating(false)
        setGenerationModule(undefined)
        setAgentStatus(undefined)
        setGenerationPreview(undefined)
      }
    }
  }

  const cancelGenerate = () => {
    generationAbortRef.current?.abort()
  }

  const getStationarySpatialState = useCallback((bricks: PlacedBrick[], excludedIds: Set<string>) => {
    const excludedKey = [...excludedIds].sort().join('|')
    const cached = stationarySpatialStateCacheRef.current

    if (cached?.excludedKey === excludedKey) {
      let stationaryIndex = 0
      let matches = true

      for (const brick of bricks) {
        if (excludedIds.has(brick.id)) continue
        if (cached.stationaryBricks[stationaryIndex] !== brick) {
          matches = false
          break
        }
        stationaryIndex += 1
      }

      if (matches && stationaryIndex === cached.stationaryBricks.length) {
        return cached
      }
    }

    const stationaryBricks = bricks.filter((brick) => !excludedIds.has(brick.id))
    const nextCache = {
      excludedKey,
      stationaryBricks,
      spatialState: createPlanSpatialState(stationaryBricks),
    }
    stationarySpatialStateCacheRef.current = nextCache
    return nextCache
  }, [])

  const canAcceptBrickPose = (
    currentBrick: PlacedBrick,
    nextBrick: PlacedBrick,
    bricks: PlacedBrick[],
    context?: Record<string, unknown>,
    stationaryData?: StationaryPlanSpatialData,
  ) => {
    if (!isBrickAboveGround(nextBrick)) {
      if (import.meta.env.DEV) {
        console.warn('brick-flow-agent blocked below-ground move', {
          context,
          current: currentBrick,
          attempted: nextBrick,
          ...(bricks.length <= 200 ? { attemptedDiagnostics: getBrickPlacementDiagnostics(nextBrick, bricks) } : {}),
        })
      }
      return false
    }

    const collisionData = stationaryData ?? getStationarySpatialState(bricks, new Set([currentBrick.id]))
    if (!hasBrickCollision(nextBrick, collisionData.stationaryBricks, collisionData.spatialState.collisionIndex)) return true

    const currentOverlapScore = getBrickRawOverlapScore(currentBrick, collisionData.stationaryBricks, collisionData.spatialState.collisionIndex)
    const nextOverlapScore = getBrickRawOverlapScore(nextBrick, collisionData.stationaryBricks, collisionData.spatialState.collisionIndex)
    if (nextOverlapScore < currentOverlapScore - 0.000001) return true

    const blockers = getCollidingBrickIds(nextBrick, collisionData.stationaryBricks, collisionData.spatialState.collisionIndex)
    if (blockers.length > 0) flashBlockedCollisions(blockers)

    if (import.meta.env.DEV) {
      console.warn('brick-flow-agent blocked move', {
        context,
        currentOverlapScore,
        nextOverlapScore,
        current: currentBrick,
        attempted: nextBrick,
        ...(bricks.length <= 200
          ? {
              currentDiagnostics: getBrickPlacementDiagnostics(currentBrick, bricks),
              attemptedDiagnostics: getBrickPlacementDiagnostics(nextBrick, bricks),
            }
          : {}),
      })
    }

    return false
  }

  const canAcceptBrickGroupPose = useCallback((
    nextBricks: PlacedBrick[],
    bricks: PlacedBrick[],
    context?: Record<string, unknown>,
    stationaryData?: StationaryPlanSpatialData,
  ) => {
    if (nextBricks.length === 0) return false

    const belowGroundBricks = nextBricks.filter((brick) => !isBrickAboveGround(brick))
    if (belowGroundBricks.length > 0) {
      if (import.meta.env.DEV) {
        console.warn('brick-flow-agent blocked below-ground group move', {
          context,
          attempted: nextBricks,
          belowGroundBricks,
        })
      }
      return false
    }

    const collisionData = stationaryData ?? getStationarySpatialState(bricks, new Set(nextBricks.map((brick) => brick.id)))
    const hasStationaryOverlap = nextBricks.some((brick) =>
      getBrickRawOverlapScore(brick, collisionData.stationaryBricks, collisionData.spatialState.collisionIndex) > 0
    )
    if (!hasStationaryOverlap) {
      if (context?.rigid === true) return true
      const groupCollisionIndex = createBrickCollisionIndex(nextBricks)
      const hasGroupCollision = nextBricks.some((brick) => hasBrickCollision(brick, nextBricks, groupCollisionIndex))
      if (!hasGroupCollision) return true
    }

    const hasStationaryCollision = nextBricks.some((brick) =>
      hasBrickCollision(brick, collisionData.stationaryBricks, collisionData.spatialState.collisionIndex)
    )
    if (!hasStationaryCollision) {
      if (context?.rigid === true) return true
      const groupCollisionIndex = createBrickCollisionIndex(nextBricks)
      const hasGroupCollision = nextBricks.some((brick) => hasBrickCollision(brick, nextBricks, groupCollisionIndex))
      if (!hasGroupCollision) return true
    }

    if (import.meta.env.DEV) {
      console.warn('brick-flow-agent blocked group move', {
        context,
        attempted: nextBricks,
      })
    }

    return false
  }, [getStationarySpatialState])

  const rotateSelection = (bricks: PlacedBrick[], pivot: PlacedBrick, axis: 'horizontal' | 'vertical', turns: number) => {
    const structure = getExactSelectionStructure(planRef.current, bricks.map(brick => brick.id))
    const reference = getBrickSelectionReference(bricks, structure)
    return rotateRigidBrickGroup(bricks, reference?.brick ?? pivot, axis, turns, reference?.position)
  }
  const rotateBrickGroupHorizontally = (bricks: PlacedBrick[], pivot: PlacedBrick, turns: number) => rotateSelection(bricks, pivot, 'horizontal', turns)
  const rotateBrickGroupVertically = (bricks: PlacedBrick[], pivot: PlacedBrick, turns: number) => rotateSelection(bricks, pivot, 'vertical', turns)
  const [keyboardTransforms, setKeyboardTransforms] = useState<Map<string, BrickSceneTransform>>()
  const keyboardMove = useRef<{ base: BuildPlan; key: string; session: ReturnType<typeof createKeyboardMoveSession> }>()
  const keyboardSelectionKey = activeSelectedIds.join('|')
  const keyboardSelection = useRef(keyboardSelectionKey)
  keyboardSelection.current = keyboardSelectionKey
  useEffect(() => {
    const current = keyboardMove.current
    if (current && (current.base !== plan || current.key !== keyboardSelectionKey)) current.session.cancel()
  }, [plan, keyboardSelectionKey])
  useEffect(() => () => keyboardMove.current?.session.cancel(), [])
  const endKeyboardMove = (cancel = false) => {
    if (cancel) keyboardMove.current?.session.cancel()
    else keyboardMove.current?.session.finish()
  }
  const moveKeyboardGroup = (base: BuildPlan, ids: string[], delta: { xStud?: number; yStud?: number; zStud?: number }) => {
    if (!keyboardMove.current) {
      const idSet = new Set(ids)
      const source = base.bricks.filter(brick => idSet.has(brick.id))
      const key = keyboardSelection.current
      const session: ReturnType<typeof createKeyboardMoveSession> = createKeyboardMoveSession({
        source,
        valid: () => planRef.current === base && keyboardSelection.current === key,
        validate: (from, steps) => getEditorKeyboardMove(base.bricks, from, steps),
        preview: accepted => {
          const a = accepted[0].pose, b = source[0].pose
          const translation = { x: a.xStud - b.xStud, y: a.yStud - b.yStud, z: a.zStud - b.zStud }
          setKeyboardTransforms(new Map(source.map(brick => [brick.id, { translation }])))
        },
        commit: accepted => {
          const byId = new Map(accepted.map(brick => [brick.id, brick]))
          setPlan(current => current === base ? { ...current, bricks: current.bricks.map(brick => byId.get(brick.id) ?? brick) } : current)
        },
        close: () => { if (keyboardMove.current?.session === session) { keyboardMove.current = undefined; setKeyboardTransforms(undefined) } },
        error: error => { console.error('Keyboard movement failed', error) },
      })
      keyboardMove.current = { base, key, session }
    }
    keyboardMove.current.session.move(delta)
  }

  const groupEditPending = useRef(false)
  const queueGroupEdit = (base: BuildPlan, next: PlacedBrick[], reposition: boolean) => {
    if (groupEditPending.current) return
    groupEditPending.current = true
    void getEditorTransform(base.bricks, next, reposition).then(accepted => {
      if (!accepted || planRef.current !== base) return
      const byId = new Map(accepted.map(brick => [brick.id, brick]))
      setPlan(current => current === base ? { ...current, bricks: current.bricks.map(brick => byId.get(brick.id) ?? brick) } : current)
    }).catch(error => { console.error('Group transform failed', error) }).finally(() => { groupEditPending.current = false })
  }

  const canInteract = !!controlledWorldEntity && !firstPersonWatching
  const lookupProp = useMemo(() => canInteract ? createPropLookup(plan.bricks, plan.structures) : undefined,
    [canInteract, plan.bricks, plan.structures])
  const nearbyInteractiveProp = useMemo(() => controlledWorldEntity && lookupProp?.(controlledWorldEntity.transform),
    [controlledWorldEntity, lookupProp])

  const triggerNearbyPropInteraction = useCallback(() => {
    if (!nearbyInteractiveProp) return
    if (nearbyInteractiveProp.kind === 'lantern') {
      const nextLit = !nearbyInteractiveProp.currentlyLit
      const ids = new Set([nearbyInteractiveProp.brickId])
      setPlan(current => updateBrickLights(current, ids, { enabled: nextLit }))
      playLanternToggleSound(nextLit)
      return
    }
    playTempleBellSound()
    window.dispatchEvent(new CustomEvent('brick-flow-bell-ring', {
      detail: { x: nearbyInteractiveProp.x, y: nearbyInteractiveProp.y, z: nearbyInteractiveProp.z },
    }))
  }, [nearbyInteractiveProp, setPlan])

  useEffect(() => {
    if (!nearbyInteractiveProp) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return
      if (event.code !== 'KeyE') return
      if (isTypingElement(event.target)) return
      event.preventDefault()
      triggerNearbyPropInteraction()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [nearbyInteractiveProp, triggerNearbyPropInteraction])

  const batchUpdateBrickLights = useCallback((targetIds: string[], nextLight: BrickEmissiveLight | undefined) => {
    if (isImmersivePlayLocked || targetIds.length === 0) return
    const targetSet = new Set(targetIds)
    setPlan(current => updateBrickLights(current, targetSet, nextLight))
  }, [isImmersivePlayLocked, setPlan])

  const updateBrick = (updated: PlacedBrick) => {
    if (isImmersivePlayLocked) return
    keyboardMove.current?.session.cancel()
    setPlan((current) => {
      const currentBrick = current.bricks.find((brick) => brick.id === updated.id)
      if (!currentBrick) return current
      const selectionIds = getSelectedIdsForPlan(current.bricks)

      if (selectionIds.length > 1 && selectionIds.includes(updated.id)) {
        const selectionIdSet = new Set(selectionIds)
        const colorChanged = updated.color !== currentBrick.color
        const selectedBricks = current.bricks.filter((brick) => selectionIdSet.has(brick.id))
        const deltaRotation = getBrickRotationMatrix(updated.pose).multiply(getBrickRotationMatrix(currentBrick.pose).invert())
        const hasRotation = !isIdentityRotationMatrix(deltaRotation)
        const structure = getExactSelectionStructure(current, selectionIds)
        const reference = getBrickSelectionReference(selectedBricks, structure)
        const rotatedBricks = hasRotation && reference
          ? rotateRigidBrickGroupByMatrix(selectedBricks, deltaRotation, reference.position)
          : selectedBricks
        const rotatedCurrent = rotatedBricks.find((brick) => brick.id === currentBrick.id) ?? currentBrick
        const updatedAnchor = getBrickAssemblyPosition(updated)
        const rotatedAnchor = getBrickAssemblyPosition(rotatedCurrent)
        const currentAnchor = getBrickAssemblyPosition(currentBrick)
        const translationDelta = hasRotation
          ? {
              xStud: updatedAnchor.x - currentAnchor.x,
              yStud: updatedAnchor.y - currentAnchor.y,
              zStud: updatedAnchor.z - currentAnchor.z,
            }
          : {
              xStud: updated.pose.xStud - rotatedCurrent.pose.xStud,
              yStud: updated.pose.yStud - rotatedCurrent.pose.yStud,
              zStud: updated.pose.zStud - rotatedCurrent.pose.zStud,
            }
        const hasTranslation = Math.abs(translationDelta.xStud) > 1e-9 || Math.abs(translationDelta.yStud) > 1e-9 || Math.abs(translationDelta.zStud) > 1e-9
        // When rotating without translating, keep the assembly reference fixed (avoid drift from anchor rounding).
        const effectiveDelta = hasRotation && !hasTranslation
          ? { xStud: 0, yStud: 0, zStud: 0 }
          : hasRotation
            ? {
                xStud: updatedAnchor.x - rotatedAnchor.x,
                yStud: updatedAnchor.y - rotatedAnchor.y,
                zStud: updatedAnchor.z - rotatedAnchor.z,
              }
            : translationDelta
        const nextBricks = rotatedBricks
          .map((brick) => ({
            ...brick,
            color: colorChanged && brickById.get(brick.brickId)?.colors.includes(updated.color)
              ? updated.color
              : brick.color,
            pose: hasTranslation ? translateBrickPose(brick.pose, effectiveDelta) : brick.pose,
          }))
        if (current.bricks.length >= 800 && typeof Worker !== 'undefined') { queueGroupEdit(current, nextBricks, hasRotation); return current }
        const stationaryData = getStationarySpatialState(current.bricks, selectionIdSet)
        if (!canAcceptBrickGroupPose(nextBricks, current.bricks, { action: 'updateBrickGroup', rigid: true }, stationaryData)) return current
        const nextBrickById = new Map(nextBricks.map((brick) => [brick.id, brick]))

        return {
          ...current,
          bricks: current.bricks.map((brick) => nextBrickById.get(brick.id) ?? brick),
        }
      }

      const stationaryData = getStationarySpatialState(current.bricks, new Set([currentBrick.id]))
      const nextBrick = isAutoSnapEnabled
        ? snapBrickToPlan(updated, stationaryData.stationaryBricks, { previousBrick: currentBrick, spatialState: stationaryData.spatialState })
        : updated
      if (currentBrick.brickId === 'minecraft-oak-door' &&
        currentBrick.voxelState?.open !== nextBrick.voxelState?.open &&
        !isVoxelDoorStateClear(nextBrick, stationaryData.stationaryBricks)) return current
      if (!canAcceptBrickPose(currentBrick, nextBrick, current.bricks, { action: 'updateBrick' }, stationaryData)) return current

      return {
        ...current,
        bricks: current.bricks.map((brick) => (brick.id === updated.id ? nextBrick : brick)),
      }
    })
  }

  const beginNewBrickPlacement = (brickId: string, preferredColor?: BrickColor) => {
    if (isImmersivePlayLocked) return
    const definition = brickById.get(brickId)
    if (!definition) return
    const inventory = getEffectiveInventory(brickId, definition.inventory, inventoryOverrides)
    if (isInventoryLimited(inventory) && (brickCounts[brickId] ?? 0) >= inventory) {
      setGenerationFailure(t('error.inventoryLimit', { name: definition.name, inventory }))
      return
    }
    const nextBrick = synchronizeVoxelBlockStates([
      makeBrick(brickId, preferredColor ?? getDefaultBrickColor(definition), 0, 0, 0),
    ])[0]
    const stationaryData = getStationarySpatialState(planRef.current.bricks, new Set())
    const previewBricks = dropBrickGroupAtPoint(
      [nextBrick],
      nextBrick.id,
      { x: 0, z: 0 },
      stationaryData,
    ) ?? [nextBrick]
    placementPointerKeyRef.current = ''
    setWorldEntityPlacement(undefined)
    setPlacementSession({
      kind: 'new',
      anchorBrickId: nextBrick.id,
      sourceBricks: [nextBrick],
      previewBricks,
    })
  }

  const buildNpcPlacementBatch = useCallback((
    template: WorldEntity,
    center: { x: number; z: number },
    count: WorldEntityBatchCount,
    existingEntities: readonly WorldEntity[],
  ) => buildWorldEntityBatchPreview(
    template,
    center,
    count,
    existingEntities,
    (candidate, point) => isWorldEntityGroundPointBlockedByBricks(candidate, point, planRef.current.bricks),
    getWorldGroundBounds(planRef.current.bricks),
  ), [planRef])

  const beginWorldEntityPlacement = useCallback((definitionId: string, options?: { continuous?: boolean }) => {
    if (isImmersivePlayLocked) return
    const definition = worldEntityDefinitionById.get(definitionId)
    if (!definition) return
    const template = copyWorldEntityToClipboard(createWorldEntity(localizeWorldEntityDefinition(definition, locale), {
      factionId: npcPlacementFaction,
      existingNames: worldRef.current.entities.map((candidate) => candidate.name),
    }))
    const center = { x: template.transform.x, z: template.transform.z }
    const entities = buildNpcPlacementBatch(template, center, npcPlacementBatchCount, worldRef.current.entities)
    if (entities.length === 0) return
    placementPointerKeyRef.current = ''
    setClipboardNotice(undefined)
    setPlacementSession(undefined)
    setWorldEntityPlacement({
      template,
      entities,
      center,
      count: npcPlacementBatchCount,
      continuous: options?.continuous ?? true,
    })
  }, [buildNpcPlacementBatch, isImmersivePlayLocked, locale, npcPlacementBatchCount, npcPlacementFaction, setPlacementSession, worldRef])

  const handleNpcPlacementFactionChange = useCallback((faction: WorldEntityFactionOption) => {
    setNpcPlacementFaction(faction)
    setWorldEntityPlacement((current) => {
      if (!current) return current
      const nextTemplate: WorldEntity = { ...current.template, factionId: faction }
      const entities = buildNpcPlacementBatch(nextTemplate, current.center, current.count, worldRef.current.entities)
      return entities.length > 0 ? { ...current, template: nextTemplate, entities } : current
    })
  }, [buildNpcPlacementBatch, worldRef])

  const handleNpcPlacementBatchCountChange = useCallback((count: WorldEntityBatchCount) => {
    setNpcPlacementBatchCount(count)
    setWorldEntityPlacement((current) => {
      if (!current) return current
      const entities = buildNpcPlacementBatch(current.template, current.center, count, worldRef.current.entities)
      return entities.length > 0 ? { ...current, count, entities } : current
    })
  }, [buildNpcPlacementBatch, worldRef])

  const beginSelectedPlacement = useCallback((brickId: string, point: { x: number; z: number }) => {
    if (placementSession || worldEntityPlacement || !activeSelectedIds.includes(brickId)) return
    const selectedIdSet = new Set(activeSelectedIds)
    const sourceBricks = planRef.current.bricks.filter((brick) => selectedIdSet.has(brick.id))
    if (sourceBricks.length === 0) return
    const background = canBackgroundDrop(sourceBricks, planRef.current.bricks.length)
    const dragPointerOffset = getBrickGroupDragPointerOffset(sourceBricks, brickId, point)
    const anchoredPoint = offsetBrickGroupDragPoint(point, dragPointerOffset)
    const previewBricks = background ? sourceBricks : dropBrickGroupAtPoint(
      sourceBricks, brickId, anchoredPoint, getStationarySpatialState(planRef.current.bricks, selectedIdSet),
    ) ?? sourceBricks
    placementPointerKeyRef.current = `${normalizeHorizontalStud(anchoredPoint.x)}:${normalizeHorizontalStud(anchoredPoint.z)}`
    setPlacementSession({
      kind: 'move',
      anchorBrickId: brickId,
      sourceBricks,
      previewBricks,
      dragPointerOffset,
      backgroundDropPoint: background ? anchoredPoint : undefined,
    })
  }, [activeSelectedIds, getStationarySpatialState, placementSession, planRef, setPlacementSession, worldEntityPlacement])

  const updatePlacementPoint = useCallback((point: VoxelPlacementSurface) => {
    const surfaceY = normalizeYStud(point.normalY < -0.5 ? 0 : point.y)
    const pointerKey = `${normalizeHorizontalStud(point.x)}:${normalizeYStud(point.y)}:${normalizeHorizontalStud(point.z)}:${point.normalX},${point.normalY},${point.normalZ}`
    if (placementPointerKeyRef.current === pointerKey) return
    placementPointerKeyRef.current = pointerKey
    setPlacementSession((current) => {
      if (!current) return current
      if (current.backgroundDropPoint) {
        const anchored = offsetBrickGroupDragPoint(point, current.dragPointerOffset)
        const anchor = current.sourceBricks.find(brick => brick.id === current.anchorBrickId)!
        const frame = getBrickWorldFrame(brickById.get(anchor.brickId)!, anchor.pose)
        const snapped = { x: frame.x + roundToGrid(anchored.x - frame.x, STUD_PITCH_WORLD), z: frame.z + roundToGrid(anchored.z - frame.z, STUD_PITCH_WORLD) }
        if (snapped.x === current.backgroundDropPoint.x && snapped.z === current.backgroundDropPoint.z && surfaceY === current.backgroundDropPoint.surfaceY) return current
        return { ...current, backgroundDropPoint: { ...snapped, surfaceY } }
      }
      const excludedIds = current.kind === 'move'
        ? new Set(current.sourceBricks.map((brick) => brick.id))
        : new Set<string>()
      const stationaryData = getStationarySpatialState(planRef.current.bricks, excludedIds)
      const sourceShape = current.kind === 'new' && current.sourceBricks.length === 1
        ? brickById.get(current.sourceBricks[0].brickId)?.voxelVisual?.shape
        : undefined
      const surfaceDropPoint = sourceShape === 'slab' && Math.abs(point.normalY) < 0.5
        ? { ...point, x: point.x + point.normalX * 0.51, z: point.z + point.normalZ * 0.51 }
        : point
      const anchoredPoint = offsetBrickGroupDragPoint(surfaceDropPoint, current.dragPointerOffset)
      const dropPoint = current.sourceBricks.every(brick => brickById.get(brick.brickId)?.pack === 'lego')
        ? { ...anchoredPoint, surfaceY }
        : anchoredPoint
      const droppedBricks = dropBrickGroupAtPoint(
        current.sourceBricks,
        current.anchorBrickId,
        dropPoint,
        stationaryData,
      )
      if (!droppedBricks) return current
      const surfaceAdjustedBricks = current.kind === 'new' && current.sourceBricks.length === 1 && !current.isPaste
        ? applyVoxelPlacementSurface(droppedBricks, point)
        : droppedBricks
      const previewIdSet = new Set(surfaceAdjustedBricks.map((brick) => brick.id))
      const contextualBricks = synchronizeVoxelBlockStates([
        ...stationaryData.stationaryBricks,
        ...surfaceAdjustedBricks,
      ]).filter((brick) => previewIdSet.has(brick.id))
      // When contextual voxel rules change no piece, either validation branch
      // selects the identical dropped poses, which already passed the exact
      // drop collision test. Avoid repeating it on every pointer move.
      const contextChanged = contextualBricks.length !== droppedBricks.length || contextualBricks.some((brick, index) => brick !== droppedBricks[index])
      const previewBricks = contextChanged && canAcceptBrickGroupPose(
        contextualBricks,
        planRef.current.bricks,
        { action: 'voxelPlacementContext' },
        stationaryData,
      ) ? contextualBricks : droppedBricks
      return { ...current, previewBricks }
    })
    setWorldEntityPlacement((current) => {
      if (!current) return current
      const center = {
        x: normalizeHorizontalStud(point.x),
        z: normalizeHorizontalStud(point.z),
      }
      const entities = buildNpcPlacementBatch(current.template, center, current.count, worldRef.current.entities)
      if (entities.length === 0) return current
      return { ...current, center, entities }
    })
  }, [buildNpcPlacementBatch, canAcceptBrickGroupPose, getStationarySpatialState, planRef, setPlacementSession, worldRef])

  const backgroundDropSource = placementSession?.sourceBricks
  const backgroundDropAnchor = placementSession?.anchorBrickId
  const backgroundDropPoint = placementSession?.backgroundDropPoint

  const activeHotbarSlot = !firstPersonWatching && firstPersonMode === 'build' && thirdPersonHotbar.length > 0
    ? thirdPersonHotbar[Math.min(thirdPersonHotbarIndex, thirdPersonHotbar.length - 1)]
    : undefined

  const firstPersonHeldBrick = useMemo<PlacedBrick | undefined>(() => {
    if (!activeControlledWorldEntityId || !activeHotbarSlot) return undefined
    const base = makeBrick(activeHotbarSlot.brickId, activeHotbarSlot.color, 0, 0, 0, firstPersonBrickRotation)
    return synchronizeVoxelBlockStates([base])[0]
  }, [activeControlledWorldEntityId, activeHotbarSlot, firstPersonBrickRotation])

  const firstPersonPreviewBricks = useMemo<PlacedBrick[]>(() => {
    if (!activeControlledWorldEntityId || !firstPersonHeldBrick || !firstPersonPreviewSurface) return []
    const stationaryData = getStationarySpatialState(plan.bricks, new Set())
    const surfaceY = normalizeYStud(firstPersonPreviewSurface.normalY < -0.5 ? 0 : firstPersonPreviewSurface.y)
    const def = brickById.get(firstPersonHeldBrick.brickId)

    // For LEGO bricks aimed at an existing structure, try exact connector/stud snapping
    // directly at the unrounded raycast hit point first so angled & off-grid studs align flush.
    if (def?.pack === 'lego' && firstPersonPreviewSurface.y > 0.02) {
      const heldFrame = getBrickWorldFrame(def, firstPersonHeldBrick.pose)
      for (const yOffset of [0, -0.12]) {
        const rawCandidate: PlacedBrick = {
          ...firstPersonHeldBrick,
          pose: {
            ...firstPersonHeldBrick.pose,
            xStud: firstPersonPreviewSurface.x - heldFrame.x,
            yStud: Math.max(0, firstPersonPreviewSurface.y + yOffset),
            zStud: firstPersonPreviewSurface.z - heldFrame.z,
          },
        }
        const snapped = snapBrickToPlan(rawCandidate, stationaryData.stationaryBricks, {
          spatialState: stationaryData.spatialState,
        })
        if (
          snapped !== rawCandidate
          && isBrickAboveGround(snapped)
          && !hasBrickCollision(snapped, stationaryData.stationaryBricks, stationaryData.spatialState.collisionIndex)
        ) {
          return [snapped]
        }
      }
    }

    const dropPoint = def?.pack === 'lego'
      ? { x: firstPersonPreviewSurface.x, z: firstPersonPreviewSurface.z, surfaceY }
      : { x: firstPersonPreviewSurface.x, z: firstPersonPreviewSurface.z }
    const dropped = dropBrickGroupAtPoint([firstPersonHeldBrick], firstPersonHeldBrick.id, dropPoint, stationaryData)
    if (!dropped || dropped.length === 0) return []
    if (def?.pack === 'lego' && dropped.length === 1) {
      const snappedDropped = snapBrickToPlan(dropped[0], stationaryData.stationaryBricks, {
        spatialState: stationaryData.spatialState,
      })
      if (
        snappedDropped !== dropped[0]
        && isBrickAboveGround(snappedDropped)
        && !hasBrickCollision(snappedDropped, stationaryData.stationaryBricks, stationaryData.spatialState.collisionIndex)
      ) {
        return [snappedDropped]
      }
    }
    const adjusted = applyVoxelPlacementSurface(dropped, firstPersonPreviewSurface)
    const previewIdSet = new Set(adjusted.map((brick) => brick.id))
    const contextual = synchronizeVoxelBlockStates([
      ...stationaryData.stationaryBricks,
      ...adjusted,
    ]).filter((brick) => previewIdSet.has(brick.id))
    return contextual.length === adjusted.length ? contextual : adjusted
  }, [activeControlledWorldEntityId, firstPersonHeldBrick, firstPersonPreviewSurface, getStationarySpatialState, plan.bricks])

  const firstPersonPreviewBricksRef = useRef<PlacedBrick[]>([])
  firstPersonPreviewBricksRef.current = firstPersonPreviewBricks

  const handleFirstPersonPlacePreviewBrick = useCallback(() => {
    const preview = firstPersonPreviewBricksRef.current[0]
    if (!preview) return
    const placed: PlacedBrick = {
      ...preview,
      id: makeBrick(preview.brickId, preview.color, 0, 0, 0).id,
    }
    setPlan((current) => ({
      ...current,
      bricks: [...current.bricks, placed],
      steps: [
        ...current.steps,
        ...createSingleBrickSteps([placed]),
      ],
    }))
    const placedDef = brickById.get(placed.brickId)
    playBrickPlaceSound(placedDef ? placedDef.footprint.widthStuds * placedDef.footprint.depthStuds : 4)
  }, [setPlan])

  const handleFirstPersonRotateHeldBrick = useCallback(() => {
    setFirstPersonBrickRotation((current) => ((current + 1) % 4) as 0 | 1 | 2 | 3)
    playBrickRotateSound()
  }, [])

  const handleThirdPersonPlaceBrickAt = useCallback((point: { x: number; y: number; z: number }) => {
    const slot = activeHotbarSlot
    if (!slot) return
    const nextBrick = synchronizeVoxelBlockStates([
      makeBrick(slot.brickId, slot.color, 0, 0, 0, firstPersonBrickRotation),
    ])[0]
    const stationaryData = getStationarySpatialState(planRef.current.bricks, new Set())
    const dropped = dropBrickGroupAtPoint(
      [nextBrick],
      nextBrick.id,
      { x: point.x, z: point.z, surfaceY: normalizeYStud(point.y) },
      stationaryData,
    )
    if (!dropped || dropped.length === 0) return
    const placed = dropped[0]
    setPlan((current) => ({
      ...current,
      bricks: [...current.bricks, placed],
      steps: [
        ...current.steps,
        ...createSingleBrickSteps([placed]),
      ],
    }))
    const placedDef = brickById.get(placed.brickId)
    playBrickPlaceSound(placedDef ? placedDef.footprint.widthStuds * placedDef.footprint.depthStuds : 4)
  }, [activeHotbarSlot, firstPersonBrickRotation, getStationarySpatialState, planRef, setPlan])

  const placementGhostOffset = useMemo(() => {
    if (!placementSession?.backgroundDropPoint) return undefined
    const anchor = placementSession.previewBricks.find(brick => brick.id === placementSession.anchorBrickId) ?? placementSession.previewBricks[0]
    const definition = anchor ? brickById.get(anchor.brickId) : undefined
    if (!anchor || !definition) return undefined
    const frame = getBrickWorldFrame(definition, anchor.pose)
    const dx = roundToGrid(placementSession.backgroundDropPoint.x - frame.x, STUD_PITCH_WORLD)
    const dz = roundToGrid(placementSession.backgroundDropPoint.z - frame.z, STUD_PITCH_WORLD)
    if (Math.abs(dx) < 1e-4 && Math.abs(dz) < 1e-4) return undefined
    return { x: dx, y: 0, z: dz }
  }, [placementSession])
  useEffect(() => {
    if (!backgroundDropPoint || !backgroundDropSource || !backgroundDropAnchor || placementSessionRef.current?.backgroundDropPoint !== backgroundDropPoint) return
    let canceled = false
    getEditorDrop(plan.bricks, backgroundDropSource, backgroundDropAnchor, backgroundDropPoint).then(previewBricks => {
      if (canceled || !previewBricks) return
      setPlacementSession(current => current?.sourceBricks === backgroundDropSource && current.backgroundDropPoint === backgroundDropPoint
        ? { ...current, previewBricks } : current)
    }).catch(() => {
      if (!canceled) setGenerationFailure(t('error.geometryLoad'))
    })
    return () => { canceled = true }
  }, [backgroundDropAnchor, backgroundDropPoint, backgroundDropSource, placementSessionRef, plan.bricks, setGenerationFailure, setPlacementSession, t])

  const cancelPlacement = useCallback(() => {
    placementPointerKeyRef.current = ''
    setPlacementSession(undefined)
    setWorldEntityPlacement(undefined)
  }, [setPlacementSession])

  const confirmPlacement = useCallback(async () => {
    let session = placementSessionRef.current
    if (!session) return
    if (session.backgroundDropPoint) {
      const sourcePlan = planRef.current.bricks
      try {
        const previewBricks = await getEditorDrop(sourcePlan, session.sourceBricks, session.anchorBrickId, session.backgroundDropPoint)
        const latest = placementSessionRef.current
        // A moved pointer, cancellation, undo or another plan invalidates the
        // pending confirmation. Never commit an older worker response.
        if (!previewBricks || latest?.sourceBricks !== session.sourceBricks || latest.backgroundDropPoint !== session.backgroundDropPoint || planRef.current.bricks !== sourcePlan) return
        session = { ...session, previewBricks }
      } catch {
        setGenerationFailure(t('error.geometryLoad'))
        return
      }
    }
    const previewById = new Map(session.previewBricks.map(brick => [brick.id, brick]))
    const futureBricks = session.kind === 'move'
      ? planRef.current.bricks.map((brick) => previewById.get(brick.id) ?? brick)
      : [...planRef.current.bricks, ...session.previewBricks]
    if (session.previewBricks.some((brick) => !isVoxelPlantSupported(brick, futureBricks))) {
      setGenerationFailure(t('error.voxelPlantSupport'))
      return
    }
    const placedIds = session.previewBricks.map((brick) => brick.id)
    const placedIdSet = new Set(placedIds)

    setPlan((current) => {
      if (session.kind === 'move') {
        const previewById = new Map(session.previewBricks.map((brick) => [brick.id, brick]))
        return {
          ...current,
          bricks: current.bricks.map((brick) => previewById.get(brick.id) ?? brick),
        }
      }

      return session.previewBricks.reduce(
        (nextPlan, brick) => addBrickToManualStep(
          { ...nextPlan, bricks: [...nextPlan.bricks, brick] },
          brick.id,
          manualStepTitle,
          manualStepDescription,
        ),
        current,
      )
    })
    setSelectedId(placedIds.at(-1) ?? '')
    setSelectedGroupIds(placedIdSet.size > 1 ? placedIds : [])
    placementPointerKeyRef.current = ''
    setPlacementSession(undefined)
    if (session.previewBricks.length > 3) {
      playBrickAssembleChord()
    } else {
      const lead = session.previewBricks[0]
      const leadDef = lead ? brickById.get(lead.brickId) : undefined
      playBrickPlaceSound(leadDef ? leadDef.footprint.widthStuds * leadDef.footprint.depthStuds : 4)
    }
  }, [manualStepDescription, manualStepTitle, placementSessionRef, planRef, setGenerationFailure, setPlacementSession, setPlan, t])

  const confirmActivePlacement = useCallback(() => {
    if (worldEntityPlacement) {
      const placedEntities = buildNpcPlacementBatch(
        worldEntityPlacement.template,
        worldEntityPlacement.center,
        worldEntityPlacement.count,
        worldRef.current.entities,
      )
      if (placedEntities.length === 0) return
      const nextWorldEntities = [...worldRef.current.entities, ...placedEntities]
      editWorld((current) => ({
        ...current,
        entities: [...current.entities, ...placedEntities],
      }))
      placementPointerKeyRef.current = ''
      setSelectedId('')
      setSelectedGroupIds([])
      setSelectedWorldEntityId(placedEntities[placedEntities.length - 1].id)
      if (worldEntityPlacement.continuous) {
        const nextPreview = buildNpcPlacementBatch(
          worldEntityPlacement.template,
          worldEntityPlacement.center,
          worldEntityPlacement.count,
          nextWorldEntities,
        )
        setWorldEntityPlacement(nextPreview.length > 0
          ? { ...worldEntityPlacement, entities: nextPreview }
          : undefined)
      } else {
        setWorldEntityPlacement(undefined)
      }
      return
    }
    confirmPlacement()
  }, [buildNpcPlacementBatch, confirmPlacement, editWorld, worldEntityPlacement, worldRef])

  const confirmActivePlacementRef = useRef(confirmActivePlacement)
  confirmActivePlacementRef.current = confirmActivePlacement
  const confirmDraggedPlacement = useCallback(() => {
    confirmActivePlacementRef.current()
  }, [])

  const updateWorldEntity = useCallback((updated: WorldEntity) => {
    if (isImmersivePlayLocked) return
    editWorld((current) => ({
      ...current,
      entities: current.entities.map((entity) => entity.id === updated.id ? updated : entity),
    }))
  }, [editWorld, isImmersivePlayLocked])

  const updateWorldScenario = useCallback((updated: WorldState['scenarios'][number]) => {
    editWorld((current) => ({
      ...current,
      scenarios: current.scenarios.map((scenario) => scenario.id === updated.id ? updated : scenario),
    }))
  }, [editWorld])

  const addAuthoredWorldScenario = useCallback((scenario: WorldState['scenarios'][number]) => {
    editWorld((current) => ({
      ...current,
      scenarios: [...current.scenarios, scenario],
    }))
  }, [editWorld])

  const deleteAuthoredWorldScenario = useCallback((scenarioId: string) => {
    editWorld((current) => ({
      ...current,
      scenarios: current.scenarios.filter((scenario) => scenario.id !== scenarioId),
      entities: current.entities.map((entity) => entity.storylineId === scenarioId
        ? { ...entity, storylineId: undefined }
        : entity),
    }))
  }, [editWorld])

  const setWorldTargetVisibility = useCallback((target: WorldState['hiddenTargets'][number], visible: boolean) => {
    const key = `${target.kind}:${target.id}`
    editWorld((current) => ({
      ...current,
      hiddenTargets: visible
        ? current.hiddenTargets.filter((item) => `${item.kind}:${item.id}` !== key)
        : current.hiddenTargets.some((item) => `${item.kind}:${item.id}` === key)
          ? current.hiddenTargets
          : [...current.hiddenTargets, target],
      entities: !visible && target.kind === 'entity'
        ? current.entities.map((entity) => entity.id === target.id ? {
            ...entity,
            activeCommand: undefined,
            commandQueue: [],
            speech: undefined,
            behaviorState: 'idle' as const,
            navigation: { status: 'idle' as const, path: [], pathIndex: 0 },
          } : entity)
        : current.entities,
    }))
  }, [editWorld])

  const updateAllWorldEntityControllers = useCallback((controller: WorldEntityControllerKind) => {
    if (isImmersivePlayLocked) return
    editWorld((current) => changeAllWorldEntityControllers(current, controller))
  }, [editWorld, isImmersivePlayLocked])

  const confirmStoryDeletion = useCallback((ids: Set<string>) => {
    const affected = deletionImpact(worldRef.current, planRef.current, ids)
    if (!affected.length) return true
    const names = affected.join('、')
    return window.confirm(locale === 'zh-CN'
      ? `删除后，以下剧情线将失去引用，可能无法继续。仍要删除吗？\n${names}`
      : `Deleting this selection may break the following storylines. Continue?\n${names}`)
  }, [locale, worldRef, planRef])

  const deleteWorldEntity = useCallback((entityId: string) => {
    if (isImmersivePlayLocked || !confirmStoryDeletion(new Set([entityId]))) return
    editWorld((current) => {
      const withoutPartyMembership = leaveWorldParty(current, entityId)
      return {
        ...withoutPartyMembership,
        entities: withoutPartyMembership.entities.filter((entity) => entity.id !== entityId),
      }
    })
    setSelectedWorldEntityId((current) => current === entityId ? '' : current)
    setControlledWorldEntityId((current) => current === entityId ? '' : current)
  }, [confirmStoryDeletion, editWorld, isImmersivePlayLocked, setControlledWorldEntityId])

  const issuePlayerWorldCommand = useCallback((entityId: string, command: WorldEntityCommand) => {
    const currentWorld = worldRef.current
    const actor = currentWorld.entities.find((entity) => entity.id === entityId)
    if (!actor || !canPlayerIssueOrderToWorldEntity(actor, resolveWorldSettings(currentWorld))) return false
    // Re-check at click time: a hit may have downed the actor since the dock rendered.
    if (actor.essential && isWorldEntityDowned(actor, currentWorld.elapsedSeconds) && command.type !== 'stop') return false
    const currentPlan = planRef.current
    const currentHidden = createWorldHiddenTargetIndex(currentWorld.hiddenTargets, currentPlan.structures ?? [])
    if (currentHidden.hiddenEntityIds.has(entityId)) return false
    const result = issueWorldEntityCommand(
      currentWorld,
      entityId,
      command,
      (target) => target.kind === 'entity'
        ? currentWorld.entities.some((entity) => entity.id === target.id && (
            command.type === 'revive'
              ? (entity.health <= 0 || isWorldEntityDowned(entity, currentWorld.elapsedSeconds))
              : entity.health > 0
          ) && !currentHidden.hiddenEntityIds.has(target.id))
        : target.kind === 'structure'
          ? (currentPlan.structures ?? []).some((structure) => structure.id === target.id && (
              !currentHidden.hiddenStructureIds.has(structure.id)
            ))
          : target.kind === 'brick'
            ? currentPlan.bricks.some((brick) => brick.id === target.id && (
                !currentHidden.hiddenBrickIds.has(brick.id)
              ))
            : target.kind === 'waypoint' && target.id.startsWith('point:')
              ? (() => {
                  const coords = target.id.slice('point:'.length).split(',').map(Number)
                  return coords.length === 3 && coords.every(Number.isFinite)
                })()
              : false,
      'replace',
    )
    if (!result.ok) return false
    setWorld(advanceWorldScenarios(result.world, { enableAi: llmConfigComplete, plan: planRef.current }))
    return true
  }, [llmConfigComplete, planRef, setWorld, worldRef])

  const generateTavernStory = useCallback((focusEntityId?: string) => {
    setWorld((current) => addWorldStory(current, createLocalTavernStory(current, locale, focusEntityId)))
  }, [locale, setWorld])

  const runTavernActivity = useCallback((activity: TavernActivityKind, focusEntityId?: string) => {
    const result = playTavernActivity(worldRef.current, activity, locale, focusEntityId)
    if (!result) return undefined

    setWorld(result.world)
    return result
  }, [locale, setWorld, worldRef])

  const runAiTavernActivity = useCallback(async (activity: TavernActivityKind, focusEntityId?: string) => {
    if (!llmConfigComplete || isTavernAiThinking) return undefined
    const requestEpoch = workspaceSession.getEpoch()
    const startingWorld = worldRef.current
    const base = playTavernActivity(startingWorld, activity, locale, focusEntityId)
    if (!base) return undefined

    setWorld(base.world)
    tavernAiAbortRef.current?.abort()
    const controller = new AbortController()
    tavernAiAbortRef.current = controller
    setIsTavernAiThinking(true)
    try {
      const response = await requestTavernAiActivity({
        world: startingWorld,
        activity,
        base,
        config: llmConfig,
        locale,
        signal: controller.signal,
      })
      if (controller.signal.aborted || workspaceSession.getEpoch() !== requestEpoch || worldRef.current.id !== startingWorld.id) return undefined
      const result = applyTavernAiResponse(worldRef.current, base, response)

      setWorld(result.world)
      return result
    } catch {
      if (controller.signal.aborted) return undefined
      return {
        ...base,
        world: worldRef.current,
        notice: locale === 'zh-CN'
          ? 'AI 主持暂时离席，已保留本地结果。'
          : 'The AI host stepped away; the local result was kept.',
      }
    } finally {
      if (tavernAiAbortRef.current === controller) {
        tavernAiAbortRef.current = undefined
        setIsTavernAiThinking(false)
      }
    }
  }, [isTavernAiThinking, llmConfig, llmConfigComplete, locale, setWorld, workspaceSession, worldRef])

  const compactTavernDirectorHistory = useCallback(async ({
    currentRequest = '',
    signal,
  }: {
    currentRequest?: string
    signal?: AbortSignal
  } = {}) => {
    const requestEpoch = workspaceSession.getEpoch()
    const contextWorld = worldRef.current
    const compactionPlan = planDirectorCompaction({
      systemPrompt: tavernDirectorSystemPrompt,
      memory: contextWorld.narrative.directorMemory,
      turns: contextWorld.narrative.directorTurns,
      currentRequest,
    })
    if (!compactionPlan?.candidateTurns.length) return { compactedTurns: 0, triggered: false }
    let summary = ''
    if (llmConfigComplete) {
      try {
        const compacted = await requestLlmJsonContent({
          config: llmConfig,
          systemPrompt: 'You compact interactive story history into durable factual memory. Return JSON only.',
          userPrompt: buildDirectorCompactionPrompt(
            contextWorld.narrative.directorMemory,
            compactionPlan.candidateTurns,
            locale,
          ),
          locale,
          signal,
          temperature: 0.1,
          maxTokens: 1_600,
        })
        summary = parseDirectorCompactionSummary(compacted)
      } catch (error) {
        if (signal?.aborted) throw error
      }
    }
    if (!summary) {
      summary = createFallbackDirectorSummary(
        contextWorld.narrative.directorMemory,
        compactionPlan.candidateTurns,
        locale,
      )
    }
    if (signal?.aborted || workspaceSession.getEpoch() !== requestEpoch || worldRef.current.id !== contextWorld.id) return { compactedTurns: 0, triggered: false }
    const throughTurn = compactionPlan.candidateTurns[compactionPlan.candidateTurns.length - 1]
    if (!summary || !throughTurn) return { compactedTurns: 0, triggered: false }
    const latestWorld = worldRef.current
    const previousMemory = latestWorld.narrative.directorMemory
    const memory = createDirectorMemoryCheckpoint({
      memory: previousMemory,
      summary,
      throughTurnId: throughTurn.id,
      compactedTurnCount: compactionPlan.candidateTurns.length,
      updatedAtSeconds: latestWorld.elapsedSeconds,
    })
    const compactedWorld = {
      ...latestWorld,
      narrative: {
        ...latestWorld.narrative,
        directorMemory: memory,
      },
    }

    setWorld(compactedWorld)
    return { compactedTurns: compactionPlan.candidateTurns.length, triggered: true, memory }
  }, [llmConfig, llmConfigComplete, locale, setWorld, workspaceSession, worldRef])

  const runTavernDirectorTurn = useCallback(async (
    playerText: string,
    recentEntries: TavernDirectorEntry[],
    onEntry: (entry: TavernDirectorEntry) => void,
    onProgress: (progress: { reasoningDelta?: string; preview?: TavernDirectorStreamPreview }) => void,
  ) => {
    if (!llmConfigComplete) throw new Error(locale === 'zh-CN' ? 'LLM 配置不完整。' : 'LLM configuration is incomplete.')
    if (isTavernDirectorThinking) throw new Error(locale === 'zh-CN' ? '上一轮剧情仍在演绎。' : 'The previous story turn is still running.')
    void recentEntries
    const previousPlayback = tavernDirectorPlaybackRef.current
    tavernDirectorAbortRef.current?.abort()
    const controller = new AbortController()
    tavernDirectorAbortRef.current = controller
    return aiTasks.run('director', controller.signal, async taskSignal => {
    taskSignal.addEventListener('abort', () => controller.abort(), { once: true })
    aiTasks.bind(taskSignal, controller.signal)
    const playbackStart = previousPlayback
      ? {
          world: worldRef.current.paused ? worldRef.current : { ...worldRef.current, paused: true },
          session: previousPlayback.session,
        }
      : beginWorldDirectorPlayback(worldRef.current)
    const playback = {
      controller,
      session: playbackStart.session,
      simulationStarted: false,
    }
    tavernDirectorPlaybackRef.current = playback
    if (playbackStart.world !== worldRef.current) {

      setWorld(playbackStart.world)
    }
    setIsTavernDirectorThinking(true)
    const requestPlan = planRef.current
    let eventCount = 0
    let requestMessage = ''
    let responseMessage = ''
    let contextStats: WorldDirectorTurn['contextStats']
    let validationIssues: WorldDirectorTurn['validationIssues']
    let streamFinished = false
    let lastDialogueEntryIndex = 0
    let lastDialogue: Extract<TavernDirectorEvent, { type: 'dialogue' }> | undefined
    const sequenceRunner = createWorldDirectorSequenceRunner({
      getWorld: () => worldRef.current,
      setWorld: (nextWorld) => {
        if (controller.signal.aborted) return
        setWorld(nextWorld)
      },
      readPlan: () => planRef.current,
      signal: controller.signal,
      timeoutMs: tavernDirectorPlaybackTimeoutMs,
      onSimulationStartedChange: (started) => {
        playback.simulationStarted = started
      },
    })
    const parser = createTavernDirectorStreamParser(
      (event) => {
        eventCount += 1
        const entryIndex = eventCount
        if (event.type === 'dialogue') {
          lastDialogueEntryIndex = entryIndex
          lastDialogue = event
        }
        void sequenceRunner.enqueue(event, {
          id: `director-entry-${Date.now().toString(36)}-${entryIndex}`,
          finishDialogueWhenVisible: () => streamFinished && entryIndex === lastDialogueEntryIndex,
          onEntry,
        })
      },
      (preview) => onProgress({ preview }),
    )
    try {
      if (!isLlmConnectionVerified) {
        setIsTestingLlmConfig(true)
        setLlmConfigFeedback(undefined)
        try {
          await testLlmConnection(llmConfig, locale, controller.signal)
          controller.signal.throwIfAborted()
          saveLlmConnection(llmConfig)
          setIsLlmConnectionVerified(true)
          setLlmConfigFeedback({ tone: 'success', text: t('config.success') })
        } catch (error) {
          if (controller.signal.aborted) throw error
          clearLlmConnection()
          setIsLlmConnectionVerified(false)
          setLlmConfigFeedback({
            tone: 'error',
            text: error instanceof Error ? error.message : t('config.failed'),
          })
          throw error
        } finally {
          if (!controller.signal.aborted) setIsTestingLlmConfig(false)
        }
      }
      let contextWorld = worldRef.current
      let contextSnapshot = createWorldAiSnapshot(contextWorld, requestPlan.bricks, requestPlan.structures)
      let protagonist = contextWorld.scenarios
        .flatMap(scenarioTriggerActorIds)
        .map((actorId) => contextWorld.entities.find((entity) => entity.id === actorId))
        .find((entity) => Boolean(entity))
        ?? contextWorld.entities.find((entity) => entity.controller === 'player')
      let prospectiveRequest = buildTavernDirectorPrompt(
        contextSnapshot,
        playerText,
        [],
        locale,
        protagonist ? { id: protagonist.id, name: protagonist.name } : undefined,
      )
      const compactionResult = await compactTavernDirectorHistory({
        currentRequest: prospectiveRequest,
        signal: controller.signal,
      })
      contextWorld = worldRef.current
      contextSnapshot = createWorldAiSnapshot(contextWorld, requestPlan.bricks, requestPlan.structures)
      protagonist = contextWorld.scenarios
        .flatMap(scenarioTriggerActorIds)
        .map((actorId) => contextWorld.entities.find((entity) => entity.id === actorId))
        .find((entity) => Boolean(entity))
        ?? contextWorld.entities.find((entity) => entity.controller === 'player')
      prospectiveRequest = buildTavernDirectorPrompt(
        contextSnapshot,
        playerText,
        [],
        locale,
        protagonist ? { id: protagonist.id, name: protagonist.name } : undefined,
      )
      requestMessage = prospectiveRequest
      const directorMessages = buildDirectorMessages({
        systemPrompt: tavernDirectorSystemPrompt,
        memory: contextWorld.narrative.directorMemory,
        turns: contextWorld.narrative.directorTurns,
        currentRequest: requestMessage,
      })
      const streamResult = await requestLlmTextStream({
        config: llmConfig,
        messages: directorMessages,
        locale,
        signal: controller.signal,
        temperature: 0.65,
        maxTokens: 8_192,
        onDelta: (delta) => parser.push(delta),
        onReasoningDelta: (reasoningDelta) => onProgress({ reasoningDelta }),
      })
      responseMessage = streamResult.content
      contextStats = {
        messageCount: directorMessages.length,
        estimatedInputTokens: estimateDirectorMessagesTokens(directorMessages),
        rawTurnCount: getDirectorTurnsAfterMemory(
          contextWorld.narrative.directorTurns,
          contextWorld.narrative.directorMemory,
        ).length,
        memoryTurnCount: contextWorld.narrative.directorMemory?.sourceTurnCount ?? 0,
        ...(compactionResult.triggered ? { compactionTriggered: true } : {}),
        ...streamResult.usage,
        maxOutputTokens: streamResult.maxTokens,
        responseRetryCount: streamResult.retryCount,
        ...(streamResult.finishReason ? { finishReason: streamResult.finishReason } : {}),
      }
      aiTasks.usage(controller.signal, streamResult.usage?.outputTokens)
      aiTasks.phase(controller.signal, 'validating')
      validationIssues = parser.finish()
      streamFinished = true
      aiTasks.phase(controller.signal, 'executing')
      await sequenceRunner.drain()
      if (eventCount === 0) {
        throw new Error(locale === 'zh-CN' ? 'AI 没有返回可执行的剧情事件。' : 'The AI returned no usable story events.')
      }
      const playbackDeadline = performance.now() + tavernDirectorPlaybackTimeoutMs
      const playbackEntityIds = sequenceRunner.getEntityIds()
      const preservedDialogueSpeakerIds = lastDialogue
        && isWorldDirectorDialogueVisible(worldRef.current, lastDialogue.speakerId, lastDialogue.text)
        ? new Set([lastDialogue.speakerId])
        : new Set<string>()
      while (
        !controller.signal.aborted
        && !worldRef.current.paused
        && performance.now() < playbackDeadline
        && !isWorldDirectorPlaybackSettledIgnoringSpeech(
          worldRef.current,
          playbackEntityIds,
          preservedDialogueSpeakerIds,
        )
      ) {
        await new Promise((resolve) => window.setTimeout(resolve, 100))
      }
      if (
        !controller.signal.aborted
        && !worldRef.current.paused
        && playback.session.suspendedScenarioIds.length === 0
      ) {
        const scenarioWorld = advanceWorldScenarios(worldRef.current, { enableAi: llmConfigComplete, plan: planRef.current })
        if (scenarioWorld !== worldRef.current) {

          setWorld(scenarioWorld)
        }
        const scenarioDeadline = performance.now() + tavernScenarioDialogueTimeoutMs
        while (
          !controller.signal.aborted
          && !worldRef.current.paused
          && performance.now() < scenarioDeadline
          && worldRef.current.scenarios.some((scenario) => graphHasDialogueToken(scenario) || Boolean(graphPendingAi(scenario)))
        ) {
          await new Promise((resolve) => window.setTimeout(resolve, 100))
        }
      }
      controller.signal.throwIfAborted()
      return { requestMessage, responseMessage, contextStats, validationIssues }
    } finally {
      if (tavernDirectorAbortRef.current === controller) {
        tavernDirectorAbortRef.current = undefined
        setIsTavernDirectorThinking(false)
      }
      if (tavernDirectorPlaybackRef.current === playback) {
        tavernDirectorPlaybackRef.current = undefined
        const restoredWorld = finishWorldDirectorPlayback(worldRef.current, playback.session, {
          plan: planRef.current,
          enableAi: llmConfigComplete,
        })
        if (restoredWorld !== worldRef.current) {

          setWorld(restoredWorld)
        }
      }
    }
    })
  }, [compactTavernDirectorHistory, isLlmConnectionVerified, isTavernDirectorThinking, llmConfig, llmConfigComplete, locale, planRef, setIsLlmConnectionVerified, setIsTestingLlmConfig, setLlmConfigFeedback, setWorld, t, worldRef])

  const stopTavernDirector = useCallback(() => {
    tavernDirectorAbortRef.current?.abort()
  }, [])

  const replayTavernDirectorTurn = useCallback(async (turn: WorldDirectorTurn, targetEntryId?: string) => {
    if (!turn.checkpoint || isTavernDirectorThinking) return
    tavernDirectorAbortRef.current?.abort()
    const controller = new AbortController()
    tavernDirectorAbortRef.current = controller
    const restoredCheckpoint = restoreWorldDirectorCheckpoint(worldRef.current, turn.checkpoint)
    const restoredWorld = {
      ...restoredCheckpoint,
      narrative: {
        ...restoredCheckpoint.narrative,
        directorTurns: [...restoredCheckpoint.narrative.directorTurns, turn].slice(-100),
      },
    }
    const playbackStart = beginWorldDirectorPlayback(restoredWorld)
    const playback = {
      controller,
      session: playbackStart.session,
      simulationStarted: false,
    }
    tavernDirectorPlaybackRef.current = playback

    setWorld(playbackStart.world)
    setIsTavernDirectorThinking(true)

    const playableEntries = getWorldDirectorReplayEntries(turn, targetEntryId)
    const lastDialogueIndex = playableEntries.findLastIndex((entry) => entry.type === 'dialogue')
    const lastDialogue = lastDialogueIndex >= 0 && playableEntries[lastDialogueIndex].type === 'dialogue'
      ? playableEntries[lastDialogueIndex]
      : undefined
    let replayedTargetEntry: WorldDirectorTurn['entries'][number] | undefined
    const sequenceRunner = createWorldDirectorSequenceRunner({
      getWorld: () => worldRef.current,
      setWorld: (nextWorld) => {
        if (controller.signal.aborted) return
        setWorld(nextWorld)
      },
      readPlan: () => planRef.current,
      signal: controller.signal,
      timeoutMs: tavernDirectorPlaybackTimeoutMs,
      onSimulationStartedChange: (started) => {
        playback.simulationStarted = started
      },
    })

    try {
      for (let index = 0; index < playableEntries.length; index += 1) {
        if (controller.signal.aborted) break
        const entry = playableEntries[index]
        const replayedEntry = await sequenceRunner.enqueue(entry, {
          id: entry.id,
          finishDialogueWhenVisible: () => index === lastDialogueIndex,
        })
        const isTargetEntry = entry.id === targetEntryId
        if (isTargetEntry && replayedEntry) replayedTargetEntry = replayedEntry
        if (sequenceRunner.isBlocked()) break
      }

      const playbackEntityIds = sequenceRunner.getEntityIds()
      const preservedDialogueSpeakerIds = lastDialogue
        && isWorldDirectorDialogueVisible(worldRef.current, lastDialogue.speakerId, lastDialogue.text)
        ? new Set([lastDialogue.speakerId])
        : new Set<string>()
      const playbackDeadline = performance.now() + tavernDirectorPlaybackTimeoutMs
      while (
        !controller.signal.aborted
        && !worldRef.current.paused
        && performance.now() < playbackDeadline
        && !isWorldDirectorPlaybackSettledIgnoringSpeech(
          worldRef.current,
          playbackEntityIds,
          preservedDialogueSpeakerIds,
        )
      ) {
        await new Promise((resolve) => window.setTimeout(resolve, 100))
      }
      if (replayedTargetEntry && !controller.signal.aborted) {
        const updatedWorld = replaceWorldDirectorTurnEntry(
          worldRef.current,
          turn.id,
          replayedTargetEntry,
        )

        setWorld(updatedWorld)
      }
    } finally {
      if (tavernDirectorAbortRef.current === controller) {
        tavernDirectorAbortRef.current = undefined
        setIsTavernDirectorThinking(false)
      }
      if (tavernDirectorPlaybackRef.current === playback) {
        tavernDirectorPlaybackRef.current = undefined
        const restoredAfterReplay = finishWorldDirectorPlayback(worldRef.current, playback.session, {
          plan: planRef.current,
          enableAi: llmConfigComplete,
        })
        if (restoredAfterReplay !== worldRef.current) {

          setWorld(restoredAfterReplay)
        }
      }
    }
  }, [isTavernDirectorThinking, llmConfigComplete, planRef, setWorld, worldRef])

  const directorCommitEpoch = workspaceSession.getEpoch()
  const commitTavernDirectorTurn = useCallback((turn: WorldDirectorTurn) => {
    workspaceSession.commitDirectorTurn(directorCommitEpoch, turn)
  }, [directorCommitEpoch, workspaceSession])

  const clearTavernHistory = useCallback(() => {
    setWorld((current) => {
      const next = {
        ...current,
        events: [],
        narrative: { processedEventIds: [], memoriesByEntityId: {}, cluesByEntityId: {}, relationshipsByEntityId: {}, stories: [], directorTurns: [] },
      }

      return next
    })
  }, [setWorld])

  const showClipboardNotice = useCallback((notice: ClipboardNotice) => {
    setClipboardNotice(notice)
    window.clearTimeout(clipboardNoticeTimerRef.current)
    clipboardNoticeTimerRef.current = window.setTimeout(() => setClipboardNotice(undefined), 1800)
  }, [])

  const copySelectedWorldEntity = useCallback(() => {
    if (!selectedWorldEntityId) return false
    const entity = worldRef.current.entities.find((item) => item.id === selectedWorldEntityId)
    if (!entity) return false
    const copied = copyWorldEntityToClipboard(entity)
    worldEntityClipboardRef.current = copied
    lastClipboardKindRef.current = 'entity'
    showClipboardNotice({ kind: 'entity', factionId: copied.factionId, name: copied.name })
    return true
  }, [selectedWorldEntityId, showClipboardNotice, worldRef])

  const copySelectedBricks = useCallback(() => {
    const payload = copyBrickGroupToClipboard(planRef.current.bricks, activeSelectedIds, selectedId)
    if (!payload) return false
    brickClipboardRef.current = payload
    lastClipboardKindRef.current = 'bricks'
    showClipboardNotice({ kind: 'bricks', count: payload.bricks.length })
    return true
  }, [activeSelectedIds, planRef, selectedId, showClipboardNotice])

  const beginWorldEntityPastePlacement = useCallback(() => {
    const copied = worldEntityClipboardRef.current
    if (!copied) return false
    const center = { x: copied.transform.x + 2, z: copied.transform.z }
    const entities = buildNpcPlacementBatch(copied, center, npcPlacementBatchCount, worldRef.current.entities)
    if (entities.length === 0) return false
    placementPointerKeyRef.current = ''
    setClipboardNotice(undefined)
    setPlacementSession(undefined)
    setNpcPlacementFaction(copied.factionId)
    setWorldEntityPlacement({
      template: copied,
      entities,
      center,
      count: npcPlacementBatchCount,
      continuous: true,
    })
    return true
  }, [buildNpcPlacementBatch, npcPlacementBatchCount, setPlacementSession, worldRef])

  const beginClipboardPastePlacement = useCallback(() => {
    const clipboard = brickClipboardRef.current
    if (!clipboard || clipboard.bricks.length === 0) return false
    const violation = findClipboardInventoryViolation(clipboard, brickCounts, (brickId) => {
      const definition = brickById.get(brickId)
      return definition
        ? getEffectiveInventory(brickId, definition.inventory, inventoryOverrides)
        : Number.POSITIVE_INFINITY
    })
    if (violation) {
      setGenerationFailure(t('error.inventoryLimit', { name: violation.name, inventory: violation.inventory }))
      return false
    }
    const { anchorBrickId, bricks: rawBricks } = instantiateBrickClipboard(clipboard)
    const sourceBricks = synchronizeVoxelBlockStates(rawBricks)
    const anchor = sourceBricks.find((brick) => brick.id === anchorBrickId) ?? sourceBricks[0]
    const anchorDef = anchor ? brickById.get(anchor.brickId) : undefined
    const anchorFrame = anchor && anchorDef ? getBrickWorldFrame(anchorDef, anchor.pose) : { x: 0, z: 0 }
    const initialDropPoint: HorizontalDropPoint = { x: anchorFrame.x + 2, z: anchorFrame.z }
    const planBricks = planRef.current.bricks
    const background = canBackgroundDrop(sourceBricks, planBricks.length)
    const previewBricks = background
      ? sourceBricks
      : dropBrickGroupAtPoint(sourceBricks, anchorBrickId, initialDropPoint,
        getStationarySpatialState(planBricks, new Set())) ?? sourceBricks
    placementPointerKeyRef.current = ''
    setClipboardNotice(undefined)
    setWorldEntityPlacement(undefined)
    setPlacementSession({
      kind: 'new',
      isPaste: true,
      anchorBrickId,
      sourceBricks,
      previewBricks,
      backgroundDropPoint: background ? initialDropPoint : undefined,
    })
    return true
  }, [brickCounts, getStationarySpatialState, inventoryOverrides, planRef, setGenerationFailure, setPlacementSession, t])

  const rotateWorldEntityPlacement = useCallback((deltaQuarterTurns: number) => {
    setWorldEntityPlacement((current) => {
      if (!current) return current
      const nextTemplate: WorldEntity = {
        ...current.template,
        transform: {
          ...current.template.transform,
          rotationRadians: current.template.transform.rotationRadians + deltaQuarterTurns * (Math.PI / 2),
        },
      }
      const entities = buildNpcPlacementBatch(nextTemplate, current.center, current.count, worldRef.current.entities)
      return entities.length > 0 ? { ...current, template: nextTemplate, entities } : current
    })
  }, [buildNpcPlacementBatch, worldRef])

  const rotateActivePlacement = useCallback((deltaQuarterTurns: number) => {
    setPlacementSession((current) => {
      if (!current || current.kind !== 'new') return current
      const anchor = current.previewBricks.find((brick) => brick.id === current.anchorBrickId) ?? current.previewBricks[0]
      if (!anchor) return current
      const anchorDef = brickById.get(anchor.brickId)
      if (!anchorDef) return current
      const rotatedSource = rotateRigidBrickGroup(current.previewBricks, anchor, 'horizontal', deltaQuarterTurns)
      const rotatedAnchor = rotatedSource.find((brick) => brick.id === current.anchorBrickId) ?? rotatedSource[0]
      const anchorFrame = getBrickWorldFrame(anchorDef, rotatedAnchor.pose)
      if (current.backgroundDropPoint) {
        return {
          ...current,
          sourceBricks: rotatedSource,
          previewBricks: rotatedSource,
          backgroundDropPoint: { ...current.backgroundDropPoint, x: anchorFrame.x, z: anchorFrame.z },
        }
      }
      const stationaryData = getStationarySpatialState(planRef.current.bricks, new Set())
      const dropped = dropBrickGroupAtPoint(
        rotatedSource,
        current.anchorBrickId,
        { x: anchorFrame.x, z: anchorFrame.z },
        stationaryData,
      ) ?? rotatedSource
      return {
        ...current,
        sourceBricks: rotatedSource,
        previewBricks: dropped,
      }
    })
  }, [getStationarySpatialState, planRef, setPlacementSession])

  useEffect(() => () => window.clearTimeout(clipboardNoticeTimerRef.current), [])

  useEffect(() => {
    if (!isImmersivePlayLocked) return
    setPlacementSession(undefined)
    setWorldEntityPlacement(undefined)
    setSelectedId('')
    setSelectedGroupIds([])
  }, [isImmersivePlayLocked, setPlacementSession])

  useEffect(() => {
    if (isImmersivePlayLocked) return
    const handleClipboardKeyDown = (event: KeyboardEvent) => {
      if (isConfigOpen || isGuideOpen || isPromptPreviewOpen || isAssetLibraryOpen || isObjImportOpen || isImportDiagnosticsOpen || isManualOpen || isStabilityLabOpen || isTavernOpen) return
      if (activeControlledWorldEntityId) return
      if (isTypingElement(event.target)) return
      if ((!event.metaKey && !event.ctrlKey) || event.altKey || event.shiftKey) return

      const key = event.key.toLowerCase()
      if (key === 'c') {
        if (window.getSelection()?.toString()) return
        if (copySelectedWorldEntity() || copySelectedBricks()) event.preventDefault()
      } else if (key === 'v') {
        const pasted = lastClipboardKindRef.current === 'entity'
          ? (beginWorldEntityPastePlacement() || beginClipboardPastePlacement())
          : (beginClipboardPastePlacement() || beginWorldEntityPastePlacement())
        if (pasted) event.preventDefault()
      }
    }

    window.addEventListener('keydown', handleClipboardKeyDown)
    return () => window.removeEventListener('keydown', handleClipboardKeyDown)
  }, [activeControlledWorldEntityId, beginClipboardPastePlacement, beginWorldEntityPastePlacement, copySelectedBricks, copySelectedWorldEntity, isAssetLibraryOpen, isConfigOpen, isGuideOpen, isImmersivePlayLocked, isImportDiagnosticsOpen, isManualOpen, isObjImportOpen, isPromptPreviewOpen, isStabilityLabOpen, isTavernOpen])

  useEffect(() => {
    if (!placementSession && !worldEntityPlacement) return
    const handlePlacementKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        cancelPlacement()
        return
      }
      if (event.metaKey || event.ctrlKey || event.altKey || isTypingElement(event.target)) return
      const lowerKey = event.key.toLowerCase()
      if (worldEntityPlacement) {
        if (lowerKey === 'r') {
          event.preventDefault()
          rotateWorldEntityPlacement(event.shiftKey ? -1 : 1)
        } else if (lowerKey === 'f') {
          event.preventDefault()
          handleNpcPlacementFactionChange(cycleWorldEntityFaction(worldEntityPlacement.template.factionId, factionOptions.map(f => f.id)))
        } else if (event.key === '1') {
          event.preventDefault()
          handleNpcPlacementBatchCountChange(1)
        } else if (event.key === '3') {
          event.preventDefault()
          handleNpcPlacementBatchCountChange(3)
        } else if (event.key === '5') {
          event.preventDefault()
          handleNpcPlacementBatchCountChange(5)
        } else if (event.key === '0') {
          event.preventDefault()
          handleNpcPlacementBatchCountChange(10)
        } else if (event.key === '[' || event.key === ']') {
          event.preventDefault()
          const idx = WORLD_ENTITY_BATCH_COUNTS.indexOf(worldEntityPlacement.count)
          const nextIdx = event.key === ']'
            ? Math.min(WORLD_ENTITY_BATCH_COUNTS.length - 1, idx + 1)
            : Math.max(0, idx - 1)
          handleNpcPlacementBatchCountChange(WORLD_ENTITY_BATCH_COUNTS[nextIdx])
        }
        return
      }
      if (placementSession?.kind === 'new' && lowerKey === 'r') {
        event.preventDefault()
        rotateActivePlacement(event.shiftKey ? -1 : 1)
      }
    }
    window.addEventListener('keydown', handlePlacementKeyDown)
    return () => window.removeEventListener('keydown', handlePlacementKeyDown)
  }, [cancelPlacement, factionOptions, handleNpcPlacementBatchCountChange, handleNpcPlacementFactionChange, placementSession, rotateActivePlacement, rotateWorldEntityPlacement, worldEntityPlacement])

  const duplicateSelected = () => {
    if (!selectedBrick) return
    const definition = brickById.get(selectedBrick.brickId)
    const inventory = definition
      ? getEffectiveInventory(selectedBrick.brickId, definition.inventory, inventoryOverrides)
      : Number.POSITIVE_INFINITY
    if (definition && isInventoryLimited(inventory) && (brickCounts[selectedBrick.brickId] ?? 0) >= inventory) {
      setGenerationFailure(t('error.inventoryLimit', { name: definition.name, inventory }))
      return
    }
    const nextBrick = duplicateBrick(selectedBrick)
    let placedBrick = nextBrick
    setPlan((current) => {
      const nextPlan = {
        ...current,
        bricks: [
          ...current.bricks,
          (placedBrick = findSupportedOpenPose(
            isAutoSnapEnabled ? snapBrickToPlan(nextBrick, current.bricks) : nextBrick,
            current.bricks,
            { allowGroundFallback: true },
          )),
        ],
      }

      return addBrickToManualStep(nextPlan, placedBrick.id, manualStepTitle, manualStepDescription)
    })
    selectBrick(placedBrick.id)
    const dupDef = brickById.get(placedBrick.brickId)
    playBrickPlaceSound(dupDef ? dupDef.footprint.widthStuds * dupDef.footprint.depthStuds : 4)
  }

  const nudgeSelected = (delta: { xStud?: number; yStud?: number; zStud?: number }) => {
    if (!selectedId) return
    const base = planRef.current
    const ids = getSelectedIdsForPlan(base.bricks)
    if (base.bricks.length >= 800 && ids.length > 1 && typeof Worker !== 'undefined') { moveKeyboardGroup(base, ids, delta); return }

    setPlan((current) => {
      const selectionIds = getSelectedIdsForPlan(current.bricks)
      const selectionIdSet = new Set(selectionIds)
      const selected = current.bricks.find((brick) => brick.id === selectedId)
      if (!selected) return current
      if (selectionIds.length > 1) {
        const nextBricks = translateRigidBrickGroup(current.bricks.filter(brick => selectionIdSet.has(brick.id)), delta)
        if (current.bricks.length >= 800 && typeof Worker !== 'undefined') { queueGroupEdit(current, nextBricks, false); return current }
        const stationaryData = getStationarySpatialState(current.bricks, selectionIdSet)
        if (!canAcceptBrickGroupPose(nextBricks, current.bricks, { action: 'nudgeSelectedGroup', delta, rigid: true }, stationaryData)) return current
        const nextBrickById = new Map(nextBricks.map((brick) => [brick.id, brick]))

        return {
          ...current,
          bricks: current.bricks.map((brick) => nextBrickById.get(brick.id) ?? brick),
        }
      }

      const movedBrick: PlacedBrick = { ...selected, pose: translateBrickPose(selected.pose, delta) }
      const stationaryData = getStationarySpatialState(current.bricks, new Set([selected.id]))
      const nextBrick = isAutoSnapEnabled
        ? snapBrickToPlan(movedBrick, stationaryData.stationaryBricks, { previousBrick: selected, spatialState: stationaryData.spatialState })
        : movedBrick
      if (!canAcceptBrickPose(selected, nextBrick, current.bricks, { action: 'nudgeSelected', delta }, stationaryData)) return current

      return {
        ...current,
        bricks: current.bricks.map((brick) => (brick.id === selected.id ? nextBrick : brick)),
      }
    })
  }

  const rotateSelected = (axis: 'horizontal' | 'vertical', deltaQuarterTurns: -1 | 1, stepDegrees = 90) => {
    keyboardMove.current?.session.cancel()
    if (!selectedId) return

    setPlan((current) => {
      const selectionIds = getSelectedIdsForPlan(current.bricks)
      const selectionIdSet = new Set(selectionIds)
      const selected = current.bricks.find((brick) => brick.id === selectedId)
      if (!selected) return current
      const deltaMatrix = rotationMatrixFromEulerAngles(
        axis === 'horizontal'
          ? { yaw: deltaQuarterTurns * stepDegrees, pitch: 0, roll: 0 }
          : { yaw: 0, pitch: deltaQuarterTurns * stepDegrees, roll: 0 },
      )
      if (selectionIds.length > 1) {
        const selectedBricks = current.bricks.filter((brick) => selectionIdSet.has(brick.id))
        const structure = getExactSelectionStructure(current, selectionIds)
        const reference = getBrickSelectionReference(selectedBricks, structure)
        const nextBricks = stepDegrees === 90
          ? (axis === 'horizontal'
              ? rotateBrickGroupHorizontally(selectedBricks, selected, deltaQuarterTurns)
              : rotateBrickGroupVertically(selectedBricks, selected, deltaQuarterTurns))
          : reference
            ? rotateRigidBrickGroupByMatrix(selectedBricks, deltaMatrix, reference.position)
            : selectedBricks
        if (current.bricks.length >= 800 && typeof Worker !== 'undefined') { queueGroupEdit(current, nextBricks, true); return current }
        const stationaryData = getStationarySpatialState(current.bricks, selectionIdSet)
        const acceptedBricks = canAcceptBrickGroupPose(nextBricks, current.bricks, { action: 'rotateSelectedGroup', axis, deltaQuarterTurns, stepDegrees, rigid: true }, stationaryData)
          ? nextBricks
          : findNearestOpenBrickGroupAround(nextBricks, current.bricks, selectionIdSet, stationaryData, true)
        if (!acceptedBricks) return current
        const nextBrickById = new Map(acceptedBricks.map((brick) => [brick.id, brick]))
        playBrickRotateSound()

        return {
          ...current,
          bricks: current.bricks.map((brick) => nextBrickById.get(brick.id) ?? brick),
        }
      }

      const rotatedBrick = applyBrickRotationMatrix(
        selected,
        deltaMatrix.multiply(getBrickRotationMatrix(selected.pose)),
      )
      const stationaryData = getStationarySpatialState(current.bricks, new Set([selected.id]))
      const nextBrick = isAutoSnapEnabled
        ? snapBrickToPlan(rotatedBrick, stationaryData.stationaryBricks, { previousBrick: selected, spatialState: stationaryData.spatialState })
        : rotatedBrick
      const acceptedBrick = canAcceptBrickPose(selected, nextBrick, current.bricks, { action: 'rotateSelected', axis, deltaQuarterTurns }, stationaryData)
        ? nextBrick
        : findNearestOpenPoseAround(nextBrick, stationaryData.stationaryBricks, { radiusStuds: rotationRepositionSearchRadiusStuds })
      if (!acceptedBrick) return current
      playBrickRotateSound()

      return {
        ...current,
        bricks: current.bricks.map((brick) => (brick.id === selected.id ? acceptedBrick : brick)),
      }
    })
  }

  const deleteSelected = () => {
    if (isImmersivePlayLocked) return
    if (!selectedBrick) return
    const selectionIds = activeSelectedIds.length > 0 ? activeSelectedIds : [selectedBrick.id]
    const selectionIdSet = new Set(selectionIds)
    if (!confirmStoryDeletion(selectionIdSet)) return
    setPlan((current) => pruneBrickStructures({
      ...current,
      bricks: current.bricks.filter((brick) => !selectionIdSet.has(brick.id)),
      steps: current.steps
        .map((step) => ({
          ...step,
          brickIds: step.brickIds.filter((brickId) => !selectionIdSet.has(brickId)),
        }))
        .filter((step) => step.brickIds.length > 0 || step.construction),
    }))
    selectBrick('')
    playBrickRemoveSound()
  }

  const solidifySelected = useCallback(() => {
    if (activeSelectedIds.length < 2) return
    setPlan((current) => {
      const result = solidifyBrickSelection(current, activeSelectedIds)
      if (result.ok === false) {
        setGenerationWarning(t(`structure.issue.${result.issue}`))
        return current
      }
      return result.plan
    })
  }, [activeSelectedIds, setGenerationWarning, setPlan, t])

  const updateSelectedStructure = useCallback((updated: BrickStructure) => {
    setPlan((current) => updateBrickStructure(current, updated))
  }, [setPlan])

  const dissolveSelectedStructure = useCallback(() => {
    if (!selectedStructure) return
    connectedSelectionRequest.current += 1
    setPlan((current) => dissolveBrickStructure(current, selectedStructure.id))
    setSelectedGroupIds([])
  }, [selectedStructure, setPlan])

  const downloadJson = (filename: string, data: unknown) => {
    downloadFile(filename, JSON.stringify(data, null, 2), 'application/json')
  }

  const downloadText = (filename: string, text: string) => {
    downloadFile(filename, text, 'text/markdown')
  }

  const downloadFile = (filename: string, content: string | Blob, type: string) => {
    const blob = new Blob([content], { type })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  }

  const exportPlan = async () => {
    if (exportPending.current) return
    exportPending.current = true
    setIsExportingPlan(true)
    const snapshot = plan
    const snapshotWorld = withoutPresentationCues(world)
    try {
      const prepared = await getEditorManual(snapshot, locale)
      const manual = createCumulativeManualView(prepared, locale)
      downloadJson(`${snapshot.title || 'brick-plan'}.json`, {
        schemaVersion: 6,
        worldSchemaVersion: 1,
        exportedAt: new Date().toISOString(),
        plan: getPreparedManualPlan(prepared, snapshot),
        world: snapshotWorld,
        manual,
      })
    } catch (error) { setGenerationFailure(error instanceof Error ? error.message : t('error.generationFailed')) }
    finally { exportPending.current = false; setIsExportingPlan(false) }
  }

  const exportLDraw = async () => {
    if (exportPending.current) return
    exportPending.current = true
    setIsExportingPlan(true)
    const snapshot = plan
    try {
      const blob = await createLDrawBlob(snapshot)
      downloadFile(`${snapshot.title || 'brick-plan'}.ldr`, blob, 'text/plain')
    } catch (error) { setGenerationFailure(error instanceof Error ? error.message : t('error.generationFailed')) }
    finally { exportPending.current = false; setIsExportingPlan(false) }
  }

  const exportManual = () => {
    if (!buildManual) return
    downloadJson(`${buildManual.title || 'brick-manual'}-manual.json`, buildManual)
  }

  const exportManualMarkdown = () => {
    if (!buildManual) return
    downloadText(`${buildManual.title || 'brick-manual'}-manual.md`, getManualMarkdown())
  }

  const exportManualHtml = async () => {
    if (!buildManual || exportingManualHtml) return
    setExportingManualHtml(true)
    try {
      const blob = await createManualHtmlBlob(buildManual, locale)
      downloadFile(`${buildManual.title || 'brick-manual'}-manual.html`, blob, 'text/html')
    } catch (error) {
      setGenerationFailure(error instanceof Error ? error.message : t('error.generationFailed'))
    } finally { setExportingManualHtml(false) }
  }

  const openPromptPreview = async () => {
    const pack = catalogPack === 'minecraft' ? 'minecraft' : 'lego'
    const original = prompt.trim() || fallbackPrompt
    try {
      if (llmConfig.buildMode === 'agentic' && pack === 'lego') {
        const { agentSystemPrompt, buildManualPrompt } = await import('./lib/agenticBuild/loop')
        setPromptPreview({ original, system: agentSystemPrompt, user: buildManualPrompt(original, Boolean(imagePreview)) })
      } else {
        setPromptPreview({ original, system: llmSystemPrompt, user: buildLlmUserPrompt({ prompt: original, pack, imageName, inventoryOverrides }) })
      }
      setPromptCopyStatus('idle')
      setIsPromptPreviewOpen(true)
    } catch (error) {
      setGenerationFailure(error instanceof Error ? error.message : t('error.generationFailed'))
    }
  }

  const formatPromptPreviewText = () => [
    '# system',
    promptPreview.system,
    '',
    '# user',
    promptPreview.user,
  ].join('\n')

  const exportPromptPreview = () => {
    downloadFile('brick-flow-agent-llm-prompt.txt', formatPromptPreviewText(), 'text/plain')
  }

  const renamePlan = (title: string) => {
    setPlan((current) => current.title === title ? current : {
      ...current,
      title,
    })
  }

  const copyPromptPreview = async () => {
    try {
      await navigator.clipboard.writeText(formatPromptPreviewText())
      setPromptCopyStatus('copied')
    } catch {
      const textarea = document.createElement('textarea')
      textarea.value = formatPromptPreviewText()
      textarea.setAttribute('readonly', 'true')
      textarea.style.position = 'fixed'
      textarea.style.left = '-9999px'
      document.body.appendChild(textarea)
      textarea.select()
      const copied = document.execCommand('copy')
      textarea.remove()
      setPromptCopyStatus(copied ? 'copied' : 'failed')
    }
  }

  const copyManualMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(getManualMarkdown())
      setManualCopyStatus('copied')
    } catch {
      const textarea = document.createElement('textarea')
      textarea.value = getManualMarkdown()
      textarea.setAttribute('readonly', 'true')
      textarea.style.position = 'fixed'
      textarea.style.left = '-9999px'
      document.body.appendChild(textarea)
      textarea.select()
      const copied = document.execCommand('copy')
      textarea.remove()
      setManualCopyStatus(copied ? 'copied' : 'failed')
    }
  }

  const loadFinishedAsset = async (asset: LocalizedFinishedAsset | BuildPlan) => {
    if (isLoadingAssetRef.current) return
    const epoch = workspaceSession.getEpoch()
    setIsLoadingAsset(true)
    setIsAssetLibraryOpen(false)
    try {
      await yieldToBrowser()
      let displayPlan: BuildPlan
      try { displayPlan = 'displayPlan' in asset ? await getAssetDisplayPlan(asset) : asset } catch {
        if (workspaceSession.getEpoch() === epoch) setGenerationFailure(t('error.assetLoad'))
        return
      }
      if (workspaceSession.getEpoch() !== epoch) return
      try { await preparePlanGeometry(displayPlan) } catch {
        if (workspaceSession.getEpoch() === epoch) setGenerationFailure(t('error.geometryLoad'))
        return
      }
      if (workspaceSession.getEpoch() !== epoch) return
      const issues = 'displayPlan' in asset && isDefaultFinishedAsset(asset.source) ? [] : validateBuildPlan(displayPlan)
      if (getBlockingBuildPlanIssues(issues).length > 0) {
        setGenerationFailure(t('error.assetInvalid', { summary: summarizeBuildPlanIssues(issues, locale) }))
        return
      }

      const imported = importAssetPlanIncrementally(planRef.current, displayPlan)
      if (!imported) {
        setGenerationFailure(t('error.assetNoSpace'))
        return
      }

      setPlan(imported.plan)
      if (planRef.current.bricks.length >= backgroundAnalysisThreshold) {
        void getEditorSupport(planRef.current.bricks).catch(() => { /* Normal background analysis can retry. */ })
      }
      setSelectedId(imported.importedBrickIds.at(-1) ?? '')
      setSelectedGroupIds(imported.importedBrickIds.length > 1 ? imported.importedBrickIds : [])
      setSelectedWorldEntityId('')
      setPlacementSession(undefined)
      setWorldEntityPlacement(undefined)
      setAssetImportFrameVersion((version) => version + 1)
      clearGenerationFeedback()
      if (issues.length > 0) {
        setGenerationWarning(summarizeBuildPlanIssues(issues, locale))
      }
    } finally {
      setIsLoadingAsset(false)
    }
  }

  const [personalEntries, setPersonalEntries] = useState<PersonalSceneEntry[]>([])
  const [personalBinding, setPersonalBinding] = useState(readPersonalBinding)
  const setPersonalOrigin = useCallback((binding?: PersonalBinding) => {
    setPersonalBinding(binding); writePersonalBinding(binding)
  }, [])
  useEffect(() => workspaceSession.onReplace(() => setPersonalOrigin()), [workspaceSession,setPersonalOrigin])
  const [personalStatus, setPersonalStatus] = useState<{error:boolean;text:string}>()
  const [personalBusy,setPersonalBusy] = useState(false)
  const personalLock = useRef(false)
  useEffect(() => {
    if (!isAssetLibraryOpen) return
    let current = true
    setPersonalStatus(undefined)
    void personalSceneLibrary.list(count => {
      if (current) setPersonalStatus({ error: true, text: t('asset.personalIndexDamaged', { count }) })
    }).then(entries => { if (current) setPersonalEntries(entries) },
      () => { if (current) setPersonalStatus({error:true,text:t('asset.personalSceneFailed')}) })
    return () => { current = false }
  }, [isAssetLibraryOpen,t])
  const personalActive = activePersonalScene(personalBinding,plan.id,activeProjectId)
  const canOpenPersonal = workspaceStorage.hydrated && !workspaceStorage.busy && !isPlayMode && !scenarioPlaytest && !isLoadingAsset && !isGenerating
  const savePersonal = async (name:string, update:boolean) => {
    if (!canOpenPersonal || personalLock.current || (update && !personalActive)) return
    const snapshot = workspaceSession.getPersistentSnapshot()
    const epoch = workspaceSession.getEpoch()
    personalLock.current = true; setPersonalBusy(true)
    try {
      const entry = await personalSceneLibrary.save(snapshot,name,update ? personalActive : undefined)
      setPersonalEntries(items => [entry,...items.filter(e=>e.id!==entry.id)])
      if (epoch===workspaceSession.getEpoch() && snapshot.plan.id===workspaceSession.getSnapshot().plan.id)
        setPersonalOrigin({planId:snapshot.plan.id,projectId:activeProjectId,entry})
      setPersonalStatus({error:false,text:t('asset.personalSceneSaved')})
    } catch(error) { setPersonalStatus({error:true,text:t(error instanceof Error && error.message==='SCENE_CONFLICT' ? 'asset.personalSceneConflict':'asset.personalSceneFailed')}) }
    finally {personalLock.current=false;setPersonalBusy(false)}
  }
  const openPersonal = async (item:PersonalSceneEntry, revision?: number) => {
    if (!canOpenPersonal || personalLock.current) return
    const before = workspaceSession.getSnapshot()
    personalLock.current=true;setPersonalBusy(true)
    try {
      const {entry,snapshot} = await personalSceneLibrary.read(item.id, revision)
      if (workspaceSession.getSnapshot()!==before) {setPersonalStatus({error:true,text:t('asset.personalSceneChanged')});return}
      if ((before.plan.bricks.length || before.world.entities.length || before.world.scenarios.length) &&
        !window.confirm(t('asset.importScenarioConfirm', {
          parts: snapshot.plan.bricks.length, characters: snapshot.world.entities.length, stories: snapshot.world.scenarios.length,
        }))) return
      const planId='personal-scene-'+(revision ? crypto.randomUUID() : entry.id)
      const next = {...snapshot,plan:{...snapshot.plan,id:planId},world:{...snapshot.world,planId,scenarioSource:'file' as const,paused:true}}
      const opening=copySceneSnapshot(next)
      playModeSnapshotRef.current=undefined;playRunStorage.clear();ownsEditorPlayCheckpoint.current=false
      workspaceSession.replace(next);worldResetSnapshotRef.current=opening
      setPersonalOrigin(revision ? undefined : {planId,projectId:activeProjectId,entry});setScenarioPlaytest(undefined);setWorkspaceMode('edit');setIsWorldStoryDockOpen(false)
      setShowHiddenScenarioObjects(false);setControlledWorldEntityId('');setBattleFocus(undefined);setScenarioCameraFocus(undefined)
      clearWorkspaceSelection();clearDestructionHistory();setAssetImportFrameVersion(v=>v+1);setIsAssetLibraryOpen(false);clearGenerationFeedback()
    } catch {setPersonalStatus({error:true,text:t('asset.personalSceneOpenFailed')})}
    finally {personalLock.current=false;setPersonalBusy(false)}
  }
  const applyWorldScenario = (mode: 'start' | 'add', scenarioId: string) => {
    const scenario = createDefaultWorldScenario(locale, scenarioId)
    if (!scenario) return
    if (mode === 'start' && planRef.current.bricks.length > 0 && !window.confirm(t('asset.startScenarioConfirm'))) return
    const result = mode === 'start'
      ? startWorldScenario(scenario)
      : addWorldScenario(planRef.current, worldRef.current, scenario)
    if (!result) {
      setGenerationFailure(t('error.assetNoSpace'))
      setIsAssetLibraryOpen(false)
      return
    }

    workspaceSession.replace({ plan: result.plan, world: result.world, prompt: mode === 'start' ? result.plan.prompt : promptRef.current })
    worldResetSnapshotRef.current = copySceneSnapshot(result)
    setScenarioPlaytest(undefined)
    setSelectedId(mode === 'start' ? '' : result.importedBrickIds.at(-1) ?? '')
    setSelectedGroupIds(mode === 'add' && result.importedBrickIds.length > 1 ? result.importedBrickIds : [])
    setSelectedWorldEntityId('')
    setPlacementSession(undefined)
    setWorldEntityPlacement(undefined)
    setAssetImportFrameVersion((version) => version + 1)
    setIsAssetLibraryOpen(false)
    if (mode === 'start') {
      const targetWorldSettings = resolveWorldSettings(result.world)
      if (isPlayMode && targetWorldSettings.autoOpenStoryDock && Boolean(scenario.scenario)) {
        setIsWorldStoryDockOpen(true)
        setStoryDockOpenRequest(request => request + 1)
      } else {
        setIsWorldStoryDockOpen(false)
      }
    }
    clearGenerationFeedback()
  }

  const addFinishedAsset = () => {
    const issues = validateBuildPlan(plan)
    if (getBlockingBuildPlanIssues(issues).length > 0) {
      setGenerationFailure(t('error.saveAssetInvalid', { summary: summarizeBuildPlanIssues(issues, locale) }))
      setIsAssetLibraryOpen(false)
      return
    }

    const title = assetTitle.trim() || plan.title || t('asset.untitled')
    const snapshot = JSON.parse(JSON.stringify(plan)) as BuildPlan

    setFinishedAssets((current) => [
      {
        id: `asset-${Date.now().toString(36)}`,
        title,
        category: assetCategory.trim() || t('asset.customCategory'),
        description: assetDescription.trim() || t('asset.defaultDescription', { parts: snapshot.bricks.length, steps: snapshot.steps.length }),
        plan: snapshot,
      },
      ...current,
    ])
    setAssetTitle('')
    setAssetCategory(t('asset.customCategory'))
    setAssetDescription('')
    setAssetQuery('')
    setAssetCategoryFilter('all')
    setAssetLibraryKind('models')
    if (issues.length > 0) {
      setGenerationWarning(summarizeBuildPlanIssues(issues, locale))
    }
  }

  const deleteFinishedAsset = (assetId: string) => {
    setFinishedAssets((current) => current.filter((asset) => asset.id !== assetId))
  }

  const resetFinishedAssets = () => {
    setFinishedAssets(defaultFinishedAssets)
    loadAllDefaultFinishedAssets({ deferPlans: true }).then((defaultAssets) => {
      setFinishedAssets(defaultAssets)
    })
    setAssetQuery('')
    setAssetCategoryFilter('all')
    clearGenerationFeedback()
  }

  const importObjResult = (result: ObjImportResult, saveToLibrary: boolean, fileName: string) => {
    const issues = validateBuildPlan(result.plan)
    const blockingIssues = getBlockingBuildPlanIssues(issues)
    if (blockingIssues.length > 0) {
      setGenerationFailure(t('error.importIssues', { summary: summarizeBuildPlanIssues(issues, locale) }))
      return
    }

    workspaceSession.replace({ plan: result.plan, world: createEmptyWorldState(result.plan.id), prompt: result.plan.prompt })
    setScenarioPlaytest(undefined)
    selectBrick('')
    clearGenerationFeedback()
    setIsObjImportOpen(false)
    const diagnostic: ImportDiagnostic = {
      id: `import-${Date.now().toString(36)}`,
      createdAt: new Date().toISOString(),
      fileName,
      format: 'OBJ',
      status: issues.length > 0 || result.stats.structuralChangeRatio > 0.15 ? 'warning' : 'success',
      importedPartCount: result.plan.bricks.length,
      ignoredPartCount: result.stats.removedComponentVoxels + result.stats.prunedUnsupportedVoxels,
      unsupportedParts: [],
      unsupportedColorCodes: [],
      unsupportedPoseCount: 0,
      validationMessages: issues.length > 0 ? [summarizeBuildPlanIssues(issues, locale)] : [],
      repairs: [
        result.stats.addedSupportVoxels > 0 ? `${result.stats.addedSupportVoxels} support voxels added` : '',
        result.stats.addedConnectivityVoxels > 0 ? `${result.stats.addedConnectivityVoxels} connectivity voxels added` : '',
      ].filter(Boolean),
      objMetrics: {
        resolution: result.stats.resolution,
        voxelIoU: result.stats.voxelIoU,
        frontSilhouetteIoU: result.stats.frontSilhouetteIoU,
        sideSilhouetteIoU: result.stats.sideSilhouetteIoU,
        topSilhouetteIoU: result.stats.topSilhouetteIoU,
        structuralChangePercent: result.stats.structuralChangeRatio * 100,
        addedSupportVoxels: result.stats.addedSupportVoxels,
        addedConnectivityVoxels: result.stats.addedConnectivityVoxels,
        brickCount: result.stats.brickCount,
      },
    }
    setImportDiagnostics(saveImportDiagnostic(diagnostic))
    setImportReport({
      title: locale === 'zh-CN' ? `已导入“${result.plan.title}” · ${result.plan.bricks.length} 个零件` : `Imported “${result.plan.title}” · ${result.plan.bricks.length} parts`,
      details: [locale === 'zh-CN'
        ? `轮廓 IoU ${(result.stats.frontSilhouetteIoU * 100).toFixed(1)}% · 结构改动 ${(result.stats.structuralChangeRatio * 100).toFixed(1)}%`
        : `Silhouette IoU ${(result.stats.frontSilhouetteIoU * 100).toFixed(1)}% · structural change ${(result.stats.structuralChangeRatio * 100).toFixed(1)}%`],
    })

    if (saveToLibrary) {
      const dimensions = `${result.stats.dimensions.width}×${result.stats.dimensions.height}×${result.stats.dimensions.depth}`
      setFinishedAssets((current) => [
        {
          id: `asset-obj-${Date.now().toString(36)}`,
          title: result.plan.title,
          category: 'OBJ',
          description: t('objImport.assetDescription', {
            dimensions,
            voxels: result.stats.sourceVoxels,
            change: (result.stats.structuralChangeRatio * 100).toFixed(1),
            bricks: result.stats.brickCount,
          }),
          plan: result.plan,
        },
        ...current,
      ])
    }

    if (issues.length > 0) setGenerationWarning(summarizeBuildPlanIssues(issues, locale))
  }

  const openAssetManual = async (asset: LocalizedFinishedAsset) => {
    if (!isFinishedAssetPlanDeferred(asset.source)) return openManual(asset.displayPlan)
    const requestId = ++manualRequest.current
    setIsManualPreparing(true)
    let sourcePlan: BuildPlan
    try { sourcePlan = await getAssetDisplayPlan(asset) } catch {
      if (manualRequest.current === requestId) {
        setIsManualPreparing(false)
        setGenerationFailure(t('error.assetLoad'))
      }
      return
    }
    // Another manual request started while the replica was downloading.
    if (manualRequest.current !== requestId) return
    return openManual(sourcePlan)
  }

  const openManual = async (sourcePlan?: BuildPlan) => {
    const requestId = ++manualRequest.current
    const epoch = workspaceSession.getEpoch()
    const nextManualPlan = sourcePlan ?? planRef.current
    setIsManualPreparing(true)
    try {
      const manual = await getEditorManual(nextManualPlan, locale)
      if (manualRequest.current !== requestId || workspaceSession.getEpoch() !== epoch) return
      if (!sourcePlan && planRef.current !== nextManualPlan) return
      if (manual.validation.blockingIssueCount > 0) {
        setGenerationFailure(t('error.manualInvalid', { summary: manual.validation.summary }))
        setIsAssetLibraryOpen(false)
        return
      }
      const preparedPlan = getPreparedManualPlan(manual, nextManualPlan)
      if (!sourcePlan && preparedPlan !== nextManualPlan) setPlan(preparedPlan)
      setPreparedManual({ plan: preparedPlan, locale, manual })
      setManualPlan(sourcePlan ? preparedPlan : undefined)
      setManualStepIndex(0)
      setIsManualPlaying(false)
      setIsManualExploded(false)
      setManualCopyStatus('idle')
      setIsManualOpen(true)
    } catch (error) {
      if (manualRequest.current === requestId && workspaceSession.getEpoch() === epoch) {
        setGenerationFailure(error instanceof Error ? error.message : t('error.geometryLoad'))
      }
    } finally {
      if (manualRequest.current === requestId) setIsManualPreparing(false)
    }
  }

  const enterPlayModeAt = useCallback((openingWorld?: WorldState) => {
    if (workspaceMode === 'play') return
    const editing = workspaceSession.getSnapshot()
    const base = openingWorld ? { ...editing, world: openingWorld } : editing
    // The editable world, route baseline and live run are distinct. In
    // particular, per-frame writes to a live actor pose cannot alter Reset.
    const liveWorld = openingWorld
      ? { ...structuredClone(openingWorld), paused: false }
      : { ...base.world, paused: false }
    playModeSnapshotRef.current = { ...base, history: workspaceSession.getHistory() }
    if (playRunScope) {
      playRunStorage.begin(playRunScope)
      if (!scenarioPlaytest) {
        ownsEditorPlayCheckpoint.current = true
        workspaceSession.beginPlaytest(liveWorld)
      }
    }
    setPlacementSession(undefined)
    setWorldEntityPlacement(undefined)
    setSelectedId('')
    setSelectedGroupIds([])
    setShowHiddenScenarioObjects(false)
    setWorkspaceMode('play')
    setWorld((current) => openingWorld ? liveWorld : { ...current, paused: false })
    const playSettings = resolveWorldSettings(openingWorld ?? worldRef.current)
    if (!openingWorld && playSettings.autoOpenStoryDock) {
      setIsWorldStoryDockOpen(true)
      setStoryDockOpenRequest((request) => request + 1)
    } else {
      setIsWorldStoryDockOpen(false)
    }
  }, [playRunScope, playRunStorage, scenarioPlaytest, setPlacementSession, setWorld, workspaceMode, workspaceSession, worldRef])

  const enterPlayMode = useCallback(() => enterPlayModeAt(), [enterPlayModeAt])

  const offerRenovationPlaytest = (report: SceneRenovationReport) => {
    if (!activeProjectId) return
    const token = workspaceSession.getSnapshot()
    const offer = { routeId: report.after.routeId, token, projectId: activeProjectId }
    renovationOfferRef.current = offer
    setRenovationStartError(undefined)
    setRenovationOffer(offer)
  }

  const startRenovationPlaytest = async () => {
    const offer = renovationOfferRef.current
    if (!offer || renovationPreparing.current || workspaceMode !== 'edit') return
    const stillCurrent = () => renovationOfferRef.current === offer
      && activeProjectId === offer.projectId
      && workspaceSession.getSnapshot() === offer.token
    const showError = (zh: string, en: string) => {
      if (renovationOfferRef.current === offer) setRenovationStartError(locale === 'zh-CN' ? zh : en)
    }
    renovationPreparing.current = true
    setRenovationIsPreparing(true)
    setRenovationStartError(undefined)
    try {
      if (!stillCurrent()) {
        showError('作品已变化，请重新预览改造。', 'The project changed. Preview the renovation again.')
        return
      }
      const { getRenovationPlaytestRoute, prepareRenovationPlaytestStart } = await import('./lib/renovationPlaytest')
      const route = getRenovationPlaytestRoute(offer.routeId)
      if (!route || !stillCurrent()) {
        showError('改造路线已失效，请重新预览。', 'The route is no longer current. Preview it again.')
        return
      }
      // Commit the applied editor snapshot before publishing any live run. A
      // refresh during the save must not restore a run over the older project.
      const saved = await workspaceStorage.retry()
      if (!saved || !stillCurrent() || !await workspaceStorage.verifyCurrentProject(offer.projectId)
        || !stillCurrent() || workspaceSession.getPersistentSnapshot() !== offer.token) {
        showError('无法保存改造，请先保存当前作品再试。', 'The renovation could not be saved. Save the project and retry.')
        return
      }
      const prepared = prepareRenovationPlaytestStart(offer.token, route, offer.token.world.scenarioSource === 'renovation-example')
      if (!prepared.ok) {
        if (prepared.reason === 'actor') {
          showError('当前剧情或控制设置不允许操控试玩角色。', 'The current story or control settings restrict the playtest character.')
        } else {
          const blockedAt = prepared.reason === 'route' ? route.checkpoints.find(checkpoint => checkpoint.id === prepared.failure?.to) : undefined
          showError(blockedAt?.nameZh ? `通往「${blockedAt.nameZh}」的路线未通过检查，请检查剧情条件或重新预览。` : '当前路线不可用，请检查剧情条件或重新预览。',
            blockedAt?.nameEn ? `The route to ${blockedAt.nameEn} did not pass validation. Check story requirements or preview again.` : 'The route is unavailable. Check story requirements or preview again.')
        }
        return
      }
      renovationRun.current = { routeId: route.id, actorId: route.actorId }
      renovationPendingControl.current = route.actorId
      dismissRenovationOffer()
      setRenovationGuide(route)
      enterPlayModeAt(prepared.world)
    } catch {
      showError('未能启动试玩，请重试。', 'Could not start the playtest. Try again.')
    } finally {
      renovationPreparing.current = false
      setRenovationIsPreparing(false)
    }
  }

  const exitNodeRehearsal = useCallback(() => {
    const current = nodeRehearsal.current
    if (!current) return false
    current.restore()
    nodeRehearsal.current = undefined
    setNodeRehearsalLabel('')
    return true
  }, [])

  const exitPlayMode = useCallback(() => {
    if (exitNodeRehearsal()) return
    if (workspaceMode !== 'play') return
    renovationRun.current = undefined
    renovationPendingControl.current = undefined
    setRenovationGuide(undefined)
    setIsWorldStoryDockOpen(false)
    setBattleFocus(undefined)
    setScenarioCameraFocus(undefined)
    setControlledWorldEntityId('')
    firstPersonHudStore.reset()
    setIsContinuousAiDirectorEnabled(false)
    stopTavernDirector()
    clearDestructionHistory()
    setSelectedId('')
    setSelectedGroupIds([])
    setSelectedWorldEntityId('')
    const snapshot = playModeSnapshotRef.current
    playModeSnapshotRef.current = undefined
    playRunStorage.clear()
    if (ownsEditorPlayCheckpoint.current) {
      ownsEditorPlayCheckpoint.current = false
      workspaceSession.restorePlaytest()
      setWorld(current => current.paused ? current : { ...current, paused: true })
    } else if (snapshot) {
      restorePlayOpening(workspaceSession, snapshot)
    } else {
      setWorld((current) => ({ ...current, paused: true }))
    }
    setWorkspaceMode('edit')
  }, [clearDestructionHistory, exitNodeRehearsal, playRunStorage, setControlledWorldEntityId, setWorld, stopTavernDirector, workspaceMode, workspaceSession])

  const launchNodeRehearsal = (staged: WorldState, label: string, stagedPlan?: BuildPlan) => {
    const origin = workspaceSession.getSnapshot()
    const previousOpening = playModeSnapshotRef.current
    const previousDock = isWorldStoryDockOpen
    const previousControl = activeControlledWorldEntityId
    const ticket = { restore: () => {} }
    nodeRehearsal.current = ticket
    const live = { ...structuredClone(staged), paused: false }
    const restore = workspaceSession.beginNodeRehearsal(live, stagedPlan)
    playModeSnapshotRef.current = { ...origin, ...(stagedPlan ? { plan: stagedPlan } : {}), world: staged, history: workspaceSession.getHistory() }
    ticket.restore = () => {
      restore()
      playModeSnapshotRef.current = previousOpening
      setControlledWorldEntityId(previousControl ?? '')
      setWorkspaceMode(workspaceMode)
      setIsWorldStoryDockOpen(previousDock)
      setScenarioCameraFocus(undefined)
      setIsTavernOpen(true)
    }
    setNodeRehearsalRequest(undefined)
    setNodeRehearsalLabel(label)
    setControlledWorldEntityId('')
    setWorkspaceMode('play')
    setIsWorldStoryDockOpen(true)
    setStoryDockOpenRequest(r => r + 1)
    setIsTavernOpen(false)
  }
  const evaluateNodeRehearsal = (request: Omit<NodeRehearsalRequest, 'result'>) => {
    const result = prepareNodeRehearsal(request.baseline, request.scenarioId, request.stageId, {
      plan: request.plan, choices: request.choices, locale,
    })
    if (result.kind === 'ready' && !result.warnings.length) launchNodeRehearsal(result.world, request.label, request.plan)
    else setNodeRehearsalRequest({ ...request, result })
  }
  const requestNodeRehearsal = (scenarioId: string, stageId: string) => {
    const origin = workspaceSession.getSnapshot()
    const liveScenario = origin.world.scenarios.find(s => s.id === scenarioId)
    if (!liveScenario) return
    const label = liveScenario.title + ' · ' + (liveScenario.graph.nodes.find(n => n.id === stageId)?.title || stageId)
    // If already at this node, use the actual reached state; no need to replay history.
    if (liveScenario.graphState?.tokens.some(token => token.nodeId === stageId)) {
      const staged = stageWorldScenarioRehearsal(origin.world, scenarioId, stageId)
      if (staged) launchNodeRehearsal(staged, label)
      return
    }
    // The linked preview has a disposable but real authored opening. Never
    // replay prefix effects into a progressed game or a different graph revision.
    const candidates = workspaceMode === 'play' || scenarioPlaytest
      ? [playModeSnapshotRef.current, worldResetSnapshotRef.current] : [origin]
    const baseline = candidates.find(snapshot => snapshot?.plan.id === origin.plan.id && snapshot.world.scenarios.some(s => s.id === scenarioId && JSON.stringify(s.graph) === JSON.stringify(liveScenario.graph)))
    if (!baseline) {
      setNodeRehearsalRequest({ baseline: origin.world, plan: origin.plan, scenarioId, stageId, label, choices: {},
        result: {kind: 'blocked', reason: locale === 'zh-CN' ? '找不到与当前流程图一致的开局状态。请从当前状态直接试演，或退出后重新开始剧本。' : 'No matching authored opening exists. Rehearse from the current state or restart the scenario.'} })
      return
    }
    evaluateNodeRehearsal({ baseline: baseline.world, plan: baseline.plan, scenarioId, stageId, label, choices: {} })
  }

  const restartWorldStory = (scenarioId: string) => {
    if (!isPlayMode) {
      applyWorldScenario('start', scenarioId)
      setIsTavernOpen(false)
      return
    }
    const scenario = createDefaultWorldScenario(locale, scenarioId)
    const result = scenario && startWorldScenario(scenario)
    if (!scenario || !result) {
      setGenerationFailure(t('error.assetNoSpace'))
      return
    }

    stopTavernDirector()
    setIsContinuousAiDirectorEnabled(false)
    stopCameraFocus()
    setControlledWorldEntityId('')
    firstPersonHudStore.reset()
    clearDestructionHistory()
    setSelectedId('')
    setSelectedGroupIds([])
    setSelectedWorldEntityId('')
    setPlacementSession(undefined)
    setWorldEntityPlacement(undefined)
    setShowHiddenScenarioObjects(false)

    renovationRun.current = undefined
    renovationPendingControl.current = undefined
    setRenovationGuide(undefined)

    // A new runtime gets fresh world/unit IDs, but this run still belongs to
    // the same editor plan or linked tab. Keep that identity for reload checks.
    const planId = planRef.current.id
    const baseline = {
      plan: { ...result.plan, id: planId },
      world: { ...result.world, planId, paused: true },
      prompt: result.plan.prompt,
    }
    const live = { ...baseline, world: { ...baseline.world, paused: false } }
    playModeSnapshotRef.current = { ...baseline, history: { past: [], future: [] } }
    worldResetSnapshotRef.current = { plan: baseline.plan, world: baseline.world }
    if (!scenarioPlaytest) ownsEditorPlayCheckpoint.current = true
    workspaceSession.restartPlaytest(live)
    // Write the new baseline and its progress together under the same record.
    if (playRunScope) playRunStorage.save(baseline, workspaceSession.getSnapshot())

    setAssetImportFrameVersion((version) => version + 1)
    setIsTavernOpen(false)
    if (resolveWorldSettings(live.world).autoOpenStoryDock && Boolean(scenario.scenario)) {
      setIsWorldStoryDockOpen(true)
      setStoryDockOpenRequest((request) => request + 1)
    } else setIsWorldStoryDockOpen(false)
  }

  const playableHeroEntity = useMemo(() => (
    world.entities.find((entity) => entity.id === selectedWorldEntityId && canPlayerIssueOrderToWorldEntity(entity, worldSettings))
    ?? world.entities.find((entity) => canPlayerIssueOrderToWorldEntity(entity, worldSettings))
  ), [selectedWorldEntityId, world.entities, worldSettings])

  const canReturnFromRenovation = !isPlayMode && !scenarioPlaytest && !linkedPreview
  // Temporarily retire new renovations from all release builds, without
  // stranding a saved example or deleting an existing play run.
  const canRenovate = import.meta.env.DEV && import.meta.env.VITE_ENABLE_RENOVATION_WORKSHOP === '1' && canReturnFromRenovation
  const switchRenovationProject = async (signal: AbortSignal, scene?: RenovationScene) => {
    const installed = await workspaceStorage.switchRenovation(signal,
      scene ? guard => createRenovationExample(scene, guard) : undefined)
    if (!installed) return false
    worldResetSnapshotRef.current = null
    setIsWorldStoryDockOpen(false)
    setShowHiddenScenarioObjects(false)
    setControlledWorldEntityId('')
    setBattleFocus(undefined)
    setScenarioCameraFocus(undefined)
    clearDestructionHistory()
    clearGenerationFeedback()
    setImportReport(undefined)
    setAssetImportFrameVersion(version => version + 1)
    if (!scene) setIsAssetLibraryOpen(false)
    return true
  }
  const returnToOriginal = canReturnFromRenovation && workspaceStorage.current?.renovationOriginId ? () => {
    void switchRenovationProject(new AbortController().signal).then(ok => {
      if (!ok) setGenerationFailure(t('asset.renovation.save'))
    })
  } : undefined

  return (
    <WorldFactionContext.Provider value={factionOptions}>
    <DeferBrickGlyphs.Provider value={linkedPreview}>
      <SceneAtmosphereSoundscape
        groundMode={sceneGroundMode}
        timeOfDay={sceneTimeOfDay}
        weather={sceneWeather}
        sunlit={sceneLightingLevel !== 'off' && !diagnosticView}
        muted={sfxMuted}
      />
      {isPlayMode && <WorldSoundscape world={world} focus={activeControlledWorldEntityId || storyDialogue?.line?.speakerId} muted={sfxMuted} />}
    <main className={`app-shell${workspaceMode === 'play' ? ' app-shell--play-mode' : ''}`} data-workspace-storage={workspaceStorage.status}>
      <WorkspaceStorageStatus {...workspaceStorage} />
      {isFileDragActive && (
        <div className="workspace-file-drop-overlay" role="status">
          <FileUp size={38} />
          <strong>{locale === 'zh-CN' ? '松开以导入项目或模型' : 'Drop to import a project or model'}</strong>
          <span>JSON · LDR · MPD · OBJ</span>
        </div>
      )}
      <section className="workspace">
        <header className="topbar">
          <div>
            <p className="eyebrow">brick-flow-agent</p>
            <h1>{t('app.title')}</h1>
            <output className="workspace-work-title" aria-label={t('asset.currentTitle')}>{plan.title || t('control.planNamePlaceholder')}</output>
            {returnToOriginal && !isAssetLibraryOpen && <button type="button" className="renovation-home"
              disabled={workspaceStorage.busy || isGenerating || isLoadingAsset} onClick={returnToOriginal}>
              {t('asset.renovation.return')}
            </button>}
          </div>
          <nav className="topbar-toolbars" aria-label={t('top.toolbar')}>
            {workspaceMode === 'edit' && <section className="toolbar-group" aria-label={t('top.editingTools')}>
              <span className="toolbar-group-label">{t('top.editingTools')}</span>
              <div className="engine-actions">
                <button
                  className="icon-button editor-history-button"
                  type="button"
                  aria-label={t('top.undo')}
                  aria-keyshortcuts="Meta+Z Control+Z"
                  title={`${t('top.undo')} (⌘Z / Ctrl+Z)`}
                  disabled={!canUndo}
                  onClick={undoPlan}
                >
                  <Undo2 size={16} aria-hidden="true" />
                  <span>{t('top.undo')}</span>
                </button>
                <button
                  className="icon-button editor-history-button"
                  type="button"
                  aria-label={t('top.redo')}
                  aria-keyshortcuts="Meta+Shift+Z Control+Shift+Z Control+Y Meta+Y"
                  title={`${t('top.redo')} (⇧⌘Z / Ctrl+Shift+Z)`}
                  disabled={!canRedo}
                  onClick={redoPlan}
                >
                  <Redo2 size={16} aria-hidden="true" />
                  <span>{t('top.redo')}</span>
                </button>
                <button
                  className={`icon-button ${isAutoSnapEnabled ? 'active' : ''}`}
                  type="button"
                  aria-label={isAutoSnapEnabled ? t('top.disableAutoSnap') : t('top.enableAutoSnap')}
                  title={isAutoSnapEnabled ? t('top.autoSnapOn') : t('top.autoSnapOff')}
                  onClick={() => setIsAutoSnapEnabled((enabled) => !enabled)}
                >
                  {isAutoSnapEnabled ? <Link size={18} /> : <Unlink2 size={18} />}
                </button>
                <button
                  className={`icon-button ${paintToolMode !== 'off' ? 'active' : ''}`}
                  type="button"
                  aria-label={t('paintBrush.toggle')}
                  aria-pressed={paintToolMode !== 'off'}
                  title={t('paintBrush.toggle')}
                  onClick={() => {
                    if (paintToolMode === 'off') {
                      setSelectedId('')
                      setSelectedGroupIds([])
                    }
                    setPaintToolMode(paintToolMode === 'off' ? 'brush' : 'off')
                  }}
                >
                  <Paintbrush size={17} />
                </button>
                <button
                  className="icon-button danger"
                  type="button"
                  aria-label={t('control.resetCanvas')}
                  title={t('control.resetCanvas')}
                  onClick={resetWorkspace}
                >
                  <Trash2 size={18} />
                </button>
              </div>
            </section>}

            <section className="toolbar-group" aria-label={t('top.projectTools')}>
              <span className="toolbar-group-label">{t('top.projectTools')}</span>
              <div className="engine-actions">
                <button
                  className="icon-button"
                  type="button"
                  aria-label={t('top.assetLibrary')}
                  title={t('top.assetLibrary')}
                  onClick={() => { setAssetLibraryKind('current'); setIsAssetLibraryOpen(true) }}
                >
                  <FolderOpen size={18} />
                </button>
                <button
                  className="icon-button"
                  type="button"
                  aria-label={t('top.importObj')}
                  title={t('top.importObj')}
                  onClick={() => setIsObjImportOpen(true)}
                >
                  <FileUp size={18} />
                </button>
                {debugMode && (
                  <button
                    className={`icon-button ${importDiagnostics.some((item) => item.status === 'warning' || item.status === 'error') ? 'has-warning' : ''}`}
                    type="button"
                    aria-label={locale === 'zh-CN' ? '导入兼容性中心' : 'Import Compatibility Center'}
                    title={locale === 'zh-CN' ? '导入兼容性中心' : 'Import Compatibility Center'}
                    onClick={() => setIsImportDiagnosticsOpen(true)}
                  >
                    <ClipboardList size={18} />
                  </button>
                )}
                <button
                  className="icon-button"
                  type="button"
                  aria-label={t('top.stabilityLab')}
                  title={t('top.stabilityLab')}
                  onClick={() => setIsStabilityLabOpen(true)}
                >
                  <Gauge size={18} />
                </button>
                <button
                  className="icon-button"
                  type="button"
                  aria-label={t('top.config')}
                  title={t('top.config')}
                  onClick={() => setIsConfigOpen(true)}
                >
                  <Settings2 size={18} />
                </button>
                <button
                  className="icon-button"
                  type="button"
                  aria-label={t('top.guide')}
                  title={t('top.guide')}
                  onClick={() => setIsGuideOpen(true)}
                >
                  <CircleHelp size={18} />
                </button>
                <a
                  className="icon-button github-link"
                  href={createFeedbackUrl(plan, locale)}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={locale === 'zh-CN' ? '反馈问题或需求' : 'Send feedback or request a feature'}
                  title={locale === 'zh-CN' ? '反馈问题或需求' : 'Send feedback or request a feature'}
                >
                  <MessageSquareText size={18} />
                </a>
                <a
                  className="icon-button github-link"
                  href="https://github.com/ninjarz/brick-flow-agent"
                  target="_blank"
                  rel="noreferrer"
                  aria-label={t('top.github')}
                  title={t('top.github')}
                >
                  <Github size={18} />
                </a>
              </div>
            </section>
          </nav>
          {!isPlayMode && renovationOffer && renovationOffer.projectId === activeProjectId && (
            <RenovationPlaytestBar phase="offer" zh={locale === 'zh-CN'} busy={renovationIsPreparing} error={renovationStartError}
              onStart={() => void startRenovationPlaytest()} onDismiss={dismissRenovationOffer} />
          )}
          {isPlayMode && renovationGuide && <RenovationPlaytestBar phase="playing" zh={locale === 'zh-CN'} route={renovationGuide} onExit={exitPlayMode} />}
          {isPlayMode && world.voyage && <WorldVoyageStatus voyage={world.voyage} entities={world.entities}
            hiddenEntityIds={hiddenScenarioEntityIds} zh={locale === 'zh-CN'} />}
          {isPlayMode && playSaveFailed && (
            <div className="scenario-playtest-bar renovation-playtest-bar">
              <span role="alert">{locale === 'zh-CN' ? '本次试玩未保存，刷新可能丢失进度。' : 'Playtest progress could not be saved and may be lost on refresh.'}</span>
              <button type="button" onClick={() => playRunStorage.retry()}>{locale === 'zh-CN' ? '重试保存' : 'Retry saving'}</button>
            </div>
          )}

          {nodeRehearsalLabel && <div className="scenario-playtest-bar" role="status">
            <span>{locale === 'zh-CN' ? '节点试演：' : 'Node rehearsal: '}{nodeRehearsalLabel}</span>
            <button type="button" onClick={() => setWorld(w => ({ ...w, paused: !w.paused }))}>{world.paused ? (locale === 'zh-CN' ? '继续' : 'Resume') : (locale === 'zh-CN' ? '暂停' : 'Pause')}</button>
            <button type="button" onClick={exitNodeRehearsal}>{locale === 'zh-CN' ? '退出并还原' : 'Exit and restore'}</button>
          </div>}
          {!nodeRehearsalLabel && scenarioPlaytest && (
            <div className="scenario-playtest-bar" role="status">
              {scenarioPlaytest.linked && linkedAssetId ? <span>{scenarioPlaytest.stageTitle} · {scenarioPlaytest.scenarioTitle}</span> : <>
                <span>{locale === 'zh-CN' ? `试演：${scenarioPlaytest.scenarioTitle} · ${scenarioPlaytest.stageTitle}` : `Playtest: ${scenarioPlaytest.scenarioTitle} · ${scenarioPlaytest.stageTitle}`}</span>
                <button type="button" onClick={() => {
                  if (!isPlayMode) enterPlayMode()
                  else setWorld((current) => ({ ...current, paused: !current.paused }))
                }}>{!isPlayMode || world.paused ? (locale === 'zh-CN' ? '开始试演' : 'Start') : (locale === 'zh-CN' ? '暂停' : 'Pause')}</button>
              </>}
              {scenarioPlaytest.linked && deferPreviewDetail && (
                <button type="button" title={locale === 'zh-CN' ? '退出轻量预览，加载原始零件网格' : 'Leave lightweight preview and load the exact part meshes'}
                  onClick={() => { setDeferPreviewDetail(false); setLinkStage('refining') }}>
                  {landmarkMode ? (locale === 'zh-CN' ? '加载全图精细模型' : 'Load full map detail')
                    : (locale === 'zh-CN' ? '加载精细模型' : 'Load detailed models')}
                </button>
              )}
              <button type="button" onClick={() => {
                if (scenarioPlaytest.linked && linkedScenario) playRunStorage.clear(playRunScope)
                workspaceSession.restorePlaytest()
                setScenarioPlaytest(undefined)
                if (scenarioPlaytest.linked) {
                  const url = new URL(window.location.href)
                  for (const key of ['scenario', 'asset', 'landmark', 'visual']) url.searchParams.delete(key)
                  window.history.replaceState(window.history.state, '', url)
                  if (linkedVisuals) {
                    setSceneViewMode('border')
                    setSceneLightingLevel(readSceneLightingPreference())
                  }
                  worldResetSnapshotRef.current = null
                  playModeSnapshotRef.current = undefined
                  setWorkspaceMode('edit')
                  setIsWorldStoryDockOpen(false)
                  setScenarioCameraFocus(undefined)
                  setControlledWorldEntityId('')
                  setAssetImportFrameVersion(version => version + 1)
                } else openTavern()
              }}>{locale === 'zh-CN' ? '退出并还原' : 'Exit and restore'}</button>
            </div>
          )}
        </header>

        <div
          className={`viewer${isWorldRosterOpen && selectedWorldEntity && !activeControlledWorldEntityId ? ' viewer--roster-detail' : ''}`}
          ref={viewerRef}
        >
          {scenarioLandmarks.length > 0 && !activeControlledWorldEntityId && !placementSession && !generationPreview && !openingLink && paintToolMode === 'off' && (
            <div className="scene-landmark-dock">
              <label className="scene-landmark-picker" data-landmark-pending={activeScenarioCameraFocus?.landmarkTour ? scenarioCameraFocus?.requestId : undefined}>
                <select
                  aria-label={locale === 'zh-CN' ? '地标导览' : 'Landmark tour'}
                  title={locale === 'zh-CN' ? '只移动镜头，不移动角色或推进剧情' : 'Moves the camera without moving characters or advancing the story'}
                  value=""
                  onChange={event => {
                    const value = event.currentTarget.value
                    event.currentTarget.blur()
                    if (activeCinematicTour) setCinematicTour(null)
                    focusSceneLandmark(value)
                  }}
                >
                  <option value="" disabled>{landmarkMode ? (locale === 'zh-CN' ? '精细地标导览' : 'Detailed tour')
                    : (locale === 'zh-CN' ? '地标导览' : 'Landmark tour')}</option>
                  <option value="overview">{locale === 'zh-CN' ? '返回全景' : 'Return to overview'}</option>
                  {scenarioLandmarks.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
              {cinematicTourStops.length >= 2 && (
                <button
                  type="button"
                  className={`scene-auto-tour-toggle${activeCinematicTour ? ' active' : ''}`}
                  aria-pressed={Boolean(activeCinematicTour)}
                  onClick={() => (activeCinematicTour ? exitCinematicTour(true) : startCinematicTour())}
                >
                  {activeCinematicTour ? t('top.tour.stop') : t('top.tour.start')}
                </button>
              )}
            </div>
          )}
          {activeCinematicTour && activeCinematicTour.stops[activeCinematicTour.index] && !activeControlledWorldEntityId && !placementSession && !generationPreview && (
            <div className="scene-tour-caption" role="status" aria-live="polite">
              <div className="scene-tour-caption-main">
                <span className="scene-tour-time-pill">{t(`top.timeOfDay.${activeCinematicTour.stops[activeCinematicTour.index].timeOfDay}`)}</span>
                <strong className="scene-tour-stop-name">{activeCinematicTour.stops[activeCinematicTour.index].name}</strong>
                <span className="scene-tour-stop-text">
                  {locale === 'zh-CN' ? activeCinematicTour.stops[activeCinematicTour.index].captionZh : activeCinematicTour.stops[activeCinematicTour.index].captionEn}
                </span>
              </div>
              <div className="scene-tour-caption-controls">
                <button type="button" onClick={() => stepCinematicTour(-1)} aria-label={t('top.tour.prev')}>‹</button>
                <span className="scene-tour-progress">{activeCinematicTour.index + 1} / {activeCinematicTour.stops.length}</span>
                <button type="button" onClick={() => stepCinematicTour(1)} aria-label={t('top.tour.next')}>›</button>
                <button type="button" className="scene-tour-exit" onClick={() => exitCinematicTour(true)}>{t('top.tour.stop')}</button>
              </div>
            </div>
          )}
          <div className="scene-toolbar-row">
            <SceneDisplayToolbar
              view={sceneViewMode} onView={setSceneViewMode}
              lighting={sceneLightingLevel} onLighting={changeSceneLightingPreference} lightingPaused={diagnosticView}
              timeOfDay={sceneTimeOfDay} onTimeOfDay={changeSceneTimeOfDayPreference}
              weather={sceneWeather} onWeather={setSceneWeather}
              ground={sceneGroundMode} onGround={setSceneGroundMode}
            />
            {frameMeter && <ScenePerformanceHud meter={frameMeter} />}
            {(world.entities.length > 0 || world.hiddenTargets.length > 0) && (
              <div className="world-simulation-controls">
              <div className="world-simulation-toolbar" role="group" aria-label={locale === 'zh-CN' ? '场景控制' : 'Scene controls'}>
                <span role="status">{t('worldEntity.worldCount', { count: visibleWorldEntities.length })}</span>
                {world.entities.length > 0 && (
                  <div className="workspace-mode-switch" role="group" aria-label={locale === 'zh-CN' ? '工作区模式' : 'Workspace mode'}>
                    <button
                      type="button"
                      className={workspaceMode === 'edit' ? 'active' : ''}
                      aria-pressed={workspaceMode === 'edit'}
                      title={workspaceMode === 'play' ? (locale === 'zh-CN' ? '退出游玩并自动还原开玩前的编辑快照' : 'Exit play mode and restore pre-play snapshot') : undefined}
                      onClick={exitPlayMode}
                    >
                      <Pencil size={13} />
                      {locale === 'zh-CN' ? '编辑' : 'Edit'}
                    </button>
                    <button
                      type="button"
                      className={workspaceMode === 'play' ? 'active is-play' : 'is-play'}
                      aria-pressed={workspaceMode === 'play'}
                      onClick={enterPlayMode}
                    >
                      <Play size={13} />
                      {locale === 'zh-CN' ? '游玩' : 'Play'}
                    </button>
                  </div>
                )}
                {world.entities.length > 0 && (
                  <>
                    {visibleWorldEntities.length > 0 && !viewerFullscreen && (
                      <>
                        {isPlayMode && <button
                          type="button"
                          className={isWorldStoryDockOpen ? 'active' : ''}
                          aria-pressed={isWorldStoryDockOpen}
                          onClick={() => setIsWorldStoryDockOpen((current) => {
                            if (current) {
                              setIsContinuousAiDirectorEnabled(false)
                              stopTavernDirector()
                            }
                            return !current
                          })}
                        >
                          <MessageCircle size={14} />
                          {locale === 'zh-CN' ? '剧情' : 'Story'}
                        </button>}
                        <button
                          type="button"
                          aria-label={t('top.tavern')}
                          title={t('top.tavern')}
                          onClick={() => openTavern()}
                        >
                          <BookOpen size={14} />
                          {t('top.tavern')}
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className={battleResultLabel ? 'world-roster-result-ready' : undefined}
                      title={battleResultLabel}
                      aria-label={t('worldEntity.roster')}
                      aria-expanded={isWorldRosterOpen}
                      aria-controls="world-entity-roster"
                      onClick={() => setIsWorldRosterOpen((open) => !open)}
                    >
                      {battleResultLabel ? <Trophy size={14} /> : <Globe2 size={14} />}
                      {battleResultLabel ?? t('worldEntity.roster')}
                    </button>
                    {isPlayMode && <>
                      <SoundControls zh={locale === 'zh-CN'} muted={sfxMuted} toggle={() => {
                        setSoundMuted(!sfxMuted)
                        setSfxMuted(!sfxMuted)
                      }} />
                      <button
                        type="button"
                        aria-label={world.paused ? (world.elapsedSeconds > 0 ? t('worldEntity.resume') : t('worldEntity.start')) : t('worldEntity.pause')}
                        title={world.paused ? (world.elapsedSeconds > 0 ? t('worldEntity.resume') : t('worldEntity.start')) : t('worldEntity.pause')}
                        onClick={() => setWorld((current) => ({ ...current, paused: !current.paused }))}
                      >
                        {world.paused ? <Play size={14} /> : <Pause size={14} />}
                        <span>{world.paused ? (world.elapsedSeconds > 0 ? t('worldEntity.resume') : t('worldEntity.start')) : t('worldEntity.pause')}</span>
                      </button>
                      <button
                        type="button"
                        aria-label={locale === 'zh-CN' ? '重置世界与建筑' : 'Reset world and bricks'}
                        title={locale === 'zh-CN' ? '重置角色状态并复原战损建筑' : 'Reset characters and restore destroyed bricks'}
                        onClick={resetWorldScene}
                      >
                        <RotateCcw size={14} />
                        <span>{locale === 'zh-CN' ? '重置' : 'Reset'}</span>
                      </button>
                    </>}
                  </>
                )}
                {!isPlayMode && world.hiddenTargets.length > 0 && (
                  <button
                    className={`world-authoring-reveal${showHiddenScenarioObjects ? ' active' : ''}`}
                    type="button"
                    aria-pressed={showHiddenScenarioObjects}
                    aria-label={locale === 'zh-CN' ? '创作显影：显示剧情隐藏对象' : 'Authoring reveal: show hidden story objects'}
                    title={locale === 'zh-CN' ? `创作显影：${world.hiddenTargets.length} 个剧情隐藏对象` : `Authoring reveal: ${world.hiddenTargets.length} hidden story object(s)`}
                    onClick={() => setShowHiddenScenarioObjects((current) => !current)}
                  >
                    {showHiddenScenarioObjects ? <Eye size={14} /> : <EyeOff size={14} />}
                    {locale === 'zh-CN' ? (showHiddenScenarioObjects ? '显影中' : '显影') : (showHiddenScenarioObjects ? 'Revealing' : 'Reveal')}
                  </button>
                )}
                {revealOptions.length > 0 && <SceneRevealPicker options={revealOptions} disabled={Boolean(placementSession || worldEntityPlacement)} onSelect={editRevealedObject} />}
                {activeWorldScenarios.length > 0 && visibleWorldEntities.length > 0 && (
                  <button
                    type="button"
                    className="world-scenario-objective"
                    title={activeWorldScenarios.map(({ scenario, title, description }) => `${scenario.title}：${title}${description ? ` — ${description}` : ''}`).join('\n')}
                    onClick={() => openTavern()}
                  >
                    <BookOpen size={14} />
                    <span>{activeWorldScenarios.length === 1
                      ? activeWorldScenarios[0].title
                      : (locale === 'zh-CN' ? `${activeWorldScenarios.length} 条剧情可探索` : `${activeWorldScenarios.length} story flows`)}</span>
                  </button>
                )}
                {canFollowBattle && world.entities.length > 0 && (
                  <button type="button" aria-label={t('worldEntity.battleFocus')} aria-pressed={followingBattle}
                    title={t(followingBattle ? 'worldEntity.stopBattleFocus' : hasBattleFocus ? 'worldEntity.battleFocusHint' : 'worldEntity.noBattleFocus')}
                    disabled={!followingBattle && !hasBattleFocus}
                    onClick={() => {
                      if (followingBattle) stopBattleFocus()
                      else {
                        const view = readBattleFocus()
                        if (view?.point) {
                          setStoryFollowEnabled(false)
                          setBattleFocus({ planId: plan.id, point: view.point, movedAt: view.elapsed, switchedAt: view.elapsed })
                        }
                      }
                    }}>
                    <Crosshair size={14} />
                    <span>{t(followingBattle ? 'worldEntity.followingBattle' : 'worldEntity.battleFocus')}</span>
                  </button>
                )}
                {world.entities.length > 0 && document.fullscreenEnabled && (
                  <button
                    type="button"
                    aria-label={t(viewerFullscreen ? 'worldEntity.exitFullscreen' : 'worldEntity.fullscreen')}
                    title={t(viewerFullscreen ? 'worldEntity.exitFullscreen' : 'worldEntity.fullscreen')}
                    onClick={toggleViewerFullscreen}
                  >
                    {viewerFullscreen ? <Minimize size={14} /> : <Maximize size={14} />}
                  </button>
                )}
              </div>
              </div>
            )}
          </div>
          {(world.entities.length > 0 || world.hiddenTargets.length > 0) && isWorldRosterOpen && (
                <section id="world-entity-roster" className="world-entity-roster"
                  aria-label={t('worldEntity.roster')} hidden={Boolean(activeControlledWorldEntityId)}>
                  <header>
                    <strong>{t('worldEntity.roster')}</strong>
                    <button className="icon-button" type="button" aria-label={t('common.close')} onClick={() => setIsWorldRosterOpen(false)}>
                      <X size={14} />
                    </button>
                  </header>
                  <WorldUnitRoster
                    showBattleResult={showTeamResult}
                    resultLabel={battleResultLabel}
                    onReplay={canReplayBattle ? resetWorldScene : undefined}
                    entities={visibleWorldEntities}
                    parties={world.parties}
                    selectedId={selectedWorldEntityId}
                    onOpenAdvanced={isPlayMode ? undefined : openTavern}
                    onSelect={selectWorldEntity}
                  >
                    {!isPlayMode && (
                      <div className="world-entity-roster-controls">
                        <span>
                          <strong>{t('worldEntity.globalController')}</strong>
                          <small>{t(`worldEntity.controller.${globalWorldController}`)}</small>
                        </span>
                        <div role="group" aria-label={t('worldEntity.globalController')}>
                          {(['rule', 'player'] as const).map((controller) => (
                            <button
                              key={controller}
                              type="button"
                              className={globalWorldController === controller ? 'active' : ''}
                              aria-pressed={globalWorldController === controller}
                              title={t(`worldEntity.controller.${controller}`)}
                              onClick={() => updateAllWorldEntityControllers(controller)}
                            >
                              {t(`worldEntity.controllerShort.${controller}`)}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    {world.parties.length > 0 && (
                      <div className="world-party-list">
                        {world.parties.map((party) => (
                          <section key={party.id}>
                            <header>
                              <span>
                                <strong>{party.name}</strong>
                                <small>{locale === 'zh-CN'
                                  ? `${party.members.filter((member) => member.status === 'active').length} 名正式成员`
                                  : `${party.members.filter((member) => member.status === 'active').length} active members`}</small>
                              </span>
                              <div>
                                <button type="button" onClick={() => setWorld((current) => issueWorldPartyOrder(current, party.id, 'follow-leader'))}>{locale === 'zh-CN' ? '集合' : 'Follow'}</button>
                                <button type="button" onClick={() => setWorld((current) => issueWorldPartyOrder(current, party.id, 'hold'))}>{locale === 'zh-CN' ? '原地' : 'Hold'}</button>
                              </div>
                            </header>
                            <div>
                              {party.members.map((member) => {
                                const entity = world.entities.find((candidate) => candidate.id === member.entityId)
                                if (!entity) return null
                                const isLeader = member.entityId === party.leaderId
                                return (
                                  <button
                                    type="button"
                                    key={member.entityId}
                                    disabled={isLeader}
                                    className={member.status}
                                    title={isLeader
                                      ? (locale === 'zh-CN' ? '队长始终为正式成员' : 'The leader is always active')
                                      : (locale === 'zh-CN' ? '切换正式/候补' : 'Toggle active/reserve')}
                                    onClick={() => setWorld((current) => setWorldPartyMemberStatus(
                                      current,
                                      party.id,
                                      member.entityId,
                                      member.status === 'active' ? 'reserve' : 'active',
                                    ))}
                                  >
                                    {isLeader ? '★ ' : ''}{entity.name}
                                    <small>{member.status === 'active'
                                      ? (locale === 'zh-CN' ? '正式' : 'Active')
                                      : (locale === 'zh-CN' ? '候补' : 'Reserve')}</small>
                                  </button>
                                )
                              })}
                            </div>
                          </section>
                        ))}
                      </div>
                    )}
                  </WorldUnitRoster>
                </section>
          )}
          {sceneViewMode === 'voxel' && (
            <div className="voxel-legend" aria-label={t('voxel.legend')}>
              <span><i style={{ background: '#ef4444' }} />{t('voxel.solid')}</span>
              <span><i style={{ background: '#22d3ee' }} />{t('voxel.enterable')}</span>
              <span><i style={{ background: '#f59e0b' }} />{t('voxel.stud')}</span>
              <span><i style={{ background: '#3b82f6' }} />{t('voxel.socket')}</span>
              <span><i style={{ background: '#10b981' }} />{t('voxel.studsocket')}</span>
            </div>
          )}
          {sceneViewMode === 'xray' && sceneStabilityAnalysis && (
            <div className="xray-legend" aria-label={t('xray.legend')}>
              <strong>{t('xray.score', { score: sceneStabilityAnalysis.stabilityScore })}</strong>
              <span className="xray-risk-scale" aria-hidden="true" />
              <span>{t('xray.stable')}</span>
              <span>{t('xray.critical')}</span>
              <span className="xray-com"><i />{t('xray.centerOfMass')}</span>
            </div>
          )}
          {(placementSession || worldEntityPlacement || clipboardNotice !== undefined) && (
            <div className="placement-hint" role="status">
              <strong>{worldEntityPlacement
                ? (worldEntityPlacement.count > 1
                  ? t('placement.addingNpcBatch', {
                      faction: factionName(worldEntityPlacement.template.factionId),
                      name: worldEntityPlacement.template.name,
                      count: worldEntityPlacement.count,
                    })
                  : t('placement.addingNpc', {
                      faction: factionName(worldEntityPlacement.template.factionId),
                      name: worldEntityPlacement.template.name,
                    }))
                : placementSession?.isPaste
                  ? t('placement.pasting', { count: placementSession.sourceBricks.length })
                  : placementSession?.kind === 'new'
                    ? t('placement.adding')
                    : placementSession
                      ? t('placement.moving')
                      : clipboardNotice?.kind === 'entity'
                        ? t('placement.copiedEntity', {
                            faction: factionName(clipboardNotice.factionId),
                            name: clipboardNotice.name,
                          })
                        : t('placement.copied', { count: clipboardNotice?.count ?? 0 })}</strong>
              <span>{worldEntityPlacement
                ? t('placement.npcInstructions')
                : placementSession
                  ? t('placement.instructions')
                  : t('placement.copiedHint')}</span>
            </div>
          )}
          <SceneErrorBoundary locale={locale} resetKey={`${generationPreview?.id ?? plan.id}:${sceneViewMode}`}>
            <Suspense fallback={<div className="scene-loading">{t('scene.loading')}</div>}>
              {openingLink ? <div className="scene-loading">{t('scene.loading')}</div> : <BrickScene
                worldFactions={world.factions}
                worldFactionRelations={world.factionRelations}
              frameMeter={frameMeter}
              progressivePreview={progressiveScenePreview}
              lightweightGeometry={Boolean(scenarioPlaytest?.linked) && deferPreviewDetail && !tourBrickIds}
              tourBrickIds={tourBrickIds}
              landmarkBrickIds={previewBrickIds}
              spatialBodies={!generationPreview && !world.scenarioSource && (
                resetScenarioAssetId === 'scenario-journey-west-flaming-mountain' || resetScenarioAssetId === 'scenario-journey-west-long-road'
              )}
              initialCameraShot={scenarioPlaytest?.openingShot}
              onPreviewReady={previewIsRefining ? () => setLinkStage('ready') : undefined}
              bricks={generationPreview?.bricks ?? plan.bricks}
              preserveDrawingBuffer={llmConfig.buildMode === 'agentic'}
              building={isLoadingDefaultHogwarts || isLoadingAsset || isGenerating || isManualPreparing || isExportingPlan}
              buildingLabel={isLoadingDefaultHogwarts || isLoadingAsset ? t('asset.loadingModel') : isGenerating ? generationLabel : isExportingPlan ? (locale === 'zh-CN' ? '正在导出' : 'Exporting') : (locale === 'zh-CN' ? '正在准备手册' : 'Preparing manual')}
              framingBricks={generationPreview?.frameBricks}
              selectedId={generationPreview ? undefined : selectedId}
              battleFocus={activeCameraFocus}
              cinematicTourActive={Boolean(activeCinematicTour)}
              storyCameraCue={!generationPreview ? storyCameraCue : undefined}
              storyCameraFollow={storyFollowInPlay}
              storyDockVisible={storyDockVisible}
              storyDialogueLine={storyDialogue?.line}
              onBattleFocusSettled={storyFollowInPlay || activeScenarioCameraFocus?.landmarkTour ? finishManualStoryCameraShot : undefined}
              actorViewportVisibility={generationPreview ? undefined : actorViewportVisibility}
              onBattleFocusInterrupt={stopCameraFocus}
              cameraFrameKey={`${generationPreview?.id ?? plan.id}:asset-import-${assetImportFrameVersion}${generationPreview ? `:module-${generationPreview.structures?.length ?? 0}` : ''}`}
              initialCameraAzimuthDegrees={!generationPreview && plan.source === 'template-local' && plan.title === robotTemplateTitle ? robotFrontCameraAzimuthDegrees : undefined}
              viewMode={sceneViewMode}
              lightingLevel={sceneLightingLevel}
              timeOfDay={sceneTimeOfDay}
              weather={sceneWeather}
              groundMode={sceneGroundMode}
              stageView={isPlayMode || linkedPreview}
              stabilityAnalysis={generationPreview ? undefined : sceneStabilityAnalysis}
              highlightedIds={highlightedSceneIds}
              blockedCollisionIds={blockedCollisionIds}
              worldEntities={generationPreview ? [] : world.entities}
              worldEvents={world.events}
              worldTeleportCue={isPlayMode ? world.teleportCue : undefined}
              worldStructures={plan.structures}
              worldElapsedSeconds={world.elapsedSeconds}
              voyage={isPlayMode && !generationPreview ? world.voyage : undefined}
              worldPaused={world.paused || !isPlayMode}
              hiddenBrickIds={hiddenScenarioBrickIds}
              lightingHiddenBrickIds={storyHiddenBrickIds}
              hiddenWorldEntityIds={hiddenScenarioEntityIds}
              showHiddenObjects={revealActive}
              showWorldSpeechBubbles={worldSettings.showSpeechBubbles}
              showWorldNameplates={worldSettings.showNameplates}
              forceWorldNameplates={worldSettings.showAllNameplates}
              onUnsupportedBricksChange={gravityCollapseEnabled && !world.paused && !placementSession && world.entities.length > 0 ? handleUnsupportedBricksDetected : undefined}
              worldEntityPlacementPreview={worldEntityPlacement?.entities}
              selectedWorldEntityId={selectedWorldEntityId}
              focusedWorldEntityId={activeScenarioCameraFocus ? scenarioCameraFocus?.entityId : undefined}
              controlledWorldEntityId={activeControlledWorldEntityId || undefined}
              firstPersonWatching={firstPersonWatching}
              firstPersonStoryPromptKey={firstPersonStoryPromptKey}
              firstPersonMode={firstPersonMode}
              firstPersonHeldBrick={firstPersonHeldBrick}
              onThirdPersonDestroyBricks={handleThirdPersonDestroyBricks}
              onThirdPersonCombatHit={handleThirdPersonSceneCombatHit}
              onThirdPersonRepair={handleThirdPersonRepair}
              onThirdPersonPlaceBrickAt={handleThirdPersonPlaceBrickAt}
              onFirstPersonPreviewSurfaceChange={setFirstPersonPreviewSurface}
              onFirstPersonPlacePreviewBrick={handleFirstPersonPlacePreviewBrick}
              onFirstPersonRotateHeldBrick={handleFirstPersonRotateHeldBrick}
              onFirstPersonPickBrick={(brickId, color) => {
                handleAssignHotbarSlot(thirdPersonHotbarIndex, brickId, color)
                const pickedDef = brickById.get(brickId)
                firstPersonHudStore.showSquadToast(
                  locale === 'zh-CN'
                    ? `已吸取：${pickedDef?.name ?? brickId}`
                    : `Picked: ${pickedDef?.name ?? brickId}`,
                )
              }}
              onThirdPersonSelectHotbarSlot={(digit) => {
                if (digit < 1 || digit > 9) return
                if (firstPersonMode === 'combat') {
                  if (!controlledWorldEntity) return
                  const skills = skillLoadout(controlledWorldEntity.definitionId, controlledWorldEntity.autonomy.decisionKey ?? controlledWorldEntity.id).skills
                  const skill = skills[digit - 1]
                  if (skill) window.dispatchEvent(new CustomEvent('brick-flow-equip', { detail: skill }))
                } else if (digit <= thirdPersonHotbar.length) {
                  setThirdPersonHotbarIndex(digit - 1)
                }
              }}
              onThirdPersonCycleHotbarSlot={(delta) => {
                if (firstPersonMode === 'combat') {
                  if (!controlledWorldEntity) return
                  const skills = skillLoadout(controlledWorldEntity.definitionId, controlledWorldEntity.autonomy.decisionKey ?? controlledWorldEntity.id).skills
                  if (skills.length <= 1) return
                  const currentSkill = firstPersonHudStore.getState().equippedSkill
                  const currentIdx = Math.max(0, skills.indexOf(currentSkill))
                  const nextSkill = skills[(currentIdx + delta + skills.length) % skills.length]
                  window.dispatchEvent(new CustomEvent('brick-flow-equip', { detail: nextSkill }))
                } else if (thirdPersonHotbar.length > 0) {
                  setThirdPersonHotbarIndex((current) => (current + delta + thirdPersonHotbar.length) % thirdPersonHotbar.length)
                }
              }}
              onThirdPersonPointerLockChange={setIsThirdPersonPointerLocked}
              onExitThirdPersonControl={exitThirdPersonControl}
              placementPreviewBricks={activeControlledWorldEntityId ? firstPersonPreviewBricks : placementSession?.previewBricks}
              placementGhostOffset={placementGhostOffset}
              placementSourceBrickIds={placementSourceBrickIds}
              placementActive={Boolean(placementSession || worldEntityPlacement)}
              onSelect={generationPreview || activeControlledWorldEntityId ? () => undefined : selectBrick}
              onSelectConnected={isPlayMode || generationPreview || activeControlledWorldEntityId ? undefined : selectConnectedGroup}
              onSelectWorldEntity={activeControlledWorldEntityId ? undefined : selectWorldEntity}
              onPlacementPointChange={updatePlacementPoint}
              onConfirmPlacement={confirmActivePlacement}
              onCancelPlacement={cancelPlacement}
              onBeginDragSelected={isPlayMode || activeControlledWorldEntityId ? undefined : beginSelectedPlacement}
              analysisPaused={isGenerating || Boolean(keyboardTransforms) || Boolean(activeControlledWorldEntityId)
                || (previewIsRefining && !isPlayMode && !selectedId && !placementSession && sceneViewMode === 'border')}
              transformsByBrickId={keyboardTransforms}
              onEndNudge={endKeyboardMove}
              onNudgeSelected={nudgeSelected}
              onRotateSelected={rotateSelected}
              keyboardEnabled={!isGenerating && !isConfigOpen && !isGuideOpen && !isPromptPreviewOpen && !isAssetLibraryOpen && !isObjImportOpen && !isImportDiagnosticsOpen && !isManualOpen && !isStabilityLabOpen}
              brickShortcutsEnabled={!isPlayMode}
              onDeleteSelected={deleteSelected}
            />}
          </Suspense>
          </SceneErrorBoundary>
          {storyDockVisible && (
            <Suspense fallback={null}>
              <WorldStoryDock
                rehearsal={Boolean(nodeRehearsalLabel)}
                dialogueEntry={storyDialogue}
                storyActions={storyActions}
                firstPersonWatching={firstPersonWatching}
                openRequest={storyDockOpenRequest}
                world={world}
                bricks={plan.bricks}
                structures={plan.structures ?? []}
                activeControlledEntityId={activeControlledWorldEntityId}
                storyFollowEnabled={storyFollowEnabled}
                storyFollowPaused={diagnosticView || Boolean(activeControlledWorldEntityId)}
                onSetStoryFollowEnabled={next => {
                  if (next) stopCameraFocus()
                  setStoryFollowEnabled(next)
                }}
                llmConfigured={llmConfigComplete}
                isLlmTesting={isTestingLlmConfig}
                isDirectorThinking={isTavernDirectorThinking}
                continuousAiDirectorEnabled={isContinuousAiDirectorEnabled}
                isAiActivityThinking={isTavernAiThinking}
                onGenerateStory={() => generateTavernStory()}
                onPlayActivity={runTavernActivity}
                onPlayAiActivity={runAiTavernActivity}
                onDirectWorld={runTavernDirectorTurn}
                onSetContinuousAiDirectorEnabled={setIsContinuousAiDirectorEnabled}
                onStopDirector={stopTavernDirector}
                onCommitDirectorTurn={commitTavernDirectorTurn}
                onReplayDirectorTurn={replayTavernDirectorTurn}
                onReplayDirectorEntry={replayTavernDirectorTurn}
                onSelectEntity={selectWorldEntity}
                selectedReference={selectedNarrativeReference}
                onSelectReference={selectNarrativeReference}
                onStoryAction={(actionId) => {
                  const storyWorld = worldRef.current
                  const storyPlan = planRef.current
                  const action = getWorldStoryActions(storyWorld, storyPlan.structures, { rehearsal: Boolean(nodeRehearsalLabel) }).find(candidate => candidate.id === actionId)
                  if (!action || action.running || !issuePlayerWorldCommand(action.actorId, action.command)) return false
                  // The authored order, not manual physics, now drives this actor.
                  if (!firstPersonWatching && action.actorId === activeControlledWorldEntityId) enterFirstPersonWatch(action.actorId)
                  const actor = storyWorld.entities.find(entity => entity.id === action.actorId)
                  if (actor && !storyFollowInPlay && scenarioPlaytest?.linked && !activeControlledWorldEntityId && scenarioLandmarks.length) {
                    const shot = frameStoryTravel(storyPlan, action.command, actor.transform, scenarioLandmarks, new Set(hiddenScenarioBrickIds))
                    if (shot) {
                      setBattleFocus(undefined)
                      setScenarioCameraFocus({ requestId: action.id, planId: storyPlan.id, shot })
                    }
                  }
                  if (action.companionCommands?.length) {
                    setWorld((current) => {
                      const currentPlan = planRef.current
                      const currentHidden = createWorldHiddenTargetIndex(current.hiddenTargets, currentPlan.structures ?? [])
                      let next = current
                      for (const companion of action.companionCommands ?? []) {
                        if (currentHidden.hiddenEntityIds.has(companion.entityId)) continue
                        const issued = issueWorldEntityCommand(
                          next,
                          companion.entityId,
                          companion.command,
                          (target) => target.kind === 'entity'
                            ? next.entities.some((entity) => entity.id === target.id && entity.health > 0 && !currentHidden.hiddenEntityIds.has(target.id))
                            : target.kind === 'structure'
                              ? (currentPlan.structures ?? []).some((structure) => structure.id === target.id && !currentHidden.hiddenStructureIds.has(structure.id))
                              : target.kind === 'brick'
                                ? currentPlan.bricks.some((brick) => brick.id === target.id && !currentHidden.hiddenBrickIds.has(brick.id))
                                : target.kind === 'waypoint' && target.id.startsWith('point:')
                                  ? (() => {
                                      const coords = target.id.slice('point:'.length).split(',').map(Number)
                                      return coords.length === 3 && coords.every(Number.isFinite)
                                    })()
                                  : false,
                          'replace',
                        )
                        if (issued.ok) next = issued.world
                      }
                      return { ...next, paused: false }
                    })
                  } else {
                    setWorld(current => ({ ...current, paused: false }))
                  }
                  return true
                }}
                onAdvanceDialogue={(scenarioId) => setWorld(current => advanceWorldScenarioDialogue(current, scenarioId, { enableAi: llmConfigComplete, plan: planRef.current }))}
                onRetryPath={(actor, target) => setWorld(current => retryStoryPath(current, actor, target))}
                onResumeWorld={() => setWorld(current => ({ ...current, paused: false }))}
                onOpenTavern={() => openTavern()}
                onClose={() => {
                  setIsContinuousAiDirectorEnabled(false)
                  stopTavernDirector()
                  setIsWorldStoryDockOpen(false)
                }}
              />
            </Suspense>
          )}
          {!isPlayMode && paintToolMode !== 'off' && !placementSession && !activeControlledWorldEntityId && (
            <div className="scene-paint-dock" role="toolbar" aria-label={t('paintBrush.toggle')}>
              <div className="scene-paint-swatches" title={paintToolMode === 'eyedropper' ? t('paintBrush.hintDropper') : t('paintBrush.hintBrush')}>
                {(['red', 'reddish-brown', 'pearl-gold', 'tan', 'brown', 'dark-gray', 'gray', 'white', 'black', 'dark-green', 'green', 'blue', 'trans-orange'] as const).map((color) => (
                  <button
                    key={color}
                    type="button"
                    className={`scene-paint-swatch${paintColor === color ? ' active' : ''}`}
                    style={{ background: `var(--brick-${color})` }}
                    aria-label={color}
                    title={color}
                    onClick={() => {
                      setPaintColor(color)
                      setPaintToolMode('brush')
                    }}
                  />
                ))}
              </div>
              <span className="scene-paint-divider" aria-hidden="true" />
              <button
                type="button"
                className={`scene-paint-tool${paintToolMode === 'eyedropper' ? ' active' : ''}`}
                aria-pressed={paintToolMode === 'eyedropper'}
                title={t('paintBrush.hintDropper')}
                onClick={() => setPaintToolMode((m) => (m === 'eyedropper' ? 'brush' : 'eyedropper'))}
              >
                <Pipette size={13} aria-hidden="true" />
                <span>{t('paintBrush.eyedropper')}</span>
              </button>
              <button
                type="button"
                className={`scene-paint-tool${paintSameColorGroup ? ' active' : ''}`}
                aria-pressed={paintSameColorGroup}
                onClick={() => setPaintSameColorGroup((v) => !v)}
              >
                <Layers size={13} aria-hidden="true" />
                <span>{t('paintBrush.sameColor')}</span>
              </button>
              <button
                type="button"
                className="scene-paint-done"
                onClick={() => setPaintToolMode('off')}
              >
                {t('paintBrush.done')}
              </button>
            </div>
          )}
          {!isPlayMode && <BrickEditorPanel
            plan={plan}
            selectedBrick={selectedBrick}
            selectedCount={selectedBatchCount}
            selectedBrickIds={activeSelectedIds}
            selectedStructure={selectedStructure}
            onUpdateBrick={updateBrick}
            onBatchUpdateLights={batchUpdateBrickLights}
            onDuplicate={duplicateSelected}
            onDelete={deleteSelected}
            onSolidify={solidifySelected}
            onUpdateStructure={updateSelectedStructure}
            onDissolveStructure={dissolveSelectedStructure}
            onClose={() => selectBrick('')}
          />}
          {isPlayMode && selectedStructure && !selectedWorldEntity && !activeControlledWorldEntityId && (
            <PlayLocationCard
              structure={selectedStructure}
              heroEntity={playableHeroEntity}
              locale={locale}
              onMoveHeroToStructure={(entityId, structureId) => {
                const ok = issuePlayerWorldCommand(entityId, { type: 'move', target: { kind: 'structure', id: structureId } })
                if (ok) setWorld((current) => ({ ...current, paused: false }))
                return ok
              }}
              onClose={() => selectBrick('')}
            />
          )}
          {controlledWorldEntity && nearbyInteractiveProp && (
            <div className="fp-interact-pill" role="status" aria-live="polite">
              {nearbyInteractiveProp.kind === 'lantern'
                ? t(nearbyInteractiveProp.currentlyLit ? 'worldInteract.lanternOff' : 'worldInteract.lanternOn')
                : `${t('worldInteract.ringBell')} · ${nearbyInteractiveProp.label}`}
            </div>
          )}
          {controlledWorldEntity && (
            <FirstPersonHudOverlay
              factions={world.factions}
              factionRelations={world.factionRelations}
              controlledEntity={controlledWorldEntity}
              watching={firstPersonWatching}
              canControl={canPlayerControlWorldEntity(controlledWorldEntity, worldSettings)}
              onWatch={() => watchFirstPerson(controlledWorldEntity.id)}
              onControl={() => enterThirdPersonControl(controlledWorldEntity.id)}
              entities={world.entities}
              elapsedSeconds={world.elapsedSeconds}
              paused={world.paused}
              isPointerLocked={isThirdPersonPointerLocked}
              sfxMuted={sfxMuted}
              mode={firstPersonMode}
              onSetMode={setFirstPersonMode}
              brickRotationDegrees={firstPersonBrickRotation * 90}
              hotbarIndex={thirdPersonHotbarIndex}
              hotbar={thirdPersonHotbar}
              onToggleSfxMute={() => {
                const next = !sfxMuted
                setSfxMuted(next)
                setSoundMuted(next)
              }}
              onSelectHotbarIndex={setThirdPersonHotbarIndex}
              onExit={() => exitThirdPersonControl(controlledWorldEntity.id, controlledWorldEntity.transform)}
            />
          )}
          {selectedWorldEntity && !activeControlledWorldEntityId && (
            <Suspense fallback={null}>
              <WorldEntityEditorPanel
                entity={selectedWorldEntity}
                elapsedSeconds={world.elapsedSeconds}
                commandTargets={worldCommandTargets}
                mode={isPlayMode ? 'play' : 'edit'}
                canControlEntity={canPlayerControlWorldEntity(selectedWorldEntity, worldSettings)}
                canIssueOrders={canPlayerIssueOrderToWorldEntity(selectedWorldEntity, worldSettings)}
                onOpenAdvanced={openTavern}
                onUpdate={updateWorldEntity}
                onIssueCommand={issuePlayerWorldCommand}
                onEnterThirdPerson={enterThirdPersonControl}
                onWatchFirstPerson={watchFirstPerson}
                onDelete={deleteWorldEntity}
                onClose={() => selectWorldEntity('')}
              />
            </Suspense>
          )}
        </div>

        {!isPlayMode && <BrickCountsPanel
          plan={plan}
          brickCounts={brickCounts}
          onAddBrick={beginNewBrickPlacement}
          onConfirmPlacement={confirmDraggedPlacement}
          onCancelPlacement={cancelPlacement}
          hotbarAssignMode={Boolean(activeControlledWorldEntityId && !firstPersonWatching && !isThirdPersonPointerLocked)}
          onAssignHotbarSlot={handleAssignHotbarSlot}
        />}
      </section>

      {!isPlayMode && <ControlPanel
        debugMode={debugMode}
        engineStatusLabel={t('control.engineStatus', { status: llmEngineStatusLabel })}
        engineStatusTone={llmEngineStatusTone}
        onEngineStatusClick={llmEngineStatus === 'connected' ? undefined : () => setIsConfigOpen(true)}
        prompt={prompt}
        setPrompt={setPrompt}
        isGenerating={isGenerating}
        imagePreview={imagePreview}
        imageName={imageName}
        onImage={handleImage}
        onGenerate={handleGenerate}
        onCancelGenerate={cancelGenerate}
        onOpenPromptPreview={openPromptPreview}
        brickCounts={brickCounts}
        onAddBrick={beginNewBrickPlacement}
        onAddWorldEntity={beginWorldEntityPlacement}
        npcPlacementFaction={npcPlacementFaction}
        onNpcPlacementFactionChange={handleNpcPlacementFactionChange}
        npcPlacementBatchCount={npcPlacementBatchCount}
        onNpcPlacementBatchCountChange={handleNpcPlacementBatchCountChange}
        onConfirmPlacement={confirmDraggedPlacement}
        onCancelPlacement={cancelPlacement}
        hotbarAssignMode={Boolean(activeControlledWorldEntityId && !firstPersonWatching && !isThirdPersonPointerLocked)}
        onAssignHotbarSlot={handleAssignHotbarSlot}
        worldEntityCounts={worldEntityCounts}
        inventoryOverrides={inventoryOverrides}
        onInventoryChange={(brickId, inventory) => {
          setInventoryOverrides((current) => {
            const next = { ...current }
            if (inventory === undefined) delete next[brickId]
            else if (Number.isFinite(inventory)) next[brickId] = Math.max(0, Math.floor(inventory))
            return next
          })
        }}
        onResetInventory={() => setInventoryOverrides({})}
        catalogPack={catalogPack}
        onCatalogPackChange={setCatalogPack}
      />}

      {generationError && (
        <div className="toast-region" aria-live={generationFeedbackTone === 'error' ? 'assertive' : 'polite'}>
          <div className={`feedback-toast ${generationFeedbackTone} ${generationManualOffer ? 'offer' : ''}`} role={generationFeedbackTone === 'error' ? 'alert' : 'status'}>
            <p>{generationError}</p>
            {generationManualOffer && (
              <button
                className="action-button"
                type="button"
                onClick={() => {
                  clearGenerationFeedback()
                  openManual()
                }}
              >
                {t('generation.openManual')}
              </button>
            )}
            <button
              className="icon-button"
              type="button"
              aria-label={t('common.close')}
              title={t('common.close')}
              onClick={clearGenerationFeedback}
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      {importReport && !generationError && !isAssetLibraryOpen && (
        <div className="import-report" role="status" aria-live="polite">
          <div>
            <strong>{importReport.title}</strong>
            {importReport.details.map((detail) => <span key={detail}>{detail}</span>)}
          </div>
          <button className="icon-button" type="button" aria-label={t('common.close')} title={t('common.close')} onClick={() => setImportReport(undefined)}>
            <X size={16} />
          </button>
        </div>
      )}

      {generationManualOffer && !generationError && (
        <div className="toast-region" aria-live="polite">
          <div className="feedback-toast success offer" role="status">
            <p>{generationSummary ?? t('generation.manualOffer')}</p>
            <button
              className="action-button"
              type="button"
              onClick={() => {
                setGenerationManualOffer(false)
                openManual()
              }}
            >
              {t('generation.openManual')}
            </button>
            <button
              className="icon-button"
              type="button"
              aria-label={t('common.close')}
              title={t('common.close')}
              onClick={clearGenerationFeedback}
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      {isObjImportOpen && (
        <Suspense fallback={null}>
          <ObjImportModal
            open
            initialFile={droppedObjFile}
            onClose={() => {
              setIsObjImportOpen(false)
              setDroppedObjFile(undefined)
            }}
            onImported={importObjResult}
          />
        </Suspense>
      )}

      {debugMode && isImportDiagnosticsOpen && (
        <Suspense fallback={null}>
          <ImportDiagnosticsModal
            diagnostics={importDiagnostics}
            onChange={setImportDiagnostics}
            onClose={() => setIsImportDiagnosticsOpen(false)}
          />
        </Suspense>
      )}

      {isStabilityLabOpen && (
        <Suspense fallback={null}>
          <StabilityLab
            key={activeProjectId}
            plan={plan}
            projectId={activeProjectId ?? ''}
            inventoryOverrides={inventoryOverrides}
            onClose={() => setIsStabilityLabOpen(false)}
            onApplyReinforcement={applyStructuralReinforcement}
          />
        </Suspense>
      )}

      {isTavernOpen && (
        <Suspense fallback={null}>
          <WorldTavern
            key={tavernCharacterId ?? 'story'}
            history={{ canUndo, canRedo, undo: undoPlan, redo: redoPlan }}
            initialCharacterId={tavernCharacterId}
            onEditFactions={isPlayMode ? undefined : editWorld}
            onUpdateCharacter={isPlayMode ? undefined : updateWorldEntity}
            playMode={isPlayMode}
            world={world}
            onRestartStory={!world.scenarioSource && world.scenarioAssetId === world.scenarios[0]?.assetId
              && hasDefaultWorldScenario(world.scenarioAssetId)
              ? () => restartWorldStory(world.scenarios[0].assetId)
              : undefined}
            llmConfigured={llmConfigComplete}
            worldSettings={worldSettings}
            onUpdateWorldSettings={updateWorldSettings}
            onContinueStory={() => {
              if (!isPlayMode) enterPlayMode()
              setStoryDockOpenRequest(request => request + 1)
              setIsTavernOpen(false)
              setIsWorldStoryDockOpen(true)
            }}
            onClearHistory={clearTavernHistory}
            onUpdateScenario={updateWorldScenario}
            onAddScenario={addAuthoredWorldScenario}
            onDeleteScenario={deleteAuthoredWorldScenario}
            structures={plan.structures ?? []}
            bricks={plan.bricks}
            onSetTargetVisibility={setWorldTargetVisibility}
            onPlaytestStage={nodeRehearsalLabel ? undefined : (scenario, stageId) => requestNodeRehearsal(scenario.id, stageId)}
            onClose={() => {
              tavernAiAbortRef.current?.abort()
              setIsTavernOpen(false)
            }}
          />
        </Suspense>
      )}

      {nodeRehearsalRequest && <NodeRehearsalDialog
        label={nodeRehearsalRequest.label}
        result={nodeRehearsalRequest.result}
        onChoose={(key, id) => evaluateNodeRehearsal({ ...nodeRehearsalRequest, choices: { ...nodeRehearsalRequest.choices, [key]: id } })}
        onPrepared={() => {
          if (nodeRehearsalRequest.result.kind === 'ready') launchNodeRehearsal(nodeRehearsalRequest.result.world, nodeRehearsalRequest.label, nodeRehearsalRequest.plan)
        }}
        onCurrent={() => {
          const stage = stageWorldScenarioRehearsal(workspaceSession.getSnapshot().world, nodeRehearsalRequest.scenarioId, nodeRehearsalRequest.stageId)
          if (stage) launchNodeRehearsal(stage, nodeRehearsalRequest.label)
        }}
        onClose={() => setNodeRehearsalRequest(undefined)}
      />}

      {isConfigOpen && (
        <Suspense fallback={null}>
          <ConfigModal
            config={llmConfig}
            engineStatusLabel={llmEngineStatusLabel}
            testing={isTestingLlmConfig}
            feedback={llmConfigFeedback}
            onUpdate={updateLlmConfig}
            onFeedback={setLlmConfigFeedback}
            onTest={handleTestLlmConfig}
            onClose={() => setIsConfigOpen(false)}
          />
        </Suspense>
      )}

      {isPromptPreviewOpen && (
        <Suspense fallback={null}>
          <PromptPreviewModal
            promptPreview={promptPreview}
            copyStatus={promptCopyStatus}
            onCopy={copyPromptPreview}
            onExport={exportPromptPreview}
            onClose={() => {
              setIsPromptPreviewOpen(false)
              setPromptCopyStatus('idle')
            }}
          />
        </Suspense>
      )}

      {isAssetLibraryOpen && (
        <Suspense fallback={null}>
          <AssetLibraryModal
            personal={{entries:personalEntries,active:personalActive,busy:personalBusy,status:personalStatus,canOpen:canOpenPersonal,
              canSave:canOpenPersonal && world.scenarios.length>0,save:savePersonal,open:openPersonal}}
            plan={plan}
            renovation={canRenovate ? {
              scene: localRenovationScene(workspaceSession),
              version: `${activeProjectId}:${workspaceSession.getEpoch()}:${workspaceSession.getRevision()}`,
              busy: workspaceStorage.busy,
              canCreate: Boolean(activeProjectId && (workspaceStorage.status === 'saved' || workspaceStorage.status === 'saving')),
              onCreate: (scene, signal) => switchRenovationProject(signal, scene),
              onReturn: returnToOriginal,
              preview: signal => previewEditorRenovation(workspaceSession, signal, () => workspaceStorage.isCurrentProject(activeProjectId)),
              canApply: () => workspaceStorage.verifyCurrentProject(activeProjectId),
              onApplied: (report: SceneRenovationReport) => {
                playBrickAssembleChord()
                offerRenovationPlaytest(report)
                clearWorkspaceSelection()
                clearGenerationFeedback()
                setImportReport(undefined)
                setIsAssetLibraryOpen(false)
              },
            } : undefined}
            assetLibraryKind={assetLibraryKind}
            assetRecoveryFailed={assetRecoveryFailed}
            assetTitle={assetTitle}
            assetCategory={assetCategory}
            assetDescription={assetDescription}
            assetQuery={assetQuery}
            assetCategoryFilter={assetCategoryFilter}
            assetCategories={assetCategories}
            finishedAssetsCount={finishedAssets.length}
            visibleFinishedAssets={visibleFinishedAssets}
            isLoadingAsset={isLoadingAsset || isGenerating || !workspaceStorage.hydrated}
            scenarioQuery={scenarioQuery}
            worldScenariosCount={worldScenarios.length}
            visibleWorldScenarios={visibleWorldScenarios}
            onClose={() => setIsAssetLibraryOpen(false)}
            onSelectKind={setAssetLibraryKind}
            onRetryAssetRecovery={() => {
              setAssetRecoveryFailed(false)
              setAssetRecoveryAttempt((attempt) => attempt + 1)
            }}
            onRenamePlan={renamePlan}
            onExportPlan={exportPlan}
            onExportLDraw={exportLDraw}
            onOpenManual={() => {
              setIsAssetLibraryOpen(false)
              void openManual()
            }}
            onImportPlan={(file) => {
              if (!file) return
              setIsAssetLibraryOpen(false)
              handleImportPlan(file)
            }}
            onAssetTitleChange={setAssetTitle}
            onAssetCategoryChange={setAssetCategory}
            onAssetDescriptionChange={setAssetDescription}
            onAddFinishedAsset={addFinishedAsset}
            onAssetQueryChange={setAssetQuery}
            onResetFinishedAssets={resetFinishedAssets}
            onSelectAssetCategoryFilter={setAssetCategoryFilter}
            onLoadFinishedAsset={loadFinishedAsset}
            onOpenAssetManual={(asset) => void openAssetManual(asset)}
            onDeleteFinishedAsset={deleteFinishedAsset}
            onScenarioQueryChange={setScenarioQuery}
            onApplyWorldScenario={applyWorldScenario}
          />
        </Suspense>
      )}

      {isManualOpen && buildManual && (
        <Suspense fallback={null}>
          <BuildManualModal
            buildManual={buildManual}
            manualPlanId={manualPlan?.id}
            manualStepIndex={manualStepIndex}
            selectedManualStep={selectedManualStep}
            selectedManualValidation={selectedManualValidation}
            manualStepPage={manualStepPage}
            visibleManualSteps={visibleManualSteps}
            manualDisplayBricks={manualDisplayBricks}
            manualHighlightedIds={manualHighlightedIds}
            manualCameraFocusIds={manualCameraFocusIds}
            isManualPlaying={isManualPlaying}
            isManualExploded={isManualExploded}
            manualPlaybackIntervalMs={manualPlaybackIntervalMs}
            manualIssueCount={manualIssueCount}
            manualBlockingIssueCount={manualBlockingIssueCount}
            manualIssueSummary={manualIssueSummary}
            manualCopyStatus={manualCopyStatus}
            exportingManualHtml={exportingManualHtml}
            onClose={closeManual}
            onSetManualStepIndex={setManualStepIndex}
            onSetIsManualPlaying={setIsManualPlaying}
            onSetIsManualExploded={setIsManualExploded}
            onSetManualPlaybackIntervalMs={setManualPlaybackIntervalMs}
            onCopyMarkdown={copyManualMarkdown}
            onExportMarkdown={exportManualMarkdown}
            onExportHtml={exportManualHtml}
            onExportJson={exportManual}
            getManualMarkdown={getManualMarkdown}
            ignoreSceneInteraction={ignoreSceneInteraction}
          />
        </Suspense>
      )}
      {isGuideOpen && (
        <Suspense fallback={null}>
          <GuideModal onClose={() => setIsGuideOpen(false)} />
        </Suspense>
      )}
    </main>
    </DeferBrickGlyphs.Provider>
    </WorldFactionContext.Provider>
  )
}

export default App

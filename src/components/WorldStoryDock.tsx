import { StoryDockMoveHandle } from './StoryDockMoveHandle'
import { getWorldStoryActions, getWorldStoryDelay, getWorldStoryPendingTimer } from '../lib/worldStoryActions'
import { type getStoryDockDialogue, graphPendingAi } from '../lib/worldScenarioGraph'
import { BookOpen, Bot, Bug, ChevronDown, Database, Dice5, Gamepad2, Gauge, GlassWater, MessageCircle, RefreshCw, Send, Sparkles, Square, Timer, TrendingUp, Video, X } from 'lucide-react'
import { type PointerEvent as ReactPointerEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { resizeBottomDockHeight, resizeBottomDockWidth } from '../lib/bottomDockResize'
import { isDebugModeEnabled } from '../lib/debugMode'
import { useI18n } from '../lib/i18n'
import { createWorldAiSnapshot } from '../lib/worldAi'
import {
  buildContinuousDirectorIntent,
  continuousDirectorPollIntervalMs,
  getContinuousDirectorBackoffMs,
  getContinuousDirectorCadenceMs,
  shouldRunContinuousDirectorPulse,
} from '../lib/worldContinuousDirector'
import { createWorldDirectorCheckpoint } from '../lib/worldDirectorReplay'
import { getWorldDirectorExecutionFailureReason, getWorldDirectorExecutionPresentation } from '../lib/worldDirectorExecution'
import {
  buildWorldNarrativeFeed,
  upsertWorldDirectorEntry,
  type ActiveWorldDirectorTurn,
  type WorldNarrativeFeedBlock,
  type WorldNarrativeFeedItem,
} from '../lib/worldNarrativeFeed'
import { inspectWorldScenarioRuntime } from '../lib/worldScenarioDiagnostics'
import { deriveWorldReflections, rankWorldCognitionCandidates, retrieveWorldClues, retrieveWorldMemories } from '../lib/worldCognition'
import { buildWorldCognitionTraceEntry, createWorldCognitionTraceStore, type WorldCognitionTraceEntry } from '../lib/worldCognitionTrace'
import type { TavernDirectorEntry, TavernDirectorStreamPreview } from '../lib/worldTavernDirector'
import type { TavernActivityKind, TavernActivityResult } from '../lib/worldTavernActivities'
import type { BrickStructure, PlacedBrick } from '../types/bricks'
import type { WorldDirectorTurn, WorldState } from '../types/world'
import { getPlayerControlledWorldEntities } from '../lib/worldSettings'

type WorldStoryDockProps = {
  dialogueEntry: ReturnType<typeof getStoryDockDialogue>
  storyActions?: ReturnType<typeof getWorldStoryActions>
  firstPersonWatching?: boolean
  openRequest: number
  world: WorldState
  bricks: PlacedBrick[]
  structures: BrickStructure[]
  activeControlledEntityId?: string
  storyFollowEnabled: boolean
  storyFollowPaused: boolean
  onSetStoryFollowEnabled: (enabled: boolean) => void
  llmConfigured: boolean
  isLlmTesting: boolean
  isDirectorThinking: boolean
  continuousAiDirectorEnabled: boolean
  isAiActivityThinking: boolean
  onGenerateStory: () => void
  onPlayActivity: (activity: TavernActivityKind, focusEntityId?: string) => TavernActivityResult | undefined
  onPlayAiActivity: (activity: TavernActivityKind, focusEntityId?: string) => Promise<TavernActivityResult | undefined>
  onDirectWorld: (
    text: string,
    recentEntries: TavernDirectorEntry[],
    onEntry: (entry: TavernDirectorEntry) => void,
    onProgress: (progress: { reasoningDelta?: string; preview?: TavernDirectorStreamPreview }) => void,
  ) => Promise<{
    requestMessage: string
    responseMessage: string
    contextStats?: WorldDirectorTurn['contextStats']
    validationIssues?: WorldDirectorTurn['validationIssues']
  }>
  onSetContinuousAiDirectorEnabled: (enabled: boolean) => void
  onStopDirector: () => void
  onCommitDirectorTurn: (turn: WorldDirectorTurn) => void
  onReplayDirectorTurn: (turn: WorldDirectorTurn) => Promise<void>
  onReplayDirectorEntry: (turn: WorldDirectorTurn, entryId: string) => Promise<void>
  onSelectEntity: (entityId: string) => void
  onStoryAction: (actionId: string) => boolean
  onAdvanceDialogue: (scenarioId: string) => void
  onRetryPath?: (actor: string, target: string) => void
  onResumeWorld: () => void
  onOpenTavern: () => void
  onClose: () => void
}

const storyActivityOptions: Array<{
  kind: TavernActivityKind
  icon: typeof GlassWater
  zh: string
  en: string
}> = [
  { kind: 'toast', icon: GlassWater, zh: '碰一杯', en: 'Raise a mug' },
  { kind: 'dice', icon: Dice5, zh: '掷骰子', en: 'Roll dice' },
  { kind: 'rumor', icon: MessageCircle, zh: '听传闻', en: 'Hear a rumor' },
]

const minimumStoryPanelHeight = 220
const minimumWatchPanelHeight = 174
const minimumStoryPanelWidth = 420
const initialStoryPanelHeight = () => Math.min(360, Math.max(minimumStoryPanelHeight, window.innerHeight * .34))
const initialStoryPanelWidth = () => Math.min(760, Math.max(0, window.innerWidth - 24))

type NarrativeReference = {
  name: string
  details: string
  entityId?: string
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const AnnotatedText = ({
  text,
  references,
  onSelectEntity,
}: {
  text: string
  references: NarrativeReference[]
  onSelectEntity?: (entityId: string) => void
}) => {
  if (references.length === 0) return text
  const referenceByName = new Map(references.map((reference) => [reference.name, reference]))
  const pattern = new RegExp(`(${references.map((reference) => escapeRegExp(reference.name)).join('|')})`, 'g')
  return text.split(pattern).map((part, index): ReactNode => {
    const reference = referenceByName.get(part)
    if (!reference) return part
    return reference.entityId && onSelectEntity
      ? (
          <button
            type="button"
            className="narrative-reference entity"
            title={`${reference.details}\n${localeSelectionHint}`}
            onClick={() => onSelectEntity(reference.entityId!)}
            key={`${part}-${index}`}
          >
            {part}
          </button>
        )
      : <span className="narrative-reference" title={reference.details} tabIndex={0} key={`${part}-${index}`}>{part}</span>
  })
}

const localeSelectionHint = '点击选中角色 / Click to select'

const FeedBlock = ({
  block,
  world,
  structures,
  references,
  locale,
  disabled,
  onChoose,
  onSelectEntity,
}: {
  block: WorldNarrativeFeedBlock
  world: WorldState
  structures: BrickStructure[]
  references: NarrativeReference[]
  locale: 'zh-CN' | 'en-US'
  disabled: boolean
  onChoose: (input: string) => void
  onSelectEntity: (entityId: string) => void
}) => {
  const execution = 'execution' in block ? getWorldDirectorExecutionPresentation(block) : undefined
  const executionLabel = execution?.label[locale === 'zh-CN' ? 'zh' : 'en']
  if (block.type === 'narration') return <p className="narration"><AnnotatedText text={block.text} references={references} onSelectEntity={onSelectEntity} /></p>
  if (block.type === 'dialogue') {
    const speaker = world.entities.find((entity) => entity.id === block.speakerId)
    const speakerName = speaker?.name ?? block.speakerId
    const detail = 'detail' in block ? block.detail : undefined
    const playbackBadge = executionLabel ?? (detail === 'WAITING_FOR_PROXIMITY'
      ? (locale === 'zh-CN' ? '正在接近' : 'approaching')
      : detail === 'PLAYING'
        ? (locale === 'zh-CN' ? '正在说' : 'speaking')
        : detail === 'BLOCKED_BY_PREVIOUS_EVENT'
          ? (locale === 'zh-CN' ? '前序动作失败，未播放' : 'skipped after a failed action')
        : detail === 'PLAYBACK_MISSED'
          ? (locale === 'zh-CN' ? '未能说出' : 'not played')
          : detail === 'PLAYBACK_TIMEOUT'
            ? (locale === 'zh-CN' ? '演绎超时' : 'timed out')
            : detail === 'PLAYBACK_PAUSED'
              ? (locale === 'zh-CN' ? '已暂停' : 'paused')
              : detail === 'PLAYBACK_STOPPED'
                ? (locale === 'zh-CN' ? '已停止' : 'stopped')
                : undefined)
    const playbackClass = execution
      ? ` ${execution.tone}`
      : detail === 'WAITING_FOR_PROXIMITY'
      ? ' queued'
      : detail === 'PLAYING'
        ? ' playing'
        : detail?.startsWith('PLAYBACK_') || detail === 'BLOCKED_BY_PREVIOUS_EVENT'
          ? ' interrupted'
          : ''
    return <p className={`dialogue${playbackClass}${'status' in block && block.status === 'rejected' ? ' rejected' : ''}`}><strong><AnnotatedText text={speakerName} references={references} onSelectEntity={onSelectEntity} /></strong><span>{playbackBadge && <em>{playbackBadge}</em>}“<AnnotatedText text={block.text} references={references} onSelectEntity={onSelectEntity} />”</span></p>
  }
  if (block.type === 'command') {
    const actor = world.entities.find((entity) => entity.id === block.entityId)
    const targetRef = 'target' in block.command ? block.command.target : undefined
    const target = targetRef
      ? world.entities.find((entity) => entity.id === targetRef.id)?.name
        ?? structures.find((structure) => structure.id === targetRef.id)?.name
        ?? targetRef.id
      : ''
    const commandLabel = block.command.type === 'interact'
      ? (locale === 'zh-CN' ? '交谈' : 'talk')
      : block.command.type
    const detailLabel = executionLabel ?? (block.detail === 'PLAYING'
      ? (locale === 'zh-CN' ? '执行中' : 'acting')
      : block.detail === 'PLAYED'
        ? (locale === 'zh-CN' ? '已完成' : 'completed')
        : block.detail === 'PLAYBACK_MISSED'
          ? (locale === 'zh-CN' ? '未完成' : 'not completed')
        : block.detail === 'PLAYBACK_TIMEOUT'
          ? (locale === 'zh-CN' ? '执行超时' : 'timed out')
          : block.detail === 'PLAYBACK_PAUSED'
            ? (locale === 'zh-CN' ? '已暂停' : 'paused')
            : block.detail === 'PLAYBACK_STOPPED'
              ? (locale === 'zh-CN' ? '已停止' : 'stopped')
              : block.detail === 'BLOCKED_BY_PREVIOUS_EVENT'
                ? (locale === 'zh-CN' ? '前序动作失败，已跳过' : 'skipped after a failed action')
                : block.detail)
    return <p className={`stage-direction ${block.status ?? ''}`}>〔<AnnotatedText text={actor?.name ?? block.entityId} references={references} onSelectEntity={onSelectEntity} /> · {commandLabel}{target ? <> → <AnnotatedText text={target} references={references} onSelectEntity={onSelectEntity} /></> : ''}{detailLabel ? ` · ${detailLabel}` : ''}〕</p>
  }
  if (block.type === 'relationship') {
    const from = world.entities.find((entity) => entity.id === block.fromId)?.name ?? block.fromId
    const to = world.entities.find((entity) => entity.id === block.toId)?.name ?? block.toId
    return <p className={`stage-direction ${block.status ?? ''}`}>〔<AnnotatedText text={from} references={references} onSelectEntity={onSelectEntity} />与<AnnotatedText text={to} references={references} onSelectEntity={onSelectEntity} />的关系：{block.before ?? 0} → {block.after ?? 0} · <AnnotatedText text={block.reason} references={references} onSelectEntity={onSelectEntity} />〕</p>
  }
  if (block.type === 'choice') {
    return <button type="button" className="choice" disabled={disabled} onClick={() => onChoose(block.suggestedInput)}>{block.label}</button>
  }
  return <p className="summary">{block.summary}</p>
}

const ReasoningPanel = ({
  text,
  streaming,
  locale,
}: {
  text: string
  streaming: boolean
  locale: 'zh-CN' | 'en-US'
}) => {
  const [open, setOpen] = useState(streaming)
  useEffect(() => setOpen(streaming), [streaming])
  return (
    <details
      className="world-story-reasoning"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <Bot size={12} />
        {streaming
          ? (locale === 'zh-CN' ? '正在思考……' : 'Thinking…')
          : (locale === 'zh-CN' ? '思考过程' : 'Reasoning')}
      </summary>
      <div>{text}</div>
    </details>
  )
}

const DirectorDebugPanel = ({
  item,
  locale,
}: {
  item: WorldNarrativeFeedItem
  locale: 'zh-CN' | 'en-US'
}) => (
  <details className="world-story-debug-turn">
    <summary>
      <Bug size={11} />
      {locale === 'zh-CN' ? 'LLM 编排' : 'LLM orchestration'}
      <span>{item.blocks.length} events · {item.status ?? 'completed'}</span>
    </summary>
    {item.contextStats && (
      <dl>
        <div><dt>{locale === 'zh-CN' ? '消息' : 'Messages'}</dt><dd>{item.contextStats.messageCount}</dd></div>
        <div><dt>{locale === 'zh-CN' ? '输入' : 'Input'}</dt><dd>{(item.contextStats.inputTokens ?? item.contextStats.estimatedInputTokens).toLocaleString(locale)} tok</dd></div>
        <div><dt>{locale === 'zh-CN' ? '输出' : 'Output'}</dt><dd>{item.contextStats.outputTokens?.toLocaleString(locale) ?? '—'} tok</dd></div>
        <div><dt>{locale === 'zh-CN' ? '缓存' : 'Cached'}</dt><dd>{item.contextStats.cachedTokens?.toLocaleString(locale) ?? '—'} tok</dd></div>
        <div><dt>{locale === 'zh-CN' ? '预算' : 'Budget'}</dt><dd>{item.contextStats.maxOutputTokens?.toLocaleString(locale) ?? '—'} tok</dd></div>
        <div><dt>{locale === 'zh-CN' ? '空响应重试' : 'Empty retries'}</dt><dd>{item.contextStats.responseRetryCount ?? 0}</dd></div>
        {item.contextStats.finishReason && <div><dt>{locale === 'zh-CN' ? '结束原因' : 'Finish'}</dt><dd>{item.contextStats.finishReason}</dd></div>}
      </dl>
    )}
    <section>
      <strong>{locale === 'zh-CN' ? '结构化事件' : 'Structured events'}</strong>
      <pre>{JSON.stringify(item.blocks, null, 2)}</pre>
    </section>
    {(item.validationIssues?.length ?? 0) > 0 && (
      <section>
        <strong>{locale === 'zh-CN' ? '协议拒绝记录' : 'Protocol rejections'}</strong>
        <pre>{JSON.stringify(item.validationIssues, null, 2)}</pre>
      </section>
    )}
    {item.requestMessage && (
      <section>
        <strong>{locale === 'zh-CN' ? '发送给 LLM' : 'Request to LLM'}</strong>
        <pre>{item.requestMessage}</pre>
      </section>
    )}
    {item.responseMessage && (
      <section>
        <strong>{locale === 'zh-CN' ? 'LLM 原始响应' : 'Raw LLM response'}</strong>
        <pre>{item.responseMessage}</pre>
      </section>
    )}
  </details>
)

export const WorldStoryDock = ({
  dialogueEntry,
  storyActions: suppliedStoryActions,
  firstPersonWatching,
  openRequest,
  world,
  bricks,
  structures,
  activeControlledEntityId,
  storyFollowEnabled,
  storyFollowPaused,
  onSetStoryFollowEnabled,
  llmConfigured,
  isLlmTesting,
  isDirectorThinking,
  continuousAiDirectorEnabled,
  isAiActivityThinking,
  onGenerateStory,
  onPlayActivity,
  onPlayAiActivity,
  onDirectWorld,
  onSetContinuousAiDirectorEnabled,
  onStopDirector,
  onCommitDirectorTurn,
  onReplayDirectorTurn,
  onReplayDirectorEntry,
  onSelectEntity,
  onStoryAction,
  onAdvanceDialogue,
  onRetryPath,
  onResumeWorld,
  onOpenTavern,
  onClose,
}: WorldStoryDockProps) => {
  const { locale, t } = useI18n()
  const debugMode = isDebugModeEnabled(window.location.search)
  const [collapsed, setCollapsed] = useState(false)
  useEffect(() => { setCollapsed(false) }, [openRequest])
  const [showStoryTools, setShowStoryTools] = useState(false)
  const [activityHost, setActivityHost] = useState<'local' | 'ai'>('local')
  const [focusEntityId, setFocusEntityId] = useState(world.entities.find((entity) => entity.health > 0)?.id ?? '')
  const [input, setInput] = useState('')
  const [activeTurn, setActiveTurn] = useState<ActiveWorldDirectorTurn>()
  const [panelHeight, setPanelHeight] = useState(initialStoryPanelHeight)
  // Keep director and spectator sizes independent. A full-height director
  // would cover half of the first-person view at a 720px window height.
  const [watchHeight, setWatchHeight] = useState(184)
  const compactWatch = Boolean(firstPersonWatching && !llmConfigured && !showStoryTools)
  const visibleHeight = compactWatch ? watchHeight : panelHeight
  const [panelWidth, setPanelWidth] = useState(initialStoryPanelWidth)
  const [firstPersonWidth, setFirstPersonWidth] = useState(440)
  const firstPerson = Boolean(activeControlledEntityId)
  const visibleWidth = firstPerson ? firstPersonWidth : panelWidth
  const [isResizing, setIsResizing] = useState(false)
  const panelRef = useRef<HTMLElement>(null)
  const resizeCleanupRef = useRef<() => void>()
  const feedRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const shouldAutoScrollRef = useRef(true)
  const continuousPulseInFlightRef = useRef(false)
  const continuousNextAllowedAtRef = useRef(performance.now())
  const continuousFailureCountRef = useRef(0)
  const cognitionTraceRef = useRef(createWorldCognitionTraceStore())
  const [cognitionTrace, setCognitionTrace] = useState<WorldCognitionTraceEntry[]>([])
  const [snapshotEstimate, setSnapshotEstimate] = useState<{
    entities: number
    fullDetail: number
    bytes: number
  }>()
  const mountedRef = useRef(true)
  const continuousRuntimeRef = useRef({
    world,
    llmConfigured,
    isLlmTesting,
    isDirectorThinking,
    continuousAiDirectorEnabled,
    input,
    onDirectWorld,
    onCommitDirectorTurn,
  })
  continuousRuntimeRef.current = {
    world,
    llmConfigured,
    isLlmTesting,
    isDirectorThinking,
    continuousAiDirectorEnabled,
    input,
    onDirectWorld,
    onCommitDirectorTurn,
  }
  const feed = useMemo(() => buildWorldNarrativeFeed(world, activeTurn).slice(-40), [activeTurn, world])
  const protagonist = useMemo(() => (
    world.entities.find(entity => entity.controller === 'player')
    ?? world.scenarios
      .flatMap((scenario) => scenario.graph.nodes.flatMap((node) => node.kind === 'wait' ? node.cases.map((item) => item.trigger.actorId) : []))
      .map((actorId) => world.entities.find((entity) => entity.id === actorId && entity.health > 0))
      .find((entity) => Boolean(entity))
      ?? world.entities.find((entity) => entity.controller === 'player' && entity.health > 0)
      ?? world.entities.find((entity) => entity.health > 0)
  ), [world.entities, world.scenarios])
  const references = useMemo(() => {
    const hidden = new Set(world.hiddenTargets.map((target) => `${target.kind}:${target.id}`))
    return [
      ...world.entities
        .filter((entity) => entity.name && !hidden.has(`entity:${entity.id}`))
        .map((entity): NarrativeReference => ({
          name: entity.name,
          entityId: entity.id,
          details: locale === 'zh-CN'
            ? `${entity.description}\n阵营：${entity.factionId} · 生命：${entity.health}/${entity.maxHealth}`
            : `${entity.description}\nFaction: ${entity.factionId} · Health: ${entity.health}/${entity.maxHealth}`,
        })),
      ...structures
        .filter((structure) => structure.name && !hidden.has(`structure:${structure.id}`))
        .map((structure): NarrativeReference => ({
          name: structure.name,
          details: locale === 'zh-CN'
            ? `${structure.description}\n${structure.brickIds.length} 个零件`
            : `${structure.description}\n${structure.brickIds.length} bricks`,
        })),
    ].sort((a, b) => b.name.length - a.name.length)
  }, [locale, structures, world.entities, world.hiddenTargets])
  const latestContextStats = useMemo(() => (
    [...world.narrative.directorTurns].reverse().find((turn) => turn.contextStats)?.contextStats
  ), [world.narrative.directorTurns])
  const scenarioRuntimeIssues = useMemo(() => debugMode ? inspectWorldScenarioRuntime(world) : [], [debugMode, world])
  const displayedInputTokens = latestContextStats?.inputTokens ?? latestContextStats?.estimatedInputTokens
  const isScenarioPlaying = world.scenarios.some(scenario => scenario.enabled !== false && Boolean(
    scenario.graphState?.tokens.some((token) => token.status === 'dialogue' || token.status === 'delay' || token.status === 'ai'),
  ))
  const storyActions = suppliedStoryActions ?? getWorldStoryActions(world, structures)
  const dialogueScenario = dialogueEntry?.scenario
  const dialogueLines = dialogueEntry?.active?.generatedDialogue ?? []
  const pendingScenario = !dialogueScenario && world.scenarios.find(scenario => scenario.enabled !== false && Boolean(
    scenario.graphState?.tokens.some((token) => token.status === 'ai' || token.status === 'delay'),
  ))
  const pendingDelay = pendingScenario && !graphPendingAi(pendingScenario)
    ? getWorldStoryDelay(pendingScenario, world.elapsedSeconds)
    : undefined
  const pendingTimer = !dialogueScenario && !pendingScenario
    ? getWorldStoryPendingTimer(world, storyActions)
    : undefined
  const dialogueIndex = dialogueEntry?.active?.lineIndex ?? 0
  const [actionError, setActionError] = useState('')
  const feedVersion = feed.reduce((total, item) => total + item.blocks.length, 0)
  const streamVersion = activeTurn
    ? (activeTurn.reasoning?.length ?? 0) + (activeTurn.streamPreview?.text.length ?? 0)
    : 0
  const availableEntities = world.entities.filter((entity) => entity.health > 0 && !world.hiddenTargets.some((target) => target.kind === 'entity' && target.id === entity.id))
  const { thirdPersonEntity, playerEntities } = useMemo(
    () => getPlayerControlledWorldEntities(world, activeControlledEntityId),
    [activeControlledEntityId, world],
  )
  const leadPartyCompanionCount = useMemo(() => {
    const lead = thirdPersonEntity ?? playerEntities[0]
    if (!lead?.partyId) return 0
    const party = world.parties.find((candidate) => candidate.id === lead.partyId)
    if (!party) return 0
    const hiddenIds = new Set(world.hiddenTargets.filter((target) => target.kind === 'entity').map((target) => target.id))
    return party.members.filter((member) => {
      if (member.entityId === lead.id || member.status !== 'active' || hiddenIds.has(member.entityId)) return false
      const entity = world.entities.find((candidate) => candidate.id === member.entityId)
      return Boolean(entity && entity.health > 0)
    }).length
  }, [playerEntities, thirdPersonEntity, world.entities, world.hiddenTargets, world.parties])
  const getResizeViewport = () => {
    const bounds = panelRef.current?.parentElement?.getBoundingClientRect()
    return bounds
      ? { width: bounds.width, height: bounds.height }
      : { width: window.innerWidth, height: window.innerHeight }
  }

  useEffect(() => {
    if (availableEntities.some((entity) => entity.id === focusEntityId)) return
    setFocusEntityId(availableEntities[0]?.id ?? '')
  }, [availableEntities, focusEntityId])

  useEffect(() => {
    const container = feedRef.current
    if (container && shouldAutoScrollRef.current) container.scrollTop = container.scrollHeight
  }, [feed.length, feedVersion, streamVersion, compactWatch])

  useEffect(() => {
    const parent = panelRef.current?.parentElement
    if (!parent) return
    const clampToViewport = () => {
      const bounds = parent.getBoundingClientRect()
      setPanelHeight((current) => Math.min(current, Math.max(0, bounds.height - 24)))
      setWatchHeight((current) => Math.min(current, Math.max(0, bounds.height - 24)))
      setPanelWidth((current) => Math.min(current, Math.max(0, bounds.width - 24)))
    }
    const observer = new ResizeObserver(clampToViewport)
    observer.observe(parent)
    clampToViewport()
    return () => observer.disconnect()
  }, [])

  // The control HUD can wrap when a long name, stats or the hotbar appear.
  // Reserve its measured height, including during manual dock movement.
  useEffect(() => {
    const viewer = panelRef.current?.parentElement
    const hud = viewer?.querySelector<HTMLElement>('.third-person-hud-stack')
    if (!firstPerson || !viewer || !hud) return
    const observer = new ResizeObserver(([entry]) => {
      viewer.style.setProperty('--viewer-hud-height', `${entry.borderBoxSize[0].blockSize}px`)
    })
    observer.observe(hud, { box: 'border-box' })
    return () => {
      observer.disconnect()
      viewer.style.removeProperty('--viewer-hud-height')
    }
  }, [firstPerson, firstPersonWatching])

  useEffect(() => () => resizeCleanupRef.current?.(), [])

  const beginHeightResize = (event: ReactPointerEvent) => {
    event.preventDefault()
    const session = {
      startY: event.clientY,
      initialHeight: visibleHeight,
    }
    const handlePointerMove = (event: PointerEvent) => {
      const resize = compactWatch ? setWatchHeight : setPanelHeight
      resize(resizeBottomDockHeight({
        initialHeight: session.initialHeight,
        deltaY: event.clientY - session.startY,
        viewportHeight: getResizeViewport().height,
        minimumHeight: compactWatch ? minimumWatchPanelHeight : minimumStoryPanelHeight,
      }))
    }
    const finishResize = () => {
      resizeCleanupRef.current?.()
      resizeCleanupRef.current = undefined
      setIsResizing(false)
    }
    resizeCleanupRef.current?.()
    resizeCleanupRef.current = () => {
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('pointerup', finishResize)
      window.removeEventListener('pointercancel', finishResize)
    }
    window.addEventListener('pointermove', handlePointerMove)
    window.addEventListener('pointerup', finishResize)
    window.addEventListener('pointercancel', finishResize)
    setIsResizing(true)
  }

  const beginWidthResize = (side: 'left' | 'right') => (event: ReactPointerEvent) => {
    event.preventDefault()
    const session = {
      startX: event.clientX,
      initialWidth: panelRef.current?.getBoundingClientRect().width ?? visibleWidth,
    }
    const handlePointerMove = (event: PointerEvent) => {
      const resize = firstPerson ? setFirstPersonWidth : setPanelWidth
      resize(resizeBottomDockWidth({
        initialWidth: session.initialWidth,
        deltaX: event.clientX - session.startX,
        side,
        viewportWidth: getResizeViewport().width,
        minimumWidth: minimumStoryPanelWidth,
      }))
    }
    const finishResize = () => {
      resizeCleanupRef.current?.()
      resizeCleanupRef.current = undefined
      setIsResizing(false)
    }
    resizeCleanupRef.current?.()
    resizeCleanupRef.current = () => {
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('pointerup', finishResize)
      window.removeEventListener('pointercancel', finishResize)
    }
    window.addEventListener('pointermove', handlePointerMove)
    window.addEventListener('pointerup', finishResize)
    window.addEventListener('pointercancel', finishResize)
    setIsResizing(true)
  }

  const chooseInput = (value: string) => {
    setInput(value)
    window.requestAnimationFrame(() => inputRef.current?.focus())
  }

  const submit = async (retryTurn?: WorldDirectorTurn) => {
    const playerText = (retryTurn?.playerText ?? input).trim()
    if (!playerText || isDirectorThinking || isScenarioPlaying || isLlmTesting || !llmConfigured) return
    const id = retryTurn?.id ?? `director-turn-${Date.now().toString(36)}`
    const createdAtSeconds = retryTurn?.createdAtSeconds ?? world.elapsedSeconds
    const checkpoint = createWorldDirectorCheckpoint(world)
    const entries: TavernDirectorEntry[] = []
    let reasoning = ''
    let streamPreview: TavernDirectorStreamPreview | undefined
    let requestMessage = ''
    let responseMessage = ''
    let contextStats: WorldDirectorTurn['contextStats']
    let validationIssues: WorldDirectorTurn['validationIssues']
    let progressFrame = 0
    const flushProgress = () => {
      progressFrame = 0
      setActiveTurn((current) => current?.id === id
        ? {
            ...current,
            ...(reasoning ? { reasoning } : {}),
            ...(streamPreview ? { streamPreview } : { streamPreview: undefined }),
          }
        : current)
    }
    const scheduleProgress = () => {
      if (progressFrame) return
      progressFrame = window.requestAnimationFrame(flushProgress)
    }
    shouldAutoScrollRef.current = true
    if (!retryTurn) setInput('')
    setActiveTurn({ id, playerText, entries: [], createdAtSeconds, status: 'streaming' })
    let status: WorldDirectorTurn['status'] = 'completed'
    let errorMessage: string | undefined
    try {
      const result = await onDirectWorld(
        playerText,
        world.narrative.directorTurns.flatMap((turn) => turn.entries).slice(-12),
        (entry) => {
          entries.splice(0, entries.length, ...upsertWorldDirectorEntry(entries, entry))
          setActiveTurn((current) => current?.id === id ? { ...current, entries: [...entries] } : current)
        },
        (progress) => {
          if (progress.reasoningDelta) reasoning += progress.reasoningDelta
          if ('preview' in progress) streamPreview = progress.preview
          scheduleProgress()
        },
      )
      requestMessage = result.requestMessage
      responseMessage = result.responseMessage
      contextStats = result.contextStats
      validationIssues = result.validationIssues
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : (locale === 'zh-CN' ? '导演请求失败' : 'Director request failed')
      status = /取消|canceled/i.test(errorMessage) ? 'stopped' : 'failed'
    } finally {
      if (progressFrame) window.cancelAnimationFrame(progressFrame)
      onCommitDirectorTurn({
        id,
        playerText,
        entries,
        ...(reasoning.trim() ? { reasoning: reasoning.trim() } : {}),
        ...(requestMessage ? { requestMessage } : {}),
        ...(responseMessage ? { responseMessage } : {}),
        ...(validationIssues?.length ? { validationIssues } : {}),
        ...(contextStats ? { contextStats } : {}),
        createdAtSeconds,
        status,
        checkpoint,
        ...(errorMessage ? { error: errorMessage } : {}),
      })
      setActiveTurn(undefined)
    }
  }

  useEffect(() => {
    if (continuousAiDirectorEnabled) {
      continuousFailureCountRef.current = 0
      continuousNextAllowedAtRef.current = performance.now()
      return
    }
    if (continuousPulseInFlightRef.current) onStopDirector()
  }, [continuousAiDirectorEnabled, onStopDirector])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (continuousPulseInFlightRef.current) onStopDirector()
    }
  }, [onStopDirector])

  useEffect(() => {
    const runPulse = async () => {
      const runtime = continuousRuntimeRef.current
      const scenarioPerformanceActive = runtime.world.scenarios.some((scenario) => Boolean(
        scenario.graphState?.tokens.some((token) => token.status === 'dialogue' || token.status === 'delay' || token.status === 'ai'),
      ))
      if (
        continuousPulseInFlightRef.current
        || runtime.world.entities.some(entity => entity.controller === 'player'
          && [entity.activeCommand, ...entity.commandQueue].some(command => command && ['move', 'interact', 'attack', 'revive'].includes(command.type)))
        || !shouldRunContinuousDirectorPulse({
          enabled: runtime.continuousAiDirectorEnabled,
          llmConfigured: runtime.llmConfigured,
          worldPaused: runtime.world.paused,
          directorThinking: runtime.isDirectorThinking,
          llmTesting: runtime.isLlmTesting,
          scenarioPerformanceActive,
          inputInProgress: Boolean(runtime.input.trim()) || document.activeElement === inputRef.current,
          now: performance.now(),
          nextAllowedAt: continuousNextAllowedAtRef.current,
        })
      ) return

      continuousPulseInFlightRef.current = true
      const playerText = buildContinuousDirectorIntent(locale, runtime.world.elapsedSeconds)
      const id = `director-auto-${Date.now().toString(36)}`
      const createdAtSeconds = runtime.world.elapsedSeconds
      const checkpoint = createWorldDirectorCheckpoint(runtime.world)
      const entries: TavernDirectorEntry[] = []
      let reasoning = ''
      let streamPreview: TavernDirectorStreamPreview | undefined
      let requestMessage = ''
      let responseMessage = ''
      let contextStats: WorldDirectorTurn['contextStats']
      let validationIssues: WorldDirectorTurn['validationIssues']
      let status: WorldDirectorTurn['status'] = 'completed'
      let errorMessage: string | undefined
      let progressFrame = 0
      const flushProgress = () => {
        progressFrame = 0
        setActiveTurn((current) => current?.id === id
          ? {
              ...current,
              ...(reasoning ? { reasoning } : {}),
              ...(streamPreview ? { streamPreview } : { streamPreview: undefined }),
            }
          : current)
      }
      const scheduleProgress = () => {
        if (progressFrame) return
        progressFrame = window.requestAnimationFrame(flushProgress)
      }

      shouldAutoScrollRef.current = true
      setActiveTurn({
        id,
        playerText,
        origin: 'autonomous',
        entries: [],
        createdAtSeconds,
        status: 'streaming',
      })
      try {
        const result = await runtime.onDirectWorld(
          playerText,
          runtime.world.narrative.directorTurns.flatMap((turn) => turn.entries).slice(-12),
          (entry) => {
            entries.splice(0, entries.length, ...upsertWorldDirectorEntry(entries, entry))
            setActiveTurn((current) => current?.id === id ? { ...current, entries: [...entries] } : current)
          },
          (progress) => {
            if (progress.reasoningDelta) reasoning += progress.reasoningDelta
            if ('preview' in progress) streamPreview = progress.preview
            scheduleProgress()
          },
        )
        requestMessage = result.requestMessage
        responseMessage = result.responseMessage
        contextStats = result.contextStats
        validationIssues = result.validationIssues
        continuousFailureCountRef.current = 0
      } catch (error) {
        errorMessage = error instanceof Error
          ? error.message
          : (locale === 'zh-CN' ? '持续世界导演请求失败' : 'Continuous world director request failed')
        status = /取消|canceled/i.test(errorMessage) ? 'stopped' : 'failed'
        if (status === 'failed') continuousFailureCountRef.current += 1
      } finally {
        if (progressFrame) window.cancelAnimationFrame(progressFrame)
        runtime.onCommitDirectorTurn({
          id,
          playerText,
          origin: 'autonomous',
          entries,
          ...(reasoning.trim() ? { reasoning: reasoning.trim() } : {}),
          ...(requestMessage ? { requestMessage } : {}),
          ...(responseMessage ? { responseMessage } : {}),
          ...(validationIssues?.length ? { validationIssues } : {}),
          ...(contextStats ? { contextStats } : {}),
          createdAtSeconds,
          status,
          checkpoint,
          ...(errorMessage ? { error: errorMessage } : {}),
        })
        if (mountedRef.current) setActiveTurn(undefined)
        continuousPulseInFlightRef.current = false
        const nextDelayMs = status === 'failed'
          ? getContinuousDirectorBackoffMs(continuousFailureCountRef.current)
          : getContinuousDirectorCadenceMs(continuousRuntimeRef.current.world)
        continuousNextAllowedAtRef.current = performance.now() + nextDelayMs
        if (debugMode) {
          cognitionTraceRef.current.record(buildWorldCognitionTraceEntry(
            continuousRuntimeRef.current.world,
            4,
            status === 'failed' ? undefined : nextDelayMs,
          ))
          if (mountedRef.current) setCognitionTrace(cognitionTraceRef.current.entries().reverse())
        }
      }
    }
    const intervalId = window.setInterval(() => {
      void runPulse()
    }, continuousDirectorPollIntervalMs)
    void runPulse()
    return () => {
      window.clearInterval(intervalId)
    }
  }, [locale, debugMode])

  const playActivity = async (activity: TavernActivityKind) => {
    shouldAutoScrollRef.current = true
    if (activityHost === 'ai') await onPlayAiActivity(activity, focusEntityId)
    else onPlayActivity(activity, focusEntityId)
  }
  const controlled = thirdPersonEntity ? [thirdPersonEntity] : playerEntities
  const controlNames = controlled.map(entity => entity.name).join(locale === 'zh-CN' ? '、' : ', ')
  const controlLabel = thirdPersonEntity
    ? firstPersonWatching
      ? (locale === 'zh-CN' ? '第一人称观看' : 'Watching')
      : (locale === 'zh-CN' ? '第一人称操控' : 'Controlling')
    : (locale === 'zh-CN' ? '当前控制' : 'Controlling')
  const partyLabel = locale === 'zh-CN' ? `同行 +${leadPartyCompanionCount}` : `+${leadPartyCompanionCount} party`
  const compactTimer = collapsed ? pendingTimer ?? pendingDelay : undefined
  const compactTimerLabel = compactTimer && (locale === 'zh-CN'
    ? `${compactTimer.remainingSeconds} 秒后 · ${compactTimer.label ?? '剧情继续'}`
    : `${compactTimer.label ?? 'Story continues'} in ${compactTimer.remainingSeconds}s`)

  return (
    <section
      ref={panelRef}
      className={`world-story-dock${collapsed ? ' collapsed' : ''}${isResizing ? ' resizing' : ''}`}
      data-first-person={firstPerson || undefined}
      data-watch-compact={compactWatch || undefined}
      aria-label={locale === 'zh-CN' ? '剧情对话' : 'Story dialogue'}
      style={collapsed ? undefined : { width: visibleWidth, height: visibleHeight, maxWidth: 'calc(100% - 24px)', maxHeight: 'var(--viewer-story-max-height, calc(100% - 64px))' }}
    >
      {!collapsed && (
        <div
          className="world-story-resize-handle top"
          aria-hidden="true"
          onPointerDown={beginHeightResize}
        />
      )}
      {!collapsed && (
        <>
          <div
            className="world-story-resize-handle left"
            aria-hidden="true"
            onPointerDown={beginWidthResize('left')}
          />
          <div
            className="world-story-resize-handle right"
            aria-hidden="true"
            onPointerDown={beginWidthResize('right')}
          />
        </>
      )}
      <header>
        <div>
          <StoryDockMoveHandle panelRef={panelRef} chinese={locale === 'zh-CN'} />
          {compactTimer && <span className="world-story-compact-timer" role="timer" aria-label={compactTimerLabel} title={compactTimerLabel}>
            <Timer size={12} aria-hidden="true" />{compactTimer.remainingSeconds}s
          </span>}
          <small>{collapsed && feed.at(-1)?.title ? feed.at(-1)?.title : (locale === 'zh-CN' ? `${feed.length} 段` : `${feed.length} passages`)}</small>
          {collapsed ? (controlled.length > 0 && (
            <em className="world-story-header-control" title={controlNames}>
              <Gamepad2 size={12} aria-hidden="true" />
              <span>{controlNames}</span>
            </em>
          )) : (
            <div className="world-story-control-bar" role="group" aria-label={controlLabel}>
              <span className="world-story-control-label" title={controlLabel}>
                <Gamepad2 size={13} aria-hidden="true" />
                <span>{controlLabel}</span>
              </span>
              <div className="world-story-control-list">
                {controlled.map(entity => (
                  <button
                    key={entity.id}
                    type="button"
                    title={entity.name}
                    aria-current={entity.id === thirdPersonEntity?.id || undefined}
                    className={`world-story-control-pill${entity.id === thirdPersonEntity?.id ? ' active' : ''}`}
                    onClick={() => onSelectEntity(entity.id)}
                  >
                    {entity.name}
                  </button>
                ))}
                {!controlled.length && <span className="world-story-control-empty">
                  {locale === 'zh-CN' ? '观战模式' : 'Spectating'}
                </span>}
              </div>
              {leadPartyCompanionCount > 0 && <span className="world-story-control-party" title={partyLabel} aria-label={partyLabel}>
                +{leadPartyCompanionCount}
              </span>}
            </div>
          )}
          {debugMode && <em className="world-story-debug-badge"><Bug size={10} />DEBUG</em>}
        </div>
        <span>
          <button
            type="button"
            className={storyFollowEnabled ? 'story-follow-toggle active' : 'story-follow-toggle'}
            aria-label={t('worldEntity.storyCamera')}
            aria-pressed={storyFollowEnabled}
            title={t(storyFollowPaused ? 'worldEntity.storyCameraPaused' : 'worldEntity.storyCameraHint')}
            onClick={() => onSetStoryFollowEnabled(!storyFollowEnabled)}
          >
            <Video size={13} aria-hidden="true" />
            <b>{t('worldEntity.storyCamera')}</b>
          </button>
          <button
            className={`world-story-auto-director${continuousAiDirectorEnabled ? ' active' : ''}`}
            type="button"
            aria-pressed={continuousAiDirectorEnabled}
            disabled={!llmConfigured}
            title={locale === 'zh-CN'
              ? '继续世界时，由 LLM 持续编排所有角色的自主行为'
              : 'Let the LLM continuously direct autonomous character behavior while the world runs'}
            onClick={() => onSetContinuousAiDirectorEnabled(!continuousAiDirectorEnabled)}
          >
            <Bot size={12} />
            <b>{locale === 'zh-CN' ? 'AI 导演' : 'AI director'}</b>
            <i>
              {continuousAiDirectorEnabled
                ? (world.paused
                    ? (locale === 'zh-CN' ? '等待世界' : 'Waiting')
                    : (isDirectorThinking
                        ? (locale === 'zh-CN' ? '编排中' : 'Directing')
                        : (locale === 'zh-CN' ? '运行中' : 'Running')))
                : (locale === 'zh-CN' ? '关闭' : 'Off')}
            </i>
          </button>
          <button className="icon-button" type="button" aria-label={t('top.tavern')} title={t('top.tavern')} onClick={onOpenTavern}><BookOpen size={14} /></button>
          <button className="icon-button" type="button" aria-label={collapsed ? (locale === 'zh-CN' ? '展开' : 'Expand') : (locale === 'zh-CN' ? '折叠' : 'Collapse')} onClick={() => setCollapsed((current) => !current)}>
            <ChevronDown size={14} />
          </button>
          <button className="icon-button" type="button" aria-label={t('common.close')} onClick={onClose}><X size={14} /></button>
        </span>
      </header>
      {!collapsed && (
        <div className="world-story-director">
          <div
            ref={feedRef}
            className="world-story-feed narrative-feed"
            aria-live="polite"
            onScroll={(event) => {
              const element = event.currentTarget
              shouldAutoScrollRef.current = element.scrollHeight - element.scrollTop - element.clientHeight < 48
            }}
          >
            {protagonist && (
              <aside className="world-story-identity">
                {locale === 'zh-CN' ? '你将扮演 ' : 'You are '}
                <AnnotatedText text={protagonist.name} references={references} onSelectEntity={onSelectEntity} />
                {protagonist.health <= 0 && <strong>{locale === 'zh-CN' ? '（已倒下）' : ' (fallen)'}</strong>}
                {locale === 'zh-CN' ? `。${protagonist.description}` : `. ${protagonist.description}`}
              </aside>
            )}
            {debugMode && (
              <aside className="world-story-debug-context" aria-label={locale === 'zh-CN' ? 'LLM 调试上下文' : 'LLM debug context'}>
                <div className="world-story-debug-stats">
                  <span>{displayedInputTokens === undefined ? '—' : displayedInputTokens.toLocaleString(locale)} tok</span>
                  <span>{locale === 'zh-CN' ? '消息' : 'Messages'} {latestContextStats?.messageCount ?? '—'}</span>
                  <span>{locale === 'zh-CN' ? '原文轮次' : 'Raw turns'} {latestContextStats?.rawTurnCount ?? world.narrative.directorTurns.length}</span>
                  <span>{locale === 'zh-CN' ? '已压缩' : 'Compacted'} {world.narrative.directorMemory?.sourceTurnCount ?? 0}</span>
                </div>
                <details className="world-story-debug-memory">
                  <summary><Database size={11} />{locale === 'zh-CN' ? '剧情记忆' : 'Story memory'}</summary>
                  {world.narrative.directorMemory ? (
                    <>
                      <p>{world.narrative.directorMemory.summary || (locale === 'zh-CN' ? '摘要为空。' : 'The summary is empty.')}</p>
                      {(world.narrative.directorMemory.lockedFacts?.length ?? 0) > 0 && (
                        <ul>
                          {world.narrative.directorMemory.lockedFacts?.map((fact) => <li key={fact}>{fact}</li>)}
                        </ul>
                      )}
                      <small>
                        {locale === 'zh-CN' ? '截至轮次' : 'Through turn'}：{world.narrative.directorMemory.throughTurnId || '—'}
                        {' · '}
                        {locale === 'zh-CN' ? '更新时间' : 'Updated'}：{world.narrative.directorMemory.updatedAtSeconds.toFixed(1)}s
                      </small>
                    </>
                  ) : (
                    <p>{locale === 'zh-CN' ? '尚未达到自动压缩阈值，当前仍使用原始对话历史。' : 'The automatic compaction threshold has not been reached; raw turns are still in use.'}</p>
                  )}
                </details>
                <details className="world-story-debug-memory">
                  <summary><Bug size={11} />{locale === 'zh-CN' ? '剧情运行诊断' : 'Story runtime diagnostics'}</summary>
                  {scenarioRuntimeIssues.length > 0
                    ? <pre>{JSON.stringify(scenarioRuntimeIssues, null, 2)}</pre>
                    : <p>{locale === 'zh-CN' ? '未发现悬空对白、时间轴或等待事件。' : 'No dangling dialogue, timeline, or queued event detected.'}</p>}
                </details>
                <details className="world-story-debug-memory">
                  <summary><Sparkles size={11} />{locale === 'zh-CN' ? '角色认知聚焦' : 'Character cognition focus'}</summary>
                  <pre>{JSON.stringify({
                    candidates: rankWorldCognitionCandidates(world),
                    entities: world.entities.map((entity) => ({
                      id: entity.id,
                      name: entity.name,
                      spark: entity.mind.spark,
                      activeGoal: entity.mind.goals[0],
                      queuedGoals: entity.mind.goals.slice(1),
                      memories: retrieveWorldMemories(world, entity.id).map(({ memory, score, reasons }) => ({
                        id: memory.id,
                        content: memory.content,
                        score,
                        reasons,
                      })),
                      clues: retrieveWorldClues(world, entity.id).map(({ clue, score }) => ({
                        id: clue.id,
                        kind: clue.kind,
                        confidence: clue.confidence,
                        text: clue.text,
                        score,
                      })),
                      reflections: deriveWorldReflections(world, entity.id),
                    })),
                  }, null, 2)}</pre>
                </details>
                <details className="world-story-debug-memory">
                  <summary><TrendingUp size={11} />{locale === 'zh-CN' ? '认知得分轨迹' : 'Cognition score trace'}</summary>
                  {cognitionTrace.length === 0 ? (
                    <p>{locale === 'zh-CN'
                      ? '开启 AI 导演后，每次脉冲都会记录全体候选的得分与入选情况。'
                      : 'Enable the AI director; every pulse records the full candidate ranking and selection.'}</p>
                  ) : (
                    <ol className="world-story-trace">
                      {cognitionTrace.map((entry) => (
                        <li key={entry.id} className="world-story-trace-entry">
                          <header>
                            <strong>{entry.timeSeconds.toFixed(1)}s</strong>
                            {entry.cadenceMs !== undefined && (
                              <span>{locale === 'zh-CN' ? `下一脉冲 +${(entry.cadenceMs / 1000).toFixed(0)}s` : `next pulse +${(entry.cadenceMs / 1000).toFixed(0)}s`}</span>
                            )}
                          </header>
                          {entry.candidates.length === 0 ? (
                            <p>{locale === 'zh-CN' ? '本轮没有可评估的候选。' : 'No eligible candidates this pulse.'}</p>
                          ) : (
                            <ul>
                              {entry.candidates.map((candidate) => (
                                <li key={candidate.entityId} className={candidate.selected ? 'selected' : ''}>
                                  <strong>{candidate.name}</strong>
                                  <span className="score">{candidate.score.toFixed(2)}</span>
                                  {candidate.deltaScore !== undefined && candidate.deltaScore !== 0 && (
                                    <em className={candidate.deltaScore > 0 ? 'up' : 'down'}>
                                      {candidate.deltaScore > 0 ? '+' : ''}{candidate.deltaScore.toFixed(2)}
                                    </em>
                                  )}
                                  <small>{candidate.reasons.length > 0
                                    ? candidate.reasons.join(', ')
                                    : (locale === 'zh-CN' ? '无加分项' : 'no signals')}</small>
                                </li>
                              ))}
                            </ul>
                          )}
                          {entry.speakers.length > 0 && (
                            <p className="world-story-trace-speakers">
                              {locale === 'zh-CN' ? '发言候选' : 'Speakers'}:{' '}
                              {entry.speakers.map((speaker) => (
                                `${speaker.selected ? '▸' : ''}${speaker.name} ${speaker.score.toFixed(2)}`
                              )).join(' · ')}
                            </p>
                          )}
                        </li>
                      ))}
                    </ol>
                  )}
                </details>
                <details className="world-story-debug-memory">
                  <summary><Gauge size={11} />{locale === 'zh-CN' ? '快照估算' : 'Snapshot estimate'}</summary>
                  <p>{locale === 'zh-CN'
                    ? '按需估算当前 AI 快照的体积，观察空间分区对上下文大小的影响。'
                    : 'Estimate the current AI snapshot size on demand to see the effect of spatial partitioning.'}</p>
                  <button
                    type="button"
                    className="action-button"
                    onClick={() => {
                      const snapshot = createWorldAiSnapshot(world, bricks, structures)
                      setSnapshotEstimate({
                        entities: snapshot.entities.length,
                        fullDetail: snapshot.entities.filter((entity) => entity.detail === 'full').length,
                        bytes: JSON.stringify(snapshot).length,
                      })
                    }}
                  >
                    {locale === 'zh-CN' ? '估算当前快照' : 'Estimate current snapshot'}
                  </button>
                  {snapshotEstimate && (
                    <p className="world-story-snapshot-estimate">
                      {locale === 'zh-CN'
                        ? `实体 ${snapshotEstimate.entities}（完整 ${snapshotEstimate.fullDetail} / 摘要 ${snapshotEstimate.entities - snapshotEstimate.fullDetail}）· 约 ${(snapshotEstimate.bytes / 1024).toFixed(1)} KB（≈${Math.round(snapshotEstimate.bytes / 4).toLocaleString()} tokens）`
                        : `${snapshotEstimate.entities} entities (full ${snapshotEstimate.fullDetail} / summary ${snapshotEstimate.entities - snapshotEstimate.fullDetail}) · ~${(snapshotEstimate.bytes / 1024).toFixed(1)} KB (≈${Math.round(snapshotEstimate.bytes / 4).toLocaleString()} tokens)`}
                    </p>
                  )}
                </details>
              </aside>
            )}
            {feed.map((item) => (
              <article className={`narrative-passage ${item.kind}`} key={item.id}>
                {item.kind === 'director-turn' && item.status === 'completed' && world.narrative.directorTurns.some((turn) => turn.id === item.id && turn.checkpoint) && (
                  <button
                    type="button"
                    className="world-story-replay"
                    disabled={isDirectorThinking || isScenarioPlaying || isLlmTesting}
                    title={locale === 'zh-CN' ? '恢复到此节点开始前的场景并重新演绎；之后的节点将被撤回' : 'Restore the scene before this node and replay it; later nodes will be rewound'}
                    onClick={() => {
                      const turn = world.narrative.directorTurns.find((candidate) => candidate.id === item.id)
                      if (turn?.checkpoint) void onReplayDirectorTurn(turn)
                    }}
                  >
                    <RefreshCw size={11} />
                    {locale === 'zh-CN' ? '重播' : 'Replay'}
                  </button>
                )}
                {item.kind === 'active-dialogue' && (
                  <p className="narrative-phase">
                    <BookOpen size={11} />
                    {locale === 'zh-CN' ? '预设剧情接续' : 'Authored scene continues'}
                    {item.title ? ` · ${item.title}` : ''}
                  </p>
                )}
                {item.origin === 'autonomous'
                  ? (
                      <p className="narrative-phase">
                        <Bot size={11} />
                        {locale === 'zh-CN' ? 'AI 世界导演观察并编排角色' : 'AI world director observes and directs the cast'}
                      </p>
                    )
                  : item.playerText && <p className="player"><strong>{locale === 'zh-CN' ? `你（${protagonist?.name ?? '玩家'}）` : `You (${protagonist?.name ?? 'Player'})`}</strong><AnnotatedText text={item.playerText} references={references} onSelectEntity={onSelectEntity} /></p>}
                {item.reasoning && (
                  <ReasoningPanel text={item.reasoning} streaming={item.status === 'streaming'} locale={locale} />
                )}
                {debugMode && item.kind === 'director-turn' && (
                  <DirectorDebugPanel item={item} locale={locale} />
                )}
                {item.blocks.map((block) => (
                  <div className={`world-story-block-row${'execution' in block && block.execution ? ` execution-${block.execution.phase}` : ''}`} key={block.id}>
                    <FeedBlock block={block} world={world} structures={structures} references={references} locale={locale} disabled={false} onChoose={chooseInput} onSelectEntity={onSelectEntity} />
                    {item.kind === 'director-turn' && world.narrative.directorTurns.some((turn) => turn.id === item.id && turn.checkpoint) && (
                      <button
                        type="button"
                        className="world-story-entry-replay"
                        disabled={isDirectorThinking || isScenarioPlaying || isLlmTesting}
                        aria-label={'execution' in block && block.execution?.retryable ? (locale === 'zh-CN' ? '重试此事件' : 'Retry this event') : (locale === 'zh-CN' ? '重播到此事件' : 'Replay through this event')}
                        title={`${'execution' in block && block.execution?.retryable ? (locale === 'zh-CN' ? '从检查点恢复并重试' : 'Restore the checkpoint and retry') : (locale === 'zh-CN' ? '恢复场景并重播到此事件' : 'Restore the scene and replay through this event')}${'execution' in block && block.execution?.phase === 'failed' ? ` · ${getWorldDirectorExecutionFailureReason(block) ?? ''}` : ''}`}
                        onClick={() => {
                          const turn = world.narrative.directorTurns.find((candidate) => candidate.id === item.id)
                          if (turn?.checkpoint) void onReplayDirectorEntry(turn, block.id)
                        }}
                      >
                        <RefreshCw size={10} />
                      </button>
                    )}
                  </div>
                ))}
                {item.streamPreview && (
                  <p className={`world-story-stream-preview ${item.streamPreview.type}`}>
                    {item.streamPreview.type === 'dialogue' && item.streamPreview.speakerId && (
                      <strong>{world.entities.find((entity) => entity.id === item.streamPreview?.speakerId)?.name ?? item.streamPreview.speakerId}</strong>
                    )}
                    <span>{item.streamPreview.text}</span><i aria-hidden="true" />
                  </p>
                )}
                {item.status === 'streaming' && (
                  <p className="streaming">
                    <Bot size={12} />
                    {isLlmTesting
                      ? (locale === 'zh-CN' ? '首次使用，正在测试 LLM 连接……' : 'First use: testing the LLM connection…')
                      : item.origin === 'autonomous'
                        ? (locale === 'zh-CN' ? 'AI 正在实时编排世界……' : 'AI is directing the live world…')
                      : (locale === 'zh-CN' ? '场景正在演绎……' : 'The scene is unfolding…')}
                  </p>
                )}
                {item.error && (
                  <div className="world-story-turn-error">
                    <p className="error">{item.error}</p>
                    {item.kind === 'director-turn' && item.status === 'failed' && (
                      <button
                        type="button"
                        disabled={isDirectorThinking || isScenarioPlaying || isLlmTesting || !llmConfigured}
                        onClick={() => {
                          const retryTurn = world.narrative.directorTurns.find((turn) => turn.id === item.id)
                          if (retryTurn) void submit(retryTurn)
                        }}
                      >
                        <RefreshCw size={12} />
                        {locale === 'zh-CN' ? '重试' : 'Retry'}
                      </button>
                    )}
                  </div>
                )}
              </article>
            ))}
            {feed.length === 0 && <p className="world-story-empty">{locale === 'zh-CN' ? '故事还没有开始。输入一句话，或从“剧情灵感”选择一个轻量事件。' : 'The story has not begun. Enter a direction or choose a story prompt.'}</p>}
          </div>

          {showStoryTools && (
            <div className="world-story-tools">
              <div className="world-story-tool-settings">
                <select aria-label={locale === 'zh-CN' ? '剧情主角' : 'Story lead'} value={focusEntityId} onChange={(event) => setFocusEntityId(event.target.value)}>
                  {availableEntities.map((entity) => <option key={entity.id} value={entity.id}>{entity.name}</option>)}
                </select>
                <span className="tavern-host-toggle" role="group" aria-label={locale === 'zh-CN' ? '主持方式' : 'Host mode'}>
                  <button type="button" className={activityHost === 'local' ? 'active' : ''} onClick={() => setActivityHost('local')}>{locale === 'zh-CN' ? '本地' : 'Local'}</button>
                  <button type="button" className={activityHost === 'ai' ? 'active' : ''} disabled={!llmConfigured} onClick={() => setActivityHost('ai')}><Bot size={11} />AI</button>
                </span>
              </div>
              <div className="world-story-tool-actions">
                {storyActivityOptions.map(({ kind, icon: Icon, zh, en }) => (
                  <button type="button" key={kind} disabled={availableEntities.length === 0 || isAiActivityThinking} onClick={() => void playActivity(kind)}><Icon size={13} />{locale === 'zh-CN' ? zh : en}</button>
                ))}
                <button type="button" onClick={onGenerateStory} disabled={world.entities.length === 0 && world.events.length === 0}><Sparkles size={13} />{locale === 'zh-CN' ? '整理传闻' : 'Compose rumor'}</button>
              </div>
              {isAiActivityThinking && <p className="world-story-tool-status"><Bot size={12} />{locale === 'zh-CN' ? 'AI 正在编排这一刻……' : 'AI is staging this moment…'}</p>}
            </div>
          )}

          {(storyActions.length > 0 || dialogueScenario || pendingScenario || pendingTimer) && <section className="world-story-actions" aria-label={locale === 'zh-CN' ? '当前可做' : 'Available actions'}>
            {pendingScenario && !pendingDelay && <span role="status">{graphPendingAi(pendingScenario)
              ? (locale === 'zh-CN' ? '正在构思回应…' : 'Preparing a response…')
              : (locale === 'zh-CN' ? '剧情行动执行中…' : 'Story actions are playing…')}</span>}
            {pendingDelay && <span role="timer">
              {pendingDelay.label ?? (locale === 'zh-CN' ? '剧情进行中' : 'Story in progress')} · {pendingDelay.remainingSeconds}s
            </span>}
            {pendingTimer && <span role="timer">{locale === 'zh-CN'
              ? `${pendingTimer.remainingSeconds} 秒后 · ${pendingTimer.label}`
              : `${pendingTimer.label} in ${pendingTimer.remainingSeconds}s`}</span>}
            {dialogueScenario && <>
              <span>{locale === 'zh-CN' ? `对话 ${dialogueIndex + 1}/${dialogueLines.length}` : `Dialogue ${dialogueIndex + 1}/${dialogueLines.length}`}</span>
              <button type="button" onClick={() => { shouldAutoScrollRef.current = true; onAdvanceDialogue(dialogueScenario.id) }}>
                {locale === 'zh-CN' ? (dialogueIndex + 1 < dialogueLines.length ? '下一句' : '继续') : (dialogueIndex + 1 < dialogueLines.length ? 'Next line' : 'Continue')}
              </button>
            </>}
            {storyActions.map(action => {
              const actorName = action.runningActorName ?? action.actorName
              const blocked = action.blockedActorId
              const target = 'target' in action.command && action.command.target.id
              if (blocked && target && onRetryPath) return <button key={action.id} type="button"
                disabled={isDirectorThinking} onClick={() => onRetryPath(blocked, target)}>
                {locale === 'zh-CN' ? `${actorName}前往${action.targetName}受阻 · 重新寻路` : `${actorName} blocked en route to ${action.targetName} · Retry path`}
              </button>
              return <button key={action.id} type="button" disabled={isDirectorThinking || action.running}
                title={`${actorName} → ${action.targetName}`}
                onClick={() => {
                  shouldAutoScrollRef.current = true
                  setActionError(onStoryAction(action.id) ? '' : (locale === 'zh-CN' ? '现场情况已变化，请重新选择行动。' : 'The scene changed. Choose an action again.'))
                }}>{!action.running ? action.label : action.command.type === 'move'
                  ? (locale === 'zh-CN' ? `${actorName}正前往${action.targetName}…` : `${actorName} is heading to ${action.targetName}…`)
                  : (locale === 'zh-CN' ? `${actorName}正在行动…` : `${actorName} is acting…`)}</button>
            })}
            {world.paused && (storyActions.some(action => action.running) || Boolean(pendingScenario) || Boolean(pendingTimer)) && <button type="button" onClick={onResumeWorld}>{locale === 'zh-CN' ? '继续行动' : 'Resume action'}</button>}
            {actionError && <span role="status">{actionError}</span>}
          </section>}
          <div className="world-story-composer">
            <button type="button" className={showStoryTools ? 'active' : ''} aria-expanded={showStoryTools} onClick={() => setShowStoryTools((current) => !current)}>
              <Sparkles size={14} />{locale === 'zh-CN' ? '剧情灵感' : 'Story prompts'}
            </button>
            {llmConfigured ? (
              <form onSubmit={(event) => { event.preventDefault(); void submit() }}>
                <textarea
                  ref={inputRef}
                  aria-label={locale === 'zh-CN' ? '你的下一步行动' : 'Your next action'}
                  rows={2}
                  maxLength={800}
                  value={input}
                  placeholder={isScenarioPlaying
                    ? (locale === 'zh-CN' ? '可以先写下一步，当前演出结束后发送……' : 'Draft your next action while the dialogue plays…')
                    : (locale === 'zh-CN' ? '让角色行动、交谈，或改变故事走向……' : 'Let characters act, speak, or change the story…')}
                  onChange={(event) => setInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
                    event.preventDefault()
                    void submit()
                  }}
                />
                {isDirectorThinking
                  ? <button type="button" className="stop" onClick={onStopDirector}><Square size={14} />{locale === 'zh-CN' ? '停止' : 'Stop'}</button>
                  : <button type="submit" disabled={!input.trim() || isScenarioPlaying || isLlmTesting}><Send size={14} />{isLlmTesting
                      ? (locale === 'zh-CN' ? '测试中' : 'Testing')
                      : isScenarioPlaying
                        ? (locale === 'zh-CN' ? '演绎中' : 'Playing')
                        : (locale === 'zh-CN' ? '发送' : 'Send')}</button>}
              </form>
            ) : (
              <p className="world-story-config-hint">{locale === 'zh-CN' ? '上方行动可直接推进剧情。配置 LLM 后，还可以自由描述行动。' : 'Configure an LLM for freeform direction; local story prompts remain available.'}</p>
            )}
          </div>
        </div>
      )}
    </section>
  )
}

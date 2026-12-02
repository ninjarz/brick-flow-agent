import { Activity, Beer, BookOpen, CheckCircle2, Circle, Copy, LockKeyhole, Pause, Pencil, Play, Plus, RotateCcw, Save, Settings, Trash2, Users, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useI18n } from '../lib/i18n'
import { formatWorldEvent } from '../lib/worldNarrative'
import { createWorldScenarioFlow, duplicateWorldScenarioFlow, resetWorldScenarioFlow } from '../lib/worldScenarioAuthoring'
import { getWorldScenarioPlaybackLane, getWorldScenarioRuntimeStatus } from '../lib/worldScenarioScheduler'
import { validateWorldScenario } from '../lib/worldScenarioValidation'
import { defaultWorldSettings, type WorldScenarioRuntime, type WorldSettings, type WorldState } from '../types/world'
import { WorldScenarioEditor } from './WorldScenarioEditor'
import type { BrickStructure, PlacedBrick } from '../types/bricks'

type WorldTavernProps = {
  world: WorldState
  llmConfigured: boolean
  worldSettings: WorldSettings
  onUpdateWorldSettings: (patch: Partial<WorldSettings>) => void
  onClearHistory: () => void
  onUpdateScenario: (scenario: WorldScenarioRuntime) => void
  onAddScenario: (scenario: WorldScenarioRuntime) => void
  onDeleteScenario: (scenarioId: string) => void
  structures: BrickStructure[]
  bricks: PlacedBrick[]
  onSetTargetVisibility: (target: WorldState['hiddenTargets'][number], visible: boolean) => void
  onPlaytestStage: (scenario: WorldScenarioRuntime, stageId: string) => void
  onContinueStory: () => void
  onClose: () => void
}

type ScenarioEditSession = {
  baseline: WorldScenarioRuntime
  draft: WorldScenarioRuntime
  resumeAfterEditing: boolean
  past: WorldScenarioRuntime[]
  future: WorldScenarioRuntime[]
}

export const WorldTavern = ({
  world,
  llmConfigured,
  worldSettings,
  onUpdateWorldSettings,
  onClearHistory,
  onUpdateScenario,
  onAddScenario,
  onDeleteScenario,
  structures,
  bricks,
  onSetTargetVisibility,
  onPlaytestStage,
  onContinueStory,
  onClose,
}: WorldTavernProps) => {
  const { locale, t } = useI18n()
  const [selectedEntityId, setSelectedEntityId] = useState(world.entities[0]?.id ?? '')
  const [view, setView] = useState<'story' | 'character' | 'history' | 'author' | 'settings'>('story')
  const [confirmClear, setConfirmClear] = useState(false)
  const [chronicleScope, setChronicleScope] = useState<'world' | 'character'>('world')
  const [scenarioEditSession, setScenarioEditSession] = useState<ScenarioEditSession | null>(null)
  const [confirmDeleteScenarioId, setConfirmDeleteScenarioId] = useState('')
  const [confirmCloseEditor, setConfirmCloseEditor] = useState(false)
  const editingScenarioId = scenarioEditSession?.draft.id ?? ''
  const scenarioDraftChanged = Boolean(scenarioEditSession)
    && JSON.stringify(scenarioEditSession?.draft) !== JSON.stringify(scenarioEditSession?.baseline)
  const scenarioDraftIssues = useMemo(() => scenarioEditSession
    ? validateWorldScenario(scenarioEditSession.draft, {
        entityIds: world.entities.map((entity) => entity.id),
        structureIds: structures.map((structure) => structure.id),
        brickIds: bricks.map((brick) => brick.id),
      })
    : [], [bricks, scenarioEditSession, structures, world.entities])
  const scenarioDraftErrorCount = scenarioDraftIssues.filter((issue) => issue.severity === 'error').length
  const scenarioPlaybackLane = useMemo(() => getWorldScenarioPlaybackLane(world), [world])
  const processedEventIds = () => world.events.map((event) => event.id).slice(-500)
  const beginScenarioEditing = (scenario: WorldScenarioRuntime) => {
    const resumeAfterEditing = scenario.enabled !== false
    const draft = resumeAfterEditing ? { ...scenario, enabled: false } : scenario
    if (resumeAfterEditing) onUpdateScenario(draft)
    setScenarioEditSession({ baseline: draft, draft, resumeAfterEditing, past: [], future: [] })
    setConfirmDeleteScenarioId('')
    setConfirmCloseEditor(false)
  }
  const closeScenarioEditing = (save: boolean) => {
    if (!scenarioEditSession) return
    const currentScenario = world.scenarios.find((scenario) => scenario.id === scenarioEditSession.draft.id)
    if (save) {
      onUpdateScenario({
        ...scenarioEditSession.draft,
        enabled: scenarioEditSession.resumeAfterEditing || scenarioEditSession.draft.enabled,
        ...(scenarioEditSession.resumeAfterEditing ? { processedEventIds: processedEventIds() } : {}),
      })
    } else if (scenarioEditSession.resumeAfterEditing && currentScenario) {
      onUpdateScenario({
        ...currentScenario,
        enabled: true,
        processedEventIds: processedEventIds(),
      })
    }
    setScenarioEditSession(null)
    setConfirmCloseEditor(false)
  }
  const requestCloseTavern = () => {
    if (!scenarioEditSession) {
      onClose()
      return
    }
    if (scenarioDraftChanged && !confirmCloseEditor) {
      setConfirmCloseEditor(true)
      return
    }
    closeScenarioEditing(false)
    onClose()
  }
  useEffect(() => {
    if (world.entities.some((entity) => entity.id === selectedEntityId)) return
    setSelectedEntityId(world.entities[0]?.id ?? '')
  }, [selectedEntityId, world.entities])
  const selectedEntity = world.entities.find((entity) => entity.id === selectedEntityId)
  const selectedMemories = world.narrative.memoriesByEntityId[selectedEntityId] ?? []
  const selectedRelationships = Object.values(world.narrative.relationshipsByEntityId[selectedEntityId] ?? {})
    .sort((a, b) => Math.abs(b.affinity) - Math.abs(a.affinity) || b.encounters - a.encounters)
  const hiddenEntityIds = useMemo(() => new Set(world.hiddenTargets.filter((target) => target.kind === 'entity').map((target) => target.id)), [world.hiddenTargets])
  const livingCount = world.entities.filter((entity) => entity.health > 0).length
  const defeatedCount = world.entities.length - livingCount
  const activeOrderCount = world.entities.filter((entity) => entity.activeCommand || entity.commandQueue.length > 0).length
  const eventsById = useMemo(() => new Map(world.events.map((event) => [event.id, event])), [world.events])
  const visibleEvents = chronicleScope === 'character' && selectedEntityId
    ? world.events.filter((event) => event.actorId === selectedEntityId || event.targetId === selectedEntityId)
    : world.events
  const formatWorldTime = (seconds: number) => {
    const totalSeconds = Math.max(0, Math.floor(seconds))
    const minutes = Math.floor(totalSeconds / 60)
    const remainder = totalSeconds % 60
    return `${minutes}:${remainder.toString().padStart(2, '0')}`
  }
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={requestCloseTavern}>
      <section
        className="tavern-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tavern-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <h2 id="tavern-title"><Beer size={21} />{t('tavern.title')}</h2>
            <p>{t('tavern.description')}</p>
          </div>
          <div className="tavern-header-actions">
            {view === 'history' && <button
              type="button"
              disabled={world.events.length === 0 && world.narrative.stories.length === 0 && world.narrative.directorTurns.length === 0}
              onClick={() => {
                if (!confirmClear) {
                  setConfirmClear(true)
                  return
                }
                onClearHistory()
                setConfirmClear(false)
              }}
            >
              <Trash2 size={14} />
              {confirmClear ? t('tavern.clearConfirmAction') : t('tavern.clearHistory')}
            </button>}
            <button
              className={`icon-button tavern-close-button${confirmCloseEditor ? ' confirm' : ''}`}
              type="button"
              aria-label={confirmCloseEditor
                ? (locale === 'zh-CN' ? '再次点击放弃修改并关闭' : 'Click again to discard and close')
                : t('common.close')}
              title={confirmCloseEditor
                ? (locale === 'zh-CN' ? '再次点击放弃修改并关闭' : 'Click again to discard and close')
                : t('common.close')}
              onClick={requestCloseTavern}
            >
              <X size={18} />
              {confirmCloseEditor && <span>{locale === 'zh-CN' ? '放弃并关闭' : 'Discard & close'}</span>}
            </button>
          </div>
        </header>

        <div className="tavern-layout">
          <aside className="tavern-characters">
            <strong><Users size={14} />{t('tavern.characters')}</strong>
            <div className="tavern-world-pulse" aria-label={t('tavern.worldPulse')}>
              <div><strong>{livingCount}</strong><small>{t('tavern.living')}</small></div>
              <div><strong>{defeatedCount}</strong><small>{t('tavern.defeated')}</small></div>
              <div><strong>{activeOrderCount}</strong><small>{t('tavern.activeOrders')}</small></div>
              <div><strong>{world.narrative.stories.length + world.narrative.directorTurns.length}</strong><small>{locale === 'zh-CN' ? '剧情片段' : 'Passages'}</small></div>
            </div>
            {world.entities.map((entity) => (
              <button
                key={entity.id}
                type="button"
                className={entity.id === selectedEntityId ? 'active' : ''}
                onClick={() => { setSelectedEntityId(entity.id); setView('character') }}
              >
                <span>{entity.name.slice(0, 1)}</span>
                <div>
                  <strong>{entity.name}</strong>
                  <small>{hiddenEntityIds.has(entity.id) ? `${locale === 'zh-CN' ? '剧情隐藏' : 'Story hidden'} · ` : ''}{t(`worldEntity.faction.${entity.factionId}`)} · {entity.health}/{entity.maxHealth} · {t(`worldEntity.behavior.${entity.behaviorState}`)}</small>
                </div>
              </button>
            ))}
            {world.entities.length === 0 && <p className="muted">{t('tavern.noCharacters')}</p>}
          </aside>

          <div className={`tavern-content tavern-view-${view}${editingScenarioId ? ' is-authoring' : ''}`}>
            <nav className="tavern-navigation" aria-label={locale === 'zh-CN' ? '酒馆内容' : 'Tavern sections'}>
              {([
                ['story', '当前剧情', 'Story'],
                ['character', '角色档案', 'Characters'],
                ['history', '事件记录', 'History'],
                ['author', '编辑剧情', 'Author'],
                ['settings', '世界设置', 'Settings'],
              ] as const).map(([id, zh, en]) => (
                <button key={id} type="button" aria-pressed={view === id}
                  onClick={() => { setView(id); setConfirmClear(false) }}>{locale === 'zh-CN' ? zh : en}</button>
              ))}
            </nav>
            {view === 'story' && <section className="tavern-story-intro">
              <div>
                <h3>{locale === 'zh-CN' ? '接下来做什么' : 'What happens next'}</h3>
                <p>{locale === 'zh-CN' ? '查看当前目标，在剧情对话中与角色交谈或采取行动。' : 'Review your objective, then talk or act in the story dialogue.'}</p>
              </div>
              <button type="button" className="primary" disabled={livingCount === 0} onClick={onContinueStory}>
                <Play size={14} />{locale === 'zh-CN' ? '进入剧情对话' : 'Open story dialogue'}
              </button>
            </section>}
            {view === 'author' && <section className="tavern-flow-toolbar">
              <div>
                <strong><BookOpen size={15} />{locale === 'zh-CN' ? `剧情流程 ${world.scenarios.length} 条` : `${world.scenarios.length} story flows`}</strong>
                <small>{locale === 'zh-CN'
                  ? '每条流程地位平等并独立判定；演出统一排队，AI 节点也遵守作者定义的连线。'
                  : 'Every flow is equal and evaluated independently; performances are queued and AI follows authored edges.'}</small>
                <span className={`tavern-flow-lane${scenarioPlaybackLane.owner ? ' active' : ''}`}>
                  {scenarioPlaybackLane.owner
                    ? (locale === 'zh-CN'
                        ? `演绎：${scenarioPlaybackLane.owner.title}`
                        : `Playing: ${scenarioPlaybackLane.owner.title}`)
                    : (locale === 'zh-CN' ? '演绎通道空闲' : 'Performance lane idle')}
                  {scenarioPlaybackLane.queued.length > 0
                    ? ` · ${locale === 'zh-CN' ? `排队 ${scenarioPlaybackLane.queued.length}` : `${scenarioPlaybackLane.queued.length} queued`}`
                    : ''}
                </span>
              </div>
              <button
                type="button"
                disabled={Boolean(scenarioEditSession)}
                title={scenarioEditSession
                  ? (locale === 'zh-CN' ? '请先保存或取消当前编辑' : 'Save or cancel the current edit first')
                  : undefined}
                onClick={() => {
                  const scenario = createWorldScenarioFlow(
                    world.scenarios,
                    world.entities.map((entity) => entity.id),
                    world.events.map((event) => event.id),
                    locale,
                  )
                  onAddScenario(scenario)
                  setScenarioEditSession({
                    baseline: scenario,
                    draft: scenario,
                    resumeAfterEditing: false,
                    past: [],
                    future: [],
                  })
                  setConfirmCloseEditor(false)
                }}
              >
                <Plus size={14} />{locale === 'zh-CN' ? '新建流程' : 'New flow'}
              </button>
            </section>}
            {(view === 'story' || view === 'author') && world.scenarios.map((scenario) => {
              const completedCount = scenario.stages.filter((stage) => stage.status === 'completed').length
              const hasActiveNode = scenario.stages.some((stage) => stage.status === 'active')
              const runtimeStatus = getWorldScenarioRuntimeStatus(scenario, editingScenarioId === scenario.id)
              const performanceActive = Boolean(scenario.activeDialogue || scenario.activeTimeline || scenario.pendingAi)
              const flowStatus = runtimeStatus === 'authoring'
                ? (locale === 'zh-CN' ? '创作中' : 'Authoring')
                : runtimeStatus === 'paused'
                  ? completedCount === 0
                    ? (locale === 'zh-CN' ? '草稿' : 'Draft')
                    : (locale === 'zh-CN' ? '已暂停' : 'Paused')
                  : runtimeStatus === 'queued'
                    ? (locale === 'zh-CN' ? '等待演绎' : 'Queued')
                    : runtimeStatus === 'dialogue'
                      ? (locale === 'zh-CN' ? '对白演绎中' : 'Dialogue playing')
                      : runtimeStatus === 'timeline'
                        ? (locale === 'zh-CN' ? '动作执行中' : 'Actions playing')
                        : runtimeStatus === 'ai'
                          ? (locale === 'zh-CN' ? 'AI 编排中' : 'AI directing')
                          : runtimeStatus === 'exploring'
                            ? (locale === 'zh-CN' ? '探索中' : 'Exploring')
                            : (locale === 'zh-CN' ? '已结束' : 'Completed')
              return (
                <section className={`tavern-quest${scenario.enabled === false ? ' paused' : ''}`} key={scenario.id}>
                  <header>
                    <div>
                      <h3><BookOpen size={16} />{scenario.title}</h3>
                      <p>{scenario.description}</p>
                    </div>
                    <div className="tavern-quest-actions">
                      <span className={`tavern-flow-status${scenario.enabled === false ? ' paused' : hasActiveNode ? ' active' : ' completed'}`}>{flowStatus}</span>
                      <strong>{t('tavern.questProgress', { completed: completedCount, total: scenario.stages.length })}</strong>
                      {view === 'author' && <>
                        <button
                          type="button"
                          disabled={performanceActive || !hasActiveNode || Boolean(scenarioEditSession)}
                          title={performanceActive
                            ? (locale === 'zh-CN' ? '演出结束后才能暂停' : 'Pause after the performance')
                            : undefined}
                          onClick={() => onUpdateScenario({
                            ...scenario,
                            enabled: scenario.enabled === false,
                            ...(scenario.enabled === false
                              ? { processedEventIds: world.events.map((event) => event.id).slice(-500) }
                              : {}),
                          })}
                        >
                          {scenario.enabled === false ? <Play size={13} /> : <Pause size={13} />}
                          {scenario.enabled === false
                            ? (locale === 'zh-CN' ? '启用' : 'Enable')
                            : (locale === 'zh-CN' ? '暂停' : 'Pause')}
                        </button>
                        {!hasActiveNode && (
                          <button
                            type="button"
                            disabled={Boolean(scenarioEditSession)}
                            onClick={() => onUpdateScenario(resetWorldScenarioFlow(
                              scenario,
                              world.events.map((event) => event.id),
                            ))}
                          >
                            <RotateCcw size={13} />{locale === 'zh-CN' ? '重新开始' : 'Restart'}
                          </button>
                        )}
                        <button
                          type="button"
                          className={editingScenarioId === scenario.id ? 'active' : ''}
                          disabled={performanceActive || (Boolean(scenarioEditSession) && editingScenarioId !== scenario.id)}
                          title={performanceActive
                            ? (locale === 'zh-CN' ? '对话演出结束后可编辑' : 'Editable after dialogue finishes')
                            : scenarioEditSession && editingScenarioId !== scenario.id
                              ? (locale === 'zh-CN' ? '请先保存或取消当前编辑' : 'Save or cancel the current edit first')
                              : undefined}
                          onClick={() => {
                            if (editingScenarioId === scenario.id) return
                            beginScenarioEditing(scenario)
                          }}
                        >
                          <Pencil size={13} />{editingScenarioId === scenario.id
                            ? (locale === 'zh-CN' ? '编辑中' : 'Editing')
                            : (locale === 'zh-CN' ? '创作' : 'Author')}
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(scenarioEditSession)}
                          title={locale === 'zh-CN' ? '复制为独立流程' : 'Duplicate as an independent flow'}
                          onClick={() => {
                            const copied = duplicateWorldScenarioFlow(
                              scenario,
                              world.scenarios,
                              world.events.map((event) => event.id),
                              locale,
                            )
                            onAddScenario(copied)
                            setScenarioEditSession({
                              baseline: copied,
                              draft: copied,
                              resumeAfterEditing: false,
                              past: [],
                              future: [],
                            })
                            setConfirmCloseEditor(false)
                          }}
                        >
                          <Copy size={13} />{locale === 'zh-CN' ? '复制' : 'Duplicate'}
                        </button>
                        <button
                          type="button"
                          className={confirmDeleteScenarioId === scenario.id ? 'danger confirm' : 'danger'}
                          disabled={performanceActive || Boolean(scenarioEditSession)}
                          title={performanceActive ? (locale === 'zh-CN' ? '演出结束后才能删除' : 'Delete after the performance') : undefined}
                          onClick={() => {
                            if (confirmDeleteScenarioId !== scenario.id) {
                              setConfirmDeleteScenarioId(scenario.id)
                              return
                            }
                            onDeleteScenario(scenario.id)
                            setConfirmDeleteScenarioId('')
                          }}
                        >
                          <Trash2 size={13} />{confirmDeleteScenarioId === scenario.id
                            ? (locale === 'zh-CN' ? '确认删除' : 'Confirm')
                            : (locale === 'zh-CN' ? '删除' : 'Delete')}
                        </button>
                      </>}
                    </div>
                  </header>
                  <ol>
                    {scenario.stages.filter(stage => view === 'author' || stage.status === 'active').map((stage) => (
                      <li key={stage.id} className={stage.status}>
                        {stage.status === 'completed'
                          ? <CheckCircle2 size={17} />
                          : stage.status === 'active' ? <Circle size={17} /> : <LockKeyhole size={16} />}
                        <div>
                          <strong>{stage.title}</strong>
                          <span>{stage.description}</span>
                          {Boolean(stage.branches?.length) && <span>{locale === 'zh-CN' ? `${stage.branches!.length} 个分支结果` : `${stage.branches!.length} branch outcomes`}</span>}
                        </div>
                        {stage.status === 'active' && <small>{t('tavern.currentObjective')}</small>}
                      </li>
                    ))}
                  </ol>
                  {scenario.activeDialogue && (
                    <div className="tavern-dialogue-progress">
                      {locale === 'zh-CN' ? '剧情演出中' : 'Dialogue playing'} · {scenario.activeDialogue.lineIndex + 1}/{(() => {
                        if (scenario.activeDialogue?.generatedDialogue?.length) return scenario.activeDialogue.generatedDialogue.length
                        const stage = scenario.stages.find((candidate) => candidate.id === scenario.activeDialogue?.stageId)
                        return scenario.activeDialogue?.branchId
                          ? stage?.branches?.find((branch) => branch.id === scenario.activeDialogue?.branchId)?.dialogue?.length ?? 1
                          : stage?.dialogue?.length ?? 1
                      })()}
                    </div>
                  )}
                  {scenario.pendingAi && (
                    <div className="tavern-dialogue-progress ai">
                      {locale === 'zh-CN' ? 'AI 正在按节点约束编排对白与分支……' : 'AI is composing within this node’s dialogue and branch constraints…'}
                    </div>
                  )}
                  {scenario.activeTimeline && (
                    <div className="tavern-dialogue-progress">
                      {locale === 'zh-CN' ? '剧情动作执行中' : 'Story actions playing'} · {scenario.activeTimeline.actionIndex + 1}
                    </div>
                  )}
                  {scenario.queuedTransition && !performanceActive && (
                    <div className="tavern-dialogue-progress queued">
                      {locale === 'zh-CN'
                        ? `等待演绎通道 · 队列第 ${scenarioPlaybackLane.queued.findIndex((item) => item.scenarioId === scenario.id) + 1} 位`
                        : `Waiting for performance lane · #${scenarioPlaybackLane.queued.findIndex((item) => item.scenarioId === scenario.id) + 1}`}
                    </div>
                  )}
                  {scenario.outcomeId && <div className="tavern-scenario-outcome">{locale === 'zh-CN' ? '流程结果' : 'Flow result'} · {scenario.stages.flatMap((stage) => stage.branches ?? []).find((branch) => branch.id === scenario.outcomeId)?.title ?? scenario.outcomeId}</div>}
                  {view === 'author' && editingScenarioId === scenario.id && !scenario.activeDialogue && (
                    <>
                      <div className="scenario-edit-session-bar">
                        <div>
                          <strong>{locale === 'zh-CN' ? '安全创作模式' : 'Safe authoring mode'}</strong>
                          <small>{scenarioDraftChanged
                            ? (locale === 'zh-CN' ? '有尚未保存的修改，世界中的流程仍保持原样。' : 'You have unsaved changes; the world flow is unchanged.')
                            : (locale === 'zh-CN' ? '修改会先保存在草稿中，确认后才应用。' : 'Changes stay in a draft until you apply them.')}</small>
                        </div>
                        <span className={scenarioDraftChanged ? 'dirty' : ''}>{scenarioDraftChanged
                          ? (locale === 'zh-CN' ? '未保存' : 'Unsaved')
                          : (locale === 'zh-CN' ? '无修改' : 'No changes')}</span>
                        <button type="button" disabled={!scenarioDraftChanged} onClick={() => setScenarioEditSession((current) => current ? { ...current, draft: current.baseline } : current)}>
                          <RotateCcw size={13} />{locale === 'zh-CN' ? '撤销全部' : 'Reset'}
                        </button>
                        <button type="button" disabled={!scenarioEditSession?.past.length} onClick={() => setScenarioEditSession((current) => {
                          if (!current) return current
                          const previous = current.past.at(-1)
                          return previous ? { ...current, draft: previous, past: current.past.slice(0, -1), future: [current.draft, ...current.future].slice(0, 40) } : current
                        })}>
                          {locale === 'zh-CN' ? '撤销' : 'Undo'}
                        </button>
                        <button type="button" disabled={!scenarioEditSession?.future.length} onClick={() => setScenarioEditSession((current) => {
                          if (!current) return current
                          const next = current.future[0]
                          return next ? { ...current, draft: next, past: [...current.past, current.draft].slice(-40), future: current.future.slice(1) } : current
                        })}>
                          {locale === 'zh-CN' ? '重做' : 'Redo'}
                        </button>
                        <button type="button" onClick={() => closeScenarioEditing(false)}>
                          <X size={13} />{locale === 'zh-CN' ? '取消' : 'Cancel'}
                        </button>
                        <button
                          type="button"
                          className="primary"
                          disabled={!scenarioDraftChanged || scenarioDraftErrorCount > 0}
                          title={scenarioDraftErrorCount > 0
                            ? (locale === 'zh-CN' ? `请先修复 ${scenarioDraftErrorCount} 个错误` : `Fix ${scenarioDraftErrorCount} error(s) first`)
                            : undefined}
                          onClick={() => closeScenarioEditing(true)}
                        >
                          <Save size={13} />{scenarioEditSession?.resumeAfterEditing
                            ? (locale === 'zh-CN' ? '保存并继续运行' : 'Save and resume')
                            : (locale === 'zh-CN' ? '保存草稿' : 'Save draft')}
                        </button>
                      </div>
                      {scenarioEditSession && (
                        <WorldScenarioEditor
                          scenario={scenarioEditSession.draft}
                          entities={world.entities}
                          structures={structures}
                          bricks={bricks}
                          hiddenTargets={world.hiddenTargets}
                          llmConfigured={llmConfigured}
                          locale={locale}
                          onChange={(draft) => {
                            setScenarioEditSession((current) => current && JSON.stringify(current.draft) !== JSON.stringify(draft) ? {
                              ...current,
                              draft,
                              past: [...current.past, current.draft].slice(-40),
                              future: [],
                            } : current)
                            setConfirmCloseEditor(false)
                          }}
                          onSetTargetVisibility={onSetTargetVisibility}
                          onPlaytestStage={(draft, stageId) => {
                            onPlaytestStage(draft, stageId)
                            setScenarioEditSession(null)
                          }}
                        />
                      )}
                    </>
                  )}
                </section>
              )
            })}
            {view === 'story' && world.scenarios.length === 0 && <p className="tavern-empty-state">{locale === 'zh-CN' ? '还没有预设剧情。你可以在剧情对话中自由行动，或在“编辑剧情”中新建流程。' : 'No authored story yet. Act freely in the story dialogue or create a flow in Author.'}</p>}
            {view === 'character' && <section className="tavern-memory-panel">
              <h3>{selectedEntity ? t('tavern.memoriesOf', { name: selectedEntity.name }) : t('tavern.memories')}</h3>
              {selectedEntity && (
                <div className="tavern-character-summary">
                  <Activity size={14} />
                  <span>{t(`worldEntity.behavior.${selectedEntity.behaviorState}`)}</span>
                  <span>{selectedEntity.activeCommand
                    ? t('worldEntity.currentOrder', { order: t(`worldEntity.order.${selectedEntity.activeCommand.type}`) })
                    : t('tavern.noActiveOrder')}</span>
                </div>
              )}
              <ol>
                {[...selectedMemories].reverse().slice(0, 16).map((memory) => {
                  const event = eventsById.get(memory.eventId)
                  return (
                    <li key={memory.id} className={`importance-${memory.importance}`}>
                      {event ? formatWorldEvent(event, locale) : t('tavern.fadedMemory')}
                    </li>
                  )
                })}
              </ol>
              {selectedMemories.length === 0 && <p className="muted">{t('tavern.noMemories')}</p>}
              <div className="tavern-relationships">
                <h4>{t('tavern.relationships')}</h4>
                {selectedRelationships.map((relationship) => {
                  const target = world.entities.find((entity) => entity.id === relationship.targetEntityId)
                  const tone = relationship.affinity >= 20 ? 'friendly' : relationship.affinity <= -20 ? 'hostile' : 'neutral'
                  return (
                    <button
                      type="button"
                      key={relationship.targetEntityId}
                      className={tone}
                      onClick={() => target && setSelectedEntityId(target.id)}
                      disabled={!target}
                    >
                      <span>{target?.name ?? relationship.targetEntityId}</span>
                      <span className="tavern-affinity-track" aria-hidden="true">
                        <i style={{ width: `${Math.abs(relationship.affinity)}%` }} />
                      </span>
                      <small>{t(`tavern.relationship.${tone}`)} · {relationship.affinity > 0 ? '+' : ''}{relationship.affinity} · {t('tavern.encounters', { count: relationship.encounters })}</small>
                    </button>
                  )
                })}
                {selectedRelationships.length === 0 && <p className="muted">{t('tavern.noRelationships')}</p>}
              </div>
            </section>}

            {view === 'history' && <section className="tavern-chronicle">
              <header className="tavern-section-header">
                <h3><BookOpen size={16} />{t('tavern.chronicle')}</h3>
                <div className="tavern-scope-toggle">
                  <button type="button" className={chronicleScope === 'world' ? 'active' : ''} onClick={() => setChronicleScope('world')}>{t('tavern.scope.world')}</button>
                  <button type="button" className={chronicleScope === 'character' ? 'active' : ''} onClick={() => setChronicleScope('character')} disabled={!selectedEntity}>{t('tavern.scope.character')}</button>
                </div>
              </header>
              <ol>
                {[...visibleEvents].reverse().slice(0, 24).map((event) => (
                  <li key={event.id}><time>{formatWorldTime(event.timeSeconds)}</time>{formatWorldEvent(event, locale)}</li>
                ))}
              </ol>
              {visibleEvents.length === 0 && <p className="muted">{t('tavern.noEvents')}</p>}
            </section>}

            {view === 'settings' && <section className="tavern-settings">
              <header className="tavern-section-header">
                <h3><Settings size={16} />{locale === 'zh-CN' ? '世界设置' : 'World Settings'}</h3>
                <button
                  type="button"
                  onClick={() => onUpdateWorldSettings(defaultWorldSettings)}
                >
                  <RotateCcw size={13} />
                  {locale === 'zh-CN' ? '恢复默认' : 'Reset defaults'}
                </button>
              </header>
              <div className="tavern-settings-list">
                <label className="tavern-setting-row">
                  <div>
                    <strong>{locale === 'zh-CN' ? '自动弹出剧情对话框' : 'Auto-open story dialogue'}</strong>
                    <small>{locale === 'zh-CN'
                      ? '关闭后，刷新页面或切换世界场景时不会自动弹出底部「剧情对话」窗口，需手动点击「剧情」打开。'
                      : 'When off, refreshing or switching world scenarios will not auto-open the bottom story dialogue dock.'}</small>
                  </div>
                  <input
                    type="checkbox"
                    checked={worldSettings.autoOpenStoryDock}
                    onChange={(event) => onUpdateWorldSettings({ autoOpenStoryDock: event.target.checked })}
                  />
                </label>
                <label className="tavern-setting-row">
                  <div>
                    <strong>{locale === 'zh-CN' ? '结构重力坍塌' : 'Structural gravity collapse'}</strong>
                    <small>{locale === 'zh-CN'
                      ? '开启后，战斗中被破坏而失去支撑的悬空砖块会自动判定为坠落碎裂（仅影响世界模拟，不影响搭建模式）。'
                      : 'When on, bricks that lose structural support during world battles automatically collapse (does not affect building).'}</small>
                  </div>
                  <input
                    type="checkbox"
                    checked={worldSettings.gravityCollapseEnabled}
                    onChange={(event) => onUpdateWorldSettings({ gravityCollapseEnabled: event.target.checked })}
                  />
                </label>
                <label className="tavern-setting-row">
                  <div>
                    <strong>{locale === 'zh-CN' ? '显示 3D 角色对话气泡' : 'Show 3D character speech bubbles'}</strong>
                    <small>{locale === 'zh-CN'
                      ? '控制 3D 战场中角色头顶的对话与战斗台词气泡；大规模 50 人混战时关闭可获得更清爽的视野。'
                      : 'Show floating dialogue and combat speech bubbles above characters in 3D view.'}</small>
                  </div>
                  <input
                    type="checkbox"
                    checked={worldSettings.showSpeechBubbles}
                    onChange={(event) => onUpdateWorldSettings({ showSpeechBubbles: event.target.checked })}
                  />
                </label>
                <label className="tavern-setting-row">
                  <div>
                    <strong>{locale === 'zh-CN' ? '显示 3D 角色姓名牌' : 'Show 3D character nameplates'}</strong>
                    <small>{locale === 'zh-CN'
                      ? '关闭后隐藏 3D 场景中的悬浮姓名文字，保留阵营光环与血条。'
                      : 'Hide floating character name labels in the 3D scene while keeping faction rings and health bars.'}</small>
                  </div>
                  <input
                    type="checkbox"
                    checked={worldSettings.showNameplates}
                    onChange={(event) => onUpdateWorldSettings({ showNameplates: event.target.checked })}
                  />
                </label>
              </div>
            </section>}

          </div>
        </div>
      </section>
    </div>
  )
}

import { Activity, Beer, BookOpen, CheckCircle2, Circle, Copy, LockKeyhole, Pause, Pencil, Play, Plus, RotateCcw, Save, Settings, Trash2, Users, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useI18n } from '../lib/i18n'
import { formatWorldEvent } from '../lib/worldNarrative'
import { createWorldScenarioFlow, duplicateWorldScenarioFlow, resetWorldScenarioFlow } from '../lib/worldScenarioAuthoring'
import { getWorldScenarioRuntimeStatus } from '../lib/worldScenarioScheduler'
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

type TavernTab = 'story' | 'character' | 'settings'
type FactionFilter = 'all' | 'blue' | 'red' | 'neutral'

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
  const zh = locale === 'zh-CN'
  const [tab, setTab] = useState<TavernTab>('story')
  const [manageStories, setManageStories] = useState(false)
  const [selectedEntityId, setSelectedEntityId] = useState(world.entities[0]?.id ?? '')
  const [characterQuery, setCharacterQuery] = useState('')
  const [factionFilter, setFactionFilter] = useState<FactionFilter>('all')
  const [characterPane, setCharacterPane] = useState<'profile' | 'events'>('profile')
  const [chronicleScope, setChronicleScope] = useState<'world' | 'character'>('world')
  const [confirmClear, setConfirmClear] = useState(false)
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

  const filteredEntities = useMemo(() => {
    const query = characterQuery.trim().toLocaleLowerCase()
    return world.entities.filter((entity) => {
      if (factionFilter !== 'all' && entity.factionId !== factionFilter) return false
      if (!query) return true
      return entity.name.toLocaleLowerCase().includes(query)
        || entity.definitionId.toLocaleLowerCase().includes(query)
    })
  }, [characterQuery, factionFilter, world.entities])

  const selectedEntity = world.entities.find((entity) => entity.id === selectedEntityId)
  const selectedMemories = world.narrative.memoriesByEntityId[selectedEntityId] ?? []
  const selectedRelationships = Object.values(world.narrative.relationshipsByEntityId[selectedEntityId] ?? {})
    .sort((a, b) => Math.abs(b.affinity) - Math.abs(a.affinity) || b.encounters - a.encounters)
  const hiddenEntityIds = useMemo(
    () => new Set(world.hiddenTargets.filter((target) => target.kind === 'entity').map((target) => target.id)),
    [world.hiddenTargets],
  )
  const livingCount = world.entities.filter((entity) => entity.health > 0).length
  const eventsById = useMemo(() => new Map(world.events.map((event) => [event.id, event])), [world.events])
  const visibleEvents = chronicleScope === 'character' && selectedEntityId
    ? world.events.filter((event) => event.actorId === selectedEntityId || event.targetId === selectedEntityId)
    : world.events
  const hasHistory = world.events.length > 0
    || world.narrative.stories.length > 0
    || world.narrative.directorTurns.length > 0

  const formatWorldTime = (seconds: number) => {
    const totalSeconds = Math.max(0, Math.floor(seconds))
    const minutes = Math.floor(totalSeconds / 60)
    const remainder = totalSeconds % 60
    return `${minutes}:${remainder.toString().padStart(2, '0')}`
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={requestCloseTavern}>
      <section
        className={`tavern-modal${editingScenarioId ? ' is-authoring' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tavern-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <h2 id="tavern-title"><Beer size={20} />{t('tavern.title')}</h2>
            <p>
              {zh
                ? `${livingCount}/${world.entities.length} 角色存活 · ${world.scenarios.length} 条剧情`
                : `${livingCount}/${world.entities.length} living · ${world.scenarios.length} stories`}
            </p>
          </div>
          <div className="tavern-header-actions">
            <nav className="tavern-navigation" aria-label={zh ? '酒馆分区' : 'Tavern sections'}>
              {([
                ['story', '剧情', 'Story'],
                ['character', '角色', 'Characters'],
                ['settings', '设置', 'Settings'],
              ] as const).map(([id, zhLabel, enLabel]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={tab === id}
                  onClick={() => {
                    setTab(id)
                    setConfirmClear(false)
                  }}
                >
                  {zh ? zhLabel : enLabel}
                </button>
              ))}
            </nav>
            <button
              className={`icon-button tavern-close-button${confirmCloseEditor ? ' confirm' : ''}`}
              type="button"
              aria-label={confirmCloseEditor
                ? (zh ? '再次点击放弃修改并关闭' : 'Click again to discard and close')
                : t('common.close')}
              title={confirmCloseEditor
                ? (zh ? '再次点击放弃修改并关闭' : 'Click again to discard and close')
                : t('common.close')}
              onClick={requestCloseTavern}
            >
              <X size={18} />
              {confirmCloseEditor && <span>{zh ? '放弃并关闭' : 'Discard & close'}</span>}
            </button>
          </div>
        </header>

        <div className={`tavern-layout${tab === 'character' ? ' has-sidebar' : ' single-column'}`}>
          {tab === 'character' && (
            <aside className="tavern-characters">
              <input
                className="tavern-character-search"
                value={characterQuery}
                onChange={(event) => setCharacterQuery(event.target.value)}
                placeholder={zh ? '搜索角色...' : 'Search characters...'}
              />
              <div className="tavern-faction-filters" role="group" aria-label={zh ? '阵营筛选' : 'Filter faction'}>
                {([
                  ['all', zh ? '全部' : 'All'],
                  ['blue', t('worldEntity.faction.blue')],
                  ['red', t('worldEntity.faction.red')],
                  ['neutral', t('worldEntity.faction.neutral')],
                ] as const).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={factionFilter === value ? 'active' : ''}
                    onClick={() => setFactionFilter(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="tavern-character-list">
                {filteredEntities.map((entity) => (
                  <button
                    key={entity.id}
                    type="button"
                    className={entity.id === selectedEntityId ? 'active' : ''}
                    onClick={() => {
                      setSelectedEntityId(entity.id)
                      setCharacterPane('profile')
                    }}
                  >
                    <span>{entity.name.slice(0, 1)}</span>
                    <div>
                      <strong>{entity.name}</strong>
                      <small>
                        {hiddenEntityIds.has(entity.id) ? `${zh ? '隐藏' : 'Hidden'} · ` : ''}
                        {t(`worldEntity.faction.${entity.factionId}`)} · {entity.health}/{entity.maxHealth}
                      </small>
                    </div>
                  </button>
                ))}
                {filteredEntities.length === 0 && (
                  <p className="muted">{world.entities.length === 0 ? t('tavern.noCharacters') : (zh ? '没有匹配的角色' : 'No matching characters')}</p>
                )}
              </div>
            </aside>
          )}

          <div className={`tavern-content tavern-view-${tab}${editingScenarioId ? ' is-authoring' : ''}`}>
            {tab === 'story' && (
              <>
                <section className="tavern-story-intro">
                  <div>
                    <h3>{zh ? '当前剧情' : 'Current Story'}</h3>
                    <p>{zh ? '直接进入对话与角色互动，或在右侧管理自定义剧本。' : 'Jump into dialogue with characters, or manage custom story flows.'}</p>
                  </div>
                  <div className="tavern-story-actions">
                    <button
                      type="button"
                      className={`tavern-manage-toggle${manageStories ? ' active' : ''}`}
                      onClick={() => {
                        if (manageStories && scenarioEditSession) {
                          closeScenarioEditing(false)
                        }
                        setManageStories((current) => !current)
                      }}
                    >
                      <Pencil size={14} />
                      {manageStories ? (zh ? '完成管理' : 'Done') : (zh ? '管理剧情' : 'Manage')}
                    </button>
                    <button type="button" className="primary" disabled={livingCount === 0} onClick={onContinueStory}>
                      <Play size={14} />{zh ? '进入剧情对话' : 'Open Dialogue'}
                    </button>
                  </div>
                </section>

                {manageStories && (
                  <div className="tavern-manage-bar">
                    <span>{zh ? `共 ${world.scenarios.length} 条剧情` : `${world.scenarios.length} stories`}</span>
                    <button
                      type="button"
                      disabled={Boolean(scenarioEditSession)}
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
                      <Plus size={14} />{zh ? '新建剧情' : 'New Story'}
                    </button>
                  </div>
                )}

                {world.scenarios.map((scenario) => {
                  const completedCount = scenario.stages.filter((stage) => stage.status === 'completed').length
                  const hasActiveNode = scenario.stages.some((stage) => stage.status === 'active')
                  const runtimeStatus = getWorldScenarioRuntimeStatus(scenario, editingScenarioId === scenario.id)
                  const performanceActive = Boolean(scenario.activeDialogue || scenario.activeTimeline || scenario.pendingAi)
                  const statusLabel = runtimeStatus === 'authoring'
                    ? (zh ? '编辑中' : 'Editing')
                    : runtimeStatus === 'paused'
                      ? (completedCount === 0 ? (zh ? '未启用' : 'Draft') : (zh ? '已暂停' : 'Paused'))
                      : runtimeStatus === 'completed'
                        ? (zh ? '已完成' : 'Completed')
                        : (zh ? '进行中' : 'Active')

                  return (
                    <section className={`tavern-quest${scenario.enabled === false ? ' paused' : ''}`} key={scenario.id}>
                      <header>
                        <div>
                          <h3><BookOpen size={15} />{scenario.title}</h3>
                          {scenario.description && <p>{scenario.description}</p>}
                        </div>
                        <div className="tavern-quest-actions">
                          <span className={`tavern-flow-status${scenario.enabled === false ? ' paused' : hasActiveNode ? ' active' : ' completed'}`}>{statusLabel}</span>
                          <strong>{t('tavern.questProgress', { completed: completedCount, total: scenario.stages.length })}</strong>
                          {manageStories && (
                            <>
                              <button
                                type="button"
                                disabled={performanceActive || !hasActiveNode || Boolean(scenarioEditSession)}
                                onClick={() => onUpdateScenario({
                                  ...scenario,
                                  enabled: scenario.enabled === false,
                                  ...(scenario.enabled === false ? { processedEventIds: processedEventIds() } : {}),
                                })}
                              >
                                {scenario.enabled === false ? <Play size={13} /> : <Pause size={13} />}
                                {scenario.enabled === false ? (zh ? '启用' : 'Enable') : (zh ? '暂停' : 'Pause')}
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
                                  <RotateCcw size={13} />{zh ? '重开' : 'Restart'}
                                </button>
                              )}
                              <button
                                type="button"
                                className={editingScenarioId === scenario.id ? 'active' : ''}
                                disabled={performanceActive || (Boolean(scenarioEditSession) && editingScenarioId !== scenario.id)}
                                onClick={() => {
                                  if (editingScenarioId === scenario.id) return
                                  beginScenarioEditing(scenario)
                                }}
                              >
                                <Pencil size={13} />{editingScenarioId === scenario.id ? (zh ? '编辑中' : 'Editing') : (zh ? '编辑' : 'Edit')}
                              </button>
                              <button
                                type="button"
                                disabled={Boolean(scenarioEditSession)}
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
                                <Copy size={13} />{zh ? '复制' : 'Copy'}
                              </button>
                              <button
                                type="button"
                                className={confirmDeleteScenarioId === scenario.id ? 'danger confirm' : 'danger'}
                                disabled={performanceActive || Boolean(scenarioEditSession)}
                                onClick={() => {
                                  if (confirmDeleteScenarioId !== scenario.id) {
                                    setConfirmDeleteScenarioId(scenario.id)
                                    return
                                  }
                                  onDeleteScenario(scenario.id)
                                  setConfirmDeleteScenarioId('')
                                }}
                              >
                                <Trash2 size={13} />{confirmDeleteScenarioId === scenario.id ? (zh ? '确认' : 'Confirm') : (zh ? '删除' : 'Delete')}
                              </button>
                            </>
                          )}
                        </div>
                      </header>
                      <ol>
                        {scenario.stages.filter((stage) => manageStories || stage.status === 'active').map((stage) => (
                          <li key={stage.id} className={stage.status}>
                            {stage.status === 'completed'
                              ? <CheckCircle2 size={16} />
                              : stage.status === 'active' ? <Circle size={16} /> : <LockKeyhole size={15} />}
                            <div>
                              <strong>{stage.title}</strong>
                              <span>{stage.description}</span>
                            </div>
                            {stage.status === 'active' && <small>{t('tavern.currentObjective')}</small>}
                          </li>
                        ))}
                      </ol>
                      {scenario.outcomeId && (
                        <div className="tavern-scenario-outcome">
                          {zh ? '结局' : 'Outcome'} · {scenario.stages.flatMap((stage) => stage.branches ?? []).find((branch) => branch.id === scenario.outcomeId)?.title ?? scenario.outcomeId}
                        </div>
                      )}
                      {manageStories && editingScenarioId === scenario.id && !scenario.activeDialogue && (
                        <>
                          <div className="scenario-edit-session-bar">
                            <span className={scenarioDraftChanged ? 'dirty' : ''}>
                              {scenarioDraftChanged ? (zh ? '有未保存修改' : 'Unsaved changes') : (zh ? '草稿未修改' : 'No changes')}
                            </span>
                            <button
                              type="button"
                              disabled={!scenarioEditSession?.past.length}
                              onClick={() => setScenarioEditSession((current) => {
                                if (!current) return current
                                const previous = current.past.at(-1)
                                return previous ? { ...current, draft: previous, past: current.past.slice(0, -1), future: [current.draft, ...current.future].slice(0, 40) } : current
                              })}
                            >
                              {zh ? '撤销' : 'Undo'}
                            </button>
                            <button
                              type="button"
                              disabled={!scenarioEditSession?.future.length}
                              onClick={() => setScenarioEditSession((current) => {
                                if (!current) return current
                                const next = current.future[0]
                                return next ? { ...current, draft: next, past: [...current.past, current.draft].slice(-40), future: current.future.slice(1) } : current
                              })}
                            >
                              {zh ? '重做' : 'Redo'}
                            </button>
                            <button type="button" onClick={() => closeScenarioEditing(false)}>
                              <X size={13} />{zh ? '取消' : 'Cancel'}
                            </button>
                            <button
                              type="button"
                              className="primary"
                              disabled={!scenarioDraftChanged || scenarioDraftErrorCount > 0}
                              title={scenarioDraftErrorCount > 0
                                ? (zh ? `请先修复 ${scenarioDraftErrorCount} 个错误` : `Fix ${scenarioDraftErrorCount} error(s) first`)
                                : undefined}
                              onClick={() => closeScenarioEditing(true)}
                            >
                              <Save size={13} />{zh ? '保存' : 'Save'}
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

                {world.scenarios.length === 0 && (
                  <p className="tavern-empty-state">
                    {zh ? '当前场景没有预设剧本，点击「进入剧情对话」即可自由互动。' : 'No preset story yet. Click Open Dialogue to interact freely.'}
                  </p>
                )}
              </>
            )}

            {tab === 'character' && (
              <>
                <div className="tavern-subtabs">
                  <button
                    type="button"
                    className={characterPane === 'profile' ? 'active' : ''}
                    onClick={() => setCharacterPane('profile')}
                  >
                    <Users size={14} />{zh ? '角色档案' : 'Profile'}
                  </button>
                  <button
                    type="button"
                    className={characterPane === 'events' ? 'active' : ''}
                    onClick={() => setCharacterPane('events')}
                  >
                    <BookOpen size={14} />{zh ? '近期动态' : 'Recent Events'}
                  </button>
                </div>

                {characterPane === 'profile' ? (
                  <section className="tavern-memory-panel">
                    <h3>{selectedEntity ? selectedEntity.name : t('tavern.memories')}</h3>
                    {selectedEntity && (
                      <div className="tavern-character-summary">
                        <Activity size={14} />
                        <span>{t(`worldEntity.faction.${selectedEntity.factionId}`)}</span>
                        <span>{selectedEntity.health}/{selectedEntity.maxHealth} HP</span>
                        <span>{t(`worldEntity.behavior.${selectedEntity.behaviorState}`)}</span>
                      </div>
                    )}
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
                            <small>{t(`tavern.relationship.${tone}`)} · {relationship.affinity > 0 ? '+' : ''}{relationship.affinity}</small>
                          </button>
                        )
                      })}
                      {selectedRelationships.length === 0 && <p className="muted">{t('tavern.noRelationships')}</p>}
                    </div>
                    <h4>{t('tavern.memories')}</h4>
                    <ol>
                      {[...selectedMemories].reverse().slice(0, 12).map((memory) => {
                        const event = eventsById.get(memory.eventId)
                        return (
                          <li key={memory.id} className={`importance-${memory.importance}`}>
                            {event ? formatWorldEvent(event, locale) : t('tavern.fadedMemory')}
                          </li>
                        )
                      })}
                    </ol>
                    {selectedMemories.length === 0 && <p className="muted">{t('tavern.noMemories')}</p>}
                  </section>
                ) : (
                  <section className="tavern-chronicle">
                    <header className="tavern-section-header">
                      <h3><BookOpen size={15} />{zh ? '近期动态' : 'Recent Events'}</h3>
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
                  </section>
                )}
              </>
            )}

            {tab === 'settings' && (
              <section className="tavern-settings">
                <header className="tavern-section-header">
                  <h3><Settings size={16} />{zh ? '世界设置' : 'World Settings'}</h3>
                  <div className="tavern-settings-actions">
                    <button
                      type="button"
                      disabled={!hasHistory}
                      onClick={() => {
                        if (!confirmClear) {
                          setConfirmClear(true)
                          return
                        }
                        onClearHistory()
                        setConfirmClear(false)
                      }}
                    >
                      <Trash2 size={13} />
                      {confirmClear ? t('tavern.clearConfirmAction') : t('tavern.clearHistory')}
                    </button>
                    <button type="button" onClick={() => onUpdateWorldSettings(defaultWorldSettings)}>
                      <RotateCcw size={13} />
                      {zh ? '恢复默认' : 'Reset defaults'}
                    </button>
                  </div>
                </header>
                <div className="tavern-settings-list">
                  <label className="tavern-setting-row">
                    <div>
                      <strong>{zh ? '自动弹出剧情对话框' : 'Auto-open story dialogue'}</strong>
                      <small>{zh
                        ? '关闭后，刷新页面或切换场景时不会自动弹出底部剧情窗口。'
                        : 'When off, the bottom story dock will not auto-open on scenario load.'}</small>
                    </div>
                    <input
                      type="checkbox"
                      checked={worldSettings.autoOpenStoryDock}
                      onChange={(event) => onUpdateWorldSettings({ autoOpenStoryDock: event.target.checked })}
                    />
                  </label>
                  <label className="tavern-setting-row">
                    <div>
                      <strong>{zh ? '结构重力坍塌' : 'Structural gravity collapse'}</strong>
                      <small>{zh
                        ? '战斗中失去支撑的悬空砖块会自动坠落碎裂（不影响搭建模式）。'
                        : 'Unsupported bricks collapse during world battles (does not affect building).'}</small>
                    </div>
                    <input
                      type="checkbox"
                      checked={worldSettings.gravityCollapseEnabled}
                      onChange={(event) => onUpdateWorldSettings({ gravityCollapseEnabled: event.target.checked })}
                    />
                  </label>
                  <label className="tavern-setting-row">
                    <div>
                      <strong>{zh ? '显示 3D 角色对话气泡' : 'Show 3D character speech bubbles'}</strong>
                      <small>{zh
                        ? '大规模混战时关闭可获得更清爽的战场视野。'
                        : 'Hide floating speech bubbles for a cleaner view in large battles.'}</small>
                    </div>
                    <input
                      type="checkbox"
                      checked={worldSettings.showSpeechBubbles}
                      onChange={(event) => onUpdateWorldSettings({ showSpeechBubbles: event.target.checked })}
                    />
                  </label>
                  <label className="tavern-setting-row">
                    <div>
                      <strong>{zh ? '显示 3D 角色姓名牌' : 'Show 3D character nameplates'}</strong>
                      <small>{zh
                        ? '关闭后隐藏头顶悬浮姓名，保留阵营光环与血条。'
                        : 'Hide floating names while keeping faction rings and health bars.'}</small>
                    </div>
                    <input
                      type="checkbox"
                      checked={worldSettings.showNameplates}
                      onChange={(event) => onUpdateWorldSettings({ showNameplates: event.target.checked })}
                    />
                  </label>
                </div>
              </section>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}

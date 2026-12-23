import { WorldFactionManager } from './WorldFactionManager'
import { useWorldFactionOptions } from './WorldFactionContext'
import { type GraphHistory } from './ScenarioStudioControls'
import { Activity, Beer, BookOpen, RotateCcw, Settings, Trash2, Users, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useI18n } from '../lib/i18n'
import { formatWorldEvent } from '../lib/worldNarrative'
import { getWorldStoryEnding } from '../lib/worldStoryActions'
import { scenarioOutcomeCause } from '../lib/worldScenarioObjectives'
import { duplicateWorldScenarioFlow, resetWorldScenarioFlow } from '../lib/worldScenarioAuthoring'
import { createWorldScenarioGraphFlow } from '../lib/worldScenarioGraphAuthoring'
import type { WorldScenarioRuntime, WorldSettings, WorldState } from '../types/world'
import { getDefaultWorldSettings } from '../lib/worldSettings'
import { WorldCharacterAdvancedEditor } from './WorldCharacterAdvancedEditor'
import { WorldScenarioEditor } from './WorldScenarioEditor'
import type { BrickStructure, PlacedBrick } from '../types/bricks'

type WorldTavernProps = {
  history?: GraphHistory
  initialCharacterId?: string
  onEditFactions?: (update: (world: WorldState) => WorldState) => void
  onUpdateCharacter?: (entity: WorldState['entities'][number]) => void
  playMode?: boolean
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
  onPlaytestStage?: (scenario: WorldScenarioRuntime, stageId: string) => void
  onRestartStory?: () => void
  onContinueStory: () => void
  onClose: () => void
}

type TavernTab = 'story' | 'character' | 'settings'
type FactionFilter = string
type ResizeDirection = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'
type WindowRect = { x: number; y: number; width: number; height: number }

const TAVERN_WINDOW_STORAGE_KEY = 'brick-flow-tavern-window-rect'
const MIN_TAVERN_WIDTH = 440
const MIN_TAVERN_HEIGHT = 320
const WINDOW_MARGIN = 8

const clampWindowRect = (rect: WindowRect): WindowRect => {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800
  const maxWidth = Math.max(1, vw - WINDOW_MARGIN * 2)
  const maxHeight = Math.max(MIN_TAVERN_HEIGHT, vh - WINDOW_MARGIN * 2)
  const width = Math.min(maxWidth, Math.max(Math.min(MIN_TAVERN_WIDTH, maxWidth), rect.width))
  const height = Math.min(maxHeight, Math.max(Math.min(MIN_TAVERN_HEIGHT, maxHeight), rect.height))
  const minX = Math.min(WINDOW_MARGIN, vw - 140)
  const maxX = Math.max(WINDOW_MARGIN, vw - Math.min(width, 140))
  const x = width === maxWidth ? WINDOW_MARGIN : Math.min(maxX, Math.max(minX - width + Math.min(width, 140), rect.x))
  const y = Math.min(Math.max(WINDOW_MARGIN, vh - 56), Math.max(WINDOW_MARGIN, rect.y))
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) }
}

const getInitialWindowRect = (): WindowRect => {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(TAVERN_WINDOW_STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<WindowRect>
        if (
          typeof parsed.x === 'number' && Number.isFinite(parsed.x) &&
          typeof parsed.y === 'number' && Number.isFinite(parsed.y) &&
          typeof parsed.width === 'number' && Number.isFinite(parsed.width) &&
          typeof parsed.height === 'number' && Number.isFinite(parsed.height)
        ) {
          return clampWindowRect({ x: parsed.x, y: parsed.y, width: parsed.width, height: parsed.height })
        }
      }
    } catch {
      // ignore storage errors
    }
  }
  const width = Math.min(1040, Math.max(MIN_TAVERN_WIDTH, vw - 48))
  const height = Math.min(720, Math.max(MIN_TAVERN_HEIGHT, vh - 80))
  return clampWindowRect({
    x: Math.round((vw - width) / 2),
    y: Math.round((vh - height) / 2),
    width,
    height,
  })
}

const RESIZE_HANDLES: readonly ResizeDirection[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']

export const WorldTavern = ({
  history,
  playMode,
  initialCharacterId,
  onUpdateCharacter,
  onEditFactions,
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
  onRestartStory,
  onContinueStory,
  onClose,
}: WorldTavernProps) => {
  const { locale, t } = useI18n()
  const factionOptions = useWorldFactionOptions()
  const factionName = (id: string) => factionOptions.find(f => f.id === id)?.name ?? id
  const zh = locale === 'zh-CN'
  const resolvedStory = getWorldStoryEnding(world)
  const ending = resolvedStory?.outcomeId ? resolvedStory : undefined
  const outcomeCause = ending ? scenarioOutcomeCause(ending) : undefined
  const trigger = outcomeCause?.trigger
  const recoveredActor = trigger?.eventType === 'defeated'
    ? world.entities.find(entity => entity.id === trigger.targetId && entity.health > 0)
    : undefined
  const [tab, setTab] = useState<TavernTab>(initialCharacterId ? 'character' : 'story')
  const [selectedEntityId, setSelectedEntityId] = useState(initialCharacterId ?? world.entities[0]?.id ?? '')
  const [characterQuery, setCharacterQuery] = useState('')
  const [factionFilter, setFactionFilter] = useState<FactionFilter>('')
  const [characterPane, setCharacterPane] = useState<'profile' | 'events' | 'advanced'>(initialCharacterId && onUpdateCharacter ? 'advanced' : 'profile')
  const [chronicleScope, setChronicleScope] = useState<'world' | 'character'>('world')
  const [confirmClear, setConfirmClear] = useState(false)
  const [windowRect, setWindowRect] = useState<WindowRect>(getInitialWindowRect)
  const [windowInteraction, setWindowInteraction] = useState<'drag' | ResizeDirection | null>(null)
  const interactionRef = useRef<{
    kind: 'drag' | ResizeDirection
    startClientX: number
    startClientY: number
    startRect: WindowRect
  } | null>(null)

  useEffect(() => {
    try {
      window.localStorage.setItem(TAVERN_WINDOW_STORAGE_KEY, JSON.stringify(windowRect))
    } catch {
      // ignore storage errors
    }
  }, [windowRect])

  useEffect(() => {
    const handleViewportResize = () => setWindowRect((current) => clampWindowRect(current))
    window.addEventListener('resize', handleViewportResize)
    return () => window.removeEventListener('resize', handleViewportResize)
  }, [])

  useEffect(() => {
    if (!windowInteraction) return
    const handlePointerMove = (event: PointerEvent) => {
      const active = interactionRef.current
      if (!active) return
      const dx = event.clientX - active.startClientX
      const dy = event.clientY - active.startClientY
      const { startRect, kind } = active
      if (kind === 'drag') {
        setWindowRect(clampWindowRect({
          ...startRect,
          x: startRect.x + dx,
          y: startRect.y + dy,
        }))
        return
      }
      const vw = window.innerWidth
      const vh = window.innerHeight
      let { x, y, width, height } = startRect
      if (kind.includes('e')) {
        width = Math.min(vw - x - WINDOW_MARGIN, Math.max(MIN_TAVERN_WIDTH, startRect.width + dx))
      }
      if (kind.includes('s')) {
        height = Math.min(vh - y - WINDOW_MARGIN, Math.max(MIN_TAVERN_HEIGHT, startRect.height + dy))
      }
      if (kind.includes('w')) {
        const right = startRect.x + startRect.width
        const nextX = Math.max(WINDOW_MARGIN, Math.min(right - MIN_TAVERN_WIDTH, startRect.x + dx))
        x = nextX
        width = right - nextX
      }
      if (kind.includes('n')) {
        const bottom = startRect.y + startRect.height
        const nextY = Math.max(WINDOW_MARGIN, Math.min(bottom - MIN_TAVERN_HEIGHT, startRect.y + dy))
        y = nextY
        height = bottom - nextY
      }
      setWindowRect({ x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) })
    }
    const handlePointerUp = () => {
      interactionRef.current = null
      setWindowInteraction(null)
    }
    window.addEventListener('pointermove', handlePointerMove)
    window.addEventListener('pointerup', handlePointerUp)
    window.addEventListener('pointercancel', handlePointerUp)
    return () => {
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('pointerup', handlePointerUp)
      window.removeEventListener('pointercancel', handlePointerUp)
    }
  }, [windowInteraction])

  const startWindowDrag = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) return
    if ((event.target as HTMLElement).closest('button, input, select, textarea, a, nav')) return
    event.preventDefault()
    interactionRef.current = {
      kind: 'drag',
      startClientX: event.clientX,
      startClientY: event.clientY,
      startRect: windowRect,
    }
    setWindowInteraction('drag')
  }, [windowRect])

  const startWindowResize = useCallback((direction: ResizeDirection) => (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    interactionRef.current = {
      kind: direction,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startRect: windowRect,
    }
    setWindowInteraction(direction)
  }, [windowRect])

  const processedEventIds = () => world.events.map((event) => event.id).slice(-500)

  useEffect(() => {
    if (world.entities.some((entity) => entity.id === selectedEntityId)) return
    setSelectedEntityId(world.entities[0]?.id ?? '')
  }, [selectedEntityId, world.entities])

  const filteredEntities = useMemo(() => {
    const query = characterQuery.trim().toLocaleLowerCase()
    return world.entities.filter((entity) => {
      if (factionFilter !== '' && entity.factionId !== factionFilter) return false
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
    <div className="tavern-window-layer" role="presentation">
      <section
        className={`tavern-modal tavern-floating-window${tab === 'story' ? ' is-authoring' : ''}${windowInteraction ? ' is-interacting' : ''}`}
        role="dialog"
        aria-modal="false"
        aria-labelledby="tavern-title"
        style={{
          left: `${windowRect.x}px`,
          top: `${windowRect.y}px`,
          width: `${windowRect.width}px`,
          height: `${windowRect.height}px`,
        }}
      >
        {RESIZE_HANDLES.map((direction) => (
          <div
            key={direction}
            className={`tavern-resize-handle tavern-resize-${direction}`}
            aria-hidden="true"
            onPointerDown={startWindowResize(direction)}
          />
        ))}
        <header
          className={`tavern-window-header${windowInteraction === 'drag' ? ' is-dragging' : ''}`}
          onPointerDown={startWindowDrag}
        >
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
              className="icon-button tavern-close-button"
              type="button"
              aria-label={t('common.close')}
              title={t('common.close')}
              onClick={onClose}
            >
              <X size={18} />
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
                  ['', zh ? '全部' : 'All'],
                  ...factionOptions.map(f => [f.id, f.name] as const),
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
                        {factionName(entity.factionId)} · {entity.health}/{entity.maxHealth}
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

          <div className={`tavern-content tavern-view-${tab}${tab === 'story' ? ' is-authoring' : ''}${tab === 'story' && ending ? ' has-story-ending' : ''}`}>
            {tab === 'story' && ending && <section className="world-story-outcome" role="status">
              <div className="world-story-outcome-summary">
                <strong>{outcomeCause?.title ?? (zh ? '本章完成' : 'Chapter complete')}</strong>
                {recoveredActor && <span>{zh ? `${recoveredActor.name}已复活` : `${recoveredActor.name} has been revived`}</span>}
              </div>
              {onRestartStory && <button type="button" onClick={onRestartStory}><RotateCcw size={12} />{zh ? '重新挑战' : 'Play again'}</button>}
            </section>}
            {tab === 'story' && (
              <WorldScenarioEditor
          history={history}
                playMode={playMode}
                passengerIds={world.voyage?.passengerIds}
                scenarios={world.scenarios}
                entities={world.entities}
                structures={structures}
                bricks={bricks}
                hiddenTargets={world.hiddenTargets}
                llmConfigured={llmConfigured}
                locale={locale}
                canContinueStory={livingCount > 0}
                onContinueStory={onContinueStory}
                onUpdateScenario={onUpdateScenario}
                elapsedSeconds={world.elapsedSeconds}
                onAddScenario={() => {
                  // New storylines are node graphs (G4); old stage storylines keep working.
                  const scenario = createWorldScenarioGraphFlow(
                    world.scenarios,
                    world.entities.map((entity) => entity.id),
                    world.events.map((event) => event.id),
                    locale,
                  )
                  onAddScenario(scenario)
                }}
                onToggleScenarioEnabled={(scenarioId) => {
                  const scenario = world.scenarios.find((item) => item.id === scenarioId)
                  if (!scenario) return
                  onUpdateScenario({
                    ...scenario,
                    enabled: scenario.enabled === false,
                    ...(scenario.enabled === false ? { processedEventIds: processedEventIds() } : {}),
                  })
                }}
                onRestartScenario={(scenarioId) => {
                  const scenario = world.scenarios.find((item) => item.id === scenarioId)
                  if (!scenario) return
                  onUpdateScenario(resetWorldScenarioFlow(
                    scenario,
                    world.events.map((event) => event.id),
                  ))
                }}
                onDuplicateScenario={(scenarioId) => {
                  const scenario = world.scenarios.find((item) => item.id === scenarioId)
                  if (!scenario) return
                  const copied = duplicateWorldScenarioFlow(
                    scenario,
                    world.scenarios,
                    world.events.map((event) => event.id),
                    locale,
                  )
                  onAddScenario(copied)
                }}
                onDeleteScenario={onDeleteScenario}
                onSetTargetVisibility={onSetTargetVisibility}
                onPlaytestStage={onPlaytestStage}
              />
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
                  {onUpdateCharacter && <button type="button" className={characterPane === 'advanced' ? 'active' : ''} onClick={() => setCharacterPane('advanced')}><Settings size={14}/>{zh ? '高级设置' : 'Advanced settings'}</button>}
                </div>

                {characterPane === 'advanced' && onUpdateCharacter ? selectedEntity && <section className="tavern-memory-panel"><h3>{selectedEntity.name}</h3><WorldCharacterAdvancedEditor key={selectedEntity.id} entity={selectedEntity} onUpdate={onUpdateCharacter}/></section> : characterPane === 'profile' ? (
                  <section className="tavern-memory-panel">
                    <h3>{selectedEntity ? selectedEntity.name : t('tavern.memories')}</h3>
                    {selectedEntity && (
                      <div className="tavern-character-summary">
                        <Activity size={14} />
                        <span>{factionName(selectedEntity.factionId)}</span>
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
                    <button
                      type="button"
                      onClick={() => onUpdateWorldSettings(getDefaultWorldSettings(world))}
                    >
                      <RotateCcw size={13} />
                      {zh ? '恢复默认' : 'Reset defaults'}
                    </button>
                  </div>
                </header>
                <WorldFactionManager world={world} onEdit={playMode ? undefined : onEditFactions} />
                <div className="tavern-settings-list">
                  <label className="tavern-setting-row">
                    <div>
                      <strong>{zh ? '进入游玩时自动弹出剧情对话框' : 'Auto-open story dialogue in play mode'}</strong>
                      <small>{zh
                        ? '开启后，切换到游玩模式时自动弹出剧情对话窗口；编辑模式下不会显示。'
                        : 'When on, entering play mode automatically opens the story dialogue dock. Hidden in edit mode.'}</small>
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
                  <div className="tavern-setting-control-group">
                    <label className="tavern-setting-row">
                      <div>
                        <strong>{zh ? '角色姓名牌' : 'Character nameplates'}</strong>
                        <small>{zh
                          ? '自动：超过 24 名角色时，只显示选中和指向的角色。全部：不受人数限制。远景仍淡出，隐藏姓名不影响血条。'
                          : 'Auto shows only selected or hovered names above 24 characters. All removes the crowd limit. Distant labels still fade, and health bars stay visible.'}</small>
                      </div>
                      <select
                        aria-label={zh ? '角色姓名牌' : 'Character nameplates'}
                        value={!worldSettings.showNameplates ? 'off' : worldSettings.showAllNameplates ? 'all' : 'auto'}
                        onChange={(event) => onUpdateWorldSettings({
                          showNameplates: event.target.value !== 'off',
                          showAllNameplates: event.target.value === 'all',
                        })}
                      >
                        <option value="auto">{zh ? '自动' : 'Auto'}</option>
                        <option value="all">{zh ? '全部' : 'All'}</option>
                        <option value="off">{zh ? '关闭' : 'Off'}</option>
                      </select>
                    </label>
                  </div>
                  <div className="tavern-setting-control-group">
                    <label className="tavern-setting-row">
                      <div>
                        <strong>{zh ? '玩家可控制角色约束' : 'Player controllable characters'}</strong>
                        <small>{zh
                          ? '限制游玩模式下可进入第三人称操控与 Tab 切换的角色范围，防止误控关键 NPC 打乱剧情。'
                          : 'Limit which characters can be controlled in play mode and Tab switching to prevent disrupting story NPCs.'}</small>
                      </div>
                      <select
                        aria-label={zh ? '玩家可控制角色约束' : 'Player controllable characters'}
                        value={worldSettings.playerControlScope}
                        onChange={(event) => {
                          const nextScope = event.target.value as WorldSettings['playerControlScope']
                          const nextIds = nextScope === 'whitelist' && worldSettings.controllableEntityIds.length === 0
                            ? world.entities.filter((entity) => entity.controller === 'player').map((entity) => entity.id)
                            : worldSettings.controllableEntityIds
                          onUpdateWorldSettings({ playerControlScope: nextScope, controllableEntityIds: nextIds })
                        }}
                      >
                        <option value="player-only">{zh ? '仅限当前玩家主角（推荐）' : 'Player leads only (recommended)'}</option>
                        <option value="whitelist">{zh ? '仅限指定角色白名单' : 'Selected characters only'}</option>
                        <option value="all">{zh ? '不限制（任意存活角色）' : 'Unrestricted (any living character)'}</option>
                      </select>
                    </label>
                    {worldSettings.playerControlScope === 'whitelist' && (
                      <div className="tavern-control-whitelist">
                        <div className="tavern-control-whitelist-bar">
                          <span>{zh
                            ? `已允许 ${worldSettings.controllableEntityIds.length} / ${world.entities.length} 名角色`
                            : `${worldSettings.controllableEntityIds.length} / ${world.entities.length} characters allowed`}</span>
                          <div>
                            <button
                              type="button"
                              onClick={() => onUpdateWorldSettings({
                                controllableEntityIds: world.entities.filter((entity) => entity.controller === 'player').map((entity) => entity.id),
                              })}
                            >
                              {zh ? '仅勾选主角' : 'Player leads'}
                            </button>
                            <button
                              type="button"
                              onClick={() => onUpdateWorldSettings({
                                controllableEntityIds: world.entities.map((entity) => entity.id),
                              })}
                            >
                              {zh ? '全选' : 'Select all'}
                            </button>
                            <button
                              type="button"
                              onClick={() => onUpdateWorldSettings({ controllableEntityIds: [] })}
                            >
                              {zh ? '清空' : 'Clear'}
                            </button>
                          </div>
                        </div>
                        <div className="tavern-control-whitelist-grid">
                          {world.entities.map((entity) => {
                            const checked = worldSettings.controllableEntityIds.includes(entity.id)
                            return (
                              <label key={entity.id} className={checked ? 'checked' : undefined}>
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(event) => {
                                    const nextIds = event.target.checked
                                      ? [...worldSettings.controllableEntityIds, entity.id]
                                      : worldSettings.controllableEntityIds.filter((id) => id !== entity.id)
                                    onUpdateWorldSettings({ controllableEntityIds: nextIds })
                                  }}
                                />
                                <span>{entity.name}</span>
                                {entity.controller === 'player' && <em>{zh ? '主角' : 'Lead'}</em>}
                              </label>
                            )
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </section>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}

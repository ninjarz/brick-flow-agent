import { Bot, CircleStop, Eye, Gamepad2, Send, Sparkles, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { worldCharacterSparkPresets } from '../data/worldCharacterSparkPresets'
import { localizeWorldEntityDefinition, worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { useI18n } from '../lib/i18n'
import { normalizeWorldCharacterSpark } from '../lib/worldCharacter'
import { changeWorldEntityController } from '../lib/worldEntity'
import type { WorldEntity, WorldEntityCommand, WorldTargetRef } from '../types/world'

export type WorldCommandTargetOption = WorldTargetRef & { label: string; health?: number; downed?: boolean }

type WorldEntityEditorPanelProps = {
  entity?: WorldEntity
  commandTargets: WorldCommandTargetOption[]
  mode?: 'edit' | 'play'
  canControlEntity?: boolean
  canIssueOrders?: boolean
  onUpdate: (entity: WorldEntity) => void
  onIssueCommand: (entityId: string, command: WorldEntityCommand) => boolean
  onEnterThirdPerson?: (entityId: string) => void
  onWatchFirstPerson?: (entityId: string) => void
  onDelete: (id: string) => void
  onClose: () => void
}

export const WorldEntityEditorPanel = ({ entity, commandTargets, mode = 'edit', canControlEntity = true, canIssueOrders, onUpdate, onIssueCommand, onEnterThirdPerson, onWatchFirstPerson, onDelete, onClose }: WorldEntityEditorPanelProps) => {
  const { t, locale } = useI18n()
  const [draftName, setDraftName] = useState(entity?.name ?? '')
  const [commandType, setCommandType] = useState<'wander' | 'move' | 'advance' | 'attack' | 'revive' | 'guard' | 'follow' | 'interact'>('move')
  const [targetKey, setTargetKey] = useState('')
  const [commandFeedback, setCommandFeedback] = useState<'sent' | 'failed'>()
  const [sparkImportText, setSparkImportText] = useState('')
  const [sparkIoStatus, setSparkIoStatus] = useState<'copied' | 'applied' | 'invalid'>()

  useEffect(() => setDraftName(entity?.name ?? ''), [entity?.id, entity?.name])
  useEffect(() => {
    setTargetKey('')
    setCommandFeedback(undefined)
    setSparkIoStatus(undefined)
  }, [entity?.id])
  if (!entity) return null
  const definition = worldEntityDefinitionById.get(entity.definitionId)
  const visibleCommand = entity.activeCommand ?? entity.commandQueue[0]
  const visibleOrder = visibleCommand?.type === 'move' && visibleCommand.engage ? 'advance' : visibleCommand?.type
  const exportSpark = () => {
    void navigator.clipboard?.writeText(JSON.stringify(entity.mind.spark, null, 2))
      .then(() => setSparkIoStatus('copied'))
      .catch(() => setSparkIoStatus('invalid'))
  }
  const applySparkImport = () => {
    if (!definition) {
      setSparkIoStatus('invalid')
      return
    }
    try {
      const spark = normalizeWorldCharacterSpark(JSON.parse(sparkImportText), definition)
      onUpdate({ ...entity, mind: { ...entity.mind, spark } })
      setSparkImportText('')
      setSparkIoStatus('applied')
    } catch {
      setSparkIoStatus('invalid')
    }
  }
  const commitName = () => {
    const nextName = draftName.trim() || entity.name
    setDraftName(nextName)
    if (nextName !== entity.name) onUpdate({ ...entity, name: nextName })
  }
  const availableTargets = commandTargets.filter((target) => (
    !(target.kind === 'entity' && target.id === entity.id) &&
    (commandType !== 'follow' || target.kind === 'entity') &&
    (commandType !== 'revive' || (target.kind === 'entity' && (target.health === 0 || target.downed === true))) &&
    (commandType === 'revive' || target.kind !== 'entity' || target.health !== 0)
  ))
  const selectedTarget = availableTargets.find((target) => `${target.kind}:${target.id}` === targetKey)
  const issueTargetCommand = () => {
    let command: WorldEntityCommand
    if (commandType === 'wander') {
      command = { type: 'wander' }
    } else if (selectedTarget) {
      const target = { kind: selectedTarget.kind, id: selectedTarget.id }
      command = commandType === 'advance'
        ? { type: 'move', target, engage: true }
        : { type: commandType, target } as WorldEntityCommand
    } else {
      return
    }
    setCommandFeedback(onIssueCommand(entity.id, command) ? 'sent' : 'failed')
  }
  const issueStopCommand = () => setCommandFeedback(onIssueCommand(entity.id, { type: 'stop' }) ? 'sent' : 'failed')

  const isPlay = mode === 'play'

  return (
    <section className={`brick-editor-window world-entity-editor${isPlay ? ' is-play-mode' : ''}`} aria-label={isPlay ? (locale === 'zh-CN' ? '角色互动' : 'Character') : t('worldEntity.editor')}>
      <div className="floating-window-title">
        <div className="section-title">
          <Bot size={18} />
          <h2>{isPlay ? (locale === 'zh-CN' ? '角色' : 'Character') : t('worldEntity.editor')}</h2>
        </div>
        <button className="icon-button" type="button" aria-label={t('common.close')} title={t('common.close')} onClick={onClose}>
          <X size={17} />
        </button>
      </div>
      <div className="selected-piece-card">
        <div>
          <span>{definition ? localizeWorldEntityDefinition(definition, locale).displayName : entity.definitionId}</span>
          <strong>{entity.name}</strong>
        </div>
        <p>{entity.description}</p>
        {!isPlay && <small>{t('worldEntity.id', { id: entity.id })}</small>}
      </div>
      {isPlay && onEnterThirdPerson && entity.health > 0 && (
        <div className="first-person-launch" role="group" aria-label={locale === 'zh-CN' ? '第一人称' : 'First person'}>
          <button
            type="button"
            className="third-person-launch-button"
            disabled={!canControlEntity}
            aria-label={t('worldEntity.enterThirdPerson')}
            title={canControlEntity ? t('worldEntity.enterThirdPerson') : (locale === 'zh-CN' ? '当前场景不允许操控此角色' : 'Control restricted by scene settings')}
            onClick={() => onEnterThirdPerson(entity.id)}
          >
            <Gamepad2 size={16} />
            {locale === 'zh-CN' ? '第一人称操控' : 'Control'}
          </button>
          {onWatchFirstPerson && (
            <button type="button" className="first-person-watch-button"
              title={locale === 'zh-CN' ? '跟随角色视野，拖动环顾，点击剧情选项' : 'Follow this character. Drag to look around and click story choices.'}
              onClick={() => onWatchFirstPerson(entity.id)}>
              <Eye size={16} />
              {locale === 'zh-CN' ? '第一人称观看' : 'Watch in 1st person'}
            </button>
          )}
        </div>
      )}
      {!isPlay && (
        <div className="field-grid">
          <label>
            {t('worldEntity.name')}
            <input
              value={draftName}
              onChange={(event) => setDraftName(event.target.value)}
              onBlur={commitName}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur()
              }}
            />
          </label>
          <label>
            {t('worldEntity.faction')}
            <select value={entity.factionId} onChange={(event) => onUpdate({ ...entity, factionId: event.target.value })}>
              <option value="neutral">{t('worldEntity.faction.neutral')}</option>
              <option value="blue">{t('worldEntity.faction.blue')}</option>
              <option value="red">{t('worldEntity.faction.red')}</option>
            </select>
          </label>
          <label>
            {t('worldEntity.controller')}
            <select
              value={entity.controller}
              onChange={(event) => onUpdate(changeWorldEntityController(entity, event.target.value as WorldEntity['controller']))}
            >
              <option value="rule">{t('worldEntity.controller.rule')}</option>
              <option value="player">{t('worldEntity.controller.player')}</option>
            </select>
          </label>
        </div>
      )}
      <div className="world-entity-stats">
        <span>{t('worldEntity.health', { current: entity.health, max: entity.maxHealth })}</span>
        {definition && (
          <span>{t('worldEntity.combatStats', {
            damage: definition.combat.damage,
            range: definition.combat.projectileKind === 'stone' && definition.combat.minimumRangeStuds
              ? `${definition.combat.minimumRangeStuds}–${definition.combat.attackRangeStuds}`
              : definition.combat.attackRangeStuds,
            cooldown: definition.combat.cooldownSeconds,
          })}</span>
        )}
        <span>{t(`worldEntity.controller.${entity.controller}`)}</span>
        <span>{t(`worldEntity.behavior.${entity.behaviorState}`)}</span>
        {visibleOrder && <span>{t('worldEntity.currentOrder', { order: t(`worldEntity.order.${visibleOrder}`) })}</span>}
      </div>
      {!isPlay && (
        <details className="world-character-spark" aria-label={t('worldEntity.spark')}>
          <summary className="section-title">
            <Sparkles size={15} />
            <h3>{t('worldEntity.spark')}</h3>
          </summary>
          <small>{t('worldEntity.sparkHint')}</small>
          <label>
            {t('worldEntity.sparkPreset')}
            <select
              value=""
              onChange={(event) => {
                const preset = worldCharacterSparkPresets.find((candidate) => candidate.id === event.target.value)
                if (!preset) return
                onUpdate({ ...entity, mind: { ...entity.mind, spark: { ...preset.spark[locale] } } })
              }}
            >
              <option value="">{t('worldEntity.sparkPresetPlaceholder')}</option>
              {worldCharacterSparkPresets.map((preset) => (
                <option key={preset.id} value={preset.id}>{preset.label[locale]}</option>
              ))}
            </select>
          </label>
          <div className="world-spark-io">
            <button type="button" onClick={exportSpark}>{t('worldEntity.sparkExport')}</button>
            <details>
              <summary>{t('worldEntity.sparkImport')}</summary>
              <textarea
                rows={3}
                value={sparkImportText}
                placeholder={t('worldEntity.sparkImportPlaceholder')}
                onChange={(event) => {
                  setSparkImportText(event.target.value)
                  setSparkIoStatus(undefined)
                }}
              />
              <button type="button" onClick={applySparkImport} disabled={!sparkImportText.trim()}>
                {t('worldEntity.sparkApply')}
              </button>
            </details>
            {sparkIoStatus && <small role="status">{t(`worldEntity.sparkIo.${sparkIoStatus}`)}</small>}
          </div>
          <label>
            {t('worldEntity.motive')}
            <input
              value={entity.mind.spark.motive}
              maxLength={180}
              onChange={(event) => onUpdate({
                ...entity,
                mind: { ...entity.mind, spark: { ...entity.mind.spark, motive: event.target.value } },
              })}
            />
          </label>
          <div className="world-character-spark-grid">
            <label>
              {t('worldEntity.temperament')}
              <textarea
                rows={2}
                value={entity.mind.spark.temperament}
                maxLength={180}
                onChange={(event) => onUpdate({
                  ...entity,
                  mind: { ...entity.mind, spark: { ...entity.mind.spark, temperament: event.target.value } },
                })}
              />
            </label>
            <label>
              {t('worldEntity.voice')}
              <textarea
                rows={2}
                value={entity.mind.spark.voice}
                maxLength={180}
                onChange={(event) => onUpdate({
                  ...entity,
                  mind: { ...entity.mind, spark: { ...entity.mind.spark, voice: event.target.value } },
                })}
              />
            </label>
          </div>
          <label className="world-character-initiative">
            <span>{t('worldEntity.initiative')} <strong>{Math.round(entity.mind.spark.initiative * 100)}%</strong></span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={entity.mind.spark.initiative}
              onChange={(event) => onUpdate({
                ...entity,
                mind: { ...entity.mind, spark: { ...entity.mind.spark, initiative: Number(event.target.value) } },
              })}
            />
          </label>
          {entity.mind.goals.length > 0 && (
            <div className="world-character-focus">
              <strong>{t('worldEntity.goals')}</strong>
              <ol>
                {entity.mind.goals.map((goal, index) => (
                  <li key={`${goal.commandType ?? goal.source}-${goal.target?.id ?? goal.summary}-${index}`}>
                    <span>{goal.summary}</span>
                    <small>{index === 0 ? t('worldEntity.goal.active') : t('worldEntity.goal.queued')}</small>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </details>
      )}
      {isPlay && (
        <section className="world-command-panel" aria-label={t('worldEntity.orders')}>
          <div className="section-title">
            <Send size={15} />
            <h3>{t('worldEntity.orders')}</h3>
          </div>
          {(canIssueOrders ?? entity.controller === 'player') ? (
            <>
              <div className="world-command-fields">
                <select
                  aria-label={t('worldEntity.orderType')}
                  value={commandType}
                  onChange={(event) => {
                    setCommandType(event.target.value as typeof commandType)
                    setTargetKey('')
                    setCommandFeedback(undefined)
                  }}
                >
                  {([
                    'wander', 'move', 'advance', 'attack',
                    ...(definition?.support ? ['revive' as const] : []),
                    'guard', 'follow', 'interact',
                  ] as const).map((type) => (
                    <option key={type} value={type}>{t(`worldEntity.order.${type}`)}</option>
                  ))}
                </select>
                <select aria-label={t('worldEntity.orderTarget')} value={targetKey} onChange={(event) => setTargetKey(event.target.value)} disabled={commandType === 'wander'}>
                  <option value="">{t('worldEntity.selectTarget')}</option>
                  {availableTargets.map((target) => (
                    <option key={`${target.kind}:${target.id}`} value={`${target.kind}:${target.id}`}>{target.label}</option>
                  ))}
                </select>
              </div>
              <div className="world-command-actions">
                <button type="button" onClick={issueTargetCommand} disabled={commandType !== 'wander' && !selectedTarget}>
                  <Send size={14} />{t('worldEntity.issueOrder')}
                </button>
                <button type="button" onClick={issueStopCommand}>
                  <CircleStop size={14} />{t('worldEntity.order.stop')}
                </button>
              </div>
              {commandFeedback && (
                <p className={commandFeedback === 'sent' ? 'success' : 'error'}>
                  {t(commandFeedback === 'sent' ? 'worldEntity.orderSent' : 'worldEntity.orderFailed')}
                </p>
              )}
            </>
          ) : <p className="muted">{t('worldEntity.playerControlHint')}</p>}
        </section>
      )}
      {!isPlay && (
        <button className="danger" type="button" onClick={() => onDelete(entity.id)}>
          <Trash2 size={16} />
          {t('worldEntity.delete')}
        </button>
      )}
    </section>
  )
}

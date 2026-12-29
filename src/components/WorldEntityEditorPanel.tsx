import { Bot, CircleStop, Eye, Gamepad2, Send, Sparkles, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { localizeWorldEntityDefinition, worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import type { Effect } from '../lib/battleEffects'
import { skillLoadout } from '../lib/firstPersonSkills'
import { getBuffMeta, getSkillMeta, getSkillTooltipLines } from '../lib/skillPresentation'
import { useI18n } from '../lib/i18n'
import { HoverTip } from './HoverTip'
import { useWorldFactionOptions } from './WorldFactionContext'
import type { WorldEntity, WorldEntityCommand, WorldTargetRef } from '../types/world'
import './skillWheel.css'

export type WorldCommandTargetOption = WorldTargetRef & { label: string; health?: number; downed?: boolean }

type WorldEntityEditorPanelProps = {
  entity?: WorldEntity
  elapsedSeconds?: number
  commandTargets: WorldCommandTargetOption[]
  mode?: 'edit' | 'play'
  canControlEntity?: boolean
  canIssueOrders?: boolean
  onUpdate: (entity: WorldEntity) => void
  onIssueCommand: (entityId: string, command: WorldEntityCommand) => boolean
  onEnterThirdPerson?: (entityId: string) => void
  onWatchFirstPerson?: (entityId: string) => void
  onOpenAdvanced?: (id: string) => void
  onDelete: (id: string) => void
  onClose: () => void
}

export const WorldEntityEditorPanel = ({ entity, elapsedSeconds = 0, commandTargets, mode = 'edit', canControlEntity = true, canIssueOrders, onUpdate, onIssueCommand, onEnterThirdPerson, onWatchFirstPerson, onOpenAdvanced, onDelete, onClose }: WorldEntityEditorPanelProps) => {
  const { t, locale } = useI18n()
  const factions = useWorldFactionOptions()
  const [draftName, setDraftName] = useState(entity?.name ?? '')
  const [commandType, setCommandType] = useState<'wander' | 'move' | 'advance' | 'attack' | 'revive' | 'guard' | 'follow' | 'interact'>('move')
  const [targetKey, setTargetKey] = useState('')
  const [commandFeedback, setCommandFeedback] = useState<'sent' | 'failed'>()


  useEffect(() => setDraftName(entity?.name ?? ''), [entity?.id, entity?.name])
  useEffect(() => {
    setTargetKey('')
    setCommandFeedback(undefined)
  }, [entity?.id])
  if (!entity) return null
  const definition = worldEntityDefinitionById.get(entity.definitionId)
  const visibleCommand = entity.activeCommand ?? entity.commandQueue[0]
  const visibleOrder = visibleCommand?.type === 'move' && visibleCommand.engage ? 'advance' : visibleCommand?.type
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
              {!factions.some(faction => faction.id === entity.factionId) && <option value={entity.factionId}>{entity.factionId}</option>}
              {factions.map(faction => <option key={faction.id} value={faction.id}>{faction.name}</option>)}
            </select>
          </label>
        </div>
      )}
      <div className="world-entity-stats">
        <span>{t('worldEntity.health', { current: entity.health, max: entity.maxHealth })}</span>
        {entity.combat.buffs?.ward && entity.combat.buffs.ward.power > 0 && (
          <span className="entity-buff-chip" data-tone="buff">
            {locale === 'zh-CN' ? `护盾 ${Math.ceil(entity.combat.buffs.ward.power)}` : `Shield ${Math.ceil(entity.combat.buffs.ward.power)}`}
          </span>
        )}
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
      {(() => {
        const zh = locale === 'zh-CN'
        const weaponLabel = t(`worldEntity.skill.${entity.definitionId}`)
        const skills = skillLoadout(entity.definitionId, entity.autonomy.decisionKey ?? entity.id).skills
        const activeBuffs = entity.combat.buffs
          ? (Object.entries(entity.combat.buffs) as Array<[Effect, NonNullable<NonNullable<WorldEntity['combat']['buffs']>[Effect]>]>)
              .filter(([, b]) => b && b.until > elapsedSeconds)
          : []
        return (
          <div className="entity-panel-skills-section" aria-label={zh ? '技能与状态' : 'Skills and status effects'}>
            <span className="entity-panel-row-label">{zh ? '技能（悬浮查看说明）' : 'Skills (hover for details)'}</span>
            <div className="entity-panel-chip-list">
              {skills.map((skillId) => {
                const meta = getSkillMeta(skillId, weaponLabel, zh)
                const tip = getSkillTooltipLines(skillId, definition, weaponLabel, zh)
                const Icon = meta.Icon
                const readyAt = entity.combat.autoSkillReadyAt?.[skillId] ?? 0
                const cd = Math.max(0, readyAt - elapsedSeconds)
                return (
                  <HoverTip key={skillId} title={tip.title} description={tip.description} meta={tip.stats || undefined}>
                    <span
                      className="entity-skill-chip"
                      data-cd={cd > 0.05 ? 'true' : undefined}
                      tabIndex={0}
                    >
                      <Icon size={14} style={{ color: meta.accent === '#e2e8f0' ? '#475569' : meta.accent }} />
                      {meta.label}
                      {cd > 0.05 && <span className="entity-skill-cd">{cd.toFixed(1)}s</span>}
                    </span>
                  </HoverTip>
                )
              })}
            </div>
            <span className="entity-panel-row-label">{zh ? '当前状态' : 'Active effects'}</span>
            <div className="entity-panel-chip-list">
              {activeBuffs.length > 0 ? activeBuffs.map(([effectId, buff]) => {
                const bMeta = getBuffMeta(effectId, zh)
                const remain = Math.max(0, Math.ceil(buff.until - elapsedSeconds))
                const detail = effectId === 'ward'
                  ? (zh ? `剩余护盾 ${Math.ceil(buff.power)} · ${remain}s` : `Shield ${Math.ceil(buff.power)} · ${remain}s`)
                  : (zh ? `剩余 ${remain}s` : `${remain}s left`)
                return (
                  <HoverTip key={effectId} title={`${bMeta.icon} ${bMeta.label}`} description={bMeta.description} meta={detail}>
                    <span
                      className="entity-buff-chip"
                      data-tone={bMeta.tone}
                      tabIndex={0}
                    >
                      <span>{bMeta.icon}</span>
                      {bMeta.label}
                      <span>{effectId === 'ward' ? `${Math.ceil(buff.power)} · ` : ''}{remain}s</span>
                    </span>
                  </HoverTip>
                )
              }) : (
                <span style={{ fontSize: 12, color: '#64748b' }}>{zh ? '无生效状态' : 'No active effects'}</span>
              )}
            </div>
          </div>
        )
      })()}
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
        <div className="world-character-edit-actions">
          {onOpenAdvanced && <button type="button" onClick={() => onOpenAdvanced(entity.id)}><Sparkles size={15} />{locale === 'zh-CN' ? '高级设置' : 'Advanced settings'}</button>}
        <button className="danger" type="button" onClick={() => onDelete(entity.id)}>
          <Trash2 size={16} />
          {t('worldEntity.delete')}
        </button>
        </div>
      )}
    </section>
  )
}

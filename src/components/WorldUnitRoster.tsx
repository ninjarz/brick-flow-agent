import { useMemo, useState, type ReactNode } from 'react'
import { useI18n } from '../lib/i18n'
import { useWorldFactionOptions } from './WorldFactionContext'
import { battleFactions, countBattleFactions } from '../lib/worldBattleResult'
import { RotateCcw, Settings } from 'lucide-react'
import type { WorldCombatTotals, WorldEntity, WorldParty } from '../types/world'

const metrics = ['damage', 'healing', 'defeats'] as const

export function WorldUnitRoster({ entities, parties, selectedId, onSelect, onOpenAdvanced, children, showBattleResult = true, resultLabel, onReplay }: {
  entities: readonly WorldEntity[]
  parties: readonly WorldParty[]
  selectedId?: string
  onOpenAdvanced?: (id: string) => void
  onSelect: (id: string) => void
  children: ReactNode
  showBattleResult?: boolean
  resultLabel?: string
  onReplay?: () => void
}) {
  const { t, locale } = useI18n()
  const factions = useWorldFactionOptions()
  const byFaction = new Map(factions.map(item => [item.id, item]))
  const [faction, setFaction] = useState<string>('')
  const knownFactionIds = [...new Set([...factions.map(item => item.id), ...entities.map(entity => entity.factionId)])]
  const currentFaction = knownFactionIds.includes(faction) ? faction : ''
  const [metric, setMetric] = useState<keyof WorldCombatTotals>('damage')
  const format = useMemo(() => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }), [locale])
  const names = useMemo(() => new Intl.Collator(locale, { numeric: true }), [locale])
  const partyNames = useMemo(() => new Map(parties.map(party => [party.id, party.name])), [parties])
  const battleCounts = useMemo(() => countBattleFactions(entities), [entities])
  const isBattle = battleCounts.blue.total > 0 && battleCounts.red.total > 0
  const downedFactions = isBattle ? battleFactions.filter(id => battleCounts[id].alive === 0) : []
  const battleStatus = downedFactions.length === 2 ? t('worldEntity.rosterBothDown')
    : downedFactions.length === 1 ? t('worldEntity.rosterTeamDown', { faction: t(`worldEntity.faction.${downedFactions[0]}`) }) : ''
  const ranked = useMemo(() => entities
    .filter(entity => currentFaction === '' || entity.factionId === currentFaction)
    .map(entity => ({ entity, value: entity.combat.totals?.[metric] ?? 0 }))
    .sort((a, b) => b.value - a.value || names.compare(a.entity.name, b.entity.name)),
  [entities, currentFaction, metric, names])
  const topScore = ranked[0]?.value ?? 0
  const alive = ranked.reduce((count, { entity }) => count + Number(entity.health > 0), 0)

  return (
    <div className="world-entity-roster-body">
      <div className="world-roster-toolbar">
        {isBattle && (
          <>
            <div className="world-roster-factions" role="group" aria-label={t('worldEntity.rosterTeams')}>
              {battleFactions.map(id => {
                const { alive, total } = battleCounts[id]
                const name = byFaction.get(id)?.name ?? id
                return (
                  <button type="button" key={id} className={`world-roster-faction faction-${id}`}
                    aria-label={`${name} · ${t('worldEntity.rosterAlive', { alive: format.format(alive), total: format.format(total) })}`}
                    aria-pressed={faction === id} onClick={() => setFaction(faction === id ? '' : id)}>
                    <span className="world-roster-faction-fill" style={{ width: `${alive / total * 100}%` }} aria-hidden="true" />
                    <span>{name}</span>
                    <strong>{format.format(alive)} / {format.format(total)}</strong>
                  </button>
                )
              })}
            </div>
            {showBattleResult && (resultLabel ? (
              <div className="world-roster-result">
                <strong role="status">{resultLabel}</strong>
                {onReplay && <button type="button" onClick={onReplay}><RotateCcw size={14} />{t('worldEntity.rosterReplay')}</button>}
              </div>
            ) : <div className="world-roster-battle-status" role="status">{battleStatus}</div>)}
          </>
        )}
        <div className="world-roster-filters">
          <select aria-label={t('worldEntity.faction')} value={currentFaction} onChange={event => setFaction(event.target.value)}>
            <option value="">{t('common.all')}</option>
            {knownFactionIds.map(id => (
              <option key={id} value={id}>{byFaction.get(id)?.name ?? id}</option>
            ))}
          </select>
          <select aria-label={t('worldEntity.rosterSort')} value={metric} onChange={event => setMetric(event.target.value as typeof metric)}>
            {metrics.map(id => <option key={id} value={id}>{t(`worldEntity.rosterMetric.${id}`)}</option>)}
          </select>
        </div>
        <small>{t('worldEntity.rosterAlive', { alive: format.format(alive), total: format.format(ranked.length) })}</small>
      </div>
      <details className="world-roster-options">
        <summary>{t('worldEntity.rosterOptions')}</summary>
        {children}
      </details>
      {ranked.length ? (
        <ul className="world-entity-roster-list" aria-label={t('worldEntity.roster')}>
          {ranked.map(({ entity, value }) => {
            const partyName = entity.partyId ? partyNames.get(entity.partyId) : undefined
            return (
              <li key={entity.id}>
                <button
                  type="button"
                  className={entity.id === selectedId ? 'active' : ''}
                  onClick={() => onSelect(entity.id)}
                >
                  <span className="world-roster-score-fill" style={{ width: topScore ? `${value / topScore * 100}%` : '0%' }} aria-hidden="true" />
                  <i className={`faction-${entity.factionId}`} style={{ backgroundColor: byFaction.get(entity.factionId)?.color }} title={byFaction.get(entity.factionId)?.name ?? entity.factionId} aria-hidden="true" />
                  <span className="world-roster-unit-info">
                    <strong title={entity.name}>{entity.name}</strong>
                    <small>{t('worldEntity.health', { current: format.format(entity.health), max: format.format(entity.maxHealth) })}
                      {' · '}{byFaction.get(entity.factionId)?.name ?? entity.factionId}{' · '}{t(`worldEntity.controller.${entity.controller}`)}{partyName ? ` · ${partyName}` : ''}
                    </small>
                  </span>
                  <strong className="world-roster-score" aria-label={`${t(`worldEntity.rosterMetric.${metric}`)} ${format.format(value)}`}>
                    {format.format(value)}
                  </strong>
                </button>
                {onOpenAdvanced && <button type="button" className="world-roster-character-settings" aria-label={locale === 'zh-CN' ? '高级设置' : 'Advanced settings'} title={locale === 'zh-CN' ? `${entity.name}：高级设置` : `Advanced settings: ${entity.name}`} onClick={() => onOpenAdvanced(entity.id)}><Settings size={15}/></button>}
              </li>
            )
          })}
        </ul>
      ) : <p className="world-roster-empty">{t('worldEntity.rosterEmpty')}</p>}
    </div>
  )
}

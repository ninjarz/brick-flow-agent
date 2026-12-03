import { useMemo, useState, type ReactNode } from 'react'
import { useI18n } from '../lib/i18n'
import type { WorldCombatTotals, WorldEntity, WorldParty } from '../types/world'

const factions = ['all', 'neutral', 'blue', 'red'] as const
const metrics = ['damage', 'healing', 'defeats'] as const

export function WorldUnitRoster({ entities, parties, selectedId, onSelect, children }: {
  entities: readonly WorldEntity[]
  parties: readonly WorldParty[]
  selectedId?: string
  onSelect: (id: string) => void
  children: ReactNode
}) {
  const { t, locale } = useI18n()
  const [faction, setFaction] = useState<typeof factions[number]>('all')
  const [metric, setMetric] = useState<keyof WorldCombatTotals>('damage')
  const format = useMemo(() => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }), [locale])
  const names = useMemo(() => new Intl.Collator(locale, { numeric: true }), [locale])
  const partyNames = useMemo(() => new Map(parties.map(party => [party.id, party.name])), [parties])
  const ranked = useMemo(() => entities
    .filter(entity => faction === 'all' || entity.factionId === faction)
    .map(entity => ({ entity, value: entity.combat.totals?.[metric] ?? 0 }))
    .sort((a, b) => b.value - a.value || names.compare(a.entity.name, b.entity.name)),
  [entities, faction, metric, names])
  const topScore = ranked[0]?.value ?? 0
  const alive = ranked.reduce((count, { entity }) => count + Number(entity.health > 0), 0)

  return (
    <div className="world-entity-roster-body">
      <div className="world-roster-toolbar">
        <div className="world-roster-filters">
          <select aria-label={t('worldEntity.faction')} value={faction} onChange={event => setFaction(event.target.value as typeof faction)}>
            {factions.map(id => (
              <option key={id} value={id}>{id === 'all' ? t('common.all') : t(`worldEntity.faction.${id}`)}</option>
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
                  <i className={`faction-${entity.factionId}`} aria-hidden="true" />
                  <span className="world-roster-unit-info">
                    <strong title={entity.name}>{entity.name}</strong>
                    <small>{t('worldEntity.health', { current: format.format(entity.health), max: format.format(entity.maxHealth) })}
                      {' · '}{t(`worldEntity.controller.${entity.controller}`)}{partyName ? ` · ${partyName}` : ''}
                    </small>
                  </span>
                  <strong className="world-roster-score" aria-label={`${t(`worldEntity.rosterMetric.${metric}`)} ${format.format(value)}`}>
                    {format.format(value)}
                  </strong>
                </button>
              </li>
            )
          })}
        </ul>
      ) : <p className="world-roster-empty">{t('worldEntity.rosterEmpty')}</p>}
    </div>
  )
}

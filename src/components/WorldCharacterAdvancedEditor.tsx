import { Flame } from 'lucide-react'
import { useState } from 'react'
import { worldCharacterSparkPresets } from '../data/worldCharacterSparkPresets'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { useI18n } from '../lib/i18n'
import { normalizeWorldCharacterSpark } from '../lib/worldCharacter'
import { changeWorldEntityController } from '../lib/worldEntity'
import type { WorldEntity } from '../types/world'
import './WorldCharacterAdvancedEditor.css'

export function WorldCharacterAdvancedEditor({entity, onUpdate}: {entity: WorldEntity; onUpdate: (entity: WorldEntity) => void}) {
  const { t, locale } = useI18n()
  const title = locale === 'zh-CN' ? '角色性格与自主行为' : 'Personality and autonomy'
  const definition = worldEntityDefinitionById.get(entity.definitionId)
  const [sparkImportText, setSparkImportText] = useState('')
  const [sparkIoStatus, setSparkIoStatus] = useState<'copied' | 'applied' | 'invalid'>()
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
  return (
    <div className="tavern-character-advanced-stack">
          <label className="tavern-character-control">
            {t('worldEntity.controller')}
            <select
              value={entity.controller}
              onChange={(event) => onUpdate(changeWorldEntityController(entity, event.target.value as WorldEntity['controller']))}
            >
              <option value="rule">{t('worldEntity.controller.rule')}</option>
              <option value="player">{t('worldEntity.controller.player')}</option>
            </select>
          </label>
      <section className="world-character-spark tavern-character-advanced" aria-label={title}>
          <header className="section-title">
            <Flame size={15} />
            <h4>{title}</h4>
          </header>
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
        </section>
    </div>
  )
}

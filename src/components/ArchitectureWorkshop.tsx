import { useEffect, useRef, useState, type ComponentProps } from 'react'
import type { EditorRenovationPreview } from '../lib/editorSceneRenovation'
import { useI18n } from '../lib/i18n'
import { summarizeBuildPlanIssues } from '../lib/planUtils'
import { ArchitecturePanel, LandmarkOutline } from './ArchitecturePanel'

export type RenovationControls = {
  scene: EditorRenovationPreview['report']['scene']
  preview: (signal: AbortSignal) => Promise<EditorRenovationPreview>
  onApplied: () => void
}

type WorkshopProps = ComponentProps<typeof ArchitecturePanel> & { renovation?: RenovationControls }

export const ArchitectureWorkshop = ({ disabled, onAdd, renovation }: WorkshopProps) => {
  const { t } = useI18n()
  const [isRenovating, setIsRenovating] = useState(false)
  return <>
    <div className="asset-category-tabs" role="group" aria-label={t('asset.kind.architecture')}>
      <button type="button" className={isRenovating ? '' : 'active'} aria-pressed={!isRenovating}
        onClick={() => setIsRenovating(false)}>{t('asset.renovation.new')}</button>
      <button type="button" className={isRenovating ? 'active' : ''} aria-pressed={isRenovating}
        onClick={() => setIsRenovating(true)}>{t('asset.renovation.tab')}</button>
    </div>
    {/* Preserve a partially typed recipe, but never retain an old approval. */}
    <div hidden={isRenovating}><ArchitecturePanel disabled={disabled} onAdd={onAdd} /></div>
    {isRenovating && (disabled || !renovation
      ? <p role="status">{t(disabled ? 'asset.renovation.busy' : 'asset.renovation.unsupported')}</p>
      : <RenovationPanel key={renovation.scene} {...renovation} />)}
  </>
}

const failureKey = (error: unknown) => {
  const code = error instanceof Error && 'code' in error ? error.code : undefined
  switch (code) {
    case 'unsupported': case 'stale': case 'story': case 'conflict': case 'geometry': return code
    default: return 'invalid'
  }
}

const RenovationPanel = ({ scene, preview, onApplied }: RenovationControls) => {
  const { t } = useI18n()
  const active = useRef<AbortController>()
  const [comparing, setComparing] = useState(false)
  const [candidate, setCandidate] = useState<EditorRenovationPreview>()
  const [failure, setFailure] = useState<ReturnType<typeof failureKey>>()
  useEffect(() => () => active.current?.abort(), [])
  const cancel = () => {
    active.current?.abort()
    active.current = undefined
    setComparing(false)
    setCandidate(undefined)
  }
  const compare = async () => {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    setFailure(undefined)
    setComparing(true)
    try {
      const checked = await preview(controller.signal)
      if (!controller.signal.aborted) setCandidate(checked)
    } catch (error) {
      if (controller.signal.aborted) return
      active.current = undefined
      setFailure(failureKey(error))
    } finally {
      if (!controller.signal.aborted) setComparing(false)
    }
  }
  const apply = () => {
    if (!candidate || !active.current) return
    try { candidate.apply() } catch (error) {
      cancel()
      setFailure(failureKey(error))
      return
    }
    onApplied()
  }

  return (
    <section className="scene-renovation" aria-label={t('asset.renovation.tab')}>
      <h3>{t(`asset.renovation.${scene}`)}</h3>
      <p>{t('asset.renovation.scope')}</p>
      {comparing && <p role="status">{t('asset.renovation.checking')}</p>}
      {failure && <p role="alert">{t(`asset.renovation.${failure}`)}</p>}
      {candidate && <RenovationComparison preview={candidate} />}
      <div className="prompt-actions">
        {(candidate || comparing) && <button className="secondary" type="button" onClick={cancel}>
          {t('asset.renovation.cancel')}
        </button>}
        {!comparing && <button className="primary compact-primary" type="button" onClick={candidate ? apply : compare}>
          {t(candidate ? 'asset.renovation.apply' : 'asset.renovation.compare')}
        </button>}
      </div>
    </section>
  )
}

export const RenovationComparison = ({ preview }: { preview: EditorRenovationPreview }) => {
  const { locale, t } = useI18n()
  const { report } = preview
  return <>
    <div className="renovation-comparison">
      {(['before', 'after'] as const).map(side => {
        const version = report[side]
        const label = t(`asset.renovation.${side}`) + ' · ' + t(`asset.renovation.${version.variant}`)
        return <figure className="architecture-figure" key={side}>
          <strong>{label}</strong>
          <LandmarkOutline plan={preview[side]} target={report.target} label={label} />
          <figcaption>
            <b>{t('asset.renovation.counts', { main: version.brickCount, exterior: version.exteriorBrickCount })}</b>
            <span>{locale === 'zh-CN' ? version.routeTitle : t(`asset.renovation.${version.routeId}`)}</span>
          </figcaption>
        </figure>
      })}
    </div>
    <div className="renovation-summary">
      <strong>{t('asset.renovation.diff', { added: report.added, removed: report.removed, moved: report.moved })}</strong>
      <p>{t('asset.renovation.verified', { routes: report.routeCount, anchors: report.anchorCount })}</p>
      {report.edition === 'classic' && <p>{t('asset.renovation.legacy')}</p>}
      {preview.warnings.length > 0 && <p>{t('asset.renovation.sceneNote', {
        summary: summarizeBuildPlanIssues(preview.warnings, locale),
      })}</p>}
    </div>
  </>
}

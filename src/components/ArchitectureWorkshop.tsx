import { useEffect, useRef, useState, type ComponentProps } from 'react'
import type { EditorRenovationPreview, RenovationScene } from '../lib/editorSceneRenovation'
import { useI18n } from '../lib/i18n'
import { summarizeBuildPlanIssues } from '../lib/planUtils'
import type { SceneRenovationReport } from '../lib/sceneRenovation'
import { ArchitecturePanel, LandmarkOutline } from './ArchitecturePanel'

export type RenovationControls = {
  scene?: RenovationScene
  version: string
  busy: boolean
  canCreate: boolean
  onCreate: (scene: RenovationScene, signal: AbortSignal) => Promise<boolean>
  onReturn?: () => void
  preview: (signal: AbortSignal) => Promise<EditorRenovationPreview>
  canApply: () => Promise<boolean>
  onApplied: (report: SceneRenovationReport) => void
}

type WorkshopProps = ComponentProps<typeof ArchitecturePanel> & {
  renovation?: RenovationControls
  onImportPlan: (file?: File) => void
}

export const ArchitectureWorkshop = ({ disabled, onAdd, renovation, onImportPlan }: WorkshopProps) => {
  const { t } = useI18n()
  const [isRenovating, setIsRenovating] = useState(false)
  if (!renovation) return <ArchitecturePanel disabled={disabled} onAdd={onAdd} />
  return <>
    <div className="asset-category-tabs" role="group" aria-label={t('asset.kind.architecture')}>
      <button type="button" className={isRenovating ? '' : 'active'} aria-pressed={!isRenovating}
        onClick={() => setIsRenovating(false)}>{t('asset.renovation.new')}</button>
      <button type="button" className={isRenovating ? 'active' : ''} aria-pressed={isRenovating}
        onClick={() => setIsRenovating(true)}>{t('asset.renovation.tab')}</button>
    </div>
    {/* Preserve a partially typed recipe, but never retain an old approval. */}
    <div hidden={isRenovating}><ArchitecturePanel disabled={disabled} onAdd={onAdd} /></div>
    {isRenovating && (disabled
      ? <p role="status">{t('asset.renovation.busy')}</p>
      : <>
        {renovation.scene
          ? <RenovationPanel key={renovation.version} {...renovation} />
          : <RenovationExamples controls={renovation} onImportPlan={onImportPlan} />}
        {renovation.onReturn && <button type="button" disabled={renovation.busy}
          className="secondary renovation-return" onClick={renovation.onReturn}>{t('asset.renovation.return')}</button>}
      </>)}
  </>
}

const failureKey = (error: unknown) => {
  const code = error instanceof Error && 'code' in error ? error.code : undefined
  switch (code) {
    case 'unsupported': case 'stale': case 'story': case 'conflict': case 'geometry': return code
    default: return 'invalid'
  }
}

const RenovationExamples = ({ controls, onImportPlan }: {
  controls: RenovationControls
  onImportPlan: WorkshopProps['onImportPlan']
}) => {
  const { t } = useI18n()
  const active = useRef<AbortController>()
  const input = useRef<HTMLInputElement>(null)
  const [preparing, setPreparing] = useState<RenovationScene>()
  const [failure, setFailure] = useState<ReturnType<typeof failureKey> | 'save'>()
  useEffect(() => () => active.current?.abort(), [])
  const start = async (scene: RenovationScene) => {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    setPreparing(scene)
    setFailure(undefined)
    try {
      if (!await controls.onCreate(scene, controller.signal) && !controller.signal.aborted) setFailure('save')
    } catch (error) {
      if (!controller.signal.aborted) setFailure(failureKey(error))
    } finally {
      if (active.current === controller) {
        active.current = undefined
        if (!controller.signal.aborted) setPreparing(undefined)
      }
    }
  }
  return <section className="scene-renovation" aria-label={t('asset.renovation.tab')}>
    <h3>{t('asset.renovation.examples')}</h3>
    <p>{t('asset.renovation.safe')}</p>
    <div className="renovation-examples">
      {(['odyssey', 'journey-west'] as const).map(scene =>
        <button key={scene} type="button" disabled={!controls.canCreate || controls.busy || Boolean(preparing)}
          onClick={() => void start(scene)}>
          <strong>{t(`asset.renovation.try.${scene}`)}</strong>
          <span aria-hidden="true">{t(`asset.renovation.route.${scene}`)}</span>
        </button>)}
    </div>
    {preparing && <div className="renovation-progress">
      <span role="status">{t('asset.renovation.preparing')}</span>
      <button type="button" className="secondary" onClick={() => {
        active.current?.abort()
        setPreparing(undefined)
      }}>{t('asset.renovation.stop')}</button>
    </div>}
    {(failure || !controls.canCreate) && <p role="alert">{t(`asset.renovation.${failure ?? 'save'}`)}</p>}
    <div className="renovation-import">
      <button type="button" className="secondary" disabled={Boolean(preparing) || controls.busy}
        onClick={() => input.current?.click()}>{t('asset.renovation.import')}</button>
      <input hidden type="file" ref={input} accept="application/json,.json" aria-label={t('asset.renovation.import')}
        onChange={event => { onImportPlan(event.target.files?.[0]); event.target.value = '' }} />
      <span>{t('asset.renovation.fileHint')}</span>
    </div>
  </section>
}

const RenovationPanel = ({ scene, preview, canApply, onApplied, busy }: RenovationControls) => {
  const { t } = useI18n()
  const active = useRef<AbortController>()
  const [comparing, setComparing] = useState(false)
  const [applying, setApplying] = useState(false)
  const [detail, setDetail] = useState<string>()
  const [candidate, setCandidate] = useState<EditorRenovationPreview>()
  const [failure, setFailure] = useState<ReturnType<typeof failureKey>>()
  useEffect(() => () => active.current?.abort(), [])
  const cancel = () => {
    active.current?.abort()
    active.current = undefined
    setComparing(false)
    setApplying(false)
    setCandidate(undefined)
  }
  const compare = async () => {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    setFailure(undefined)
    setDetail(undefined)
    setComparing(true)
    try {
      const checked = await preview(controller.signal)
      if (!controller.signal.aborted) setCandidate(checked)
    } catch (error) {
      if (controller.signal.aborted) return
      active.current = undefined
      if (error instanceof Error && 'detail' in error && typeof error.detail === 'string') setDetail(error.detail)
      setFailure(failureKey(error))
    } finally {
      if (!controller.signal.aborted) setComparing(false)
    }
  }
  const apply = async () => {
    const controller = active.current
    if (!candidate || !controller || applying) return
    setApplying(true)
    try {
      const verified = await canApply()
      if (controller.signal.aborted) return
      if (!verified) {
        cancel()
        setFailure('stale')
        return
      }
      candidate.apply()
    } catch (error) {
      if (controller.signal.aborted) return
      cancel()
      setFailure(failureKey(error))
      return
    }
    onApplied(candidate.report)
  }
  const action = candidate ? 'apply' : failure === 'stale' ? 'again' : failure ? 'retry' : 'compare'
  return (
    <section className="scene-renovation" aria-label={t('asset.renovation.tab')}>
      <h3>{t(`asset.renovation.${scene}`)}</h3>
      <p>{t('asset.renovation.scope')}</p>
      {comparing && <p role="status">{t('asset.renovation.checking')}</p>}
      {failure && <p role="alert">{t(`asset.renovation.${failure}`)}</p>}
      {(failure === 'story' || failure === 'conflict') && <details>
        <summary>{t('asset.renovation.details')}</summary>
        <p>{t(`asset.renovation.detail.${detail ?? failure}`)}</p>
      </details>}
      {candidate && <RenovationComparison preview={candidate} />}
      <div className="prompt-actions">
        {(candidate || comparing) && <button className="secondary" type="button" onClick={cancel}>
          {t('asset.renovation.cancel')}
        </button>}
        {!comparing && <button className="primary compact-primary" type="button" disabled={applying || busy}
          onClick={candidate ? apply : compare}>
          {t(`asset.renovation.${action}`)}
        </button>}
      </div>
    </section>
  )
}

export const RenovationComparison = ({ preview }: { preview: EditorRenovationPreview }) => {
  const { locale, t } = useI18n()
  const { report } = preview
  const [view, setView] = useState<'both' | 'before' | 'after'>('both')
  return <>
    <div className="renovation-views" role="group" aria-label={t('asset.renovation.view')}>
      {(['both', 'before', 'after'] as const).map(side =>
        <button key={side} type="button" aria-pressed={view === side}
          onClick={() => setView(side)}>{t(`asset.renovation.view.${side}`)}</button>)}
    </div>
    <div className={`renovation-comparison${view === 'both' ? '' : ' is-single'}`}>
      {(['before', 'after'] as const).map(side => {
        if (view !== 'both' && view !== side) return null
        const version = report[side]
        const label = t(`asset.renovation.${side}`) + ' · ' + t(`asset.renovation.${version.variant}`)
        return <figure className={`architecture-figure ${side}`} key={side}>
          <strong>{label}</strong>
          <LandmarkOutline plan={preview[side]} target={report.target} label={label}
            comparison={side === 'before' ? preview.after : preview.before} />
          <figcaption>
            <b>{t('asset.renovation.counts', { main: version.brickCount, exterior: version.exteriorBrickCount })}</b>
            <span>{locale === 'zh-CN' ? version.routeTitle : t(`asset.renovation.${version.routeId}`)}</span>
            <span>{t('asset.renovation.distance', { length: version.lengthStuds })} · {version.checkpoints
              .map(point => locale === 'zh-CN' ? point.nameZh ?? point.id : point.nameEn ?? point.nameZh ?? point.id)
              .join(' → ')}</span>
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

import { Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { brickById, colorHex } from '../data/basicBricks'
import { useI18n } from '../lib/i18n'
import { getBrickFootprintWorldBounds } from '../lib/ldrawBounds'
import {
  compileArchitecture, parseSemanticSpec, semanticCatalog, semanticPalettes, semanticScales,
} from '../lib/semanticArchitecture'
import type { BuildPlan } from '../types/bricks'

type Props = {
  disabled: boolean
  onAdd: (plan: BuildPlan) => void
}

const defaultJson = JSON.stringify(parseSemanticSpec({ intent: 'pavilion' }))

// The recipes use grid-aligned parts. Draw the oriented footprints, rather than
// loading a second WebGL context or LDraw meshes for an unconfirmed edit.
const projectBuilding = (plan: BuildPlan, comparison?: BuildPlan['bricks']) => {
  const roof = new Set(plan.structures?.flatMap(structure => structure.roofBrickIds ?? []))
  const bounds = (brick: BuildPlan['bricks'][number]) => {
    const definition = brickById.get(brick.brickId)
    if (!definition) throw new Error('Missing architecture part')
    return { ...getBrickFootprintWorldBounds(definition, brick.pose), brick }
  }
  const blocks = plan.bricks.map(bounds).sort((a, b) => a.minY - b.minY || a.minZ - b.minZ || a.minX - b.minX)

  const width = Math.max(...blocks.map(b => b.maxX)) - Math.min(...blocks.map(b => b.minX))
  const depth = Math.max(...blocks.map(b => b.maxZ)) - Math.min(...blocks.map(b => b.minZ))
  const height = Math.max(...blocks.map(b => b.maxY)) - Math.min(...blocks.map(b => b.minY))
  const dimensions = [width, depth, height].map(n => Number(n.toFixed(1))).join(' × ')
  const screenX = (x: number, z: number) => x - z * 0.6
  const screenY = (x: number, y: number, z: number) => x * 0.2 + z * 0.36 - y
  const point = (x: number, y: number, z: number) => `${screenX(x, z).toFixed(2)},${screenY(x, y, z).toFixed(2)}`
  // Use one world-space frame for both versions, including single-view
  // switches. Only the selected landmark is drawn; there is no scene mutation.
  const frame = comparison ? [...blocks, ...comparison.map(bounds)] : blocks
  const left = Math.min(...frame.map(b => screenX(b.minX, b.maxZ)))
  const right = Math.max(...frame.map(b => screenX(b.maxX, b.minZ)))
  const top = Math.min(...frame.map(b => screenY(b.minX, b.maxY, b.minZ)))
  const bottom = Math.max(...frame.map(b => screenY(b.maxX, b.minY, b.maxZ)))
  const viewBox = [left - 1, top - 1, right - left + 2, bottom - top + 2].join(' ')

  const shapes = blocks.map(({ minX, maxX, minY, maxY, minZ, maxZ, brick }) => {
    const a = point(minX, maxY, minZ), b = point(maxX, maxY, minZ)
    const c = point(maxX, maxY, maxZ), d = point(minX, maxY, maxZ)
    const e = point(maxX, minY, minZ), f = point(maxX, minY, maxZ), g = point(minX, minY, maxZ)
    return <g key={brick.id} fill={colorHex[brick.color]}>
      <path d={`M${a}L${b} ${e} ${f} ${g} ${d}Z`} />
      <path d={`M${a}L${b} ${c} ${d}Z`} fill="white" fillOpacity=".18" />
      <path d={`M${b}L${e} ${f} ${c}Z`} fill="#0f172a" fillOpacity=".25" />
    </g>
  })
  return { dimensions, viewBox, shapes, cutaway: roof.size ? shapes.filter((_, i) => !roof.has(blocks[i].brick.id)) : undefined }
}

export const LandmarkOutline = ({ plan, target, label, comparison }: {
  plan: BuildPlan; target: string; label: string; comparison?: BuildPlan
}) => {
  const projection = useMemo(() => {
    const structure = plan.structures?.find(item => item.id === target)
    if (!structure?.brickIds.length) return
    const ids = new Set(structure.brickIds)
    const other = new Set(comparison?.structures?.find(item => item.id === target)?.brickIds)
    return projectBuilding({ ...plan, structures: [structure], bricks: plan.bricks.filter(brick => ids.has(brick.id)) },
      comparison?.bricks.filter(brick => other.has(brick.id)))
  }, [plan, target, comparison])
  return projection && (
    <svg role="img" aria-label={label} viewBox={projection.viewBox}
      stroke="#0f172a" strokeOpacity=".3" strokeWidth=".045" strokeLinejoin="round">
      {projection.shapes}
    </svg>
  )
}

export const ArchitecturePanel = ({ disabled, onAdd }: Props) => {
  const { locale, t } = useI18n()
  const [json, setJson] = useState(defaultJson)
  const [hideRoof, setHideRoof] = useState(false)
  const spec = useMemo(() => {
    try { return parseSemanticSpec(JSON.parse(json)) } catch { return undefined }
  }, [json])
  const preview = useMemo(() => {
    if (!spec) return
    try {
      const plan = compileArchitecture(spec)
      return { plan, ...projectBuilding(plan) }
    } catch { return undefined }
  }, [spec])
  const entry = semanticCatalog.find(item => item.id === spec?.intent)
  const select = (field: 'intent' | 'scale' | 'palette') => (
    <label className="plan-title-field">
      <span>{t(`asset.architecture.${field}`)}</span>
      <select
        value={spec?.[field] ?? ''}
        disabled={!spec && field !== 'intent'}
        onChange={event => setJson(JSON.stringify({ ...spec, [field]: event.target.value }))}
      >
        {!spec && <option disabled value="">—</option>}
        {field === 'intent' ? semanticCatalog.map(item =>
          <option key={item.id} value={item.id}>{locale === 'zh-CN' ? item.name : item.nameEn}</option>,
        ) : (field === 'scale' ? semanticScales : semanticPalettes).map(value =>
          <option key={value} value={value}>{t(`asset.architecture.${field}.${value}`)}</option>,
        )}
      </select>
    </label>
  )

  return (
    <section className="architecture-panel">
      <figure className="architecture-figure">
        {preview ? <>
          <svg role="img" aria-label={t('asset.architecture.preview')} viewBox={preview.viewBox}
            stroke="#0f172a" strokeOpacity=".3" strokeWidth=".045" strokeLinejoin="round">
            {hideRoof && preview.cutaway ? preview.cutaway : preview.shapes}
          </svg>
          <figcaption aria-live="polite">
            <span>{t('asset.architecture.dimensions')} <strong>{preview.dimensions}</strong></span>
            <span>{t('common.parts', { count: preview.plan.bricks.length })} · {t('common.steps', { count: preview.plan.steps.length })}</span>
          </figcaption>
          {preview.cutaway && <label>
            <input type="checkbox" checked={hideRoof} onChange={event => setHideRoof(event.target.checked)} />
            {t('asset.architecture.cutaway')}
          </label>}
        </> : <div role="alert">
          <p>{t(spec ? 'asset.architecture.failed' : 'asset.architecture.invalid')}</p>
          <button type="button" className="secondary" onClick={() => setJson(defaultJson)}>{t('asset.architecture.reset')}</button>
        </div>}
      </figure>
      <div className="architecture-controls">
        {select('intent')}
        {entry && <p>{locale === 'zh-CN' ? entry.description : entry.descriptionEn}</p>}
        <div className="architecture-options">
          {select('scale')}
          {select('palette')}
        </div>
        <details>
          <summary>{t('asset.architecture.spec')}</summary>
          <p>{t('asset.architecture.hint')}</p>
          <textarea spellCheck={false} maxLength={512} aria-label={t('asset.architecture.json')} aria-invalid={!spec}
            value={json} onChange={event => setJson(event.target.value)} onFocus={event => event.target.select()} />
        </details>
        <button className="primary" type="button" disabled={disabled || !preview} onClick={() => preview && onAdd(preview.plan)}>
          <Plus size={16} />{t('asset.architecture.add')}
        </button>
        <p>{t('asset.architecture.note')}</p>
      </div>
    </section>
  )
}

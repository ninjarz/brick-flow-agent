import { getBrickSelectionReference } from '../lib/brickEditorCoordinates'
import {
  applyBrickEulerAngles,
  applyBrickRotationMatrix,
  getBrickEulerAngles,
  getBrickRotationMatrix,
  isReflectedRotationMatrix,
  normalizeAngleDegrees,
  rotationMatrixFromEulerAngles,
  type BrickEulerAngles,
} from '../lib/brickOrientation'
import { Boxes, Copy, Flame, Moon, RotateCw, Trash2, Unlink2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { brickById, colorHex } from '../data/basicBricks'
import { WORLD_EDIT_STEP_STUDS } from '../lib/brickUnits'
import { useI18n } from '../lib/i18n'
import { isAutoNightLight } from '../lib/sceneNightLights'
import type { BrickColor, BrickEmissiveLight, BrickLightTone, BrickStructure, BuildPlan, PlacedBrick } from '../types/bricks'
import { getVoxelInteractionKind, toggleVoxelBlockInteraction } from '../lib/voxelBlockState'

const AngleField = ({
  label,
  value,
  onChange,
}: {
  label: string
  value: number
  onChange: (degrees: number) => void
}) => {
  const [draft, setDraft] = useState(String(value))
  const [focused, setFocused] = useState(false)

  useEffect(() => {
    if (!focused) setDraft(String(value))
  }, [value, focused])

  const parsedDraft = draft.trim() === '' || draft === '-' || draft.endsWith('.') ? NaN : Number(draft)
  const isRejectedDraft = focused && Number.isFinite(parsedDraft) && Math.abs(normalizeAngleDegrees(parsedDraft) - value) > 1e-4

  const commit = (raw: string) => {
    const parsed = Number(raw)
    if (!Number.isFinite(parsed)) {
      setDraft(String(value))
      return
    }
    const normalized = normalizeAngleDegrees(parsed)
    if (Math.abs(normalized - value) > 1e-6) onChange(normalized)
    setDraft(String(value))
  }

  return (
    <div className="angle-field">
      <span className="angle-field-label">{label}</span>
      <div className="angle-input-row">
        <input
          type="number"
          step={1}
          aria-label={label}
          className={isRejectedDraft ? 'angle-input-blocked' : undefined}
          value={draft}
          onFocus={() => setFocused(true)}
          onChange={(event) => {
            const raw = event.target.value
            setDraft(raw)
            if (raw.trim() === '' || raw === '-' || raw.endsWith('.')) return
            const parsed = Number(raw)
            if (Number.isFinite(parsed)) onChange(normalizeAngleDegrees(parsed))
          }}
          onBlur={() => {
            setFocused(false)
            commit(draft)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
          }}
        />
        <span className="angle-unit" aria-hidden="true">°</span>
        <button
          type="button"
          className="angle-step-button"
          title="+90°"
          aria-label={`${label} +90°`}
          onClick={() => onChange(normalizeAngleDegrees(value + 90))}
        >
          +90°
        </button>
      </div>
    </div>
  )
}

type BrickEditorPanelProps = {
  plan: BuildPlan
  selectedBrick?: PlacedBrick
  selectedBrickIds?: string[]
  selectedCount?: number
  selectedStructure?: BrickStructure
  onUpdateBrick: (brick: PlacedBrick) => void
  onBatchUpdateLights?: (targetIds: string[], light: BrickEmissiveLight | undefined) => void
  onDuplicate: () => void
  onDelete: () => void
  onSolidify: () => void
  onUpdateStructure: (structure: BrickStructure) => void
  onDissolveStructure: () => void
  onClose: () => void
}

const StructureEditor = ({ structure, onUpdate, onDissolve }: {
  structure: BrickStructure
  onUpdate: (structure: BrickStructure) => void
  onDissolve: () => void
}) => {
  const { t } = useI18n()
  const [name, setName] = useState(structure.name)
  const [description, setDescription] = useState(structure.description)
  useEffect(() => {
    setName(structure.name)
    setDescription(structure.description)
  }, [structure.description, structure.id, structure.name])
  const commit = () => onUpdate({
    ...structure,
    name: name.trim() || structure.name,
    description: description.trim(),
  })

  return (
    <section className="solidified-structure-card">
      <header>
        <div>
          <strong>{t('structure.solidified')}</strong>
          <small>{t('structure.id', { id: structure.id })}</small>
        </div>
        <button type="button" onClick={onDissolve}>
          <Unlink2 size={14} />
          {t('structure.dissolve')}
        </button>
      </header>
      <label>
        {t('structure.name')}
        <input value={name} onChange={(event) => setName(event.target.value)} onBlur={commit} />
      </label>
      <label>
        {t('structure.description')}
        <textarea value={description} onChange={(event) => setDescription(event.target.value)} onBlur={commit} placeholder={t('structure.descriptionPlaceholder')} />
      </label>
    </section>
  )
}

const colors = Object.keys(colorHex) as BrickColor[]

export const BrickEditorPanel = ({
  plan,
  selectedBrick,
  selectedCount = 0,
  selectedBrickIds,
  selectedStructure,
  onUpdateBrick,
  onBatchUpdateLights,
  onDuplicate,
  onDelete,
  onSolidify,
  onUpdateStructure,
  onDissolveStructure,
  onClose,
}: BrickEditorPanelProps) => {
  const { t } = useI18n()
  if (!selectedBrick) return null

  const selectedDefinition = brickById.get(selectedBrick.brickId)
  const selectedColors = selectedDefinition?.colors ?? colors
  const selectedStep = plan.steps.find((step) => step.brickIds.includes(selectedBrick.id))
  const voxelInteractionKind = getVoxelInteractionKind(selectedBrick)

  const ids = new Set(selectedBrickIds?.length ? selectedBrickIds : selectedStructure?.brickIds ?? [selectedBrick.id])
  const reference = getBrickSelectionReference(plan.bricks.filter(brick => ids.has(brick.id)), selectedStructure)!
  const referenceBrick = reference.brick
  const assemblyPosition = reference.position
  const referenceAngles = getBrickEulerAngles(referenceBrick.pose)

  const setPose = (axis: 'xStud' | 'yStud' | 'zStud', value: number) => {
    if (!Number.isFinite(value)) return
    const component = axis === 'xStud' ? 'x' : axis === 'yStud' ? 'y' : 'z'
    const nextValue = selectedBrick.pose[axis] + value - assemblyPosition[component]
    const next: PlacedBrick = {
      ...selectedBrick,
      pose: {
        ...selectedBrick.pose,
        [axis]: nextValue,
      },
    }
    onUpdateBrick(next)
  }

  const setAngle = (axis: keyof BrickEulerAngles, degrees: number) => {
    if (!Number.isFinite(degrees)) return
    const targetAngles: BrickEulerAngles = { ...referenceAngles, [axis]: normalizeAngleDegrees(degrees) }
    if (selectedCount <= 1 || referenceBrick.id === selectedBrick.id) {
      onUpdateBrick(applyBrickEulerAngles(selectedBrick, targetAngles))
      return
    }
    const refCurrent = getBrickRotationMatrix(referenceBrick.pose)
    const refTarget = rotationMatrixFromEulerAngles(targetAngles, isReflectedRotationMatrix(refCurrent))
    const deltaRotation = refTarget.clone().multiply(refCurrent.clone().invert())
    const nextSelectedRotation = deltaRotation.multiply(getBrickRotationMatrix(selectedBrick.pose))
    onUpdateBrick(applyBrickRotationMatrix(selectedBrick, nextSelectedRotation))
  }

  return (
    <section className="brick-editor-window" aria-label={t('control.editor')}>
      <div className="floating-window-title">
        <div className="section-title">
          <RotateCw size={18} />
          <h2>{t('control.editor')}</h2>
        </div>
        <button className="icon-button" type="button" aria-label={t('common.close')} title={t('common.close')} onClick={onClose}>
          <X size={17} />
        </button>
      </div>

      <div className="selected-piece-card">
        <div>
          <span>{selectedCount > 1 ? t('control.selectedParts', { count: selectedCount }) : t('control.currentPart')}</span>
          <strong>{selectedDefinition?.name ?? selectedBrick.brickId}</strong>
        </div>
        <p>
          {t('control.partNumber', { number: selectedDefinition?.partNumber ?? selectedBrick.brickId })} ·
          {t('control.instance', { id: selectedBrick.id })}
          {selectedStep ? ` · ${t('control.belongsTo', { step: selectedStep.title })}` : ` · ${t('control.manualAdded')}`}
        </p>
      </div>

      {selectedCount > 1 && !selectedStructure && (
        <button className="solidify-selection-button" type="button" onClick={onSolidify}>
          <Boxes size={16} />
          {t('structure.solidifySelection', { count: selectedCount })}
        </button>
      )}
      {selectedStructure && (
        <StructureEditor
          structure={selectedStructure}
          onUpdate={onUpdateStructure}
          onDissolve={onDissolveStructure}
        />
      )}

      <p className="subtle-text">{t(selectedCount > 1 ? 'control.groupAssemblyReference' : 'control.partAssemblyReference')}</p>
      <div className="field-grid">
        <label>
          {t('control.x')}
          <input type="number" step={WORLD_EDIT_STEP_STUDS} value={Number(assemblyPosition.x.toFixed(3))} onChange={(event) => setPose('xStud', Number(event.target.value))} />
        </label>
        <label>
          {t('control.y')}
          <input type="number" step={WORLD_EDIT_STEP_STUDS} value={Number(assemblyPosition.y.toFixed(3))} onChange={(event) => setPose('yStud', Number(event.target.value))} />
        </label>
        <label>
          {t('control.z')}
          <input type="number" step={WORLD_EDIT_STEP_STUDS} value={Number(assemblyPosition.z.toFixed(3))} onChange={(event) => setPose('zStud', Number(event.target.value))} />
        </label>
        <AngleField
          label={t('control.horizontalRotation')}
          value={referenceAngles.yaw}
          onChange={(degrees) => setAngle('yaw', degrees)}
        />
        <AngleField
          label={t('control.verticalRotation')}
          value={referenceAngles.pitch}
          onChange={(degrees) => setAngle('pitch', degrees)}
        />
        <AngleField
          label={t('control.rollRotation')}
          value={referenceAngles.roll}
          onChange={(degrees) => setAngle('roll', degrees)}
        />
      </div>

      <div className="swatches" aria-label={t('control.colors')}>
        {selectedColors.map((color) => (
          <button
            key={color}
            type="button"
            className={selectedBrick.color === color ? 'active' : ''}
            style={{ background: `var(--brick-${color})` }}
            title={color}
            onClick={() => onUpdateBrick({ ...selectedBrick, color })}
          />
        ))}
      </div>

      {(() => {
        const isBatch = selectedCount > 1
        const selectedBricks = isBatch ? plan.bricks.filter((brick) => ids.has(brick.id)) : [selectedBrick]
        const lampCandidates = isBatch
          ? selectedBricks.filter((brick) => isAutoNightLight(brick) || brick.emissiveLight !== undefined)
          : selectedBricks
        const targetBricks = isBatch && lampCandidates.length > 0 ? lampCandidates : selectedBricks
        const targetIds = targetBricks.map((brick) => brick.id)
        const allAuto = targetBricks.every((brick) => !brick.emissiveLight)
        const anyEnabled = targetBricks.some((brick) => brick.emissiveLight?.enabled === true)
        const allDisabled = targetBricks.length > 0 && targetBricks.every((brick) => brick.emissiveLight?.enabled === false)
        const sampleLit = targetBricks.find((brick) => brick.emissiveLight?.enabled)?.emissiveLight
        const activeTone: BrickLightTone = sampleLit?.tone ?? 'warm'
        const activeRadius = sampleLit?.radius ?? 16
        const applyLight = (nextLight: BrickEmissiveLight | undefined) => {
          if (isBatch && onBatchUpdateLights) {
            onBatchUpdateLights(targetIds, nextLight)
            return
          }
          const next = { ...selectedBrick }
          if (nextLight) next.emissiveLight = nextLight
          else delete next.emissiveLight
          onUpdateBrick(next)
        }
        const statusText = isBatch
          ? (lampCandidates.length > 0 && lampCandidates.length < selectedBricks.length
              ? t('brickLight.batchLamps', { count: lampCandidates.length })
              : t('brickLight.batchBricks', { count: targetBricks.length }))
          : (selectedBrick.emissiveLight
              ? t(selectedBrick.emissiveLight.enabled ? 'brickLight.stateOn' : 'brickLight.stateOff')
              : t(isAutoNightLight(selectedBrick) ? 'brickLight.stateAutoOn' : 'brickLight.stateAutoOff'))
        return (
          <section className="brick-light-editor" aria-label={t('brickLight.title')}>
            <header>
              <strong>{t('brickLight.title')}</strong>
              <small>{statusText}</small>
            </header>
            <div className="brick-light-mode-row" role="group" aria-label={t('brickLight.title')}>
              <button
                type="button"
                className={allAuto ? 'active' : ''}
                aria-pressed={allAuto}
                onClick={() => applyLight(undefined)}
              >
                {t('brickLight.auto')}
              </button>
              <button
                type="button"
                className={anyEnabled ? 'active' : ''}
                aria-pressed={anyEnabled}
                onClick={() => applyLight({ enabled: true, radius: activeRadius, tone: activeTone })}
              >
                {t('brickLight.on')}
              </button>
              <button
                type="button"
                className={allDisabled ? 'active' : ''}
                aria-pressed={allDisabled}
                onClick={() => applyLight({ enabled: false })}
              >
                {t('brickLight.off')}
              </button>
            </div>
            {(anyEnabled || (isBatch && lampCandidates.length > 0 && !allDisabled)) && (
              <div className="brick-light-options">
                <div className="brick-light-tone-row">
                  {(['warm', 'moon'] as const).map((tone: BrickLightTone) => (
                    <button
                      key={tone}
                      type="button"
                      className={activeTone === tone && anyEnabled ? 'active' : ''}
                      aria-pressed={activeTone === tone && anyEnabled}
                      onClick={() => applyLight({ enabled: true, radius: activeRadius, tone })}
                    >
                      {tone === 'warm' ? <Flame size={13} aria-hidden="true" /> : <Moon size={13} aria-hidden="true" />}
                      <span>{t(`brickLight.tone.${tone}`)}</span>
                    </button>
                  ))}
                </div>
                <label className="brick-light-radius">
                  <span>{t('brickLight.radius', { radius: Math.round(activeRadius) })}</span>
                  <input
                    type="range"
                    min={8}
                    max={28}
                    step={1}
                    value={activeRadius}
                    onChange={(event) => applyLight({ enabled: true, radius: Number(event.target.value), tone: activeTone })}
                  />
                </label>
              </div>
            )}
          </section>
        )
      })()}

      {voxelInteractionKind && selectedCount <= 1 && (
        <section className="voxel-interaction-editor">
          <header><strong>{t('voxelInteraction.title')}</strong><small>{t(`voxelInteraction.${voxelInteractionKind}`)}</small></header>
          {voxelInteractionKind === 'chest' && (
            <>
              <label>{t('voxelInteraction.containerName')}<input maxLength={48} value={selectedBrick.voxelState?.containerName ?? ''} onChange={(event) => onUpdateBrick({ ...selectedBrick, voxelState: { ...selectedBrick.voxelState, containerName: event.target.value } })} /></label>
              <label>{t('voxelInteraction.storyContents')}<textarea rows={3} maxLength={400} value={selectedBrick.voxelState?.storyContents?.map((item) => `${item.title}｜${item.description}`).join('\n') ?? ''} placeholder={t('voxelInteraction.storyContentsHint')} onChange={(event) => onUpdateBrick({
                ...selectedBrick,
                voxelState: {
                  ...selectedBrick.voxelState,
                  storyContents: event.target.value.split(/\r?\n/).map((line, index) => {
                    const [title, ...description] = line.split('｜')
                    return { id: selectedBrick.voxelState?.storyContents?.[index]?.id ?? `item-${selectedBrick.id}-${index}`, title: title.trim(), description: description.join('｜').trim() }
                  }).filter((item) => item.title || item.description),
                },
              })} /></label>
            </>
          )}
          <button type="button" onClick={() => onUpdateBrick(toggleVoxelBlockInteraction(selectedBrick))}>
            {voxelInteractionKind === 'lantern'
              ? t(selectedBrick.voxelState?.powered === false ? 'voxelInteraction.turnOn' : 'voxelInteraction.turnOff')
              : t(selectedBrick.voxelState?.open ? 'voxelInteraction.close' : 'voxelInteraction.open')}
          </button>
        </section>
      )}

      <div className="button-row">
        {selectedCount <= 1 && (
          <button type="button" onClick={onDuplicate}>
            <Copy size={16} />
            {t('control.copy')}
          </button>
        )}
        <button type="button" className="danger" onClick={onDelete}>
          <Trash2 size={16} />
          {t('common.delete')}
        </button>
      </div>
    </section>
  )
}

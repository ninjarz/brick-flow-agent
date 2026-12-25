import { Box, Boxes, Building2, Check, ChevronDown, CloudRain, Eye, Flower2, Moon, ScanLine, Snowflake, Sun, SunDim, Sunrise, Sunset } from 'lucide-react'
import { memo, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useI18n } from '../lib/i18n'
import { sceneWeatherModes, type SceneWeatherMode } from '../lib/sceneAmbientLife'
import { sceneGroundModes, type SceneGroundMode } from '../lib/sceneGround'
import { sceneLightingLevels, sceneTimeOfDays, type SceneLightingLevel, type SceneTimeOfDay } from '../lib/sceneLighting'
import type { BrickSceneViewMode } from './BrickScene'

const viewModes: BrickSceneViewMode[] = ['border', 'borderless', 'xray', 'voxel']
const viewIcons = { border: Box, borderless: Eye, xray: ScanLine, voxel: Boxes }
const lightingIcons = { off: SunDim, standard: Sun, building: Building2 }
const timeIcons = { dawn: Sunrise, noon: Sun, dusk: Sunset, night: Moon }
const weatherIcons = { clear: SunDim, rain: CloudRain, petals: Flower2, snow: Snowflake }
const triggerClasses = { view: 'scene-view-mode', lighting: 'scene-lighting-toggle', time: 'scene-time-toggle', ground: 'scene-ground-toggle', reveal: 'world-authoring-reveal' }
type Picker = keyof typeof triggerClasses

type PickerProps<T extends string> = {
  kind: Picker
  openPicker?: Picker
  setOpenPicker: (key?: Picker) => void
  label: string
  title: string
  disabled?: boolean
  active?: boolean
  value?: T
  choices: readonly T[]
  text: (value: T) => string
  icon: (value: T) => ReactNode
  onChange: (value: T) => void
  footer?: ReactNode
  children: ReactNode
}

function ScenePicker<T extends string>({
  kind, openPicker, setOpenPicker, label, title, disabled, active, value, choices, text, icon, onChange, footer, children,
}: PickerProps<T>) {
  const id = useId()
  const open = openPicker === kind
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)

  useLayoutEffect(() => {
    if (!open) return
    (root.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]') ?? root.current?.querySelector<HTMLButtonElement>('[role="menuitem"]'))?.focus({ preventScroll: true })
    const closeOutside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpenPicker()
    }
    document.addEventListener('pointerdown', closeOutside, true)
    return () => document.removeEventListener('pointerdown', closeOutside, true)
  }, [open, setOpenPicker])

  const close = () => {
    setOpenPicker()
    trigger.current?.focus({ preventScroll: true })
  }
  const navigate = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!open) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        event.stopPropagation()
        setOpenPicker(kind)
      }
      return
    }
    // Keep camera/editor shortcuts from consuming keys meant for the menu.
    event.stopPropagation()
    if (event.key === 'Tab') { close(); return }
    if (event.key === 'Escape') { event.preventDefault(); close(); return }
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"],[role="menuitem"]'))
    const index = items.indexOf(document.activeElement as HTMLButtonElement)
    const next = event.key === 'ArrowDown' ? index + 1 : event.key === 'ArrowUp' ? index - 1
      : event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : undefined
    if (next === undefined) return
    event.preventDefault()
    items[(next + items.length) % items.length]?.focus()
  }

  return (
    <div className="scene-picker" ref={root} onKeyDown={navigate} onBlur={event => {
      if (open && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpenPicker()
    }}>
      <button type="button" ref={trigger} className={triggerClasses[kind]} aria-haspopup="menu"
        aria-label={label} aria-expanded={open} aria-controls={open ? id : undefined}
        data-active={active} data-value={value} disabled={disabled} title={title}
        onClick={() => setOpenPicker(open ? undefined : kind)}>
        {children}
        <ChevronDown className="scene-picker-arrow" size={12} aria-hidden="true" />
      </button>
      {open && (
        <div className={`scene-picker-menu scene-${kind}-menu`} role="menu" aria-label={label} id={id}>
          {choices.map(choice => (
            <button type="button" role={value === undefined ? 'menuitem' : 'menuitemradio'} key={choice} tabIndex={-1} aria-checked={value === undefined ? undefined : value === choice}
              onClick={() => { onChange(choice); close() }}>
              {icon(choice)}
              {text(choice)}
              {value === choice && <Check className="scene-picker-check" size={14} aria-hidden="true" />}
            </button>
          ))}
          {footer}
        </div>
      )}
    </div>
  )
}

type Props = {
  view: BrickSceneViewMode
  lighting: SceneLightingLevel
  lightingPaused: boolean
  timeOfDay: SceneTimeOfDay
  weather?: SceneWeatherMode
  ground: SceneGroundMode
  onView: (mode: BrickSceneViewMode) => void
  onLighting: (level: SceneLightingLevel) => void
  onTimeOfDay: (time: SceneTimeOfDay) => void
  onWeather?: (weather: SceneWeatherMode) => void
  onGround: (mode: SceneGroundMode) => void
}

const swatch = (value: SceneGroundMode) => <span className="scene-ground-swatch" data-surface={value} aria-hidden="true" />

export const SceneDisplayToolbar = memo(function SceneDisplayToolbar({
  view, lighting, lightingPaused, timeOfDay, weather = 'clear', ground, onView, onLighting, onTimeOfDay, onWeather, onGround,
}: Props) {
  const { locale, t } = useI18n()
  const [openPicker, setOpenPicker] = useState<Picker>()
  const menu = { openPicker, setOpenPicker }
  const viewText = (mode: BrickSceneViewMode) => t(`top.viewMode.${mode}`)
  const lightText = (level: SceneLightingLevel) => t(`top.lightingLevel.${level}`)
  const timeText = (value: SceneTimeOfDay) => t(`top.timeOfDay.${value}`)
  const weatherText = (value: SceneWeatherMode) => t(`top.weather.${value}`)
  const groundText = (mode: SceneGroundMode) => t(`top.ground.${mode}`)
  const ViewIcon = viewIcons[view]
  const TimeIcon = weather !== 'clear' ? weatherIcons[weather] : timeIcons[timeOfDay]
  const showTimeOfDay = !lightingPaused && lighting !== 'off'

  return <div className="scene-display-toolbar" role="group" lang={locale} aria-label={t('top.displayEffects')} data-has-time={showTimeOfDay || undefined}>
    <ScenePicker {...menu} kind="view" choices={viewModes} value={view} onChange={onView}
      label={t('top.viewMode')} title={t('top.viewCurrent', { current: viewText(view) })}
      text={viewText} icon={mode => { const Icon = viewIcons[mode]; return <Icon size={15} aria-hidden="true" /> }}>
      <ViewIcon size={15} aria-hidden="true" />
      <span>{view === 'xray' ? t('top.viewMode.xrayShort') : viewText(view)}</span>
    </ScenePicker>
    <ScenePicker {...menu} kind="ground" choices={sceneGroundModes} value={ground} onChange={onGround}
      label={t('top.groundMode')} title={t('top.groundCurrent', { current: groundText(ground) })}
      text={groundText} icon={swatch}>
      {swatch(ground)}
      <span className="scene-ground-label">{groundText(ground)}</span>
    </ScenePicker>
    <ScenePicker {...menu} kind="lighting" choices={sceneLightingLevels} value={lighting} onChange={onLighting}
      label={t('top.lighting')} title={lightingPaused ? t('top.lightingDiagnostic') : t('top.lightingCurrent', { current: lightText(lighting) })}
      disabled={lightingPaused} active={lighting !== 'off' && !lightingPaused}
      text={lightText} icon={level => { const Icon = lightingIcons[level]; return <Icon size={15} aria-hidden="true" /> }}>
      <Sun size={15} aria-hidden="true" />
      <span className="scene-lighting-label">{t('top.lighting')}</span>
      <span className="scene-lighting-state">{lightingPaused ? t('top.lightingPaused') : lightText(lighting)}</span>
    </ScenePicker>
    {showTimeOfDay && (
      <ScenePicker {...menu} kind="time" choices={sceneTimeOfDays} value={timeOfDay} onChange={onTimeOfDay}
        label={t('top.timeOfDay')} title={t('top.timeOfDayCurrent', { current: timeText(timeOfDay) })}
        active
        text={timeText} icon={value => { const Icon = timeIcons[value]; return <Icon size={15} aria-hidden="true" /> }}
        footer={onWeather ? (
          <div className="scene-weather-section" role="group" aria-label={t('top.weather')}>
            <span className="scene-weather-heading">{t('top.weather')}</span>
            <div className="scene-weather-grid">
              {sceneWeatherModes.map(mode => {
                const WIcon = weatherIcons[mode]
                return (
                  <button
                    key={mode}
                    type="button"
                    role="menuitemradio"
                    tabIndex={-1}
                    aria-checked={weather === mode}
                    className="scene-weather-chip"
                    onClick={() => { onWeather(mode); setOpenPicker(undefined) }}
                  >
                    <WIcon size={13} aria-hidden="true" />
                    <span>{weatherText(mode)}</span>
                  </button>
                )
              })}
            </div>
          </div>
        ) : undefined}>
        <TimeIcon size={15} aria-hidden="true" />
        <span className="scene-time-label">{timeText(timeOfDay)}</span>
      </ScenePicker>
    )}
  </div>
})

export function SceneRevealPicker({ options, disabled, onSelect }: {
  options: readonly { key: string; label: string }[]
  disabled: boolean
  onSelect: (key: string) => void
}) {
  const zh = useI18n().locale === 'zh-CN'
  const [openPicker, setOpenPicker] = useState<Picker>()
  const label = zh ? '定位编辑显影对象' : 'Locate a revealed object'
  return <div className="scene-reveal-picker"><ScenePicker kind="reveal" openPicker={openPicker} setOpenPicker={setOpenPicker}
    label={label} title={label} disabled={disabled} choices={options.map(option => option.key)}
    text={key => options.find(option => option.key === key)?.label ?? key} icon={() => null} onChange={onSelect}>
    <ScanLine size={14} /><span>{zh ? '定位编辑' : 'Locate & edit'}</span>
  </ScenePicker></div>
}

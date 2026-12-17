import { useState } from 'react'
import {
  normalizeTeleportAnimation, sampleTeleportPath, teleportAnimationLimits, teleportAnimationPresets,
} from '../lib/teleportAnimation'
import type { WorldTeleportAnimation, WorldTeleportEffect } from '../types/world'
import '../styles/teleport-animation-editor.css'

const stages = ['departureEffects', 'travelEffects', 'arrivalEffects'] as const
const effects: WorldTeleportEffect[] = ['mist', 'fade', 'lightning', 'spark']
const presetNames = ['cloud', 'lightning', 'mist', 'dash'] as const
type Preset = typeof presetNames[number] | 'custom' | 'default'

function matchingPreset(animation: WorldTeleportAnimation | undefined): Preset {
  if (!animation) return 'default'
  return presetNames.find(name => {
    const preset = teleportAnimationPresets[name]
    return preset.path === animation.path && preset.easing === animation.easing &&
      preset.durationSeconds === animation.durationSeconds && preset.arcAngleDegrees === animation.arcAngleDegrees &&
      preset.arcRadiusStuds === animation.arcRadiusStuds && stages.every(key =>
        preset[key].length === animation[key].length && animation[key].every(effect => preset[key].includes(effect)))
  }) ?? 'custom'
}

// Keep incomplete signed and decimal inputs local instead of writing a clamped
// minimum over the user's first keystroke. Restore empty fields on blur.
function MotionNumber({ field, label, value, onChange }: {
  field: keyof typeof teleportAnimationLimits
  label: string
  value: number
  onChange: (value: number) => void
}) {
  const [draft, setDraft] = useState<string>()
  const { min, max } = teleportAnimationLimits[field]
  return <label>{label}
    <input type="number" min={min} max={max} step={field === 'durationSeconds' ? 0.05 : 0.5} title={`${min} – ${max}`}
      value={draft ?? value}
      onChange={({ currentTarget: input }) => {
        const number = input.valueAsNumber
        setDraft(input.value)
        if (number >= min && number <= max && number !== value) onChange(number)
      }}
      onBlur={({ currentTarget: input }) => {
        const number = input.valueAsNumber
        if (Number.isFinite(number) && (number < min || number > max)) onChange(Math.max(min, Math.min(max, number)))
        setDraft(undefined)
      }}
      onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }}
    />
  </label>
}

/** Two orthographic views of a sample hop; equal-time dots show the easing. */
function PathDiagram({ animation, zh }: { animation: WorldTeleportAnimation; zh: boolean }) {
  const span = 24
  const points = Array.from({ length: 25 }, (_, index) =>
    sampleTeleportPath({ x: 0, y: 0, z: 0 }, { x: span, y: 0, z: 0 }, animation, index / 24))
  const scale = 18 / Math.max(8, animation.arcRadiusStuds ?? 0)
  return <figure className="teleport-path-diagram">
    {(['y', 'z'] as const).map(axis => {
      const side = axis === 'y'
      const coords = points.map(point => ({
        x: 6 + point.x * 88 / span, y: side ? 34 - point.y * scale : 23 + point.z * scale,
      }))
      return <div key={axis}>
        <svg viewBox="0 0 100 46" aria-hidden="true">
          <path d={side ? 'M6 34H94' : 'M6 23H94'} stroke="#d7c7a7" strokeDasharray="3 3" />
          <polyline points={coords.map(({ x, y }) => `${x},${y}`).join(' ')} fill="none" stroke="currentColor" strokeWidth="1.5" />
          {coords.map(({ x, y }, i) => i % 6 === 0 &&
            <circle key={i} cx={x} cy={y} r={i === 0 || i === 24 ? 3 : 2} fill={i === 0 ? '#fff' : 'currentColor'} stroke="currentColor" />)}
        </svg>
        {side ? (zh ? '侧视' : 'Side') : (zh ? '俯视' : 'Top')}
      </div>
    })}
    <figcaption>{zh ? '轨迹示意 · 每个点间隔相同时间' : 'Sample path · dots at equal time intervals'}</figcaption>
  </figure>
}

export function TeleportAnimationEditor({ value, includeParty, zh, onChange }: {
  value?: WorldTeleportAnimation
  includeParty?: boolean
  zh: boolean
  onChange: (animation?: WorldTeleportAnimation) => void
}) {
  const animation = normalizeTeleportAnimation(value)
  const preset = matchingPreset(animation)
  const names = zh
    ? { default: '瞬移（默认）', cloud: '腾云驾雾', lightning: '闪电遁形', mist: '雾隐雾现', dash: '疾行残光', custom: '自定义' }
    : { default: 'Instant teleport (default)', cloud: 'Cloud ride', lightning: 'Lightning blink', mist: 'Mist veil', dash: 'Dash', custom: 'Custom' }
  const changePreset = (name: Preset) => {
    if (name === 'default') onChange(undefined)
    else if (name === 'custom') onChange(normalizeTeleportAnimation({ path: 'line', durationSeconds: 1 }))
    else onChange(normalizeTeleportAnimation(teleportAnimationPresets[name]))
  }
  const patch = (changes: Partial<WorldTeleportAnimation>) => onChange(normalizeTeleportAnimation({ ...animation, ...changes }))
  return <details className="teleport-animation-editor">
    <summary>{zh ? '位移动画' : 'Relocation animation'} · {names[preset]}{animation && ` · ${animation.durationSeconds}${zh ? ' 秒' : 's'}`}</summary>
    <div className="teleport-motion-fields">
      <label>{zh ? '动画预设' : 'Animation preset'}
        <select value={preset} onChange={event => changePreset(event.target.value as Preset)}>
          <option value="default">{names.default}</option>
          {presetNames.map(name => <option key={name} value={name}>{names[name]}</option>)}
          <option value="custom">{preset === 'custom' ? names.custom : zh ? '自定义（从空白开始）' : 'Custom (start blank)'}</option>
        </select>
      </label>
      {!animation ? <p>{zh ? '选一个预设再微调，或从自定义开始。' : 'Tweak a preset or start with Custom.'}</p> : <>
        <div className="teleport-motion-pair">
          <label>{zh ? '位移轨迹' : 'Path'}
            <select value={animation.path} onChange={event => patch({ path: event.target.value as WorldTeleportAnimation['path'] })}>
              <option value="instant">{zh ? '瞬移（无路径）' : 'Instant (no path)'}</option>
              <option value="line">{zh ? '直线' : 'Line'}</option>
              <option value="arc">{zh ? '弧线' : 'Arc'}</option>
            </select>
          </label>
          <MotionNumber field="durationSeconds" label={zh ? '动画时长（秒）' : 'Duration (s)'}
            value={animation.durationSeconds} onChange={durationSeconds => patch({ durationSeconds })} />
        </div>
        {animation.path === 'arc' && <>
          <div className="teleport-motion-pair">
            <MotionNumber field="arcAngleDegrees" label={zh ? '倾角（°）' : 'Tilt (°)'}
              value={animation.arcAngleDegrees ?? 0} onChange={arcAngleDegrees => patch({ arcAngleDegrees })} />
            <MotionNumber field="arcRadiusStuds" label={zh ? '半径（格）' : 'Radius (studs)'}
              value={animation.arcRadiusStuds ?? 0} onChange={arcRadiusStuds => patch({ arcRadiusStuds })} />
          </div>
          <p>{zh ? '0° 向上，−90° 向左，90° 向右。半径是弧顶偏离直线的距离。' : '0° up, −90° left, 90° right. Radius is the peak offset from a straight line.'}</p>
        </>}
        <label>{zh ? '速度变化' : 'Easing'}
          <select value={animation.easing} onChange={event => patch({ easing: event.target.value as WorldTeleportAnimation['easing'] })}>
            <option value="linear">{zh ? '线性 · 匀速' : 'Linear'}</option>
            <option value="ease-in">{zh ? '缓入 · 先慢后快' : 'Ease in'}</option>
            <option value="ease-out">{zh ? '缓出 · 先快后慢' : 'Ease out'}</option>
            <option value="ease-in-out">{zh ? '缓入缓出 · 中段快' : 'Ease in and out'}</option>
          </select>
        </label>
        {animation.path === 'instant'
          ? <p>{zh ? '瞬移只在出发点和落点播放特效。选择直线或弧线可添加途中效果。' : 'Instant plays effects at the endpoints only. Choose Line or Arc for travel effects.'}</p>
          : <PathDiagram animation={animation} zh={zh} />}
        <div className="teleport-effect-stack">
          <strong>{zh ? '分段特效 · 可叠加' : 'Layer effects by phase'}</strong>
          {stages.map((key, index) => {
            if (key === 'travelEffects' && animation.path === 'instant') return null
            const phase = (zh ? ['出发', '途中', '抵达'] : ['Start', 'Travel', 'End'])[index]
            const fade = (zh ? ['淡出', '半隐', '淡入'] : ['Fade out', 'Dim', 'Fade in'])[index]
            const labels = zh ? { mist: '雾化', fade, lightning: '闪电', spark: '火花' } : { mist: 'Mist', fade, lightning: 'Bolt', spark: 'Spark' }
            return <div role="group" aria-label={phase} key={key}>
              <span>{phase}</span>
              {effects.map(effect => {
                const selected = animation[key].includes(effect)
                return <button key={effect} type="button" aria-pressed={selected}
                  onClick={() => patch({ [key]: selected ? animation[key].filter(item => item !== effect) : [...animation[key], effect] })}>
                  {labels[effect]}
                </button>
              })}
            </div>
          })}
        </div>
        {includeParty && <p>{zh ? '队员一同抵达，只有所选角色播放动画。' : 'The party arrives together. Only the selected character animates.'}</p>}
        <p>{zh ? `角色立即到达，动画不会暂停剧情。要落地后再对话，接一个「延迟」${animation.durationSeconds} 秒。`
          : `The move takes effect immediately. To start dialogue after landing, add a ${animation.durationSeconds}s Delay after Teleport.`}</p>
      </>}
    </div>
  </details>
}

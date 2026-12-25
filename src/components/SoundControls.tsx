import { useEffect, useMemo, useRef, useState } from 'react'
import { Volume2, VolumeX } from 'lucide-react'
import { defaults, levels, setLevel, type Channel } from '../lib/audioMix'
import type { SceneWeatherMode } from '../lib/sceneAmbientLife'
import type { SceneGroundMode } from '../lib/sceneGround'
import type { SceneTimeOfDay } from '../lib/sceneLighting'
import { createAtmosphereSoundscape, createSoundscape } from '../lib/worldSoundscape'
import type { WorldState } from '../types/world'
import './soundControls.css'

const names = {
  master: ['主音量', 'Master'], voice: ['角色对话', 'Dialogue'], movement: ['移动', 'Movement'],
  combat: ['战斗', 'Combat'], environment: ['环境', 'Ambience'], story: ['剧情提示', 'Story cues'],
}
export function SceneAtmosphereSoundscape({
  groundMode, timeOfDay, weather, sunlit, muted,
}: {
  groundMode: SceneGroundMode
  timeOfDay: SceneTimeOfDay
  weather: SceneWeatherMode
  sunlit: boolean
  muted: boolean
}) {
  const audio = useMemo(createAtmosphereSoundscape, [])
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) audio.stop()
      else if (!muted) audio.update({ groundMode, timeOfDay, weather, sunlit })
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      audio.stop()
    }
  }, [audio, groundMode, timeOfDay, weather, sunlit, muted])
  useEffect(() => {
    if (muted || document.hidden) audio.stop()
    else audio.update({ groundMode, timeOfDay, weather, sunlit })
  }, [audio, groundMode, timeOfDay, weather, sunlit, muted])
  return null
}

export function WorldSoundscape({ world, focus, muted }: { world: WorldState; focus?: string; muted: boolean }) {
  const audio = useMemo(createSoundscape, [])
  useEffect(() => {
    document.addEventListener('visibilitychange', audio.stop)
    return () => {
      document.removeEventListener('visibilitychange', audio.stop)
      audio.stop()
    }
  }, [audio])
  useEffect(() => {
    if (world.paused || muted || document.hidden) audio.stop()
    else audio.update(world, focus)
  }, [world, focus, muted, audio])
  return null
}

export function SoundControls({ zh, muted, toggle }: { zh: boolean; muted: boolean; toggle: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [values, setValues] = useState(() => ({ ...levels }))
  const title = zh ? '音效设置' : 'Sound settings'
  const keys = Object.keys(names) as Channel[]
  return <>
    <button type="button" aria-label={title} title={title} onClick={() => dialog.current?.showModal()}>
      {muted || !values.master ? <VolumeX size={15} /> : <Volume2 size={15} />}
    </button>
    <dialog className="sound-controls" ref={dialog} aria-label={title} onKeyDown={e => e.stopPropagation()}>
      <strong>{title}</strong>
      {keys.map(k => <label key={k}>
        {names[k][zh ? 0 : 1]}
        <input type="range" min="0" max="100" value={values[k]} onChange={e => {
          setLevel(k, e.target.valueAsNumber)
          setValues({ ...levels })
        }} />
        <span>{values[k]}%</span>
      </label>)}
      <footer>
        <button type="button" onClick={toggle}>{muted ? (zh ? '取消静音' : 'Unmute') : (zh ? '静音' : 'Mute')}</button>
        <button type="button" onClick={() => {
          for (const k of keys) setLevel(k, defaults[k])
          setValues({ ...levels })
        }}>{zh ? '恢复默认' : 'Defaults'}</button>
        <button type="button" onClick={() => dialog.current?.close()}>{zh ? '完成' : 'Done'}</button>
      </footer>
    </dialog>
  </>
}

import { useEffect, useState } from 'react'
import { useI18n } from '../lib/i18n'
import type { SceneFrameMeter } from '../lib/sceneFrameMeter'
import '../styles/scene-performance-hud.css'

const compact = (value?: number) => {
  if (value === undefined) return '—'
  if (value >= 1_000_000) return (value / 1_000_000).toFixed(2) + 'M'
  if (value >= 10_000) return (value / 1000).toFixed(1) + 'k'
  return String(Math.round(value))
}

export const ScenePerformanceHud = ({ meter }: { meter: SceneFrameMeter }) => {
  const { locale } = useI18n()
  const zh = locale === 'zh-CN'
  const [sample, setSample] = useState<ReturnType<SceneFrameMeter['sample']>>()
  useEffect(() => {
    const reset = () => {
      meter.reset(performance.now())
      setSample(undefined)
    }
    // Keep updates outside the Three tree so telemetry never wakes the canvas.
    const id = window.setInterval(() => {
      if (document.hidden) return
      const next = meter.sample(performance.now())
      setSample(previous => previous?.idle && next.idle ? previous : next)
    }, 1000)
    document.addEventListener('visibilitychange', reset)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', reset)
    }
  }, [meter])

  return (
    <div className="scene-performance-hud" role="group" aria-label={zh ? '渲染性能' : 'Rendering performance'}
      title={zh
        ? '主画面渲染帧率、平均帧间隔、P95 和最长帧间隔（非 GPU 耗时）。P95 表示 95% 的帧间隔不超过该值；数值越低越稳。静止时按需渲染。'
        : 'Main view FPS, mean, 95th percentile and longest frame interval (not GPU time). Lower is smoother. Rendering is on demand while idle.'}>
      <strong>{sample?.fps?.toFixed(1) ?? '—'} FPS</strong>
      <span>{sample?.idle ? (zh ? '按需待机' : 'Idle') : sample?.interval ? `${sample.interval.toFixed(1)} ms` : '— ms'}</span>
      <span>P95 {sample?.p95?.toFixed(1) ?? '—'} ms</span>
      <span>{zh ? '最慢' : 'Max'} {sample?.max?.toFixed(1) ?? '—'} ms</span>
      <span>{compact(sample?.calls)} {zh ? '绘制' : 'calls'}</span>
      <span>{compact(sample?.triangles)} {zh ? '三角面' : 'tris'}</span>
    </div>
  )
}

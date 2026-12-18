import { useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'

export type GraphHistory = { canUndo: boolean; canRedo: boolean; undo: () => void; redo: () => void }

export function graphHistoryCommand(key: string, mod: boolean, shift: boolean, alt: boolean) {
  if (!mod || alt) return
  if (key.toLowerCase() === 'z') return shift ? 'redo' : 'undo'
  if (key.toLowerCase() === 'y' && !shift) return 'redo'
}

export function graphHistoryKey(event: KeyboardEvent, history?: GraphHistory) {
  if (!history || event.defaultPrevented || event.nativeEvent.isComposing ||
    (event.target instanceof Element && event.target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"])'))) return
  const action = graphHistoryCommand(event.key, event.ctrlKey || event.metaKey, event.shiftKey, event.altKey)
  if (!action) return
  event.preventDefault()
  event.stopPropagation()
  if (action === 'undo' ? history.canUndo : history.canRedo) history[action]()
}

const storageKey = 'brick-flow:scenario-inspector-width:v1'
export function inspectorWidth(total: number, requested: number) {
  return total < 732 ? null : Math.round(Math.max(320, Math.min(total - 412, Number.isFinite(requested) ? requested : 356)))
}

export function useScenarioSplit(ref: RefObject<HTMLDivElement | null>) {
  const [total, setTotal] = useState(0)
  const [preferred, setPreferred] = useState(() => {
    try { const n = Number(localStorage.getItem(storageKey)); return Number.isFinite(n) && n >= 320 ? n : 356 } catch { return 356 }
  })
  const [preview, setPreview] = useState<number>()
  const drag = useRef<{id: number; x: number; start: number}>()
  useLayoutEffect(() => {
    const node = ref.current
    if (!node) return
    const measure = () => setTotal(node.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [ref])
  const width = inspectorWidth(total, preview ?? preferred)
  const commit = (n: number) => {
    setPreferred(n)
    try { localStorage.setItem(storageKey, String(n)) } catch { /* storage may be unavailable */ }
  }
  return { width, render: (zh: boolean) => width === null ? null : <div className="scenario-inspector-divider" role="separator" tabIndex={0}
    aria-label={zh ? '调整属性栏宽度' : 'Resize inspector'} aria-orientation="vertical" aria-valuemin={320} aria-valuemax={total - 412} aria-valuenow={width}
    title={zh ? '拖动调整宽度 · 双击恢复默认' : 'Drag to resize · Double-click to reset'}
    onDoubleClick={() => commit(356)}
    onKeyDown={e => {
      const value = {ArrowLeft: width+16, ArrowRight: width-16, Home:320, End:total-412}[e.key]
      if (value === undefined) return
      e.preventDefault(); e.stopPropagation(); commit(inspectorWidth(total, value)!)
    }}
    onPointerDown={e => {
      if (e.button !== 0 || !e.isPrimary) return
      drag.current = {id:e.pointerId, x:e.clientX, start:width}
      e.currentTarget.setPointerCapture(e.pointerId)
    }}
    onPointerMove={e => { const d = drag.current; if (d?.id === e.pointerId) setPreview(d.start + d.x - e.clientX) }}
    onPointerUp={e => {const d = drag.current; if (d?.id !== e.pointerId) return; commit(inspectorWidth(total, d.start+d.x-e.clientX)!); drag.current=undefined; setPreview(undefined)}}
    onLostPointerCapture={() => {drag.current=undefined; setPreview(undefined)}}
  /> }
}

import { GripVertical } from 'lucide-react'
import { useEffect, useRef, type RefObject } from 'react'

type Props = { panelRef: RefObject<HTMLElement>; chinese: boolean }

// CSS insets are relative to the dock's reserved grid area, not the whole
// canvas. Start from the *rendered* location even after a responsive clamp.
function position(panel: HTMLElement) {
  const style = getComputedStyle(panel)
  // Keep the original centre/bottom anchors so all three resize edges keep
  // following the pointer after a move. Screen Y grows towards the bottom.
  const leftAnchored = panel.hasAttribute('data-first-person') && !panel.hasAttribute('data-moved')
  const offset = leftAnchored ? panel.getBoundingClientRect().width / 2 : 0
  return { x: parseFloat(style.left) + offset, y: -parseFloat(style.bottom) }
}

function move(panel: HTMLElement, x: number, y: number) {
  panel.style.setProperty('--story-center', `${x}px`)
  panel.style.setProperty('--story-bottom', `${-y}px`)
  panel.toggleAttribute('data-moved', true)
}

function reset(panel: HTMLElement) {
  panel.removeAttribute('data-moved')
  panel.style.removeProperty('--story-center')
  panel.style.removeProperty('--story-bottom')
}

export function StoryDockMoveHandle({ panelRef, chinese }: Props) {
  const drag = useRef<{ id: number; x: number; y: number }>()
  // Keep the real border box current through collapse, watch mode and resize.
  // Cursor motion only changes CSS offsets; it never re-renders the feed.
  useEffect(() => {
    const panel = panelRef.current
    if (!panel) return
    const observer = new ResizeObserver(([entry]) => {
      const box = entry.borderBoxSize[0]
      panel.style.setProperty('--story-width', `${box.inlineSize}px`)
      panel.style.setProperty('--story-height', `${box.blockSize}px`)
    })
    observer.observe(panel, { box: 'border-box' })
    return () => observer.disconnect()
  }, [panelRef])

  return (
    <button
      type="button"
      className="world-story-move-handle"
      aria-label={chinese ? '移动剧情对话框' : 'Move story dialogue'}
      title={chinese ? '拖动或按方向键移动，双击或按 Home 复位' : 'Drag or use arrow keys to move. Double-click or press Home to reset.'}
      onPointerDown={event => {
        const panel = panelRef.current
        if (!panel || !event.isPrimary || event.button !== 0 || drag.current) return
        event.stopPropagation()
        event.currentTarget.setPointerCapture(event.pointerId)
        const start = position(panel)
        drag.current = { id: event.pointerId, x: start.x - event.clientX, y: start.y - event.clientY }
      }}
      onPointerMove={event => {
        const start = drag.current
        if (!start || event.pointerId !== start.id || !panelRef.current) return
        event.stopPropagation()
        move(panelRef.current, start.x + event.clientX, start.y + event.clientY)
      }}
      onLostPointerCapture={event => {
        if (drag.current?.id === event.pointerId) drag.current = undefined
      }}
      onDoubleClick={() => { if (panelRef.current) reset(panelRef.current) }}
      onKeyDown={event => {
        const panel = panelRef.current
        if (!panel || event.altKey || event.ctrlKey || event.metaKey) return
        const dx = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft')
        const dy = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp')
        if (!dx && !dy && event.key !== 'Home') return
        event.preventDefault()
        event.stopPropagation()
        if (event.key === 'Home') return reset(panel)
        const start = position(panel)
        move(panel, start.x + dx * 16, start.y + dy * 16)
      }}
    >
      <GripVertical size={15} aria-hidden="true" />
      <strong>{chinese ? '剧情对话' : 'Story dialogue'}</strong>
    </button>
  )
}

import type { PointerEvent as ReactPointerEvent } from 'react'

type CatalogDragCallbacks = {
  onBegin: () => void
  onDropOnCanvas: () => void
  onCancel: () => void
}

const DRAG_THRESHOLD_PX = 6

/**
 * Shared pointer gesture for catalog & used-brick cards:
 * - Short click (< 6px): leaves normal onClick untouched (click-to-place).
 * - Drag (>= 6px): starts placement immediately, tracks over the 3D canvas,
 *   confirms placement on release over the canvas, or cancels if dropped off-canvas.
 */
export const beginCatalogCardPointerDrag = (
  event: ReactPointerEvent<HTMLElement>,
  callbacks: CatalogDragCallbacks,
  suppressNextClickRef: { current: boolean },
) => {
  if (event.button !== 0) return
  const startX = event.clientX
  const startY = event.clientY
  let dragging = false
  const prevUserSelect = document.body.style.userSelect

  const cleanup = () => {
    window.removeEventListener('pointermove', handleMove, true)
    window.removeEventListener('pointerup', handleUp, true)
    window.removeEventListener('pointercancel', handleCancel, true)
    window.removeEventListener('blur', handleCancel)
    if (dragging) document.body.style.userSelect = prevUserSelect
  }

  const handleMove = (move: PointerEvent) => {
    if (!dragging && Math.hypot(move.clientX - startX, move.clientY - startY) >= DRAG_THRESHOLD_PX) {
      dragging = true
      suppressNextClickRef.current = true
      document.body.style.userSelect = 'none'
      callbacks.onBegin()
    }
  }

  const handleUp = (up: PointerEvent) => {
    const wasDragging = dragging
    cleanup()
    if (!wasDragging) return
    const target = document.elementFromPoint(up.clientX, up.clientY)
    if (target?.closest('canvas')) {
      callbacks.onDropOnCanvas()
    } else {
      callbacks.onCancel()
    }
    window.setTimeout(() => { suppressNextClickRef.current = false }, 0)
  }

  const handleCancel = () => {
    const wasDragging = dragging
    cleanup()
    if (wasDragging) {
      callbacks.onCancel()
      window.setTimeout(() => { suppressNextClickRef.current = false }, 0)
    }
  }

  window.addEventListener('pointermove', handleMove, true)
  window.addEventListener('pointerup', handleUp, true)
  window.addEventListener('pointercancel', handleCancel, true)
  window.addEventListener('blur', handleCancel)
}

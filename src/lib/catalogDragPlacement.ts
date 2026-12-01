import type { PointerEvent as ReactPointerEvent } from 'react'

type CatalogDragCallbacks = {
  onBegin: () => void
  onDropOnCanvas: () => void
  onCancel: () => void
  onDropOnHotbarSlot?: (slotIndex: number) => void
  hotbarOnly?: boolean
  dragLabel?: string
}

const DRAG_THRESHOLD_PX = 6

/**
 * Shared pointer gesture for catalog & used-brick cards:
 * - Short click (< 6px): leaves normal onClick untouched (click-to-place).
 * - Drag (>= 6px): starts placement immediately, tracks over the 3D canvas,
 *   confirms placement on release over the canvas, or assigns onto a 1-9 hotbar
 *   slot when dropped over `[data-hotbar-brick-slot]`.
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
  let hoveredSlotEl: HTMLElement | null = null
  let badgeEl: HTMLDivElement | null = null
  const prevUserSelect = document.body.style.userSelect

  const clearHoveredSlot = () => {
    if (hoveredSlotEl) {
      hoveredSlotEl.classList.remove('drag-over')
      hoveredSlotEl = null
    }
  }

  const removeBadge = () => {
    if (badgeEl) {
      badgeEl.remove()
      badgeEl = null
    }
  }

  const cleanup = () => {
    window.removeEventListener('pointermove', handleMove, true)
    window.removeEventListener('pointerup', handleUp, true)
    window.removeEventListener('pointercancel', handleCancel, true)
    window.removeEventListener('blur', handleCancel)
    clearHoveredSlot()
    removeBadge()
    if (dragging) document.body.style.userSelect = prevUserSelect
  }

  const updateHoveredSlot = (clientX: number, clientY: number) => {
    if (!callbacks.onDropOnHotbarSlot) return
    const target = document.elementFromPoint(clientX, clientY)
    const slotEl = target?.closest<HTMLElement>('[data-hotbar-brick-slot]') ?? null
    if (slotEl !== hoveredSlotEl) {
      clearHoveredSlot()
      if (slotEl) {
        slotEl.classList.add('drag-over')
        hoveredSlotEl = slotEl
      }
    }
  }

  const handleMove = (move: PointerEvent) => {
    if (!dragging && Math.hypot(move.clientX - startX, move.clientY - startY) >= DRAG_THRESHOLD_PX) {
      dragging = true
      suppressNextClickRef.current = true
      document.body.style.userSelect = 'none'
      if (callbacks.hotbarOnly) {
        badgeEl = document.createElement('div')
        badgeEl.className = 'hotbar-drag-badge'
        badgeEl.textContent = callbacks.dragLabel || 'Brick'
        document.body.appendChild(badgeEl)
      } else {
        callbacks.onBegin()
      }
    }
    if (dragging) {
      if (badgeEl) {
        badgeEl.style.transform = `translate3d(${move.clientX + 14}px, ${move.clientY + 14}px, 0)`
      }
      updateHoveredSlot(move.clientX, move.clientY)
    }
  }

  const handleUp = (up: PointerEvent) => {
    const wasDragging = dragging
    cleanup()
    if (!wasDragging) return
    const target = document.elementFromPoint(up.clientX, up.clientY)
    const hotbarEl = target?.closest<HTMLElement>('[data-hotbar-brick-slot]')
    if (hotbarEl && callbacks.onDropOnHotbarSlot) {
      const slotIndex = Number(hotbarEl.dataset.hotbarBrickSlot)
      if (!callbacks.hotbarOnly) callbacks.onCancel()
      if (Number.isInteger(slotIndex) && slotIndex >= 0) {
        callbacks.onDropOnHotbarSlot(slotIndex)
      }
    } else if (!callbacks.hotbarOnly) {
      if (target?.closest('canvas')) {
        callbacks.onDropOnCanvas()
      } else {
        callbacks.onCancel()
      }
    }
    window.setTimeout(() => { suppressNextClickRef.current = false }, 0)
  }

  const handleCancel = () => {
    const wasDragging = dragging
    cleanup()
    if (wasDragging) {
      if (!callbacks.hotbarOnly) callbacks.onCancel()
      window.setTimeout(() => { suppressNextClickRef.current = false }, 0)
    }
  }

  window.addEventListener('pointermove', handleMove, true)
  window.addEventListener('pointerup', handleUp, true)
  window.addEventListener('pointercancel', handleCancel, true)
  window.addEventListener('blur', handleCancel)
}

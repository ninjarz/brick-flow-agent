import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

type Anchor = { x: number; y: number }

export function HoverTip({
  title,
  description,
  meta,
  children,
}: {
  title: string
  description: string
  meta?: string
  children: ReactNode
}) {
  const [anchor, setAnchor] = useState<Anchor | null>(null)

  const open = (el: HTMLElement) => {
    const rect = el.getBoundingClientRect()
    const halfMax = 128
    const centerX = rect.left + rect.width / 2
    const x = Math.max(halfMax + 10, Math.min(window.innerWidth - halfMax - 10, centerX))
    const y = Math.max(12, rect.top - 8)
    setAnchor({ x, y })
  }

  return (
    <span
      className="ui-tip-wrap"
      onMouseEnter={(e) => open(e.currentTarget)}
      onMouseLeave={() => setAnchor(null)}
      onFocus={(e) => open(e.currentTarget)}
      onBlur={() => setAnchor(null)}
    >
      {children}
      {anchor && createPortal(
        <span
          className="ui-tip-floating"
          role="tooltip"
          style={{ left: anchor.x, top: anchor.y }}
        >
          <span className="ui-tip-title">{title}</span>
          <span className="ui-tip-desc">{description}</span>
          {meta && <span className="ui-tip-meta">{meta}</span>}
        </span>,
        document.body,
      )}
    </span>
  )
}

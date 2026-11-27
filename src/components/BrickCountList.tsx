import { memo, useMemo, useRef } from 'react'
import { brickById } from '../data/basicBricks'
import { beginCatalogCardPointerDrag } from '../lib/catalogDragPlacement'
import { useI18n } from '../lib/i18n'
import type { BrickColor } from '../types/bricks'
import { LazyBrickGlyph } from './LazyBrickGlyph'

type BrickCountItem = {
  key: string
  brickId: string
  name: string
  color: BrickColor
  quantity: number
}

export const BrickCountList = memo(({ items, onSelectBrick, onDropBrick, onCancelDrag }: {
  items: BrickCountItem[]
  onSelectBrick?: (brickId: string, color: BrickColor) => void
  onDropBrick?: () => void
  onCancelDrag?: () => void
}) => {
  const { t } = useI18n()
  const suppressNextClickRef = useRef(false)
  const sortedItems = useMemo(() => [...items].sort((a, b) => b.quantity - a.quantity), [items])
  return <div className="brick-count-list">
    {sortedItems.map(item => {
      const definition = brickById.get(item.brickId)
      return <article
        key={item.key}
        className={onSelectBrick ? 'clickable' : undefined}
        role={onSelectBrick ? 'button' : undefined}
        tabIndex={onSelectBrick ? 0 : undefined}
        onDragStart={(event) => event.preventDefault()}
        onPointerDown={onSelectBrick && onDropBrick && onCancelDrag ? (event) => {
          beginCatalogCardPointerDrag(event, {
            onBegin: () => onSelectBrick(item.brickId, item.color),
            onDropOnCanvas: onDropBrick,
            onCancel: onCancelDrag,
          }, suppressNextClickRef)
        } : undefined}
        onClick={onSelectBrick ? () => {
          if (suppressNextClickRef.current) return
          onSelectBrick(item.brickId, item.color)
        } : undefined}
        onKeyDown={onSelectBrick ? (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            onSelectBrick(item.brickId, item.color)
          }
        } : undefined}
      >
        {definition ? <LazyBrickGlyph brickId={definition.id} kind={definition.kind} footprint={definition.footprint} color={item.color} className="count-glyph" /> : <span className="count-glyph" aria-hidden="true" />}
        <div>
          <h3 title={item.name}>{item.name}</h3>
          <p>{t('counts.quantity', { count: item.quantity })}</p>
        </div>
      </article>
    })}
  </div>
})

BrickCountList.displayName = 'BrickCountList'

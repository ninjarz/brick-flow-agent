import { MapPin, Navigation, X } from 'lucide-react'
import { useState } from 'react'
import type { BrickStructure } from '../types/bricks'
import type { WorldEntity } from '../types/world'

type PlayLocationCardProps = {
  structure?: BrickStructure
  heroEntity?: WorldEntity
  locale: 'zh-CN' | 'en-US'
  onMoveHeroToStructure: (entityId: string, structureId: string) => boolean
  onClose: () => void
}

export const PlayLocationCard = ({
  structure,
  heroEntity,
  locale,
  onMoveHeroToStructure,
  onClose,
}: PlayLocationCardProps) => {
  const [feedback, setFeedback] = useState<'sent' | 'failed'>()
  if (!structure) return null
  const zh = locale === 'zh-CN'
  const sendHero = () => {
    if (!heroEntity) return
    setFeedback(onMoveHeroToStructure(heroEntity.id, structure.id) ? 'sent' : 'failed')
  }

  return (
    <section
      className="brick-editor-window play-location-card"
      aria-label={zh ? '地点信息' : 'Location'}
    >
      <div className="floating-window-title">
        <div className="section-title">
          <MapPin size={17} />
          <h2>{structure.name}</h2>
        </div>
        <button
          className="icon-button"
          type="button"
          aria-label={zh ? '关闭' : 'Close'}
          title={zh ? '关闭' : 'Close'}
          onClick={onClose}
        >
          <X size={17} />
        </button>
      </div>
      {structure.description && <p className="play-location-desc">{structure.description}</p>}
      {heroEntity && (
        <button type="button" className="third-person-launch-button" onClick={sendHero}>
          <Navigation size={15} />
          <span>{zh ? `派 ${heroEntity.name} 前往此处` : `Send ${heroEntity.name} here`}</span>
        </button>
      )}
      {feedback && (
        <p className={feedback === 'sent' ? 'success' : 'error'}>
          {feedback === 'sent'
            ? (zh ? '已下达前往指令' : 'Move order sent')
            : (zh ? '暂时无法前往该地点' : 'Unable to move there right now')}
        </p>
      )}
    </section>
  )
}

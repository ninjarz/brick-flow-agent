import { Ship } from 'lucide-react'
import { isVoyagePassengerAboard } from '../lib/worldVoyage'
import type { WorldEntity, WorldVoyage } from '../types/world'

type Props = {
  voyage: WorldVoyage
  entities: readonly WorldEntity[]
  hiddenEntityIds: readonly string[]
  zh: boolean
}

export function WorldVoyageStatus({ voyage, entities, hiddenEntityIds, zh }: Props) {
  if (voyage.phase === 'idle' || (voyage.phase === 'docked' && !voyage.walking)) return null

  const offDeck = voyage.phase === 'boarding'
    ? voyage.passengerIds.filter(id => {
      if (hiddenEntityIds.includes(id)) return true
      const actor = entities.find(entity => entity.id === id)
      return !actor || !isVoyagePassengerAboard(voyage, actor)
    })
    : []
  const waiting = offDeck.flatMap(id => {
    if (hiddenEntityIds.includes(id)) return []
    const actor = entities.find(entity => entity.id === id)
    return actor ? [actor.name] : []
  })
  const aboard = voyage.passengerIds.length - offDeck.length
  const phase = voyage.phase === 'boarding'
    ? (zh ? '正在登船' : 'Boarding')
    : voyage.phase === 'sailing' ? (zh ? '航行中' : 'Underway') : (zh ? '已靠岸' : 'Docked')
  const caption = voyage.phase === 'boarding'
    ? (offDeck.length
      ? zh ? `已登船 ${aboard}/${voyage.passengerIds.length}${waiting.length ? `，等待：${waiting.join('、')}` : ''}`
        : `${aboard}/${voyage.passengerIds.length} aboard${waiting.length ? `; waiting for ${waiting.join(', ')}` : ''}`
      : zh ? '船员就位，准备启航' : 'Crew aboard. Preparing to depart.')
    : voyage.phase === 'docked'
      ? (zh ? '从栈桥下船，继续剧情' : 'Disembark via the gangway to continue.')
      : undefined
  return (
    <div className="scenario-playtest-bar world-voyage-status" data-testid="world-voyage-status" data-voyage-phase={voyage.phase}>
      <Ship aria-hidden="true" size={16} />
      <strong role="status">{phase}{caption ? ` · ${caption}` : ''}</strong>
      {voyage.phase === 'sailing' && (
        <progress aria-label={zh ? '航行进度' : 'Voyage progress'}
          max={voyage.durationSeconds} value={Math.min(voyage.durationSeconds, voyage.elapsedSeconds)} />
      )}
    </div>
  )
}

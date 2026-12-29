import { useMemo, type CSSProperties } from 'react'
import { useCombatNumberPlayback } from '../hooks/useCombatNumberPlayback'
import { worldCombatNumberSeconds } from '../lib/worldCombatPresentation'
import type { WorldCombatNumber } from '../types/world'

const lanes = [0, -1, 1, -0.5, 0.5, 0, -1, 1]

export const CombatNumber = ({ entry, onFinish }: { entry: WorldCombatNumber; onFinish: () => void }) => {
  const lane = entry.sequence % lanes.length
  const style = {
    '--combat-offset': `${lanes[lane] * 28}px`,
    '--combat-height': `${(lane < 3 ? 0 : lane < 5 ? 17 : 34)}px`,
    animationDuration: `${worldCombatNumberSeconds}s`,
  } as CSSProperties

  return (
    <span className="combat-number" data-kind={entry.kind} style={style} onAnimationEnd={onFinish}>
      {entry.kind === 'status' ? (entry.label ?? '') : `${entry.kind === 'damage' ? '−' : '+'}${Math.round(entry.amount)}`}
    </span>
  )
}

export const CombatNumbers = ({ entries, elapsedSeconds, paused }: {
  entries: WorldCombatNumber[]
  elapsedSeconds: number
  paused: boolean
}) => {
  const candidates = useMemo(() => entries.map(entry => ({ key: String(entry.sequence), entry })), [entries])
  const { active, finish } = useCombatNumberPlayback(candidates, elapsedSeconds, 8)
  return (
    <div className="combat-number-stack" data-paused={paused} aria-hidden="true">
      {active.map(({ key, entry }) => <CombatNumber key={key} entry={entry} onFinish={() => finish(key)} />)}
    </div>
  )
}

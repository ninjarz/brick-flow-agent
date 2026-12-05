import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { worldCombatNumberSeconds } from '../lib/worldCombatPresentation'
import type { WorldCombatNumber } from '../types/world'

type PlaybackEntry = { key: string; entry: WorldCombatNumber }

export const useCombatNumberPlayback = <T extends PlaybackEntry>(
  candidates: T[],
  elapsedSeconds: number,
  limit: number,
) => {
  const [active, setActive] = useState<T[]>([])
  const seen = useRef(new Map<string, number>())
  const lastTime = useRef(elapsedSeconds)

  useLayoutEffect(() => {
    const rewound = elapsedSeconds < lastTime.current
    if (rewound) seen.current.clear()
    lastTime.current = elapsedSeconds
    for (const [key, time] of seen.current) {
      if (elapsedSeconds - time >= worldCombatNumberSeconds) seen.current.delete(key)
    }

    const fresh = candidates.filter(item => {
      if (seen.current.has(item.key)) return false
      seen.current.set(item.key, item.entry.timeSeconds)
      return true
    })
    // Offer each hit once. A running animation keeps its slot until it fades.
    if (rewound || fresh.length) {
      setActive(current => {
        const existing = rewound ? [] : current
        const next = fresh.slice(0, Math.max(0, limit - existing.length))
        return rewound || next.length ? [...existing, ...next] : current
      })
    }
  }, [candidates, elapsedSeconds, limit])

  const finish = useCallback((keys: string | ReadonlySet<string>) => {
    setActive(current => current.filter(item => typeof keys === 'string' ? item.key !== keys : !keys.has(item.key)))
  }, [])

  return { active, finish }
}

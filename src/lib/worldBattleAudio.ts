export type BattleSound = 'arrow' | 'catapult' | 'explosion' | 'heal' | 'shield' | 'spell' | 'sword' | 'slam'
export type BattleSoundCue = { id: string; kind: BattleSound; gain: number; pan?: number }

const soundRules: Record<BattleSound, { interval: number; priority: number; level: number }> = {
  arrow: { interval: .38, priority: .85, level: .76 },
  catapult: { interval: .54, priority: 1, level: .88 },
  explosion: { interval: .78, priority: 1.7, level: .94 },
  heal: { interval: .7, priority: 1, level: .85 },
  shield: { interval: .45, priority: 1.25, level: .8 },
  spell: { interval: .55, priority: 1.1, level: .85 },
  slam: { interval: .5, priority: 1.05, level: .82 },
  sword: { interval: .38, priority: .85, level: .76 },
}

// Select from sounds that happen together so render order cannot favor distant or weak cues.
export const createBattleAudioMixer = () => {
  const seen = new Map<string, number>()
  const lastKind = new Map<BattleSound, number>()
  let lastPlayed = -Infinity
  let lastBlast = -Infinity
  let lastBatch = -Infinity
  let activity = 0

  return (time: number, cues: readonly BattleSoundCue[]) => {
    for (const [id, expires] of seen) {
      if (expires <= time) seen.delete(id)
    }
    const fresh = cues.filter(cue => {
      if (seen.has(cue.id)) return false
      seen.set(cue.id, time + 1)
      return cue.gain > .015
    })
    if (!fresh.length) return undefined

    const nearbyActivity = fresh.reduce((total, cue) => total + Math.min(1, cue.gain / .24), 0)
    activity = activity * Math.exp(-(time - lastBatch) / .45) + nearbyActivity
    lastBatch = time
    const density = Math.min(1, Math.max(0, (activity - 4) / 18))
    let selected: BattleSoundCue | undefined
    let bestScore = 0
    for (const cue of fresh) {
      const rule = soundRules[cue.kind]
      const blast = cue.kind === 'explosion'
      const spacing = blast ? .095 : .19 + density * .14
      if (time - lastPlayed + 1e-6 < spacing || (!blast && time - lastBlast < .32)) continue
      if (time - (lastKind.get(cue.kind) ?? -Infinity) + 1e-6 < rule.interval) continue
      const score = cue.gain * rule.priority
      if (score <= bestScore) continue
      selected = cue
      bestScore = score
    }
    if (!selected) return { density, selected }
    lastPlayed = time
    lastKind.set(selected.kind, time)
    if (selected.kind === 'explosion') lastBlast = time
    return {
      density,
      selected: {
        ...selected,
        gain: selected.gain * soundRules[selected.kind].level * (1 - density * .24),
      },
    }
  }
}

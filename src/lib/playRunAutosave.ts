import type { WorldState } from '../types/world'
import type { createWorkspaceSession } from './workspaceSession'
import { graphHasDialogueToken } from './worldScenarioGraph'

type RunState = Pick<WorldState, 'paused' | 'elapsedSeconds' | 'scenarios'>

export function needsPlayCheckpoint(previous: RunState, current: RunState) {
  if (current.paused !== previous.paused || current.elapsedSeconds < previous.elapsedSeconds) return true
  if (previous.scenarios === current.scenarios) return false
  // Queue a write as soon as the player returns to the choice list. A
  // pagehide callback alone cannot guarantee a pending IndexedDB commit.
  return previous.scenarios.some(graphHasDialogueToken) && !current.scenarios.some(graphHasDialogueToken)
}

export function subscribePlayRunAutosave(session: ReturnType<typeof createWorkspaceSession>, persist: () => void) {
  let previous = session.getSnapshot().world
  const unsubscribe = session.subscribe(() => {
    const current = session.getSnapshot().world
    const checkpoint = needsPlayCheckpoint(previous, current)
    previous = current
    if (checkpoint) persist()
  })
  persist()
  const interval = window.setInterval(persist, 1500)
  window.addEventListener('pagehide', persist)
  document.addEventListener('visibilitychange', persist)
  return () => {
    unsubscribe()
    window.clearInterval(interval)
    window.removeEventListener('pagehide', persist)
    document.removeEventListener('visibilitychange', persist)
  }
}

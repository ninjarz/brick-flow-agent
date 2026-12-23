import type { WorldState } from '../types/world'

/** One cursor for each live playback, independent of object identity across worker clones. */
export function createStoryCollapsePlayback() {
  let last = 0
  return {
    reset() { last = 0 },
    consume(cues: WorldState['structureCollapseCues'], emit: (structureId: string) => void) {
      // Restoring an authored snapshot / save strips the transient queue.
      if (!cues?.length) { last = 0; return }
      if (cues[cues.length - 1].sequence <= last) return
      for (const cue of cues) {
        if (cue.sequence <= last) continue
        last = cue.sequence
        emit(cue.structureId)
      }
    },
  }
}

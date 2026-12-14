import type { BuildPlan } from '../types/bricks'
import type { WorldState } from '../types/world'

export type WorkspaceStorageValue = {
  schemaVersion: 2
  savedAt: number
  prompt: string
  plan: BuildPlan
  world: WorldState
}

export const createWorkspaceSerializer = (
  stringify: (value: unknown) => string = JSON.stringify,
) => {
  let cachedPlan: BuildPlan | undefined
  let cachedPlanJson = ''

  return (plan: BuildPlan, prompt: string, world: WorldState, inlineLimit: number, savedAt = Date.now()) => {
    if (cachedPlan !== plan) {
      cachedPlan = plan
      cachedPlanJson = stringify(plan)
    }
    const promptJson = stringify(prompt)
    const prefix = `{"schemaVersion":2,"savedAt":${savedAt},"prompt":${promptJson},"plan":`
    const middle = ',"world":'
    const storedWorld = world.teleportCue ? { ...world } : world
    if (storedWorld !== world) delete storedWorld.teleportCue
    const value: WorkspaceStorageValue = { schemaVersion: 2, savedAt, prompt, plan, world: storedWorld }
    const available = inlineLimit - prefix.length - cachedPlanJson.length - middle.length - 1
    if (available < 2) return { value, serialized: undefined }
    const worldJson = stringify(storedWorld)
    return {
      value,
      serialized: worldJson.length <= available
        ? `${prefix}${cachedPlanJson}${middle}${worldJson}}`
        : undefined,
    }
  }
}

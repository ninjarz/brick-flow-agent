// The graph persists this ID; the narrative feed uses it to suppress duplicates
// after resuming a saved dialogue. Keep both consumers independent of each other.
export const makeScenarioDialogueStoryId = (
  scenarioId: string,
  stageId: string,
  eventId: string,
  branchId?: string,
) => `story-scenario-dialogue-${scenarioId}-${stageId}-${eventId}-${branchId ?? 'main'}`

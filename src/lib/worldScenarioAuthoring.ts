import type { WorldScenarioRuntime } from '../types/world'

const makeUniqueId = (preferred: string, existingIds: Set<string>) => {
  if (!existingIds.has(preferred)) return preferred
  for (let suffix = 2; ; suffix += 1) {
    const candidate = `${preferred}-${suffix}`
    if (!existingIds.has(candidate)) return candidate
  }
}

export const duplicateWorldScenarioFlow = (
  scenario: WorldScenarioRuntime,
  scenarios: WorldScenarioRuntime[],
  existingEventIds: string[],
  locale: 'zh-CN' | 'en-US',
): WorldScenarioRuntime => {
  const id = makeUniqueId(`${scenario.id}-copy`, new Set(scenarios.map((candidate) => candidate.id)))
  return {
    ...structuredClone(scenario),
    id,
    assetId: 'authored-flow',
    title: `${scenario.title}${locale === 'zh-CN' ? '（副本）' : ' (copy)'}`,
    enabled: false,
    processedEventIds: existingEventIds.slice(-500),
    claimedEventIds: [],
    outcomeId: undefined,
    outcomeLocked: undefined,
    haltedAtSeconds: undefined,
    haltReason: undefined,
    lanePosition: undefined,
    graphState: undefined,
    authoringVersion: Math.max(7, scenario.authoringVersion ?? 0),
  }
}

export const resetWorldScenarioFlow = (
  scenario: WorldScenarioRuntime,
  existingEventIds: string[],
): WorldScenarioRuntime => ({
  ...structuredClone(scenario),
  processedEventIds: existingEventIds.slice(-500),
  claimedEventIds: [],
  outcomeId: undefined,
  outcomeLocked: undefined,
  haltedAtSeconds: undefined,
  haltReason: undefined,
  graphState: undefined,
})

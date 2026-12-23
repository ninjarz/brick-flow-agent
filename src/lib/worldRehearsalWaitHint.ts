import type { WorldState } from '../types/world'
import { graphConditionsText, graphTriggerText } from './worldScenarioGraphText'
import { evaluateWorldScenarioConditions } from './worldScenarioRuntime'
import { getScenarioObjectives } from './worldScenarioObjectives'

/** Editor-only explanation. Never manufacture events or mutate the staged world. */
export function getRehearsalWaitHint(world: WorldState, zh: boolean): string | undefined {
  const active = world.scenarios.filter(s => s.enabled !== false && s.haltedAtSeconds === undefined && !s.graphState?.ended)
  const names = new Map([
    ...world.entities.map(e => [e.id, e.name] as const),
    ...active.flatMap(s => (s.areas ?? []).map(a => [a.id, a.name] as const)),
  ])
  const context = { zh, names }
  const hidden = new Set(world.hiddenTargets.filter(t => t.kind === 'entity').map(t => t.id))
  for (const scenario of active) {
    for (const objective of getScenarioObjectives(scenario, true)) {
      const token = scenario.graphState?.tokens.find(t => t.nodeId === objective.id)
      for (const choice of objective.choices) {
        const c = choice.trigger
        const options = { activatedAtSeconds: token?.activatedAtSeconds }
        const queued = token?.queuedCaseId && choice.id === objective.id + ':' + token.queuedCaseId
        if (token?.queuedCaseId && !queued) continue
        const guard = queued ? c.readyWhen : c.conditions
        if (guard && !evaluateWorldScenarioConditions(world, guard, options)) {
          return (zh ? '尚需满足：' : 'Still required: ') + graphConditionsText(guard, context)
        }
        if (c.targetId && hidden.has(c.targetId)) {
          return zh ? `等待「${names.get(c.targetId) ?? c.targetId}」登场后才能行动。` : `Waiting for ${names.get(c.targetId) ?? c.targetId} to appear.`
        }
        return (zh ? '等待现场事件：' : 'Waiting for an in-world event: ') + graphTriggerText(c, context)
      }
    }
  }
  if (!active.length) return zh ? '本次试演已结束，可退出并还原。' : 'Rehearsal has ended. Exit to restore the previous scene.'
  return undefined
}

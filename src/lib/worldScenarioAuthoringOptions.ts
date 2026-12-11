import type { WorldEvent, WorldScenarioTrigger } from '../types/world'

/** Trigger options shared by the scenario editor and its authoring controls (extensions v2). */
export const scenarioTriggerTypes: WorldEvent['type'][] = [
  'interaction', 'command-complete', 'command-issued', 'defeated', 'damage',
  'area-enter', 'area-exit', 'health-threshold', 'downed', 'stage-timer',
]

export const scenarioTriggerLabel = (type: WorldEvent['type'], zh: boolean) => {
  const labels: Partial<Record<WorldEvent['type'], [string, string]>> = {
    interaction: ['交谈完成', 'Conversation completed'],
    'command-complete': ['命令完成', 'Command completed'],
    'command-issued': ['命令下达', 'Command issued'],
    defeated: ['单位被击败', 'Entity defeated'],
    damage: ['受到伤害', 'Damage taken'],
    'area-enter': ['进入区域', 'Area entered'],
    'area-exit': ['离开区域', 'Area left'],
    'health-threshold': ['血量跌破阈值', 'Health threshold'],
    downed: ['重要角色倒地', 'Essential downed'],
    'stage-timer': ['节点计时', 'Stage timer'],
  }
  const label = labels[type]
  return label ? label[zh ? 0 : 1] : type
}

export const isAreaTrigger = (type: WorldEvent['type']) => type === 'area-enter' || type === 'area-exit'

export const withTriggerDefaults = (trigger: WorldScenarioTrigger, eventType: WorldEvent['type']): WorldScenarioTrigger => ({
  ...trigger,
  eventType,
  commandType: eventType === 'command-complete' || eventType === 'command-issued' ? (trigger.commandType ?? 'move') : undefined,
  threshold: eventType === 'health-threshold' ? (trigger.threshold ?? 0.35) : undefined,
  delaySeconds: eventType === 'stage-timer' ? (trigger.delaySeconds ?? 30) : undefined,
  targetId: eventType === 'stage-timer' || isAreaTrigger(eventType) !== isAreaTrigger(trigger.eventType) ? undefined : trigger.targetId,
})

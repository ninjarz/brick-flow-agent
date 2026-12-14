import type { WorldEvent, WorldScenarioRuntime, WorldScenarioTrigger } from '../types/world'

// Keep this display lookup independent of the large authored world modules.
const campaignNames = new Map<string, [string, string]>([
  ['xy-journey-west', ['西游记', 'Journey to the West']],
  ['od-odyssey', ['奥德赛', 'The Odyssey']],
  ['ar-holy-grail', ['亚瑟王', 'King Arthur']],
  ['hp-philosophers-stone', ['哈利·波特', 'Harry Potter']],
])

/** Group by the original ID. Only the caption drops the import namespace;
 * two separately installed copies of a campaign are still different groups. */
export const scenarioCampaignLabels = (scenarios: readonly Pick<WorldScenarioRuntime, 'campaignId'>[], zh: boolean) => {
  const labels = new Map<string, string>()
  const counts = new Map<string, number>()
  for (const { campaignId } of scenarios) {
    if (!campaignId || labels.has(campaignId)) continue
    const name = campaignId.replace(/(?:~(?:scenario|campaign)-[\w-]+)+$/, '').trim()
    const caption = campaignNames.get(name)?.[zh ? 0 : 1] ?? (name || (zh ? '未命名战役' : 'Untitled campaign'))
    const copy = (counts.get(caption) ?? 0) + 1
    counts.set(caption, copy)
    labels.set(campaignId, copy > 1 ? `${caption} · ${copy}` : caption)
  }
  return labels
}

/** Trigger options shared by the scenario editor and its authoring controls (extensions v2). */
export const scenarioTriggerTypes: WorldEvent['type'][] = [
  'interaction', 'command-complete', 'command-issued', 'defeated', 'damage',
  'area-enter', 'area-exit', 'health-threshold', 'downed', 'stage-timer',
]

export const scenarioTriggerLabel = (type: WorldEvent['type'], zh: boolean) => {
  const labels: Partial<Record<WorldEvent['type'], [string, string]>> = {
    interaction: ['发起交谈', 'Conversation started'],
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
